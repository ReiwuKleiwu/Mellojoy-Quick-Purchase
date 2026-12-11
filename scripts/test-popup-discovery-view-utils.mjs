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


function buildBaselineList(discoveryItems, catalogItems) {
  const rank = { "code-conflict": 0, "possible-duplicate": 1, new: 2 };
  const items = discoveryItems.map((item, originalIndex) => ({
    item, originalIndex, viewModel: view.buildDiscoveryCardViewModel(item, catalogItems, utils)
  }));
  items.sort((a, b) =>
    (rank[a.viewModel.evidenceRisk] ?? 2) - (rank[b.viewModel.evidenceRisk] ?? 2) ||
    a.originalIndex - b.originalIndex
  );
  const counts = { codeConflict: 0, possibleDuplicate: 0, noExistingMatch: 0 };
  for (const entry of items) {
    if (entry.viewModel.evidenceRisk === "code-conflict") counts.codeConflict += 1;
    else if (entry.viewModel.evidenceRisk === "possible-duplicate") counts.possibleDuplicate += 1;
    else counts.noExistingMatch += 1;
  }
  return { items, counts, totalCount: items.length };
}
const benchmarkCandidates = Array.from({ length: 200 }, (_, i) => ({
  code: "A" + String(i).padStart(3, "0"),
  name: "商品 " + i,
  productUrl: "https://www.mellojoyjapan.com/products/catalog-" + i
}));
const benchmarkDiscoveries = Array.from({ length: 200 }, (_, i) => ({
  code: i % 3 === 0 ? benchmarkCandidates[i].code : "N" + String(i).padStart(3, "0"),
  name: i % 3 === 1 ? benchmarkCandidates[i].name : "新規候補 " + i,
  url: "https://www.mellojoyjapan.com/products/discovery-" + i
}));
for (const count of [0, 1, 40, 41, 200]) {
  const subset = benchmarkDiscoveries.slice(0, count);
  const indexed = view.buildDiscoveryListViewModel(subset, benchmarkCandidates, utils);
  const baseline = buildBaselineList(subset, benchmarkCandidates);
  assert.deepEqual(Array.from(indexed.items, entry => [entry.item.code, entry.viewModel.evidenceRisk]),
    baseline.items.map(entry => [entry.item.code, entry.viewModel.evidenceRisk]),
    count + " candidates: indexed ranking must match the original full-scan ranking");
  assert.deepEqual(JSON.parse(JSON.stringify(indexed.counts)), JSON.parse(JSON.stringify(baseline.counts)),
    count + " candidates: summary counts must match the original full-scan counts");
  assert.equal(indexed.totalCount, count, count + " candidates: total count must be exact");
}
const rounds = 12;
for (let i = 0; i < 2; i++) {
  view.buildDiscoveryListViewModel(benchmarkDiscoveries, benchmarkCandidates, utils);
  buildBaselineList(benchmarkDiscoveries, benchmarkCandidates);
}
const indexedStart = performance.now();
for (let i = 0; i < rounds; i++) view.buildDiscoveryListViewModel(benchmarkDiscoveries, benchmarkCandidates, utils);
const indexedMs = performance.now() - indexedStart;
const baselineStart = performance.now();
for (let i = 0; i < rounds; i++) buildBaselineList(benchmarkDiscoveries, benchmarkCandidates);
const baselineMs = performance.now() - baselineStart;
console.log("200候補×200カタログ照合 benchmark: indexed=" + indexedMs.toFixed(2) +
  "ms / full-scan=" + baselineMs.toFixed(2) + "ms / rounds=" + rounds +
  " / speedup=" + (indexedMs > 0 ? (baselineMs / indexedMs).toFixed(2) + "x" : "n/a"));

console.log("Popup discovery view model and indexed-boundary tests passed.");
