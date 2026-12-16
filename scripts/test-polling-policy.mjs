import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
const source = fs.readFileSync("extension/content.js", "utf8");
const utility = fs.readFileSync("extension/monitor-network-utils.js", "utf8");
const context = vm.createContext({ URL, AbortController });
vm.runInContext(utility, context, { timeout: 1000 });
const policy = context.MellojoyMonitorNetwork.pollingResponsePolicy;
const decide = context.MellojoyMonitorNetwork.pollingFailureDecision;
assert.equal(typeof policy, "function", "HTTP応答ポリシーを監視通信ユーティリティから取得できる");
assert.equal(typeof decide, "function", "再試行判定を監視通信ユーティリティから取得できる");
for (const status of [400, 401, 403, 404, 429, 430]) assert.equal(policy(status, "https://www.mellojoyjapan.com/").stop, true, "HTTP " + status + " 即時停止");
for (const status of [500, 502, 503, 504, 599]) assert.equal(policy(status, "https://www.mellojoyjapan.com/").stop, false, "HTTP " + status + " 再試行");
assert.equal(policy(408, "https://www.mellojoyjapan.com/").stop, false, "HTTP 408 再試行");
assert.equal(policy(200, "https://example.com/").stop, true, "外部転送 即時停止");
assert.equal(policy(200, "bad url").stop, true, "不正URL 即時停止");
assert.equal(decide(new Error("timeout"), 1).delayMs, 1000);
assert.equal(decide(new Error("timeout"), 2).delayMs, 2000);
assert.equal(decide(new Error("timeout"), 3).stop, true, "一般的な通信障害は3回連続で停止");
const serverError = new Error("HTTP 500"); serverError.retryableServerError = true;
for (const [count, delay] of [[1, 1000], [2, 2000], [3, 4000], [4, 8000], [5, 15000], [6, 30000], [7, 30000]]) {
  const retry = decide(serverError, count);
  assert.equal(retry.stop, false, "HTTP 5xxは" + count + "回目も停止せず再試行");
  assert.equal(retry.delayMs, delay, "HTTP 5xxの段階的バックオフ " + count);
}
const blocked = new Error("HTTP 429"); blocked.stopPolling = true;
assert.equal(decide(blocked, 1).stop, true, "429は即時停止");
assert.equal((source.match(/type: "MONITOR_ACCESS_BLOCKED"/g) || []).length, 2, "両監視経路で停止を通知");
console.log("通信再試行ポリシー: PASS（4xx/不正URL即時停止、HTTP 5xxは最大30秒間隔で継続再試行、一般通信障害は3回連続で停止）");
console.log("オフライン実行: 実ショップ・カート・注文・決済には接続していません。");

const homepagePoll = source.slice(source.indexOf("async function pollOfficialPage()"), source.indexOf("async function pollComparisonCollection()"));
const collectionPoll = source.slice(source.indexOf("async function pollComparisonCollection()"), source.indexOf('chrome.storage.local.get(["enabled"'));
for (const [label, block] of [["トップページ", homepagePoll], ["商品一覧", collectionPoll]]) {
  assert.ok(block.includes('failureStage = "fetch"'), label + "の通信開始段階を記録する");
  assert.ok(block.includes('failureStage = "response-body"'), label + "の応答本文取得段階を記録する");
  assert.ok(block.includes('failureStage = "parse"'), label + "のHTML解析段階を記録する");
  assert.ok(block.includes('failureStage = "collect"'), label + "の商品抽出段階を記録する");
  assert.ok(block.includes("failureCount"), label + "の連続失敗回数を記録する");
  assert.ok(block.includes("retryDelayMs:"), label + "の再試行待機時間を記録する");
  assert.ok(block.includes("responseStatus"), label + "のHTTP応答状態を記録する");
  assert.ok(block.includes("responseRedirected") && block.includes("responseUrlOrigin") && block.includes("responseUrlPath"),
    label + "のリダイレクト有無と最終応答URLを記録する");
  assert.ok(block.includes("online:"), label + "のブラウザ接続状態を記録する");
  assert.ok(block.includes("visibilityState:"), label + "のページ表示状態を記録する");
  assert.ok(block.includes("errorName:"), label + "のエラー種別を記録する");
}
assert.ok(homepagePoll.indexOf("const decision = pollState.onFailure") < homepagePoll.indexOf("failureCount: pollState.getFailureCount()"),
  "トップページはpoll state経由で再試行判定後の回数・待機時間を記録する");
assert.ok(collectionPoll.indexOf("const decision = collectionPollState.onFailure") < collectionPoll.indexOf("failureCount: collectionPollState.getFailureCount()"),
  "商品一覧はpoll state経由で再試行判定後の回数・待機時間を記録する");
console.log("通信失敗診断ログ: PASS（失敗段階・HTTP状態・連続失敗回数・再試行待機・オンライン状態・表示状態）");

