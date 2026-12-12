import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const utilitySource = fs.readFileSync("extension/purchase-session-queue-utils.js", "utf8");
const manifest = JSON.parse(fs.readFileSync("extension/manifest.json", "utf8"));
const background = fs.readFileSync("extension/background.js", "utf8");

// chrome.storage.local survives a Manifest V3 Service Worker termination.
// Each createWorker() call gets fresh globals, queue, and store, but shares
// only the mock persistent storage area.
const persistentData = new Map();
const storage = {
  async get(key) {
    if (Array.isArray(key)) return Object.fromEntries(key.map(name => [name, persistentData.get(name)]));
    return { [key]: persistentData.get(key) };
  },
  async set(values) {
    for (const [key, value] of Object.entries(values)) persistentData.set(key, structuredClone(value));
  }
};
function createWorkerRuntime() {
  const context = vm.createContext({ structuredClone, Promise, Map, Object, Number, String, TypeError });
  vm.runInContext(utilitySource, context, { timeout: 1000 });
  const utils = context.MellojoyPurchaseSessionQueueUtils;
  const queue = utils.createSerialQueue();
  const store = utils.createPurchaseSessionStore({ storage, queue });
  return { queue, store, utils };
}
const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};

assert.equal(manifest.background.service_worker, "background.js", "Manifest V3 Service Worker entrypoint");
assert.ok(manifest.permissions.includes("storage"), "Storage permission remains available");
assert.ok(background.includes('importScripts("background-monitor-ownership-utils.js", "purchase-session-queue-utils.js"'),
  "Background loads the session store before initialization");

const workerBeforeRestart = createWorkerRuntime();
const initial = {
  status: "adding-to-cart", mode: "batch", sessionId: "session-before-restart",
  startedAt: 1765000000000, tabId: 41, candidateResults: [{ code: "A035", status: "adding-to-cart" }]
};
await storage.set({ purchaseSession: initial, enabled: true, dailyConfirmedDate: "2026-12-12" });
assert.equal((await storage.get("purchaseSession")).purchaseSession.sessionId, initial.sessionId);

// Simulate worker termination: discard every worker-scoped object.
const workerAfterRestart = createWorkerRuntime();
const recovered = await storage.get("purchaseSession");
assert.deepEqual(recovered.purchaseSession, initial, "restart recovers the persisted purchase session unchanged");
assert.equal((await storage.get("enabled")).enabled, true, "restart recovers the persisted enabled flag");
assert.equal((await storage.get("dailyConfirmedDate")).dailyConfirmedDate, "2026-12-12",
  "restart recovers the persisted daily confirmation");

const oldKey = workerAfterRestart.store.getSessionKey(initial);
const nextSession = {
  status: "preflight", mode: "single", sessionId: "session-after-restart",
  startedAt: 1765000001000, tabId: 42
};
const replaced = await workerAfterRestart.store.update(() => nextSession, {
  expectedSessionKey: oldKey, expectedTabId: 41, expectedStatuses: ["adding-to-cart"]
});
assert.equal(replaced.ok, true, "recovered state can be updated through the new worker queue");

const staleResponse = await workerBeforeRestart.store.update(current => ({
  ...current, status: "checkout-ready", staleResponseApplied: true
}), {
  expectedSessionKey: oldKey, expectedTabId: 41,
  expectedStatuses: ["adding-to-cart"]
});
assert.equal(staleResponse.ok, false, "response from an older worker/session cannot overwrite the new session");
assert.equal(staleResponse.reason, "stale-session");
assert.equal((await storage.get("purchaseSession")).purchaseSession.sessionId, nextSession.sessionId,
  "stale response leaves the newer persisted session untouched");

// Two concurrent actions share one queue and status guard; only one can claim
// the transition from preflight to adding-to-cart.
let cartAddClaims = 0;
const claimCartAdd = () => workerAfterRestart.store.update(async current => {
  cartAddClaims += 1;
  await Promise.resolve();
  return { ...current, status: "adding-to-cart" };
}, {
  expectedSessionKey: workerAfterRestart.store.getSessionKey(nextSession),
  expectedTabId: 42, expectedStatuses: ["preflight"]
});
const [firstClaim, secondClaim] = await Promise.all([claimCartAdd(), claimCartAdd()]);
assert.equal([firstClaim, secondClaim].filter(result => result.ok).length, 1,
  "only one concurrent action claims the preflight transition");
assert.equal(cartAddClaims, 1, "duplicate cart-add transition callback is not executed");
assert.equal((await storage.get("purchaseSession")).purchaseSession.status, "adding-to-cart");

console.log("P1-2 Service Worker recovery fixtures: PASS");
console.log("検証: worker再生成後のStorage復旧、旧session応答破棄、購入状態遷移の二重claim防止。");
console.log("オフラインmockのみ。実ショップ・カート・Checkout・注文・決済・Discord通信なし。");
