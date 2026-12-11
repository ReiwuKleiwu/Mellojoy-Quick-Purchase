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
  detailText: "在庫あり表示を検知 ／ 一致キーワード：新作・桜 ／ 登録前の照合候補",
  evidenceText: "商品コード取得済み ／ 日本公式商品URL確認済み",
  evidenceRisk: "new",
  priorityLabel: "既存一致候補なし"
});

const soldOut = view.buildDiscoveryCardViewModel({
  name: "商品名未確定", state: "sold-out", url: "https://example.invalid/products/item"
}, [], utils);
assert.equal(soldOut.linkText, "SKU未確認 · 商品名未確定");
assert.equal(soldOut.detailText, "売り切れ表示を検知 ／ 登録前の照合候補");
assert.equal(soldOut.evidenceText, "商品コード未確認 ／ 公式商品URL未確認");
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
  "名称一致の既存商品あり（A001 · ミニランド もちもちもち）。公式URLが異なるため、同一商品か確認してください。");

const codeConflict = view.buildDiscoveryCardViewModel({
  code: "Z002", name: "別商品", url: "https://www.mellojoyjapan.com/products/other"
}, candidates, utils);
assert.equal(codeConflict.evidenceRisk, "code-conflict");
assert.equal(codeConflict.evidenceText,
  "要確認：同じ商品コードが別URLで登録済み（Z002 · バタークリーム）。コードを確認するまで新規登録できません。");

const ordered = view.buildDiscoveryListViewModel([
  { code: "N001", name: "新規候補", url: "https://www.mellojoyjapan.com/products/new" },
  { code: "A099", name: "ミニランド　もちもちもち", url: "https://www.mellojoyjapan.com/products/mini-land-new" },
  { code: "Z002", name: "別商品", url: "https://www.mellojoyjapan.com/products/other" },
  { code: "N002", name: "別の新規候補", url: "https://www.mellojoyjapan.com/products/new-2" }
], candidates, utils);
assert.deepEqual(ordered.items.map(entry => entry.item.code), ["Z002", "A099", "N001", "N002"],
  "code conflicts rank first, name matches second, and original order is stable within each risk group");
assert.deepEqual(JSON.parse(JSON.stringify(ordered.counts)), {
  codeConflict: 1, possibleDuplicate: 1, noExistingMatch: 2
});
assert.equal(ordered.totalCount, 4);
assert.equal(ordered.items[0].viewModel.priorityLabel, "要確認：商品コード衝突");
assert.equal(ordered.items[1].viewModel.priorityLabel, "要確認：名称一致");

console.log("Popup discovery view model tests passed.");
