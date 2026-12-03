import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const source = fs.readFileSync("extension/content.js", "utf8");
function extract(startText, endText, label) {
  const start = source.indexOf(startText);
  const end = source.indexOf(endText, start);
  assert.ok(start >= 0 && end > start, label + "を本番コードから抽出できる");
  return source.slice(start, end).trim();
}
const hasPair = vm.runInNewContext(
  "(" + extract("function hasFreshDetectionSourcePair(", "\n\n  function mergeDetectionSnapshots(", "ページペア判定") + ")",
  { Set, Number }
);
const merge = vm.runInNewContext(
  "(" + extract("function mergeDetectionSnapshots(", "\n\n  function sendDetectionItems(", "ページ横断マージ") + ")",
  { Map, Set, Number, Array, String, URL, DETECTION_SNAPSHOT_TTL_MS: 2600 }
);
const homepage = [
  { code: "A018", name: "クラウドフロストドーナツ", url: "https://www.mellojoyjapan.com/products/a", state: "available" },
  { code: "A021", name: "癒しの猫爪", url: "https://www.mellojoyjapan.com/products/b", state: "unknown" }
];
const collection = [
  { code: "A029", name: "カップケーキか？", url: "https://www.mellojoyjapan.com/products/c", state: "available" },
  { code: "A021", name: "癒しの猫爪（一覧表記）", url: "https://www.mellojoyjapan.com/products/b", state: "available" }
];
const snapshots = [
  { source: "homepage", observedAt: 10000, items: homepage },
  { source: "collection", observedAt: 10100, items: collection }
];
assert.equal(hasPair(snapshots, 10200), true, "両ページのスナップショットが新鮮なら初回マージを開始する");
assert.equal(hasPair([snapshots[0]], 10200), false, "片方のページしか届いていない場合は初回待機を継続する");
assert.equal(hasPair(snapshots, 13000), false, "TTLを超えたページ結果を新鮮とみなさない");

const merged = merge(snapshots, 10200);
assert.deepEqual(merged.map(item => item.code), ["A018", "A021", "A029"], "トップと一覧の別商品を1セットへ統合し、同一SKUを重複排除する");
assert.equal(merged.find(item => item.code === "A021").state, "available", "より新しいページ観測を採用する");
assert.equal(merged.find(item => item.code === "A021").name, "癒しの猫爪（一覧表記）", "重複SKUは最新スナップショットの情報を採用する");

const conflicting = merge([
  { source: "homepage", observedAt: 11000, items: [{ ...homepage[0], state: "available" }] },
  { source: "collection", observedAt: 11000, items: [{ ...homepage[0], state: "sold-out" }] }
], 11000);
assert.equal(conflicting[0].state, "unknown", "同時刻の在庫表示不一致はunknownへ倒す");

const expiredMerge = merge([
  { source: "homepage", observedAt: 10000, items: homepage },
  { source: "collection", observedAt: 6000, items: collection }
], 13000);
assert.deepEqual(expiredMerge.map(item => item.code), ["A018", "A021"], "古いページ結果を購入候補セットから除外する");

const urlOnly = merge([
  { source: "homepage", observedAt: 20000, items: [{ code: "", name: "コードなし商品", url: "https://www.mellojoyjapan.com/products/no-code", state: "unknown" }] },
  { source: "collection", observedAt: 20100, items: [{ code: "", name: "コードなし商品（一覧）", url: "https://www.mellojoyjapan.com/products/no-code", state: "unknown" }] }
], 20100);
assert.equal(urlOnly.length, 1, "SKUがない商品は商品URLで重複排除する");

assert.ok(source.includes("INITIAL_DETECTION_MERGE_WAIT_MS = 1500"), "初回は最大1.5秒の限定待機で片ページ遅延を吸収する");
assert.ok(source.includes("DETECTION_SNAPSHOT_TTL_MS = 2600"), "古いページスナップショットをTTLで除外する");
assert.ok(source.includes('source: "merged-detection"'), "統合結果を専用sourceとしてログに記録する");
assert.ok(source.includes("initialMergeFallback: initialTimeout"), "片ページ遅延時のフォールバックをログに記録する");

console.log("複数ページ検知統合テスト: PASS");
console.log("検証: 初回両ページ待機・片ページ遅延・TTL・SKU重複・URL重複・最新情報優先・在庫表示競合");
console.log("オフライン実行: 実ショップ、カート、注文、決済には接続していません。");
