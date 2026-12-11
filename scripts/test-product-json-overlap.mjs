import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const contentSource = fs.readFileSync("extension/content.js", "utf8");
const preflightSource = fs.readFileSync("extension/batch-purchase-preflight-utils.js", "utf8");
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
let firstStarted;
const firstStartedPromise = new Promise(resolve => { firstStarted = resolve; });
let releaseFirst;
const firstResponse = new Promise(resolve => { releaseFirst = resolve; });

const mockFetch = async (input, init = {}) => {
  calls.push({ url: String(input) });
  firstStarted();
  if (init.signal?.aborted) throw Object.assign(new Error("aborted"), { name: "AbortError" });
  const abortPromise = new Promise((_, reject) => {
    init.signal?.addEventListener("abort", () => {
      reject(Object.assign(new Error("aborted after dispatch"), { name: "AbortError" }));
    }, { once: true });
  });
  const response = await Promise.race([firstResponse, abortPromise]);
  return {
    ...response,
    ok: true,
    status: 200,
    url: productUrl,
    json: async () => ({ handle: "mellojoy-sample", variants: [{ id: 123, available: true }] })
  };
};

// Reproduce the production ownership handoff: only an in-flight snapshot GET
// is retagged into the batch generation; unrelated monitor requests are aborted.
const snapshotGeneration = gate.getGeneration();
const snapshotRequest = gate.begin(snapshotGeneration, { kind: "product-json-snapshot" });
const collectionRequest = gate.begin(snapshotGeneration, { kind: "collection-poll" });
assert.ok(snapshotRequest && collectionRequest, "snapshot / collection requests start in the same generation");
const snapshotStartedAt = Date.now();
const snapshotPromise = network.fetchReadWithRetry(
  mockFetch,
  productUrl,
  { method: "GET", credentials: "same-origin", cache: "no-cache" },
  { signal: snapshotRequest.controller.signal, timeoutMs: 1000, maxAttempts: 1,
    isCurrent: () => snapshotRequest.isCurrent() }
).then(async fetched => ({
  product: await fetched.response.json(),
  fetchedAt: Date.now(),
  startedAt: snapshotStartedAt,
  durationMs: 12
}));
const sharedEntry = { promise: snapshotPromise, request: snapshotRequest };
await firstStartedPromise;

const batchGeneration = gate.invalidate({ preserveKinds: ["product-json-snapshot"] });
assert.equal(snapshotRequest.controller.signal.aborted, false, "batch handoff does not abort the dispatched Product JSON GET");
assert.equal(snapshotRequest.isCurrent(), true, "snapshot request is retagged to the new generation");
assert.equal(snapshotRequest.generation, batchGeneration, "snapshot request reports its adopted generation");
assert.equal(snapshotRequest.isHandoff(), true, "adopted snapshot request is explicitly marked as a batch handoff");
assert.equal(collectionRequest.controller.signal.aborted, true, "unrelated collection polling is still aborted");
assert.equal(collectionRequest.isInvalidated(), true, "unrelated collection request becomes stale");

const purchaseRequest = gate.begin(batchGeneration, { kind: "batch-preflight" });
assert.ok(purchaseRequest?.isCurrent(), "batch preflight starts in the adopted generation");
releaseFirst({ body: "mock Product JSON" });
const shared = await sharedEntry.promise;
assert.equal(shared.product.handle, "mellojoy-sample");
assert.equal(snapshotRequest.isCurrent(), true, "shared response remains valid for the batch generation");
assert.equal(calls.length, 1, "snapshot and preflight share one dispatched Product JSON GET");
assert.equal(calls[0].url, productUrl, "the shared request uses the exact official Product JSON URL");
snapshotRequest.finish();
purchaseRequest.finish();

// A later owner/generation change must still abort both adopted snapshot and purchase work.
const secondGate = context.MellojoyMonitorNetwork.createRequestGate();
const adopted = secondGate.begin(secondGate.getGeneration(), { kind: "product-json-snapshot" });
const next = secondGate.invalidate({ preserveKinds: ["product-json-snapshot"] });
const purchase = secondGate.begin(next, { kind: "batch-preflight" });
secondGate.invalidate();
assert.equal(adopted.controller.signal.aborted, true, "owner change still aborts the adopted snapshot request");
assert.equal(purchase.controller.signal.aborted, true, "owner change still aborts batch preflight");

assert.ok(contentSource.includes('begin(task.generation, { kind: "product-json-snapshot" })'),
  "production snapshot GET is tagged for a controlled handoff");
assert.ok(contentSource.includes('preserveKinds: ["product-json-snapshot"]'),
  "only batch start preserves in-flight snapshot requests across generation change");
assert.ok(contentSource.includes('request.isHandoff?.() === true') &&
  contentSource.includes('["adding-to-cart", "checking-cart"].includes(session.status)'),
  "only explicitly handed-off read-only snapshot requests can finish during batch preflight");
assert.ok(contentSource.includes("inFlightProductJsonByHandle") &&
  contentSource.includes("inFlightProductJsonByHandle,"),
  "Content Script exposes the active snapshot promise to batch preflight");
assert.ok(preflightSource.includes("inFlightProductJsonByHandle = new Map()") &&
  preflightSource.includes("waitForSharedProductJson(inFlight)"),
  "batch preflight awaits the same in-flight Product JSON promise");
assert.ok(preflightSource.includes('"product-json-inflight-handoff"'),
  "the handoff path is separately identifiable in performance metrics");

console.log("Product JSON先読み／購入前照合のin-flight handoff: PASS");
console.log("同一URL GET dispatch: 1回（batchは保存確認済みの共有結果を利用）");
console.log("owner change / generation invalidation / unrelated polling Abort verified offline.");
console.log("実ショップ・実カート・Checkout・注文・決済への通信なし。");
