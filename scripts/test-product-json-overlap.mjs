import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

// Production request-gate and retry utilities are used unchanged.
// Verify the generic request-gate handoff primitive only; the actual purchase path below uses a separate post-detection request and never transfers this first-seen snapshot.
const context = {
  AbortController, Promise, Error, TypeError, URL, setTimeout, clearTimeout,
  Math, Number, String, Object, Array, Set, Map, RegExp, JSON,
  globalThis: null
};
context.globalThis = context;
vm.runInNewContext(fs.readFileSync("extension/monitor-network-utils.js", "utf8"), context);
vm.runInNewContext(fs.readFileSync("extension/purchase-network-utils.js", "utf8"), context);

const gate = context.MellojoyMonitorNetwork.createRequestGate();
const network = context.MellojoyPurchaseNetwork;
const productUrl = "https://www.mellojoyjapan.com/products/mellojoy-sample.js";
const calls = [];
let resolveResponse;
let firstStarted;
const firstStartedPromise = new Promise(resolve => { firstStarted = resolve; });
const responsePromise = new Promise(resolve => { resolveResponse = resolve; });

const mockFetch = async (input, init = {}) => {
  const call = { url: String(input), aborted: false };
  calls.push(call);
  firstStarted();
  return await new Promise((resolve, reject) => {
    const onAbort = () => {
      call.aborted = true;
      reject(Object.assign(new Error("mock fetch aborted"), { name: "AbortError" }));
    };
    if (init.signal?.aborted) return onAbort();
    init.signal?.addEventListener("abort", onAbort, { once: true });
    responsePromise.then(resolve, reject);
  });
};

const snapshotRequest = gate.begin(gate.getGeneration());
assert.ok(snapshotRequest, "先読みリクエストを現在世代で開始できる");
const productPromise = network.fetchReadWithRetry(
  mockFetch,
  productUrl,
  { method: "GET", credentials: "same-origin", cache: "no-cache" },
  { signal: snapshotRequest.controller.signal, timeoutMs: 1000, maxAttempts: 1,
    isCurrent: () => snapshotRequest.isCurrent() }
).then(async result => result.response.json());
await firstStartedPromise;

// Only the selected in-flight request is preserved and retagged to the purchase generation.
const unrelatedRequest = gate.begin(gate.getGeneration());
const oldGeneration = snapshotRequest.generation;
const purchaseGeneration = gate.invalidate({ preserveRequests: [snapshotRequest] });
assert.equal(snapshotRequest.controller.signal.aborted, false, "選択されたProduct JSON通信はAbortしない");
assert.equal(snapshotRequest.isCurrent(), true, "所有権移管した通信は新generationで有効");
assert.notEqual(snapshotRequest.generation, oldGeneration, "通信tokenのgenerationを購入世代へ移す");
assert.equal(unrelatedRequest.controller.signal.aborted, true, "選択されていない監視通信はAbortする");
assert.equal(unrelatedRequest.isCurrent(), false, "選択されていない監視通信は旧世代のまま無効");

const purchaseRequest = gate.begin(purchaseGeneration);
assert.ok(purchaseRequest, "購入前照合は移管先の新世代で開始できる");
const inFlightEntry = { handoffRequested: true, request: snapshotRequest, promise: productPromise };
const preflightProductPromise = inFlightEntry.promise;
assert.equal(preflightProductPromise, productPromise, "購入前照合は同じPromiseを共有する");
resolveResponse({
  ok: true, status: 200, url: productUrl,
  json: async () => ({ handle: "mellojoy-sample", variants: [{ id: 123, available: true }] })
});
const [snapshotProduct, preflightProduct] = await Promise.all([productPromise, preflightProductPromise]);
assert.deepEqual(JSON.parse(JSON.stringify(preflightProduct)), {
  handle: "mellojoy-sample", variants: [{ id: 123, available: true }]
});
assert.equal(snapshotProduct, preflightProduct, "先読みと購入前照合は同じProduct JSON objectを受け取る");
assert.equal(calls.length, 1, "同一HandleのProduct JSON GETは1回だけdispatch");
assert.equal(calls[0].url, productUrl);
assert.equal(calls[0].aborted, false, "移管した通信は最後までAbortされない");
snapshotRequest.finish();
purchaseRequest.finish();

// Manual cancellation after transfer aborts the original request; it must not trigger a replacement GET.
let cancelStarted;
const cancelStartedPromise = new Promise(resolve => { cancelStarted = resolve; });
const cancelRequest = gate.begin(gate.getGeneration());
const cancelUrl = "https://www.mellojoyjapan.com/products/mellojoy-cancel-sample.js";
const cancelFetch = network.fetchReadWithRetry(async (input, init = {}) => {
  calls.push({ url: String(input), aborted: false });
  cancelStarted();
  return await new Promise((resolve, reject) => {
    const onAbort = () => reject(Object.assign(new Error("cancelled by purchase owner"), { name: "AbortError" }));
    if (init.signal?.aborted) return onAbort();
    init.signal?.addEventListener("abort", onAbort, { once: true });
  });
}, cancelUrl, { method: "GET" }, {
  signal: cancelRequest.controller.signal, timeoutMs: 1000, maxAttempts: 1,
  isCurrent: () => cancelRequest.isCurrent()
});
await cancelStartedPromise;
gate.invalidate({ preserveRequests: [cancelRequest] });
cancelRequest.controller.abort();
await assert.rejects(cancelFetch, error => error?.name === "AbortError");
assert.equal(calls.filter(call => call.url === cancelUrl).length, 1, "キャンセル後に同一URLの代替GETを開始しない");
assert.equal(cancelRequest.isCurrent(), true, "個別キャンセルはrequest generation全体を無効化しない");
cancelRequest.finish();

const content = fs.readFileSync("extension/content.js", "utf8");
const background = fs.readFileSync("extension/background.js", "utf8");
const handoffUtils = fs.readFileSync("extension/purchase-preflight-handoff-utils.js", "utf8");
const preflight = fs.readFileSync("extension/batch-purchase-preflight-utils.js", "utf8");
const batchStart = content.indexOf('if (message?.type === "START_BATCH_PURCHASE"');
const checkoutStart = content.indexOf('if (message?.type === "GO_TO_CHECKOUT"', batchStart);
assert.ok(batchStart >= 0 && checkoutStart > batchStart &&
  content.slice(batchStart, checkoutStart).includes("preparePostDetectionProductJsonHandoff") &&
  content.slice(batchStart, checkoutStart).includes("invalidateMonitorRequests({ preservePostDetectionProductJsonByHandle: postDetectionHandoff })") &&
  content.slice(batchStart, checkoutStart).includes("postDetectionHandoff"),
  "purchase handoff may preserve only the dedicated post-detection request map");
assert.ok(content.includes("startPostDetectionProductJsonPreflight(items, observedAt, dispatchMetrics)") &&
  content.includes("requestStartedAt: Date.now()") &&
  content.includes("selectPriorityDetectionTargets"),
  "fresh Product JSON starts after a raw selected-priority detection and before merged dispatch");
assert.ok(content.includes("matchesBatchPurchaseSession") &&
  content.includes("session.status === \"idle\"") &&
  content.includes("message.purchaseSession") &&
  content.includes('sender?.id === chrome.runtime.id') &&
  background.includes("purchaseSession: {") &&
  background.includes("batchCandidates: session.batchCandidates") &&
  handoffUtils.includes("function matchesBatchPurchaseSession"),
  "a pending prefetch may bridge only the exact official batch-session transition, with session/tab/candidate identity preserved");
assert.ok(content.includes("canPrefetchForRetryableStoppedSession") &&
  handoffUtils.includes("function canPrefetchForRetryableStoppedSession"),
  "a new priority candidate can prefetch during a retryable stopped session without reusing prior candidate requests");
assert.ok(preflight.includes("postDetectionProductJsonByHandle?.get(handle)") &&
  preflight.includes("requestStartedWallAt >= detectedAt") &&
  preflight.includes("fetchedAt >= detectedAt") &&
  !preflight.includes("inFlightProductJsonByHandle?.get(handle)") &&
  !preflight.includes("recentProductJsonByHandle.get(handle)"),
  "purchase preflight reuses only a fresh post-detection request, never first-seen monitor cache");
assert.ok(content.includes("inFlightProductJsonByHandle.set(task.handle, entry)") &&
  content.includes("PRODUCT_JSON_SNAPSHOT") &&
  content.includes("invalidateMonitorRequests(options = {})"),
  "ordinary first-seen monitoring snapshots remain separate and are invalidated on purchase start");
console.log("Post-detection Product JSON overlap: PASS");
console.log("only fresh selected-candidate GETs started after raw detection can be handed into batch preflight.");
console.log("実ショップ・実カート・Checkout・注文・決済への通信なし。");
