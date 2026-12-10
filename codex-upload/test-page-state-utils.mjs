import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const source = fs.readFileSync("extension/page-state-utils.js", "utf8"), window = {};
vm.runInNewContext(source, { window, location: { origin: "https://www.mellojoyjapan.com" },
  URL, Map, Set, Array, Object, String, Number, RegExp });
const normalize = window.__mellojoyPageStateUtils.normalizePageStateProducts;
const product = { handle: "mellojoy-souffle", title: "メロジョイ贅沢スフレ",
  variants: [{ id: 1001, sku: "Z072-8", title: "いちご", available: true }] };
const result = normalize([product]);
assert.equal(result.length, 1, "SKU付き商品を候補へ変換する");
assert.equal(result[0].code, "Z072-8", "SKUを商品コードとして抽出する");
assert.equal(result[0].variantName, "いちご", "一意なvariant名を保持する");
assert.equal(result[0].variantId, null, "ページ内variant IDを購入根拠にしない");
assert.equal(result[0].state, "unknown", "ページ内在庫値を在庫判定に使わない");
assert.equal(result[0].available, false, "ページ内availableを購入可能判定に使わない");
assert.equal(normalize([product], "https://evil.example").length, 0, "公式以外のoriginを拒否する");
assert.equal(normalize([{ ...product, handle: "../evil" }]).length, 0, "不正handleを拒否する");
assert.equal(normalize([{ ...product, variants: [{ ...product.variants[0], sku: "Z072-80" }] }])[0].code, "Z072-80", "コード形式を正確に扱う");
assert.equal(normalize([{ ...product, variants: [{ id: 1, sku: "Z072-8", title: "赤" }, { id: 2, sku: "Z072-8", title: "青" }] }])[0].variantName, "", "同一SKUの複数variantは曖昧なまま残す");
assert.equal(normalize([product, { ...product, handle: "another-product" }]).length, 0, "同一SKUが複数handleなら除外する");
assert.equal(normalize([{ ...product, variants: [{ ...product.variants[0], sku: "Z072-80" }] }])[0].code, "Z072-80", "Z072-8とZ072-80を混同しない");
assert.equal(normalize([{ ...product, variants: [{ ...product.variants[0], sku: "" }] }]).length, 0, "SKU不明商品を候補にしない");
console.log("Page state normalization tests passed: 13 assertions.");