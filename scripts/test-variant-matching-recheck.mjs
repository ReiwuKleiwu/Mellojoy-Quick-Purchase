// Parent product cards, sold-out re-checks and the wake alarm for selected variants.
// Reproduces the 2026-12-20 run: slot Z001-1, shop card "Z001" linking to Z001-4, only Z001-4 in stock.
// Mock Chrome storage/tabs only; no requests to the shop.
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const background = fs.readFileSync("extension/background.js", "utf8");
const decisionSource = fs.readFileSync("extension/background-detection-decision-utils.js", "utf8");
const queueUtilsSource = fs.readFileSync("extension/purchase-session-queue-utils.js", "utf8");
const uncertaintySource = fs.readFileSync("extension/cart-add-uncertainty-utils.js", "utf8");
const discoveryUtilsSource = fs.readFileSync("extension/discovery-utils.js", "utf8");
const thumbnailUtilsSource = fs.readFileSync("extension/thumbnail-utils.js", "utf8");
const windowUtilsSource = fs.readFileSync("extension/monitor-window-utils.js", "utf8");
const checkoutTimingUtilsSource = fs.readFileSync("extension/checkout-timing-utils.js", "utf8");
const purchaseFlowTimingUtilsSource = fs.readFileSync("extension/purchase-flow-timing-utils.js", "utf8");

function between(startMarker, endMarker) {
  const start = background.indexOf(startMarker);
  const end = background.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0 && end > start, "source section exists: " + startMarker);
  return background.slice(start, end);
}

const decisionContext = {};
vm.runInNewContext(decisionSource, decisionContext);
const decisionUtils = decisionContext.MellojoyBackgroundDetectionDecisionUtils;

const Z001_URL = "https://www.mellojoyjapan.com/products/mellojoy-souffle";
const Z001_1 = 47712222806256;
const Z001_4 = 48086199894256;
const catalog = [
  { code: "Z001", name: "贅沢スフレ" },
  { code: "Z001-1", parentCode: "Z001", name: "贅沢スフレ", variantName: "〖Z001-1〗贅沢スフレ-クリーミークリーム", variantId: Z001_1 },
  { code: "Z001-4", parentCode: "Z001", name: "贅沢スフレ", variantName: "〖Z001-4〗シーソルト-クリーミークリーム", variantId: Z001_4 }
];
const slots = [{ groupCode: "Z001", variantCode: "Z001-1" }];
const parentCard = { code: "Z001", name: "Mellojoy - クリーミークリーム- 贅沢スフレ【Z001】", url: Z001_URL + "?variant=" + Z001_4,
  variantId: Z001_4, variantName: "〖Z001-4〗シーソルト", state: "available", isProductPage: false };

// 1. Pure decision: a parent card's default variant link no longer hides the selected variant.
const parentDecision = decisionUtils.decideDetectionAction({ items: [parentCard], candidates: catalog, prioritySlots: slots });
assert.equal(parentDecision.kind, "batch-start", "a parent card linking to another variant still starts the product data pre-check");
assert.equal(parentDecision.batchCandidates.length, 1);
assert.equal(parentDecision.batchCandidates[0].code, "Z001-1");
assert.equal(parentDecision.batchCandidates[0].variantId, Z001_1, "the selected Variant ID is kept, never the card's default variant");
assert.equal(parentDecision.batchCandidates[0].variantName, "〖Z001-1〗贅沢スフレ-クリーミークリーム");
assert.equal(parentDecision.batchCandidates[0].detectionMatchMode, "parent-code");

const noVariantCatalog = [{ code: "Z001" }, { code: "Z001-1", parentCode: "Z001", name: "贅沢スフレ" }];
const noRegisteredId = decisionUtils.decideDetectionAction({ items: [parentCard], candidates: noVariantCatalog, prioritySlots: slots });
assert.equal(noRegisteredId.batchCandidates[0].variantId, null,
  "without a registered Variant ID the parent card's default variant is not adopted");
assert.equal(noRegisteredId.batchCandidates[0].variantName, "");

const exactCardConflict = decisionUtils.decideDetectionAction({
  items: [{ ...parentCard, code: "Z001-1" }], candidates: catalog, prioritySlots: slots
});
assert.equal(exactCardConflict.kind, "none", "the same code with a different Variant ID is an identity conflict and never matches");
assert.equal(exactCardConflict.reasonCode, "no-selected-product-match");
assert.deepEqual(JSON.parse(JSON.stringify(exactCardConflict.diagnostics.variantConflicts)),
  [{ code: "Z001-1", detectedVariantId: Z001_4, registeredVariantId: Z001_1 }], "the conflict is reported");

const otherVariantCard = decisionUtils.decideDetectionAction({
  items: [{ ...parentCard, code: "Z001-4" }], candidates: catalog, prioritySlots: slots
});
assert.equal(otherVariantCard.kind, "none", "a card for another variant code is never matched to the selected variant");

const exactVariant = decisionUtils.decideDetectionAction({
  items: [{ ...parentCard, code: "Z001-1", variantId: Z001_1 }], candidates: catalog, prioritySlots: slots
});
assert.equal(exactVariant.batchCandidates[0].detectionMatchMode, "variant-id");
assert.equal(decisionUtils.candidateMatchMode({ code: "", name: "x", variantId: Z001_4 }, catalog[1], "Z001"), "",
  "a name-only entry with a conflicting Variant ID never matches");

// 2. Sold-out re-check eligibility.
const soldOutSession = {
  status: "stopped", mode: "batch", sessionId: "s1", startedAt: 1000, tabId: 7,
  preflightRetryEligible: true, soldOutRecheck: true, cartAddAttempted: false, preflightRetryCount: 2,
  preflightFailureKinds: [{ code: "Z001-1", failureKind: "sold-out" }], preflightRetryAt: 10_000,
  batchCandidates: [{ code: "Z001-1", detectedProductCode: "Z001", name: "贅沢スフレ", url: Z001_URL, detectedState: "available" }],
  preflightAttemptedCandidateCodes: ["Z001-1"]
};
const due = 10_000 + decisionUtils.SOLD_OUT_RECHECK_MS;
assert.equal(decisionUtils.isSoldOutRecheckSession(soldOutSession, 7, null, due), true,
  "a sold-out-only stop is re-checked after the pause, even with the retry budget used up");
assert.equal(decisionUtils.isSoldOutRecheckSession(soldOutSession, 7, null, due - 1), false, "not before the pause");
assert.equal(decisionUtils.isSoldOutRecheckSession(soldOutSession, 8, null, due), false, "only on the same tab");
assert.equal(decisionUtils.isSoldOutRecheckSession(soldOutSession, 7, { attemptId: "x" }, due), false, "never with a cart-add lock");
assert.equal(decisionUtils.isSoldOutRecheckSession({ ...soldOutSession, cartAddAttempted: true }, 7, null, due), false,
  "never after a cart add was attempted");
assert.equal(decisionUtils.isSoldOutRecheckSession({ ...soldOutSession,
  preflightFailureKinds: [{ code: "Z001-1", failureKind: "sold-out" }, { code: "A039", failureKind: "variant-id-mismatch" }] }, 7, null, due), false,
  "a stop with any other failure kind is not a sold-out re-check");
assert.equal(decisionUtils.isSoldOutRecheckSession({ ...soldOutSession, soldOutRecheck: false }, 7, null, due), false);

// 3. The real handleDetections from background.js with mocked Chrome.
const handlerSource = between("async function handleDetections(", "\nchrome.runtime.onMessage.addListener");
function detectionHarness(purchaseSession, extraState = {}, now = due) {
  const state = {
    enabled: true, detectionOnlyMode: false, dailyConfirmedDate: "2026-12-20", monitorStart: "11:30",
    replenishTime: "12:00", monitorEnd: "12:15", monitorOwnerTabId: 7,
    candidates: catalog, prioritySlots: slots, lastDetections: {}, discoveredProducts: [], deletedDiscoveries: [],
    purchaseSession, cartAddAttemptLock: null, ...extraState
  };
  const sent = [], logs = [], wakeAlarms = [];
  const FakeDate = class extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  };
  const context = {
    URL, crypto: { randomUUID: () => "new-session" },
    detectionDecisionAuditFingerprints: new Set(), variantConflictLogKeys: new Set(),
    chrome: {
      runtime: { getManifest: () => ({ version: "test" }) },
      storage: { local: { get: async () => ({ ...state }), set: async values => Object.assign(state, values) } },
      tabs: { sendMessage: async (tabId, message) => { sent.push({ tabId, message }); } }
    },
    japanDate: () => "2026-12-20", japanClock: () => "12:00:20",
    isAllowedDetectionSender: () => true,
    addCommunicationLog: entry => { logs.push(entry); return Promise.resolve(); },
    addPerformanceMetric: () => Promise.resolve(),
    notify: async () => {},
    triggerWakeAlarm: async (...args) => { wakeAlarms.push(args); },
    Date: FakeDate, String, Number, Map, Set, Array, Object, Promise, JSON, Math
  };
  vm.runInNewContext(queueUtilsSource, context);
  vm.runInNewContext(uncertaintySource, context);
  context.purchaseSessionStore = context.MellojoyPurchaseSessionQueueUtils.createPurchaseSessionStore({
    queue: context.MellojoyPurchaseSessionQueueUtils.createSerialQueue(), storage: context.chrome.storage.local
  });
  vm.runInNewContext(discoveryUtilsSource, context);
  vm.runInNewContext(thumbnailUtilsSource, context);
  vm.runInNewContext(decisionSource, context);
  vm.runInNewContext(windowUtilsSource, context);
  context.monitorWindowUtils = context.MellojoyMonitorWindowUtils;
  context.loadMonitorWindow = async () => context.monitorWindowUtils.normalizeWindow(state);
  vm.runInNewContext(handlerSource, context);
  return { state, sent, logs, wakeAlarms, run: context.handleDetections };
}
const sender = { tab: { id: 7, url: "https://www.mellojoyjapan.com/" } };
const detectionMessage = items => ({ type: "PRODUCT_DETECTIONS", items, metrics: { source: "test" } });

const live = detectionHarness({ status: "idle" });
await live.run(detectionMessage([parentCard]), sender);
assert.equal(live.sent[0]?.message.type, "START_BATCH_PURCHASE", "the 2026-12-20 case now reaches the product data pre-check");
assert.equal(live.sent[0].message.candidates[0].variantId, Z001_1, "the pre-check is asked for the selected variant only");
assert.equal(live.wakeAlarms.length, 0,
  "an 'available' parent card does not ring the alarm: another variant may be the one in stock");

const exactAvailable = detectionHarness({ status: "idle" });
await exactAvailable.run(detectionMessage([{ ...parentCard, code: "Z001-1", variantId: Z001_1 }]), sender);
assert.equal(exactAvailable.wakeAlarms.length, 1, "an exact match shown as available still rings the alarm");

const conflict = detectionHarness({ status: "idle" });
await conflict.run(detectionMessage([{ ...parentCard, code: "Z001-1" }]), sender);
await conflict.run(detectionMessage([{ ...parentCard, code: "Z001-1", name: "changed" }]), sender);
assert.equal(conflict.sent.length, 0);
assert.equal(conflict.logs.filter(entry => entry.direction === "Not matched").length, 1,
  "a Variant ID conflict is written to the log once instead of being dropped silently");

const recheck = detectionHarness(soldOutSession);
await recheck.run(detectionMessage([{ code: "Z001", name: "贅沢スフレ", url: Z001_URL, variantId: null, state: "available", isProductPage: false }]), sender);
assert.equal(recheck.sent[0]?.message.type, "START_BATCH_PURCHASE", "the sold-out variant is checked again");
assert.deepEqual(Array.from(recheck.sent[0].message.candidates, item => item.code), ["Z001-1"],
  "the re-check includes the variant that was sold out before");
assert.equal(recheck.state.purchaseSession.preflightRetryCount, 2, "a re-check does not use up the retry budget");
assert.equal(recheck.state.purchaseSession.soldOutRecheckCount, 1);
assert.equal(recheck.logs.filter(entry => entry.direction === "Re-check").length, 1);

const tooEarly = detectionHarness(soldOutSession, {}, due - 1000);
await tooEarly.run(detectionMessage([{ code: "Z001", name: "贅沢スフレ", url: Z001_URL, state: "available", isProductPage: false }]), sender);
assert.equal(tooEarly.sent.length, 0, "no re-check before the pause has passed");

const locked = detectionHarness(soldOutSession, { cartAddAttemptLock: { attemptId: "a1", sessionId: "s1" } });
await locked.run(detectionMessage([{ code: "Z001", name: "贅沢スフレ", url: Z001_URL, state: "available", isProductPage: false }]), sender);
assert.equal(locked.sent.length, 0, "a cart-add lock blocks re-checks");

const afterWindow = detectionHarness(soldOutSession);
Object.assign(afterWindow.state, { replenishTime: "11:40", monitorEnd: "12:00" }); // 12:00:20 is after this window
await afterWindow.run(detectionMessage([{ code: "Z001", name: "贅沢スフレ", url: Z001_URL, state: "available", isProductPage: false }]), sender);
assert.equal(afterWindow.sent.length, 0, "re-checks end with the monitoring window");

// 4. runSoldOutRecheck re-sends what the page showed, without the card's Variant ID.
const recheckSource = between("let soldOutRecheckTimer = null;", "\nfunction addCommunicationLog(");
{
  const calls = [];
  const context = {
    chrome: {
      storage: { local: { get: async () => ({ purchaseSession: soldOutSession }) } },
      tabs: { get: async id => ({ id, url: "https://www.mellojoyjapan.com/" }) }
    },
    handleDetections: async (message, senderArg) => { calls.push({ message, senderArg }); },
    detectionQueue: Promise.resolve(), setTimeout, clearTimeout, globalThis: {},
    Date, String, Number, Array, Promise
  };
  context.globalThis.MellojoyBackgroundDetectionDecisionUtils = decisionUtils;
  vm.runInNewContext(recheckSource + "\nglobalThis.__run = runSoldOutRecheck;", context);
  assert.equal(await context.globalThis.__run(), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].senderArg.tab.id, 7);
  const item = calls[0].message.items[0];
  assert.equal(item.code, "Z001");
  assert.equal(item.url, Z001_URL);
  assert.equal(item.variantId, null);
  assert.equal(item.state, "available");
  context.chrome.storage.local.get = async () => ({ purchaseSession: { ...soldOutSession, soldOutRecheck: false } });
  assert.equal(await context.globalThis.__run(), false, "nothing happens once the session is no longer a sold-out stop");
}

// 5. PURCHASE_RESULT: a sold-out-only stop is quiet and schedules the re-check.
{
  const branchStart = background.indexOf('  if (message?.type === "PURCHASE_RESULT") {');
  const branchEnd = background.indexOf('\n  if (message?.type === "GET_STATE")', branchStart);
  const branch = background.slice(branchStart, branchEnd);
  const helperSource = [
    between("function mergePurchaseCandidateResults(", "\nfunction updatePurchaseCandidateResults("),
    between("function updatePurchaseCandidateResults(", "\nfunction buildManualBatchCancellationSession("),
    between("function isPurchaseResultApplicable(", "\nfunction handleManualBatchPurchaseCancellation(")
  ].join("\n");
  function resultHarness() {
    const state = { purchaseSession: {
      sessionId: "s2", startedAt: 2000, tabId: 7, status: "adding-to-cart", mode: "batch", cartAddAttempted: false,
      batchCandidates: [{ code: "Z001-1" }], candidateResults: [{ code: "Z001-1", status: "verifying" }]
    } };
    const events = { notify: [], discord: [], logs: [], scheduled: 0 };
    const context = vm.createContext({
      AbortController, Array, Date, Map, Number, Object, Promise, String, URL, Math, console, structuredClone,
      chrome: {
        storage: { local: {
          async get(key) { return Object.fromEntries((Array.isArray(key) ? key : [key]).map(name => [name, structuredClone(state[name])])); },
          async set(values) { Object.assign(state, structuredClone(values)); }
        } },
        tabs: { update: async () => {} }
      },
      addCommunicationLog: async entry => { events.logs.push(entry); },
      addPerformanceMetric: async () => {},
      notify: async (...args) => { events.notify.push(args); },
      notifyDiscordEvent: async (...args) => { events.discord.push(args); },
      triggerWakeAlarm: async () => {}, japanDate: () => "2026-12-20",
      markCartAddAttemptUncertainForSession: async () => false,
      scheduleSoldOutRecheck: () => { events.scheduled += 1; }
    });
    vm.runInContext(queueUtilsSource, context);
    vm.runInContext(uncertaintySource, context);
    vm.runInContext(decisionSource, context);
    vm.runInContext(checkoutTimingUtilsSource, context);
    vm.runInContext(purchaseFlowTimingUtilsSource, context);
    vm.runInContext(helperSource, context);
    vm.runInContext(`
      const checkoutTimingUtils = globalThis.MellojoyCheckoutTimingUtils;
      const purchaseFlowTimingUtils = globalThis.MellojoyPurchaseFlowTimingUtils;
      globalThis.__purchaseQueue = MellojoyPurchaseSessionQueueUtils.createSerialQueue();
      globalThis.__purchaseSessionStore = MellojoyPurchaseSessionQueueUtils.createPurchaseSessionStore({
        queue: globalThis.__purchaseQueue,
        storage: { get: key => chrome.storage.local.get(key), set: value => chrome.storage.local.set(value) }
      });`, context);
    const handler = vm.runInContext(`(message, sender, sendResponse) => {
      const purchaseQueue = globalThis.__purchaseQueue;
      const purchaseSessionStore = globalThis.__purchaseSessionStore;
      ${branch}
    }`, context);
    const dispatch = message => new Promise(resolve => handler(message, { url: "https://www.mellojoyjapan.com/", tab: { id: 7 } }, resolve));
    return { state, events, dispatch };
  }
  const stopMessage = kinds => ({
    type: "PURCHASE_RESULT", status: "stopped", sessionId: "s2", sessionStartedAt: 2000, reason: "Sold out",
    cartAddAttempted: false, preflightRetryEligible: true,
    preflightFailureKinds: kinds, candidateResults: [{ code: "Z001-1", status: "stopped" }]
  });
  const quiet = resultHarness();
  await quiet.dispatch(stopMessage([{ code: "Z001-1", failureKind: "sold-out" }]));
  assert.equal(quiet.state.purchaseSession.status, "stopped");
  assert.equal(quiet.state.purchaseSession.soldOutRecheck, true);
  assert.equal(quiet.events.notify.length, 0, "no browser notification for 'still sold out'");
  assert.equal(quiet.events.discord.length, 0, "no Discord message and so no 'needs you' wake alarm for 'still sold out'");
  assert.equal(quiet.events.scheduled, 1, "the background schedules the next re-check itself");
  assert.equal(quiet.events.logs.filter(entry => entry.direction === "Sold out").length, 1);

  const loud = resultHarness();
  await loud.dispatch(stopMessage([{ code: "Z001-1", failureKind: "product-data-unavailable" }]));
  assert.equal(loud.state.purchaseSession.soldOutRecheck, false);
  assert.equal(loud.state.purchaseSession.dataRecheck, true, "a temporary data failure is not final either");
  assert.equal(loud.events.scheduled, 1, "it is checked again");
  assert.equal(loud.events.discord.length, 0, "one short disturbance does not wake the user");

  const lasting = resultHarness();
  lasting.state.purchaseSession.transientRecheckCount = 2;
  await lasting.dispatch(stopMessage([{ code: "Z001-1", failureKind: "cart-check-unavailable" }]));
  assert.equal(lasting.events.discord.length, 1, "the third failure in a row is reported");
  assert.equal(lasting.events.scheduled, 1, "and the bot keeps trying");

  const identity = resultHarness();
  await identity.dispatch(stopMessage([{ code: "Z001-1", failureKind: "variant-id-mismatch" }]));
  assert.equal(identity.events.discord.length, 1, "identity failures are still reported and final");
  assert.equal(identity.events.scheduled, 0);
  const limited = resultHarness();
  await limited.dispatch(stopMessage([{ code: "Z001-1", failureKind: "rate-limited" }]));
  assert.equal(limited.events.scheduled, 0, "a rate-limited check is never repeated automatically");
}

// 6. Wake alarm from the shop's product data: only the exact selected Variant ID counts.
{
  const alarmSource = between("async function wakeAlarmForVerifiedPriorityStock(", "\nfunction notifyDiscordStockAvailability(");
  const rings = [];
  const context = {
    chrome: { storage: { local: { get: async () => ({ prioritySlots: slots, candidates: catalog, detectionOnlyMode: false }) } } },
    triggerWakeAlarm: async (...args) => { rings.push(args); },
    Array, Number, Set, String, Promise
  };
  vm.runInNewContext(alarmSource + "\nthis.__ring = wakeAlarmForVerifiedPriorityStock;", context);
  assert.equal(await context.__ring([{ ok: true, available: true, availableVariantIds: [Z001_4] }]), false,
    "2026-12-20: only Z001-4 in stock, so no alarm for the selected Z001-1");
  assert.equal(rings.length, 0);
  assert.equal(await context.__ring([{ ok: true, available: true, availableVariantIds: [Z001_4, Z001_1] }]), true);
  assert.equal(rings[0][0], "inStock");
  assert.equal(await context.__ring([{ ok: false, availableVariantIds: [Z001_1] }]), false, "failed checks never ring");
}
assert.ok(fs.readFileSync("extension/content.js", "utf8").includes("availableVariantIds: inStockVariants.map("),
  "the stock check reports the Variant IDs that are in stock");

console.log("Variant matching and sold-out re-check tests passed: parent card with default variant link, identity conflicts, " +
  "quiet sold-out stop with re-check, re-check gates, wake alarm only for the selected Variant ID.");
