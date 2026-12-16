import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const background = fs.readFileSync("extension/background.js", "utf8");
const queueUtils = fs.readFileSync("extension/purchase-session-queue-utils.js", "utf8");
const checkoutTimingUtilsSource = fs.readFileSync("extension/checkout-timing-utils.js", "utf8");
const purchaseFlowTimingUtilsSource = fs.readFileSync("extension/purchase-flow-timing-utils.js", "utf8");

function between(startMarker, endMarker) {
  const start = background.indexOf(startMarker);
  const end = background.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0 && end > start, `source section exists: ${startMarker}`);
  return background.slice(start, end).trim();
}

const helperSource = [
  between("function mergePurchaseCandidateResults(", "\nfunction updatePurchaseCandidateResults("),
  between("function updatePurchaseCandidateResults(", "\nfunction buildManualBatchCancellationSession("),
  between("function isPurchaseResultApplicable(", "\nfunction handleManualBatchPurchaseCancellation(")
].join("\n");

const branchStart = background.indexOf('  if (message?.type === "PURCHASE_RESULT") {');
const branchEnd = background.indexOf('\n  if (message?.type === "GET_STATE")', branchStart);
assert.ok(branchStart >= 0 && branchEnd > branchStart, "PURCHASE_RESULT Background branch exists");
const purchaseResultBranch = background.slice(branchStart, branchEnd).trim();

const state = {
  purchaseSession: {
    sessionId: "active-generation-2",
    startedAt: 1765500002000,
    tabId: 41,
    status: "adding-to-cart",
    mode: "single",
    candidateResults: [{ code: "A035", status: "verifying" }]
  }
};
let cartNavigationDispatches = 0;
const storage = {
  async get(key) {
    if (key === "purchaseSession") return { purchaseSession: structuredClone(state.purchaseSession) };
    return Object.fromEntries((Array.isArray(key) ? key : [key]).map(name => [name, structuredClone(state[name])]));
  },
  async set(values) {
    Object.assign(state, structuredClone(values));
  }
};

const context = vm.createContext({
  AbortController,
  Array,
  Date,
  Map,
  Number,
  Object,
  Promise,
  String,
  URL,
  console,
  structuredClone,
  chrome: {
    storage: { local: storage },
    tabs: {
      async update(tabId, details) {
        assert.equal(tabId, 41);
        assert.equal(details.url, "https://www.mellojoyjapan.com/cart");
        cartNavigationDispatches += 1;
      }
    }
  },
  addCommunicationLog: async () => {},
  addPerformanceMetric: async () => {},
  notify: async () => {},
  notifyDiscordEvent: async () => {}
});

vm.runInContext(queueUtils, context, { timeout: 1000 });
vm.runInContext(checkoutTimingUtilsSource, context, { timeout: 1000 });
vm.runInContext(purchaseFlowTimingUtilsSource, context, { timeout: 1000 });
vm.runInContext(helperSource, context, { timeout: 1000 });
vm.runInContext(`
  const checkoutTimingUtils = globalThis.MellojoyCheckoutTimingUtils;
  const purchaseFlowTimingUtils = globalThis.MellojoyPurchaseFlowTimingUtils;
  const purchaseQueue = MellojoyPurchaseSessionQueueUtils.createSerialQueue();
  const purchaseSessionStore = MellojoyPurchaseSessionQueueUtils.createPurchaseSessionStore({
    queue: purchaseQueue,
    storage: {
      get: key => chrome.storage.local.get(key),
      set: value => chrome.storage.local.set(value)
    }
  });
  globalThis.__purchaseQueue = purchaseQueue;
  globalThis.__purchaseSessionStore = purchaseSessionStore;
`, context, { timeout: 1000 });

const handler = vm.runInContext(`
  (message, sender, sendResponse) => {
    const purchaseQueue = globalThis.__purchaseQueue;
    const purchaseSessionStore = globalThis.__purchaseSessionStore;
    ${purchaseResultBranch}
  }
`, context, { timeout: 1000 });

function dispatch(message, senderUrl = "https://www.mellojoyjapan.com/products/mock-product") {
  return new Promise((resolve, reject) => {
    try {
      const keepChannelOpen = handler(message, {
        url: senderUrl,
        tab: { id: 41, url: senderUrl }
      }, resolve);
      assert.equal(keepChannelOpen, true, "Background keeps the async response channel open");
    } catch (error) {
      reject(error);
    }
  });
}

const activeResult = {
  type: "PURCHASE_RESULT",
  status: "cart-added",
  sessionId: "active-generation-2",
  sessionStartedAt: 1765500002000,
  candidateResults: []
};

// Two identical runtime messages race through the actual Background handler.
// The shared purchase queue and status/session gate must allow only one
// transition to checking-cart and only one cart-page navigation.
const [first, duplicate] = await Promise.all([
  dispatch(activeResult),
  dispatch(activeResult)
]);
assert.equal(first.ok, true);
assert.equal(duplicate.ok, true);
assert.equal(state.purchaseSession.status, "checking-cart");
assert.equal(cartNavigationDispatches, 1,
  "duplicate PURCHASE_RESULT delivery must not dispatch a second cart navigation");

// A delayed result from the previous session generation must be discarded
// before it can mutate the newer persisted session or dispatch navigation.
const beforeStale = structuredClone(state.purchaseSession);
const staleResponse = await dispatch({
  ...activeResult,
  sessionId: "previous-generation-1",
  sessionStartedAt: 1765500001000
});
assert.equal(staleResponse.ok, true);
assert.deepEqual(state.purchaseSession, beforeStale,
  "old-generation Background response must not overwrite the current session");
assert.equal(cartNavigationDispatches, 1,
  "stale Background response must not dispatch another cart navigation");

// Matching session ID with an obsolete startedAt is independently rejected.
const staleStartedAt = await dispatch({
  ...activeResult,
  sessionStartedAt: 1765500001000
});
assert.equal(staleStartedAt.ok, true);
assert.deepEqual(state.purchaseSession, beforeStale,
  "same-ID response with obsolete session start timestamp must be rejected");
assert.equal(cartNavigationDispatches, 1);

// A fresh active session using the same-tab path must be acknowledged without
// dispatching the intermediate /cart document navigation.
state.purchaseSession = { ...state.purchaseSession, status: "adding-to-cart" };
const sameTabResponse = await dispatch(
  { ...activeResult, cartReadbackMode: "same-tab" },
  "https://www.mellojoyjapan.com/"
);
assert.equal(sameTabResponse.ok, true);
assert.equal(sameTabResponse.cartReadbackAllowed, true,
  "Background must explicitly authorize read-back only after persisting checking-cart");
assert.equal(state.purchaseSession.status, "checking-cart");
assert.equal(state.purchaseSession.cartReadbackMode, "same-tab");
assert.equal(cartNavigationDispatches, 1,
  "same-tab read-back must not navigate through the /cart document");

console.log("P0 same-tab Cart read-back Background handoff: PASS");
console.log("Verified: actual Background handler, shared serial queue, stale sessionId/startedAt rejection, one cart navigation for duplicate delivery.");
console.log("Mock Chrome Storage/tabs only; no live store, cart API, Checkout, order, payment, or Discord traffic.");
