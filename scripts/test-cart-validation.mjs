import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

// Exercise the production cart validator directly without Chrome, network,
// store access, cart mutation, checkout, or payment.
const source = fs.readFileSync("extension/background.js", "utf8");
const start = source.indexOf("function validateCartSnapshot(");
const end = source.indexOf("\n\nfunction normalizeMatchText", start);
assert.ok(start >= 0 && end > start, "本番のカート検証関数を取得できる");
const validateCartSnapshot = vm.runInNewContext(
  "(" + source.slice(start, end).trim() + ")",
  { String, Number, Boolean }
);

const candidate = {
  code: "Z071-6",
  name: "桜シーズン",
  variantName: "桜"
};
const validItem = {
  sku: "Z071-6",
  product_title: "桜シーズン",
  variant_title: "桜",
  quantity: 1
};
const cases = [
  ["正常な1商品・数量1", { items: [validItem] }, true],
  ["カート情報なし", null, false],
  ["items配列なし", {}, false],
  ["空カート", { items: [] }, false],
  ["SKU欠落", { items: [{ ...validItem, sku: "" }] }, false],
  ["別SKU", { items: [{ ...validItem, sku: "Z071-7" }] }, false],
  ["数量2", { items: [{ ...validItem, quantity: 2 }] }, false],
  ["同一SKUの重複行", { items: [validItem, validItem] }, false],
  ["別商品行の混入", { items: [validItem, { ...validItem, sku: "A036" }] }, false],
  ["商品名不一致", { items: [{ ...validItem, product_title: "別商品" }] }, false],
  ["バリエーション不一致", { items: [{ ...validItem, variant_title: "浴衣" }] }, false]
];

for (const [name, cart, expected] of cases) {
  const result = validateCartSnapshot(cart, candidate);
  assert.equal(result.ok, expected, name + "の判定");
  if (!expected) assert.ok(result.reason, name + "の停止理由");
}
console.log("本番カート検証テスト: " + cases.length + "ケース PASS");
console.log("正常1件 / 空・欠落 / SKU違い / 数量違い / 重複行 / 商品名・バリエーション違い");
console.log("オフライン実行: 公式サイト・カート・チェックアウト・決済には接続していません。");
