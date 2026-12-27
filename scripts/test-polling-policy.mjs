import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
const source = fs.readFileSync("extension/content.js", "utf8");
const utility = fs.readFileSync("extension/monitor-network-utils.js", "utf8");
const pollingStateUtility = fs.readFileSync("extension/monitor-polling-state-utils.js", "utf8");
const context = vm.createContext({ URL, AbortController });
vm.runInContext(utility, context, { timeout: 1000 });
vm.runInContext(pollingStateUtility, context, { timeout: 1000 });
const createPollingState = context.MellojoyPollingStateUtils.createPollingState;
const policy = context.MellojoyMonitorNetwork.pollingResponsePolicy;
const decide = context.MellojoyMonitorNetwork.pollingFailureDecision;
assert.equal(typeof policy, "function", "HTTP応答ポリシーを監視通信ユーティリティから取得できる");
assert.equal(typeof decide, "function", "再試行判定を監視通信ユーティリティから取得できる");
for (const status of [400, 401, 403, 404, 430]) assert.equal(policy(status, "https://www.mellojoyjapan.com/").stop, true, "HTTP " + status + " 即時停止");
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
const blocked = new Error("HTTP 403"); blocked.stopPolling = true;
assert.equal(decide(blocked, 1).stop, true, "a blocked answer stops at once");
// HTTP 429: back off, honour Retry-After, and stop only when the shop asks for more than a minute.
const limited = policy(429, "https://www.mellojoyjapan.com/");
assert.equal(limited.stop + "|" + limited.rateLimited, "false|true");
const rateLimit = retryAfterMs => Object.assign(new Error("HTTP 429"), { rateLimited: true, retryAfterMs });
assert.deepEqual([1, 2, 3, 4, 5, 9].map(count => decide(rateLimit(0), count).delayMs), [5000, 10000, 20000, 40000, 60000, 60000]);
assert.equal(decide(rateLimit(30000), 1).delayMs, 30000, "a longer Retry-After wins");
assert.equal(decide(rateLimit(1000), 1).delayMs, 5000, "never shorter than 5 s");
assert.equal(decide(rateLimit(120000), 1).stop, true, "a pause of more than a minute stops monitoring");
const parseRetryAfter = context.MellojoyMonitorNetwork.parseRetryAfterMs;
assert.equal(parseRetryAfter("12"), 12000);
assert.equal(parseRetryAfter("Sun, 27 Dec 2026 03:00:30 GMT", Date.UTC(2026, 11, 27, 3, 0, 0)), 30000);
assert.equal(parseRetryAfter("") + parseRetryAfter("soon") + parseRetryAfter(null), 0);

// Retry timing is verified against the real polling state machine, not only the policy helper.
const pollingState = createPollingState({ intervalMs: 1000 });
let now = 10000;
for (const [count, delay] of [[1, 1000], [2, 2000], [3, 4000], [4, 8000], [5, 15000], [6, 30000], [7, 30000]]) {
  assert.equal(pollingState.tryStart(now), true, "5xx " + count + "回目の試行開始");
  const decision = pollingState.onFailure(serverError, now, decide);
  assert.equal(decision.stop, false, "5xx " + count + "回目で監視を継続");
  assert.equal(pollingState.getFailureCount(), count, "5xx連続失敗数を保持");
  assert.equal(pollingState.getNextAt(), now + delay, "5xx " + count + "回目の次回時刻");
  pollingState.finish();
  now += delay;
}
assert.equal(pollingState.tryStart(now), true, "30秒バックオフ後に監視を再開");
pollingState.onSuccess(now);
assert.equal(pollingState.getFailureCount(), 0, "成功時に連続失敗数をリセット");
assert.equal(pollingState.getNextAt(), now + 1000, "成功後は通常1秒間隔へ復帰");
pollingState.finish();

const blockedState = createPollingState();
assert.equal(blockedState.tryStart(50000), true);
const blockedDecision = blockedState.onFailure(blocked, 50000, decide);
assert.equal(blockedDecision.stop, true, "a blocked answer stops monitoring");
assert.equal(blockedState.getNextAt(), Number.MAX_SAFE_INTEGER, "no retry after a stop");
blockedState.finish();
assert.equal((source.match(/type: "MONITOR_ACCESS_BLOCKED"/g) || []).length, 3, "all three polls report a stop");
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

