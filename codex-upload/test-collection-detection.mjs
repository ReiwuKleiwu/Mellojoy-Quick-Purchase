import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const source = fs.readFileSync("extension/content.js", "utf8");
const start = source.indexOf("function dispatchCollectionDetections(");
const end = source.indexOf("\n  function japanClock(", start);
assert.ok(start >= 0 && end > start, "本番のコレクション検知連携関数を取得できる");

const calls = { comparisons: [], detections: [] };
const context = vm.createContext({
  Date,
  recordPageComparison: (...args) => calls.comparisons.push(args),
  dispatchDetections: (...args) => calls.detections.push(args)
});
vm.runInContext(source.slice(start, end), context);

const items = [
  { code: "A041", name: "Donut Series", url: "https://www.mellojoyjapan.com/products/donut-b", state: "available" },
  { code: "Z071-6", name: "Sakura Series", url: "https://www.mellojoyjapan.com/products/sakura-a", state: "available" }
];
const metrics = { status: 200, fetchMs: 12, parseMs: 2, collectMs: 1, totalCount: 2 };
context.dispatchCollectionDetections(items, metrics, 123456);

assert.equal(calls.comparisons.length, 1, "商品一覧の比較記録を維持する");
assert.equal(calls.comparisons[0][0], "collection", "比較種別をcollectionとして記録する");
assert.deepEqual(calls.comparisons[0][1], items, "比較対象の商品一覧を保持する");
assert.equal(calls.comparisons[0][2], 123456, "観測時刻を保持する");
assert.equal(calls.detections.length, 1, "商品一覧の商品を購入候補検知へ渡す");
assert.deepEqual(calls.detections[0][0], items, "検知対象の商品データを欠落させない");
assert.equal(calls.detections[0][1].source, "collection-html", "検知元をログで識別できる");
assert.equal(calls.detections[0][1].status, 200, "HTTP状態を計測情報に保持する");
assert.equal(calls.detections[0][1].totalCount, 2, "商品件数を計測情報に保持する");

console.log("商品一覧検知連携テスト: PASS");
console.log("商品一覧HTMLの検知結果をバックグラウンド候補判定へ渡し、既存の比較計測も維持します。");
console.log("オフライン実行: 実ショップ・カート・注文・決済には接続していません。");
