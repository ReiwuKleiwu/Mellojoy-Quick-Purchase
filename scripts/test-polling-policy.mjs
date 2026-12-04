import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
const source = fs.readFileSync("extension/content.js", "utf8");
function extract(startText, endText, label) {
  const start = source.indexOf(startText), end = source.indexOf(endText, start);
  assert.ok(start >= 0 && end > start, label + "を本番コードから取得できる");
  return source.slice(start, end).trim();
}
const policy = vm.runInNewContext("(" + extract("function pollingResponsePolicy(", "\n  function pollingFailureDecision(", "HTTP応答ポリシー") + ")", { URL, Number });
const decide = vm.runInNewContext("(" + extract("function pollingFailureDecision(", "\n  function stockState(", "再試行判定") + ")", { Math, Number, String });
for (const status of [400, 401, 403, 404, 429, 430]) assert.equal(policy(status, "https://www.mellojoyjapan.com/").stop, true, "HTTP " + status + " 即時停止");
assert.equal(policy(503, "https://www.mellojoyjapan.com/").stop, false, "HTTP 503 再試行");
assert.equal(policy(408, "https://www.mellojoyjapan.com/").stop, false, "HTTP 408 再試行");
assert.equal(policy(200, "https://example.com/").stop, true, "外部転送 即時停止");
assert.equal(policy(200, "bad url").stop, true, "不正URL 即時停止");
assert.equal(decide(new Error("timeout"), 1).delayMs, 1000);
assert.equal(decide(new Error("timeout"), 2).delayMs, 2000);
assert.equal(decide(new Error("timeout"), 3).stop, true, "3回連続失敗で停止");
const blocked = new Error("HTTP 429"); blocked.stopPolling = true;
assert.equal(decide(blocked, 1).stop, true, "429は即時停止");
assert.equal((source.match(/type: "MONITOR_ACCESS_BLOCKED"/g) || []).length, 2, "両監視経路で停止を通知");
console.log("通信再試行ポリシー: PASS（401/403/404/429/430・不正URL即時停止、408/5xx・通信障害は段階再試行、3回連続で停止）");
console.log("オフライン実行: 実ショップ・カート・注文・決済には接続していません。");

const homepagePoll = source.slice(source.indexOf("async function pollOfficialPage()"), source.indexOf("async function pollComparisonCollection()"));
const collectionPoll = source.slice(source.indexOf("async function pollComparisonCollection()"), source.indexOf('chrome.storage.local.get(["enabled"'));
for (const [label, block] of [["トップページ", homepagePoll], ["商品一覧", collectionPoll]]) {
  assert.ok(block.includes('failureStage = "fetch"'), label + "の通信開始段階を記録する");
  assert.ok(block.includes('failureStage = "response-body"'), label + "の応答本文取得段階を記録する");
  assert.ok(block.includes('failureStage = "parse"'), label + "のHTML解析段階を記録する");
  assert.ok(block.includes('failureStage = "collect"'), label + "の商品抽出段階を記録する");
  assert.ok(/\\bfailureCount\\s*[, :]/.test(block), label + "の連続失敗回数を記録する");
  assert.ok(block.includes("retryDelayMs:"), label + "の再試行待機時間を記録する");
  assert.ok(block.includes("responseStatus"), label + "のHTTP応答状態を記録する");
  assert.ok(block.includes("online:"), label + "のブラウザ接続状態を記録する");
  assert.ok(block.includes("visibilityState:"), label + "のページ表示状態を記録する");
  assert.ok(block.includes("errorName:"), label + "のエラー種別を記録する");
}
assert.ok(homepagePoll.indexOf("const decision = pollingFailureDecision") < homepagePoll.indexOf("failureCount,"),
  "トップページは再試行判定後の回数・待機時間を記録する");
assert.ok(collectionPoll.indexOf("const decision = pollingFailureDecision") < collectionPoll.indexOf("failureCount: collectionFailureCount"),
  "商品一覧は再試行判定後の回数・待機時間を記録する");
console.log("通信失敗診断ログ: PASS（失敗段階・HTTP状態・連続失敗回数・再試行待機・オンライン状態・表示状態）");

