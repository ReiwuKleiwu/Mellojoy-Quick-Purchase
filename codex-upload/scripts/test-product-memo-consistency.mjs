import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const catalog = JSON.parse(fs.readFileSync(path.join(root, "extension/catalog.json"), "utf8"));
const catalogCodes = new Set(catalog.map(item => String(item.code || "").toUpperCase()));
assert.equal(catalogCodes.size, catalog.length, "商品カタログに重複コードがないこと");

const productsReadme = fs.readFileSync(path.join(root, "products/README.md"), "utf8");
const documentedParentCodes = new Set(
  [...productsReadme.matchAll(/^\|\s*(Z\d{3})\s*\|/gm)].map(match => match[1])
);
const actualUnregisteredParents = new Set(
  catalog.filter(item => item.parentCode && !catalogCodes.has(String(item.parentCode).toUpperCase()))
    .map(item => String(item.parentCode).toUpperCase())
);
assert.deepEqual(
  [...actualUnregisteredParents].sort(),
  [...documentedParentCodes].sort(),
  "カタログに存在しないparentCodeはproducts/README.mdにすべて明記されていること"
);
for (const parentCode of documentedParentCodes) {
  assert.ok(catalog.some(item => item.parentCode === parentCode), parentCode + "に子レコードが存在すること");
}

const itemDir = path.join(root, "products/items");
const itemFiles = fs.readdirSync(itemDir).filter(file => file.endsWith(".md")).sort();
const itemMemoCodes = new Set();
for (const file of itemFiles) {
  const content = fs.readFileSync(path.join(itemDir, file), "utf8");
  const match = content.match(/(?:商品コード(?:候補)?):\s*`?([A-Z]\d{3}(?:-\d{1,2})?)/i);
  assert.ok(match, file + "に商品コードが記載されていること");
  const code = match[1].toUpperCase();
  assert.ok(catalogCodes.has(code), file + "のコード " + code + " がカタログに存在すること");
  assert.ok(!itemMemoCodes.has(code), "商品メモのコードが重複しないこと: " + code);
  itemMemoCodes.add(code);
  const filenameCode = file.match(/^([a-z]\d{3}(?:-\d{1,2})?)/i)?.[1]?.toUpperCase();
  if (filenameCode) assert.equal(filenameCode, code, file + "のファイル名と本文の商品コードが一致すること");
}

const seriesDir = path.join(root, "products/series");
const seriesFiles = fs.readdirSync(seriesDir).filter(file => file.endsWith(".md")).sort();
const seriesParents = new Set();
const historicalAliases = new Map([["Z001-06", "Z001-6"], ["A089-2", "Z089-1"], ["A089-1", "Z089-2"]]);
for (const file of seriesFiles) {
  const content = fs.readFileSync(path.join(seriesDir, file), "utf8");
  const match = content.match(/(?:親シリーズコード|親コード参照):\s*`?([A-Z]\d{3})/i);
  assert.ok(match, file + "に親コードが記載されていること");
  const parentCode = match[1].toUpperCase();
  assert.ok(catalogCodes.has(parentCode) || documentedParentCodes.has(parentCode),
    file + "の親コード " + parentCode + " がカタログまたは未登録親コード一覧に存在すること");
  assert.ok(!seriesParents.has(parentCode), "シリーズ補足メモの親コードが重複しないこと: " + parentCode);
  seriesParents.add(parentCode);

  const childCodes = [...new Set(content.match(/\b[AZ]\d{3}-\d{1,2}\b/g) || [])];
  for (const observedCode of childCodes) {
    const canonicalCode = historicalAliases.get(observedCode) || observedCode;
    assert.ok(catalogCodes.has(canonicalCode),
      file + "の子コード " + observedCode + "（正規コード " + canonicalCode + "）がカタログに存在すること");
  }
}

console.log("Product memo consistency: PASS");
console.log("- Catalog records: " + catalog.length);
console.log("- Item memos: " + itemFiles.length + " (all memo codes exist in catalog)");
console.log("- Series memos: " + seriesFiles.length + " (all parent/child references resolve)");
console.log("- Unregistered parent groups: " + [...documentedParentCodes].sort().join(", "));
console.log("- Historical code alias: Z001-06 -> Z001-6");
