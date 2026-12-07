import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

// Exercise the production cart validator without Chrome, network, store access,
// cart mutation, checkout, or payment.
const source = fs.readFileSync("extension/background.js", "utf8");
const start = source.indexOf("function validateCartSnapshot(");
const end = source.indexOf("\n\nfunction buildVerifiedVariantMappings", start);
assert.ok(start >= 0 && end > start, "本番のカート検証関数を取得できる");
const validateCartSnapshot = vm.runInNewContext(
  "(" + source.slice(start, end).trim() + ")",
  { String, Number, Boolean, Map, Set, Array }
);

const candidate = {
  code: "Z071-6",
  name: "桜シーズン",
  variantName: "桜",
  variantId: 710006
};
const validItem = {
  sku: "Z071-6",
  product_title: "桜シーズン",
  variant_title: "桜",
  variant_id: 710006,
  quantity: 1
};
const cases = [
  ["正常な1商品・数量1", { item_count: 1, items: [validItem] }, true],
  ["カート情報なし", null, false],
  ["items配列なし", { item_count: 1 }, false],
  ["空カート", { item_count: 0, items: [] }, false],
  ["合計数量2", { item_count: 2, items: [validItem] }, false],
  ["SKU欠落は許容", { item_count: 1, items: [{ ...validItem, sku: "" }] }, true],
  ["別SKUでもvariant ID一致なら許容", { item_count: 1, items: [{ ...validItem, sku: "Z071-7" }] }, true],
  ["variant ID不一致", { item_count: 1, items: [{ ...validItem, variant_id: 710007 }] }, false],
  ["variant ID欠落", { item_count: 1, items: [{ ...validItem, variant_id: null }] }, false],
  ["数量2", { item_count: 2, items: [{ ...validItem, quantity: 2 }] }, false],
  ["同一variant IDの重複行", { item_count: 2, items: [validItem, validItem] }, false],
  ["別variant IDの商品行の混入", { item_count: 2, items: [validItem, { ...validItem, variant_id: 999999 }] }, false],
  ["商品名不一致", { item_count: 1, items: [{ ...validItem, product_title: "別商品" }] }, false],
  ["variant title不一致は許容", { item_count: 1, items: [{ ...validItem, variant_title: "浴衣" }] }, true],
  ["variant title欠落は許容", { item_count: 1, items: [{ ...validItem, variant_title: "" }] }, true],
  ["Default Titleも許容", { item_count: 1, items: [{ ...validItem, variant_title: "Default Title" }] }, true]
];

for (const [name, cart, expected] of cases) {
  const result = validateCartSnapshot(cart, candidate);
  assert.equal(result.ok, expected, name + "の判定");
  if (!expected) assert.ok(result.reason, name + "の停止理由");
}

console.log("本番カート検証テスト: " + cases.length + "ケース PASS");
console.log("variant ID・商品名・数量は必須 / SKU・variant titleの欠落・不一致は許容");
console.log("オフライン実行: 公式サイト・カート・チェックアウト・決済には接続していません。");
