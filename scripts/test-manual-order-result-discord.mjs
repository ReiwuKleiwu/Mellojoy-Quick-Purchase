import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const background = fs.readFileSync("extension/background.js", "utf8");
const queueUtils = fs.readFileSync("extension/purchase-session-queue-utils.js", "utf8");
const branchStart = background.indexOf('  if (message?.type === "RECORD_PURCHASE_OUTCOME") {');
const branchEnd = background.indexOf('\n  if (message?.type === "SAVE_DISCORD_WEBHOOK")', branchStart);
assert.ok(branchStart >= 0 && branchEnd > branchStart, "RECORD_PURCHASE_OUTCOME Background branch exists");
const outcomeBranch = background.slice(branchStart, branchEnd).trim();

function createHarness(status = "checkout-ready") {
  const state = {
    purchaseSession: {
      sessionId: "checkout-session-1",
      startedAt: 1765500002000,
      tabId: 41,
      status,
      mode: "single",
      candidateResults: [{ code: "A032", status: "checkout-ready", stage: "checkout" }]
    }
  };
  const discordCalls = [];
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
    Array, Date, Map, Number, Object, Promise, String, URL, console, structuredClone,
    chrome: {
      storage: { local: storage },
      runtime: { getURL: () => "chrome-extension://test/" }
    },
    isExtensionUiSender: sender => !sender?.tab && typeof sender?.url === "string" &&
      sender.url.startsWith("chrome-extension://test/"),
    notifyDiscordEvent: (...args) => {
      discordCalls.push(args);
      return Promise.resolve({ ok: true });
    }
  });
  vm.runInContext(queueUtils, context, { timeout: 1000 });
  vm.runInContext(`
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
      ${outcomeBranch}
    }
  `, context, { timeout: 1000 });
  function dispatch(message, sender = { url: "chrome-extension://test/popup.html" }) {
    return new Promise((resolve, reject) => {
      try { handler(message, sender, resolve); }
      catch (error) { reject(error); }
    });
  }
  return { state, discordCalls, dispatch };
}

const completed = createHarness();
const completedResponse = await completed.dispatch({
  type: "RECORD_PURCHASE_OUTCOME",
  outcome: "completed",
  orderNumber: "ORDER-12345",
  sessionId: "checkout-session-1",
  sessionStartedAt: 1765500002000,
  tabId: 41
});
assert.equal(completedResponse.ok, true);
assert.equal(completedResponse.status, "completed");
assert.equal(completed.state.purchaseSession.status, "completed");
assert.equal(completed.state.purchaseSession.orderNumber, "ORDER-12345");
assert.equal(completed.discordCalls.length, 1, "manual completion must dispatch one Discord notification");
assert.equal(completed.discordCalls[0][0], "order-completed");
assert.equal(completed.discordCalls[0][1], "Order completed");
assert.match(completed.discordCalls[0][3], /^purchase-completed\|/);

// A duplicate click or delayed duplicate message must not re-record or notify.
const duplicateCompletion = await completed.dispatch({
  type: "RECORD_PURCHASE_OUTCOME",
  outcome: "completed",
  orderNumber: "ORDER-12345",
  sessionId: "checkout-session-1",
  sessionStartedAt: 1765500002000,
  tabId: 41
});
assert.equal(duplicateCompletion.ok, false);
assert.equal(completed.discordCalls.length, 1);

const failed = createHarness();
const failedResponse = await failed.dispatch({
  type: "RECORD_PURCHASE_OUTCOME",
  outcome: "failed",
  reason: "決済画面でエラーを確認",
  sessionId: "checkout-session-1",
  sessionStartedAt: 1765500002000,
  tabId: 41
});
assert.equal(failedResponse.ok, true);
assert.equal(failedResponse.status, "failed");
assert.equal(failed.state.purchaseSession.status, "failed");
assert.equal(failed.state.purchaseSession.failureReason, "決済画面でエラーを確認");
assert.equal(failed.discordCalls.length, 1, "manual failure must dispatch one Discord notification");
assert.equal(failed.discordCalls[0][0], "purchase-failed");
assert.equal(failed.discordCalls[0][1], "Purchase failure recorded");
assert.equal(failed.discordCalls[0][2], "決済画面でエラーを確認");
assert.match(failed.discordCalls[0][3], /^purchase-failed-manual\|/);

const stale = createHarness();
const staleResponse = await stale.dispatch({
  type: "RECORD_PURCHASE_OUTCOME",
  outcome: "completed",
  sessionId: "old-session",
  sessionStartedAt: 1765500001000,
  tabId: 41
});
assert.equal(staleResponse.ok, false);
assert.equal(stale.state.purchaseSession.status, "checkout-ready");
assert.equal(stale.discordCalls.length, 0, "stale session must not send Discord notification");

const unauthorized = createHarness();
const unauthorizedResponse = await unauthorized.dispatch({
  type: "RECORD_PURCHASE_OUTCOME", outcome: "completed", orderNumber: "ORDER-12345",
  sessionId: "checkout-session-1", sessionStartedAt: 1765500002000, tabId: 41
}, { url: "https://www.mellojoyjapan.com/checkout" });
assert.equal(unauthorizedResponse.ok, false, "official web page cannot manually record a purchase outcome");
assert.equal(unauthorized.state.purchaseSession.status, "checkout-ready");
assert.equal(unauthorized.discordCalls.length, 0);

const tabSender = createHarness();
const tabSenderResponse = await tabSender.dispatch({
  type: "RECORD_PURCHASE_OUTCOME", outcome: "completed", sessionId: "checkout-session-1",
  sessionStartedAt: 1765500002000, tabId: 41
}, { url: "chrome-extension://test/popup.html", tab: { id: 41 } });
assert.equal(tabSenderResponse.ok, false, "extension URL associated with a browser tab is not treated as Popup UI");

const invalid = createHarness();
const invalidResponse = await invalid.dispatch({
  type: "RECORD_PURCHASE_OUTCOME",
  outcome: "unknown",
  sessionId: "checkout-session-1",
  sessionStartedAt: 1765500002000,
  tabId: 41
});
assert.equal(invalidResponse.ok, false);
assert.equal(invalid.state.purchaseSession.status, "checkout-ready");
assert.equal(invalid.discordCalls.length, 0);

console.log("Manual order outcome and Discord dispatch integration tests: PASS");
console.log("Verified: explicit completed/failed confirmation, one notification per session, duplicate/stale/invalid result rejection.");
console.log("Discord dispatch is mocked; no webhook, live order, order submission, or payment request was sent.");
