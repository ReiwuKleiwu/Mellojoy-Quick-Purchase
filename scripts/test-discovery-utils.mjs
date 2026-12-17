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
for (const unsafe of [
  "http://www.mellojoyjapan.com/products/butter-cream",
  "https://www.mellojoyjapan.com:8443/products/butter-cream",
  "https://user:pass@www.mellojoyjapan.com/products/butter-cream",
  "https://evil.example/products/butter-cream"
]) assert.equal(utils.normalizeProductUrl(unsafe), "", "unsafe product URL must be rejected: " + unsafe);
assert.equal(utils.findCatalogDuplicate({ url: "https://www.mellojoyjapan.com/products/butter-cream?variant=999", name: "別表示名" }, catalog)?.reason, "url");
assert.equal(utils.findCatalogDuplicate({ productTitle: " ミニランド　もちもちもち " }, catalog), null,
  "名称一致だけでは既存商品と断定せず候補に残す");
assert.equal(utils.assessCatalogCandidate({ productTitle: " ミニランド　もちもちもち ", url: "https://www.mellojoyjapan.com/products/mini-land-new" }, catalog).status,
  "possible-duplicate", "同名・別URLを重複可能性として分類する");
assert.equal(utils.findCatalogDuplicate({ code: "Z002", name: "別名" }, catalog), null, "商品コードだけではURL重複扱いしない");
assert.equal(utils.assessCatalogCandidate({ code: "Z002", name: "別名", url: "https://www.mellojoyjapan.com/products/other" }, catalog).status,
  "code-conflict", "同一コード・別URLはコード衝突として分類する");
assert.equal(utils.findCatalogDuplicate({ name: "ミニランド もちもちもち 新作" }, catalog), null, "部分一致だけでは除外しない");
assert.equal(utils.findCatalogDuplicate({ url: "https://evil.example/products/butter-cream" }, catalog), null, "公式ストア以外のURLを重複扱いしない");
assert.equal(utils.removeCatalogDuplicates([
  { code: "X001", name: "ミニランド　もちもちもち" }, { code: "X002", name: "未登録" }
], catalog).length, 2, "名称一致だけでは候補から除外しない");
console.log("新規発見商品の重複除外テストOK");
