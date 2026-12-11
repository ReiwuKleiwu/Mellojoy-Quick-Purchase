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

const index = utils.createCatalogMatchIndex(catalog);
for (const item of [
  { code: "Z002", name: "別名", url: "https://www.mellojoyjapan.com/products/other" },
  { productTitle: " ミニランド　もちもちもち ", url: "https://www.mellojoyjapan.com/products/mini-land-new" },
  { url: "https://www.mellojoyjapan.com/products/butter-cream?variant=999", name: "別表示名" },
  { code: "X999", name: "未登録", url: "https://evil.example/products/item" },
  { code: "Z002", productTitle: "バタークリーム", url: "https://www.mellojoyjapan.com/products/butter-cream" }
]) {
  assert.equal(
    JSON.stringify(utils.assessCatalogCandidateWithIndex(item, index)),
    JSON.stringify(utils.assessCatalogCandidate(item, catalog)),
    "indexed assessment must preserve every match, reason, order, and status from the original scan"
  );
}
assert.equal(index.size, catalog.length, "index records the candidate count without changing catalog data");
const expandedCatalog = Array.from({ length: 200 }, (_, i) => ({
  code: "A" + String(i).padStart(3, "0"),
  name: "商品 " + i,
  productUrl: "https://www.mellojoyjapan.com/products/item-" + i
}));
const expandedIndex = utils.createCatalogMatchIndex(expandedCatalog);
for (let i = 0; i < 200; i += 7) {
  const item = { code: expandedCatalog[i].code, name: expandedCatalog[i].name, url: "https://www.mellojoyjapan.com/products/other-" + i };
  assert.equal(
    JSON.stringify(utils.assessCatalogCandidateWithIndex(item, expandedIndex)),
    JSON.stringify(utils.assessCatalogCandidate(item, expandedCatalog)),
    "200-entry indexed results must remain identical to full catalog scans"
  );
}

console.log("新規発見商品の重複除外・インデックス互換テストOK");
