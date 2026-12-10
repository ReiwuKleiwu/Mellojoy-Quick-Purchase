import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

// Production request-gate and retry utilities are used unchanged.
// This reproduces the START_BATCH_PURCHASE ordering:
// invalidate monitor requests, then begin a fresh-generation preflight GET.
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
let firstAbortCount = 0;

const mockFetch = async (input, init = {}) => {
  const call = { url: String(input), aborted: false };
  calls.push(call);
  if (calls.length === 1) {
    firstStarted();
    await new Promise((resolve, reject) => {
      const onAbort = () => {
        call.aborted = true;
        firstAbortCount += 1;
        reject(Object.assign(new Error("mock fetch aborted after request dispatch"), { name: "AbortError" }));
      };
      if (init.signal?.aborted) return onAbort();
      init.signal?.addEventListener("abort", onAbort, { once: true });
    });
  }
  return {
    ok: true,
    status: 200,
    url: productUrl,
    json: async () => ({ handle: "mellojoy-sample", variants: [{ id: 123, available: true }] })
  };
};

const snapshotRequest = gate.begin(gate.getGeneration());
assert.ok(snapshotRequest, "先読みリクエストを現在世代で開始できる");
const snapshotPromise = network.fetchReadWithRetry(
  mockFetch,
  productUrl,
  { method: "GET", credentials: "same-origin", cache: "no-cache" },
  { signal: snapshotRequest.controller.signal, timeoutMs: 1000, maxAttempts: 2,
    isCurrent: () => snapshotRequest.isCurrent() }
);
await firstStartedPromise;

// content.js invalidates monitor requests before invoking startBatchPurchase.
// The in-flight snapshot GET has already been dispatched, so aborting it does
// not erase the request from the network history.
gate.invalidate();
await assert.rejects(snapshotPromise, error => error?.name === "AbortError");
snapshotRequest.finish();

const purchaseRequest = gate.begin(gate.getGeneration());
assert.ok(purchaseRequest, "購入前照合は新しい世代で開始できる");
const preflightResult = await network.fetchReadWithRetry(
  mockFetch,
  productUrl,
  { method: "GET", credentials: "same-origin", cache: "no-store" },
  { signal: purchaseRequest.controller.signal, timeoutMs: 1000, maxAttempts: 2,
    isCurrent: () => purchaseRequest.isCurrent() }
);
purchaseRequest.finish();

assert.equal(preflightResult.response.status, 200);
assert.equal(calls.length, 2, "先読み開始後に購入前照合が始まると、同じProduct JSON GETが2回dispatchされる");
assert.equal(calls[0].url, calls[1].url, "2回のGETは同じProduct JSON URL");
assert.equal(calls[0].aborted, true, "先読み側GETは世代無効化でAbortされる");
assert.equal(firstAbortCount, 1, "先読み側Abortは1回");
console.log("Product JSON先読み／購入前照合の重複GET再現: PASS");
console.log("同一URL GET dispatch: " + calls.length + "回（先読み1回はAbort、購入前照合1回は成功）");
console.log("実ショップ・実カート・Checkout・注文・決済への通信なし。");
