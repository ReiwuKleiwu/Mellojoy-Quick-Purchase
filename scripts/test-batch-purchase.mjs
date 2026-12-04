import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const background = fs.readFileSync("extension/background.js", "utf8");
const contentScript = fs.readFileSync("extension/content.js", "utf8");

function extract(source, startText, endText, label) {
  const start = source.indexOf(startText);
  const end = source.indexOf(endText, start);
  assert.ok(start >= 0 && end > start, label + "を本番コードから抽出できる");
  return source.slice(start, end).trim();
}

const validatorSource = extract(
  background,
  "function validateCartSnapshot(",
  "\n\nfunction buildVerifiedVariantMappings",
  "一括カート検証関数"
);
const validateCartSnapshot = vm.runInNewContext(
  "(" + validatorSource + ")",
  { String, Number, Set, Map, Array }
);

const payloadSource = extract(
  contentScript,
  "function buildBatchCartPayload(",
  "\n  function shopifyAjaxPath",
  "一括カートpayload生成関数"
);
const buildBatchCartPayload = vm.runInNewContext(
  "(" + payloadSource + ")",
  { String, Number, Set, Array, Error }
);

const candidates = [
  { code: "Z071-6", name: "桜シーズン", variantName: "桜" },
  { code: "Z071-7", name: "桜シーズン", variantName: "浴衣羊" },
  { code: "A041", name: "オー！ドーナツー", variantName: "ムースクリーム" }
];
const item = (candidate, overrides = {}) => ({
  sku: candidate.code,
  product_title: candidate.name,
  title: candidate.name + " - " + candidate.variantName,
  variant_title: candidate.variantName,
  quantity: 1,
  ...overrides
});

const twoCart = { item_count: 2, items: [item(candidates[0]), item(candidates[1])] };
const threeCart = { item_count: 3, items: candidates.map(candidate => item(candidate)) };
assert.equal(validateCartSnapshot(twoCart, candidates.slice(0, 2)).ok, true, "2商品を各1個含むカートを許可する");
assert.equal(validateCartSnapshot(threeCart, candidates).ok, true, "3商品を各1個含むカートを許可する");
assert.equal(validateCartSnapshot({ item_count: 1, items: [item(candidates[0])] }, candidates.slice(0, 2)).ok, false, "一部商品が不足するカートを拒否する");
assert.equal(validateCartSnapshot({ item_count: 3, items: [...twoCart.items, item(candidates[2]), item(candidates[2])] }, candidates).ok, false, "余分な商品行を拒否する");
assert.equal(validateCartSnapshot({ item_count: 2, items: [item(candidates[0]), item(candidates[1], { sku: "Z071-8" })] }, candidates.slice(0, 2)).ok, false, "別SKUの混入を拒否する");
assert.equal(validateCartSnapshot({ item_count: 2, items: [item(candidates[0]), item(candidates[1], { quantity: 2 })] }, candidates.slice(0, 2)).ok, false, "数量2を拒否する");
assert.equal(validateCartSnapshot({ item_count: 2, items: [item(candidates[0]), item(candidates[1], { variant_title: "浴衣" })] }, candidates.slice(0, 2)).ok, false, "バリエーション違いを拒否する");
assert.equal(validateCartSnapshot({ item_count: 2, items: [item(candidates[0]), item(candidates[1], { sku: "" })] }, candidates.slice(0, 2)).ok, false, "SKU不明の商品を拒否する");
assert.equal(validateCartSnapshot({ item_count: 2, items: [item(candidates[0]), item(candidates[0])] }, candidates.slice(0, 2)).ok, false, "同一SKU重複を拒否する");
assert.equal(validateCartSnapshot(twoCart, [candidates[0], candidates[0]]).ok, false, "期待SKU自体の重複を拒否する");
assert.equal(validateCartSnapshot(null, candidates.slice(0, 2)).ok, false, "カート情報欠落を拒否する");

const onePayload = buildBatchCartPayload([{ variantId: 123, sku: "Z071-6" }]);
assert.deepEqual(JSON.parse(JSON.stringify(onePayload)), { items: [{ id: 123, quantity: 1 }] }, "1商品を数量1でpayload化する");
const threePayload = buildBatchCartPayload([
  { variantId: 123, sku: "Z071-6" },
  { variantId: 124, sku: "Z071-7" },
  { variantId: 125, sku: "A041" }
]);
assert.equal(threePayload.items.length, 3, "最大3商品を1つのpayloadにまとめる");
assert.ok(threePayload.items.every(entry => entry.quantity === 1), "全商品を数量1に固定する");
assert.throws(() => buildBatchCartPayload([]), "空の一括追加を拒否する");
assert.throws(() => buildBatchCartPayload([{ variantId: 123, sku: "Z071-6" }, { variantId: 123, sku: "Z071-7" }]), "variant ID重複を拒否する");
assert.throws(() => buildBatchCartPayload([{ variantId: 123, sku: "Z071-6" }, { variantId: 124, sku: "Z071-6" }]), "SKU重複を拒否する");
assert.throws(() => buildBatchCartPayload([{ variantId: 0, sku: "Z071-6" }]), "不正なvariant IDを拒否する");
assert.throws(() => buildBatchCartPayload([{ variantId: 123, sku: "" }]), "SKU欠落を拒否する");
assert.throws(() => buildBatchCartPayload(Array.from({ length: 4 }, (_, index) => ({ variantId: index + 1, sku: "Z" + String(index + 1).padStart(3, "0") }))), "4商品以上を拒否する");

assert.ok(contentScript.includes("Promise.allSettled(candidates.map"), "候補商品データを並列照合する");
assert.ok(contentScript.includes("const productRequests = new Map()"), "同じ商品ページのProduct JSONを重複取得しない");
assert.ok(contentScript.includes("return productRequests.get(handle)"), "同じ商品ハンドルの並列候補は同じ取得Promiseを共有する");
assert.ok(contentScript.includes('fetch(shopifyAjaxPath("cart.js")'), "カート照合もロケール対応URLを使う");
assert.ok(contentScript.includes('fetch(shopifyAjaxPath("cart/add.js")'), "カート追加APIを1回のfetchで呼ぶ");
assert.ok(contentScript.includes("variant.available !== true"), "available=true以外を除外する");
assert.ok(contentScript.includes("重複投入防止のため再送しません"), "応答不明時に自動再送しない");
assert.ok(background.includes("const uniqueMatches = [...new Map(matches.map(match => [match.candidate.code, match])).values()]"), "検知候補をSKU単位で重複排除する");

console.log("一括購入テスト: PASS");
console.log("カート検証: 2商品・3商品・不足・余分・SKU違い・数量違い・バリエーション違い・重複・欠落");
console.log("payload検証: 1〜3商品・数量1固定・重複ID/SKU・不正ID・SKU欠落・4商品超");
console.log("並列照合・一括POST・在庫厳密判定・再送禁止の静的検査: PASS");
console.log("オフライン実行: 実ショップ、実カート、チェックアウト、注文、決済には接続していません。");
