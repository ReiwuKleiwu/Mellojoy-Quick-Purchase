import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const source = fs.readFileSync("extension/content.js", "utf8");
const networkUtils = fs.readFileSync("extension/monitor-network-utils.js", "utf8");
const monitorControlUtils = fs.readFileSync("extension/monitor-control-utils.js", "utf8");
const pollingStateUtils = fs.readFileSync("extension/monitor-polling-state-utils.js", "utf8");
const start = source.indexOf("async function probeAjaxProduct(items, generation) {");
const end = source.indexOf("\n    async function pollOfficialPage()", start);
assert.ok(start >= 0 && end > start, "本番のAjax診断関数を取得できる");
const helper = source.slice(start, end).trim();

const calls = [];
const messages = [];
let clock = 0;
const sandbox = {
  URL,
  AbortController,
  TextEncoder,
  performance: { now: () => ++clock },
  setTimeout,
  clearTimeout,
  location: { href: "https://www.mellojoyjapan.com/" },
  fetch: async (url, options) => {
    calls.push({ url, options });
    return {
      ok: true,
      status: 200,
      url: "https://www.mellojoyjapan.com/products/sample.js",
      text: async () => JSON.stringify({ variants: [
        { sku: "Z071-6", available: true },
        { sku: "Z071-7", available: false }
      ] })
    };
  },
  chrome: { runtime: { sendMessage: message => { messages.push(message); return Promise.resolve(); } } }
};
const harness = vm.runInNewContext(
  networkUtils + "; (function(){ const monitorRequestGate = MellojoyMonitorNetwork.createRequestGate(); " +
    "function isMonitorRequestCurrent(request){ return request.isCurrent(); } " +
    "let ajaxProbeDone = false; " + helper +
    "; return { probeAjaxProduct, monitorRequestGate }; })()",
  sandbox
);
const probe = harness.probeAjaxProduct;
const generation = harness.monitorRequestGate.getGeneration();

await probe([], generation);
assert.equal(calls.length, 0, "商品URLがない場合は診断リクエストを送らない");
const sample = [{ url: "https://www.mellojoyjapan.com/products/sample" }];
await probe(sample, generation);
await probe(sample, generation);
assert.equal(calls.length, 1, "同じページ内でAjax診断は1回だけ");
assert.equal(calls[0].url, "/products/sample.js", "公式商品URLから同一オリジンの診断URLを作る");
assert.equal(messages.length, 1, "診断結果を1件記録する");
assert.equal(messages[0].metrics.source, "ajax-product-json");
assert.equal(messages[0].metrics.variantCount, 2);
assert.equal(messages[0].metrics.hasSku, true);
assert.equal(messages[0].metrics.hasAvailability, true);

assert.ok(source.includes("CHECK_MONITOR_OWNER") && source.includes("monitorControl.isOwner() && location.pathname === \"/\"") && source.includes("pollOfficialPage();") && source.includes("pollComparisonCollection();"), "所有者確認後にトップページの初回HTML確認を開始する");
assert.ok(source.includes("pollState.onSuccess(requestStartedAtEpoch)") && pollingStateUtils.includes("nextAt : Number(startedAt)) + interval()"), "トップページHTMLの次回取得時刻をリクエスト開始基準にする");
assert.ok(source.includes("collectionPollState.onSuccess(startedAtEpoch)") && pollingStateUtils.includes("nextAt : Number(startedAt)) + interval()"), "商品一覧HTMLの次回取得時刻をリクエスト開始基準にする");
assert.ok(source.includes("pollState.onFailure(error, Date.now(), pollingFailureDecision)"), "HTML取得失敗時に共通の再試行判定を使う");
assert.ok(networkUtils.includes("failureCount >= 3"), "連続失敗が3回に達したら監視を停止する");
assert.ok(source.includes('second: "2-digit"'), "監視時間を秒単位で判定する");
assert.ok(monitorControlUtils.includes('clock < String(state.monitorEnd || "12:10")'), "The product list comparison ends at the configured end time (default 12:10)");
assert.ok(source.includes("collectionPollState.onFailure(error, Date.now(), pollingFailureDecision)"), "商品一覧取得失敗時も共通の再試行判定を使う");
assert.ok(source.includes("void probeAjaxProduct(items, request.generation)"), "JSON診断をHTML監視から切り離して実行する");
assert.ok(!source.includes("collectionPage"), "商品一覧タブ専用の古い監視分岐を残さない");
assert.ok(!source.includes("await probeAjaxProduct(items)"), "JSON診断の完了をHTML監視が待たない");

assert.ok(source.includes("const collectMetrics = {};") && source.includes("items = collect(parsed, location.href, collectMetrics);"),
  "トップページHTML収集でカードキャッシュ計測を有効にする");
assert.ok(source.includes("source: \"poll-html\", status: response.status, fetchMs, parseMs, collectMs,\n          responseRedirected, responseUrlOrigin, responseUrlPath,\n          unchangedRepresentation, ...collectMetrics,"),
  "トップページHTML計測ログにカード解析・キャッシュ指標を含める");
assert.ok(source.includes("items = collect(parsed, collectionUrl, collectMetrics);"),
  "商品一覧HTML収集でカードキャッシュ計測を有効にする");
assert.ok(source.includes("collectMs, unchangedRepresentation, ...collectMetrics, responseBytes: decodedResponseBytes,"),
  "商品一覧の比較ログにカード解析・キャッシュ指標を含める");

assert.ok(source.includes("const fetchMs = performance.now() - requestStartedAt;") &&
  source.includes("const fetchMs = performance.now() - startedAt;"),
  "トップページと商品一覧のHTML取得・本文受信時間を計測する");
assert.ok(source.includes("parseMs = performance.now() - parseStartedAt;") &&
  source.includes("collectMs = performance.now() - collectStartedAt;"),
  "HTML parseとDOM商品収集の所要時間を別々に計測する");
assert.ok(source.includes('source: "poll-html", status: response.status, fetchMs, parseMs, collectMs,') &&
  source.includes('source: "collection-html", status: response.status, fetchMs, parseMs,'),
  "トップページと商品一覧の性能ログに取得・parse・collectの各区間を含める");

console.log("監視タイミング・Ajax診断テスト: PASS");
console.log("1秒目標の開始時刻基準 / バックオフ / JSON診断1回制限 / HTML監視の非ブロッキングを確認");
console.log("オフライン実行: fetchはモック。公式サイト・カート・チェックアウトには接続していません。");
