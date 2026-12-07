import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
const context = { URL };
vm.runInNewContext(fs.readFileSync("extension/discovery-utils.js", "utf8"), context);
const utils = context.MellojoyDiscoveryUtils;
const catalog = [
  { code: "Z002", name: "バタークリーム", productUrl: "https://www.mellojoyjapan.com/products/butter-cream" },
  { code: "A035", name: "ミニランド もちもちもち" }
];
assert.equal(utils.normalizeProductUrl("https://www.mellojoyjapan.com/products/butter-cream?variant=123#details"), "https://www.mellojoyjapan.com/products/butter-cream");
assert.equal(utils.findCatalogDuplicate({ url: "https://www.mellojoyjapan.com/products/butter-cream?variant=999", name: "別表示名" }, catalog)?.reason, "url");
assert.equal(utils.findCatalogDuplicate({ productTitle: " ミニランド　もちもちもち " }, catalog)?.reason, "name");
assert.equal(utils.findCatalogDuplicate({ code: "Z002", name: "別名" }, catalog), null, "商品コードだけでは重複扱いしない");
assert.equal(utils.findCatalogDuplicate({ name: "ミニランド もちもちもち 新作" }, catalog), null, "部分一致だけでは除外しない");
assert.equal(utils.findCatalogDuplicate({ url: "https://evil.example/products/butter-cream" }, catalog), null, "公式ストア以外のURLを重複扱いしない");
assert.equal(utils.removeCatalogDuplicates([
  { code: "X001", name: "ミニランド　もちもちもち" }, { code: "X002", name: "未登録" }
], catalog).length, 1);
console.log("新規発見商品の重複除外テストOK");
