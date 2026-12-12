import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const utilitySource = fs.readFileSync("extension/purchase-network-utils.js", "utf8");
const contentSource = fs.readFileSync("extension/content.js", "utf8");
const context = vm.createContext({ AbortController, setTimeout, clearTimeout });
vm.runInContext(utilitySource + "\nglobalThis.__network = MellojoyPurchaseNetwork;", context, { timeout: 1000 });
const network = context.__network;
assert.equal(typeof network.fetchReadWithRetry, "function", "読み取り専用GETの再試行関数を公開する");
assert.equal(network.isRetryableStatus(404), false, "404は再試行対象外");
assert.equal(network.isRetryableStatus(429), false, "レート制限429は再試行対象外");
assert.equal(network.isRetryableStatus(503), true, "503は一時的障害として再試行対象");
assert.equal(network.isRetryableStatus(408), true, "408は一時的障害として再試行対象");

const response = (status, url = "https://www.mellojoyjapan.com/products/test.js") => ({
  ok: status >= 200 && status < 300, status, url, body: { async cancel() {} }
});

let calls = 0;
const notFound = await network.fetchReadWithRetry(async () => {
  calls += 1;
  return response(404);
}, "/products/test.js", {}, { retryDelayMs: 1 });
assert.equal(calls, 1, "404は一度だけ取得し、再試行しない");
assert.equal(notFound.response.status, 404);
assert.equal(notFound.retryCount, 0);
calls = 0;
const recovered404 = await network.fetchReadWithRetry(async () => {
  calls += 1;
  return response(calls === 1 ? 404 : 200);
}, "/products/test.js", {}, {
  retryDelayMs: 1, retryableStatuses: [404]
});
assert.equal(calls, 2, "Product JSON専用の明示opt-in時だけ404を1回再試行する");
assert.equal(recovered404.response.status, 200);
assert.equal(recovered404.retryCount, 1);

calls = 0;
const persistent404 = await network.fetchReadWithRetry(async () => {
  calls += 1;
  return response(404);
}, "/products/test.js", {}, {
  retryDelayMs: 1, retryableStatuses: [404]
});
assert.equal(calls, 2, "404は最大2回で打ち切り、無制限再試行しない");
assert.equal(persistent404.response.status, 404);
assert.equal(persistent404.retryCount, 1);

calls = 0;
const optIn429 = await network.fetchReadWithRetry(async () => {
  calls += 1;
  return response(429);
}, "/products/test.js", {}, {
  retryDelayMs: 1, retryableStatuses: [404]
});
assert.equal(calls, 1, "404 opt-inでも429は再試行対象にしない");


calls = 0;
const recovered5xx = await network.fetchReadWithRetry(async () => {
  calls += 1;
  return response(calls === 1 ? 503 : 200);
}, "/products/test.js", {}, { retryDelayMs: 1 });
assert.equal(calls, 2, "503の後に1回だけ再試行する");
assert.equal(recovered5xx.response.status, 200);
assert.equal(recovered5xx.retryCount, 1);

calls = 0;
const rateLimited = await network.fetchReadWithRetry(async () => {
  calls += 1;
  return response(429);
}, "/products/test.js", {}, { retryDelayMs: 1 });
assert.equal(calls, 1, "429は連続アクセスを避けるため再試行しない");
assert.equal(rateLimited.response.status, 429);

calls = 0;
const recoveredNetwork = await network.fetchReadWithRetry(async () => {
  calls += 1;
  if (calls === 1) throw new TypeError("Failed to fetch");
  return response(200);
}, "/products/test.js", {}, { retryDelayMs: 1 });
assert.equal(calls, 2, "一時的なネットワーク例外は1回だけ再試行する");
assert.equal(recoveredNetwork.response.status, 200);
assert.equal(recoveredNetwork.retryCount, 1);

calls = 0;
const recoveredTimeout = await network.fetchReadWithRetry(async (_url, init) => {
  calls += 1;
  if (calls === 1) return new Promise((_resolve, reject) => {
    init.signal.addEventListener("abort", () => {
      const error = new Error("aborted");
      error.name = "AbortError";
      reject(error);
    }, { once: true });
  });
  return response(200);
}, "/products/test.js", {}, { timeoutMs: 10, retryDelayMs: 1 });
assert.equal(calls, 2, "個別タイムアウトは一度だけ再試行する");
assert.equal(recoveredTimeout.response.status, 200);
assert.equal(recoveredTimeout.retryCount, 1);

let current = true;
calls = 0;
const staleGeneration = network.fetchReadWithRetry(async () => {
  calls += 1;
  return response(503);
}, "/products/test.js", {}, {
  retryDelayMs: 40,
  isCurrent: () => current
});
setTimeout(() => { current = false; }, 5);
await assert.rejects(staleGeneration, error =>
  error.name === "AbortError" && error.code === "monitor-generation-changed",
  "再試行待機中に監視世代が変わったら中止する");
assert.equal(calls, 1, "監視世代変更後に2回目のGETを送らない");

const preflightSource = fs.readFileSync("extension/batch-purchase-preflight-utils.js", "utf8");
const snapshotStart = contentSource.indexOf("const fetched = await MellojoyPurchaseNetwork.fetchReadWithRetry");
const jsonStart = preflightSource.indexOf("const jsonFetch = await MellojoyPurchaseNetwork.fetchReadWithRetry");
const htmlStart = preflightSource.indexOf("const htmlFetch = await MellojoyPurchaseNetwork.fetchReadWithRetry");
assert.ok(snapshotStart >= 0, "first-seen Product JSON snapshot取得にも同じ再試行制御を使う");
assert.ok(contentSource.slice(snapshotStart).includes("retryableStatuses: [404]"), "first-seen Product JSON snapshotだけ404を最大1回再試行する");
assert.ok(contentSource.slice(snapshotStart).includes("isProductJsonSnapshotRequestCurrent(entry)"),
  "first-seenの再試行は監視世代または購入引継ぎ所有権が失われたら中止する");
const cartPostStart = contentSource.indexOf('fetch(shopifyAjaxPath("cart/add.js")');
assert.ok(jsonStart >= 0 && htmlStart > jsonStart, "Product JSONとHTML代替GETに再試行関数を使う");
assert.ok(preflightSource.slice(jsonStart, htmlStart).includes("retryableStatuses: [404]"), "購入前Product JSONも404を最大1回だけ再試行する");
assert.ok(preflightSource.indexOf("response.status === 404", jsonStart) > jsonStart,
  "HTTP 404をHTTP状態として保持し、再試行対象から分ける");
assert.ok(preflightSource.includes("error?.permanentHttpFailure && error.httpStatus !== 404"),
  "429・401/403などの恒久HTTP失敗ではHTML代替GETも行わず停止する");
assert.ok(preflightSource.includes("error.httpStatus !== 404"),
  "404だけは再試行せず、別経路のHTML代替確認を許可する");
assert.ok(contentSource.includes("assertPurchaseGeneration();") &&
  contentSource.indexOf("assertPurchaseGeneration();", htmlStart) < cartPostStart,
  "監視世代をHTML代替取得後・カートPOST前に再確認する");
assert.ok(contentSource.includes("productJsonRetryCount"), "再試行回数を購入診断メトリクスに記録する");
assert.ok(!preflightSource.slice(jsonStart, htmlStart).includes("const timeout = setTimeout"),
  "Product JSONの各試行タイムアウトは共通ヘルパーで管理し、1回目のタイムアウトで再試行全体を中断しない");
assert.ok(preflightSource.slice(jsonStart, htmlStart).includes("error?.timedOut"),
  "最終タイムアウトを通信失敗診断に残す");
assert.ok(contentSource.includes("(purchaseSessionChanged && !purchaseBusy)"),
  "購入中のセッション進行更新を監視世代変更として扱わない");
assert.ok(cartPostStart > 0 && contentSource.slice(cartPostStart, cartPostStart + 500).includes("method: \"POST\"") &&
  !contentSource.slice(cartPostStart - 500, cartPostStart + 500).includes("fetchReadWithRetry"),
  "カート追加POSTには読み取り再試行を適用しない");

console.log("Product JSON通信リトライ: PASS（404は明示opt-in時だけ最大1回、429は即時停止、一時障害/タイムアウトも最大1回）");
console.log("監視世代変更中断: PASS（再試行待機中に次のGETを送らない）");
console.log("購入安全性: PASS（在庫鮮度・カートPOST非再送・世代確認を維持）");
console.log("実ショップ・カート・注文・決済: 未実行（すべてモック）");
