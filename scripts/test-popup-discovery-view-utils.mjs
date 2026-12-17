import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const context = { URL };
context.globalThis = context;
vm.runInNewContext(fs.readFileSync("extension/discovery-utils.js", "utf8"), context);
vm.runInNewContext(fs.readFileSync("extension/popup-discovery-view-utils.js", "utf8"), context);
const utils = context.MellojoyDiscoveryUtils;
const view = context.MellojoyPopupDiscoveryViewUtils;
assert.ok(view, "Popup discovery view utility is exposed");

const available = view.buildDiscoveryCardViewModel({
  code: "Z100", name: "桜スフレ", state: "available",
  matchedKeywords: ["新作", "桜"], url: "https://www.mellojoyjapan.com/products/sakura-souffle"
}, [], utils);
assert.deepEqual(JSON.parse(JSON.stringify(available)), {
  linkText: "Z100 · 桜スフレ",
  detailText: "In-stock display detected / matched keywords: 新作, 桜 / match candidates before registration",
  evidenceText: "Product code obtained / Japanese official product URL verified",
  evidenceRisk: "new"
});

const soldOut = view.buildDiscoveryCardViewModel({
  name: "商品名未確定", state: "sold-out", url: "https://example.invalid/products/item"
}, [], utils);
assert.equal(soldOut.linkText, "SKU unverified · 商品名未確定");
assert.equal(soldOut.detailText, "Sold-out display detected / match candidates before registration");
assert.equal(soldOut.evidenceText, "Product code unverified / official product URL unverified");
assert.equal(soldOut.evidenceRisk, "new");

const candidates = [
  { code: "A001", name: "ミニランド もちもちもち", productUrl: "https://www.mellojoyjapan.com/products/mini-land" },
  { code: "Z002", name: "バタークリーム", productUrl: "https://www.mellojoyjapan.com/products/butter-cream" }
];
const nameMatch = view.buildDiscoveryCardViewModel({
  code: "A099", name: "ミニランド　もちもちもち", url: "https://www.mellojoyjapan.com/products/mini-land-new"
}, candidates, utils);
assert.equal(nameMatch.evidenceRisk, "possible-duplicate");
assert.equal(nameMatch.evidenceText,
  "Existing product with matching name (A001 · ミニランド もちもちもち). The official URL differs, so check whether it is the same product.");

const codeConflict = view.buildDiscoveryCardViewModel({
  code: "Z002", name: "別商品", url: "https://www.mellojoyjapan.com/products/other"
}, candidates, utils);
assert.equal(codeConflict.evidenceRisk, "code-conflict");
assert.equal(codeConflict.evidenceText,
  "Needs review: the same product code is registered under a different URL (Z002 · バタークリーム). New registration is not possible until the code is checked.");

console.log("Popup discovery view model tests passed.");
