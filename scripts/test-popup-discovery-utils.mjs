import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const context = { URL, Map, Set, Array, Object, String, Number, RegExp, Math, JSON, globalThis: null };
context.globalThis = context;
vm.runInNewContext(fs.readFileSync("extension/discovery-utils.js", "utf8"), context);
vm.runInNewContext(fs.readFileSync("extension/popup-discovery-utils.js", "utf8"), context);
const discovery = context.MellojoyDiscoveryUtils;
const api = context.MellojoyPopupDiscoveryUtils;
assert.ok(discovery && api, "Popup discovery pure utilities are exposed");

const candidates = [
  { code: "A001", name: "ふわふわマシュマロ", productUrl: "https://www.mellojoyjapan.com/products/a001-old" },
  { code: "A040", name: "もこもこ山の野菜＆フルーツパーティー", productUrl: "https://www.mellojoyjapan.com/products/a040" },
  { code: "Z095", name: "クリスマスイブの大変身", imageUrl: "https://cdn.shopify.com/s/files/1/z095.jpg" },
  { code: "Z095-1", name: "クリスマスイブの大変身 Z095-1", parentCode: "Z095" },
  { code: "Z095-3", name: "クリスマスイブの大変身 クリーム", parentCode: "Z095" }
];

const newItem = {
  code: "Z099", name: "新しい商品", state: "available", matchedKeywords: ["新しい"],
  url: "https://www.mellojoyjapan.com/products/z099"
};
const newView = api.buildCardViewModel(newItem, candidates, discovery);
assert.equal(newView.linkText, "Z099 · 新しい商品");
assert.equal(newView.detailText, "在庫あり表示を検知 ／ 一致キーワード：新しい ／ 登録前の照合候補");
assert.equal(newView.evidenceRisk, "new");
assert.ok(newView.evidenceText.includes("商品コード取得済み"));
assert.equal(newView.assessment.status, "new");

const conflictView = api.buildCardViewModel({
  code: "A040", name: "別URLの商品", state: "sold-out",
  url: "https://www.mellojoyjapan.com/products/a040-new"
}, candidates, discovery);
assert.equal(conflictView.evidenceRisk, "code-conflict");
assert.ok(conflictView.evidenceText.includes("同じ商品コードが別URLで登録済み"));
assert.ok(conflictView.evidenceText.includes("コードを確認するまで新規登録できません"));

const nameMatchView = api.buildCardViewModel({
  code: "A041", name: "もこもこ山の野菜＆フルーツパーティー",
  url: "https://www.mellojoyjapan.com/products/a041"
}, candidates, discovery);
assert.equal(nameMatchView.evidenceRisk, "possible-duplicate");
assert.ok(nameMatchView.evidenceText.includes("公式URLが異なるため"));

const inferredSeries = api.buildSeriesEntries(candidates, []);
assert.equal(inferredSeries.get("Z095").inferred, true);
assert.equal(inferredSeries.get("Z095").name, "クリスマスイブの大変身");
const explicitSeries = api.buildSeriesEntries(candidates, [{ code: "Z095", name: "公式シリーズ名" }]);
assert.equal(explicitSeries.get("Z095").name, "公式シリーズ名");
assert.equal(api.resolveSeriesImage("Z095", candidates), "https://cdn.shopify.com/s/files/1/z095.jpg");
assert.equal(api.resolveSeriesImage("A002", [{ code: "A002-1", parentCode: "A002", imageUrl: "https://cdn.shopify.com/s/files/1/a002-child.jpg" }]),
  "https://cdn.shopify.com/s/files/1/a002-child.jpg", "親画像がなければ子商品の画像を使う");

const branchOptions = api.buildBranchOptions("Z095", candidates, "Z095-3");
assert.equal(branchOptions.currentSuffix, 3);
assert.equal(branchOptions.selectedValue, "3");
assert.deepEqual(Array.from(branchOptions.usedNumbers), [1, 3]);
assert.ok(!branchOptions.options.includes(1), "既存枝番は候補から除外する");
assert.ok(branchOptions.options.includes(3), "編集中の枝番は再選択可能にする");

const matches = api.findCandidateMatches("A040 野菜", candidates, discovery);
assert.deepEqual(Array.from(matches, candidate => candidate.code), ["A040"]);
assert.equal(api.findCandidateMatches("", candidates, discovery).length, 0);

const created = api.buildNewCandidate({
  code: "Z099-1", name: "新しい商品 ぬいぐるみ", parentCode: "Z099", item: newItem,
  priority: 7, isOfficialImageUrl: () => true
});
assert.deepEqual(JSON.parse(JSON.stringify(created)), {
  code: "Z099-1", name: "新しい商品 ぬいぐるみ", parentCode: "Z099",
  productUrl: newItem.url, productTitle: newItem.name,
  status: "未確認", enabledForPurchase: false, priority: 7
});
const createdWithImage = api.buildNewCandidate({
  code: "Z099", name: "新しい商品", item: { ...newItem, imageUrl: "https://cdn.shopify.com/s/files/1/new.jpg" },
  priority: 8, isOfficialImageUrl: url => url.startsWith("https://cdn.shopify.com/")
});
assert.equal(createdWithImage.imageUrl, "https://cdn.shopify.com/s/files/1/new.jpg");
assert.equal(createdWithImage.thumbnailSource, "official-discovery");
const createdWithoutImage = api.buildNewCandidate({
  code: "Z100", name: "画像なし", item: { ...newItem, imageUrl: "https://evil.example/image.jpg" },
  priority: 9, isOfficialImageUrl: () => false
});
assert.equal("imageUrl" in createdWithoutImage, false);

process.stdout.write("Popup discovery view-model / candidate preparation tests passed.\n");
