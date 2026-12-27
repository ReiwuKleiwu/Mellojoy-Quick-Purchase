importScripts("background-monitor-ownership-utils.js", "purchase-session-queue-utils.js", "cart-add-uncertainty-utils.js", "performance-log-utils.js", "daily-metric-reset-utils.js", "product-json-snapshot-utils.js", "discovery-utils.js", "background-detection-decision-utils.js", "product-json-collection-utils.js", "product-page-html-utils.js", "cart-validation-utils.js", "discord-webhook-utils.js", "monitor-watchdog-utils.js", "run-history-utils.js");
importScripts("checkout-navigation-trace-utils.js", "checkout-timing-utils.js");
importScripts("purchase-flow-timing-utils.js");
importScripts("product-json-collection-alarm-utils.js", "thumbnail-utils.js");
importScripts("i18n-ja.js", "i18n.js");
importScripts("monitor-window-utils.js", "wake-alarm-utils.js", "purchase-session-recovery-utils.js");
const backgroundMonitorOwnershipUtils = globalThis.MellojoyBackgroundMonitorOwnershipUtils;
const { isAllowedDetectionSender, selectMonitorOwnerTab, canTransferMonitorOwner } = backgroundMonitorOwnershipUtils;
const checkoutTraceUtils = globalThis.MellojoyCheckoutNavigationTraceUtils;
const checkoutTimingUtils = globalThis.MellojoyCheckoutTimingUtils;
const purchaseFlowTimingUtils = globalThis.MellojoyPurchaseFlowTimingUtils;
const navigationTraceEvent = checkoutTraceUtils.buildNavigationTraceEvent;
// The first start picks the language from the browser; an existing choice is never overwritten.
globalThis.MellojoyI18n?.chooseOnce().catch(() => {});
// Notifications and Discord messages are written in English and translated right before they leave.
async function loadTranslate() {
  await globalThis.MellojoyI18n?.ready;
  return text => globalThis.MellojoyI18n?.translate(text) ?? String(text);
}

// Privileged messages are accepted only from the extension's own UI pages: the popup (never in a
// tab) and the Control room (the options page, normally opened in a tab). Content scripts on the
// shop never qualify, because their sender URL is the shop page.
function isExtensionUiSender(sender) {
  if (sender?.id !== chrome.runtime.id || typeof sender?.url !== "string") return false;
  const page = sender.url.split("#")[0];
  if (page === chrome.runtime.getURL("popup.html")) return !sender.tab;
  if (page === chrome.runtime.getURL("control.html")) {
    return !sender.tab || String(sender.tab.url || "").split("#")[0] === page;
  }
  return false;
}
// All purchaseSession updates and purchase events share one serial queue.
const purchaseQueue = globalThis.MellojoyPurchaseSessionQueueUtils.createSerialQueue();
const purchaseSessionStore = globalThis.MellojoyPurchaseSessionQueueUtils.createPurchaseSessionStore({
  queue: purchaseQueue,
  storage: { get: key => chrome.storage.local.get(key), set: value => chrome.storage.local.set(value) }
});

function recordCheckoutNavigationEvent(tabId, event) {
  return purchaseQueue.enqueue(async () => {
    const { purchaseSession } = await chrome.storage.local.get("purchaseSession");
    if (!purchaseSession || purchaseSession.tabId !== tabId ||
        !["checkout-opening", "checkout-arrived", "queue-waiting", "checkout-ready"].includes(purchaseSession.status)) return;
    const sessionKey = purchaseSessionStore.getSessionKey(purchaseSession);
    const observedAt = checkoutTimingUtils.toFiniteOrNull(event.observedAt) ?? Date.now();
    const requestedAt = checkoutTimingUtils.toFiniteOrNull(purchaseSession.checkoutNavigationRequestedAt);
    if (requestedAt === null || observedAt < requestedAt || observedAt - requestedAt > 60 * 60 * 1000) return;
    const result = await purchaseSessionStore.update(current => {
      const trace = event.type === "navigation-start" ? [] :
        (Array.isArray(current.checkoutNavigationTrace) ? current.checkoutNavigationTrace : []);
      const nextTrace = checkoutTraceUtils.appendNavigationTrace(trace, {
        ...event, observedAt,
        elapsedFromRequestMs: checkoutTimingUtils.elapsedMs(current.checkoutNavigationRequestedAt, observedAt)
      });
      const next = { ...current, checkoutNavigationTrace: nextTrace };
      if (event.type === "navigation-start") {
        next.checkoutNavigationStartedAt = observedAt;
        next.checkoutNavigationFirstResponseMs = null;
        next.checkoutNavigationFirstResponseStatus = null;
        next.checkoutNavigationCommittedAt = null;
        next.checkoutNavigationCompletedAt = null;
        next.checkoutNavigationError = "";
      }
      if (event.type === "http-response-headers" && next.checkoutNavigationFirstResponseMs == null) {
        next.checkoutNavigationFirstResponseMs = checkoutTimingUtils.toNonNegativeOrNull(event.responseMs);
        next.checkoutNavigationFirstResponseStatus = checkoutTimingUtils.toFiniteOrNull(event.statusCode);
      }
      if (event.type === "navigation-committed" && !next.checkoutNavigationCommittedAt) next.checkoutNavigationCommittedAt = observedAt;
      if (event.type === "navigation-completed") next.checkoutNavigationCompletedAt = observedAt;
      if (event.type === "navigation-error") next.checkoutNavigationError = String(event.error || "").slice(0, 120);
      next.checkoutNavigationRedirectCount = nextTrace.filter(item => item.type === "redirect").length;
      return next;
    }, {
      inQueue: true, expectedSessionKey: sessionKey, expectedTabId: tabId,
      expectedStatuses: ["checkout-opening", "checkout-arrived", "queue-waiting", "checkout-ready"]
    });
    if (!result.ok) return;
    const next = result.session;
    addPerformanceMetric({
      source: "checkout-navigation-trace", ...event, observedAt,
      purchaseSessionStartedAt: checkoutTimingUtils.toFiniteOrNull(purchaseSession.startedAt),
      elapsedFromRequestMs: checkoutTimingUtils.elapsedMs(purchaseSession.checkoutNavigationRequestedAt, observedAt),
      redirectCount: next.checkoutNavigationRedirectCount || 0
    }).catch(() => {});
  });
}

function registerCheckoutTraceListener(api, eventName, listener, filter, extraInfoSpec) {
  try {
    const event = api?.[eventName];
    if (!event?.addListener) return;
    if (filter && extraInfoSpec) event.addListener(listener, filter, extraInfoSpec);
    else if (filter) event.addListener(listener, filter);
    else event.addListener(listener);
  } catch (error) {
    console.warn("Mellojoy Checkout trace listener unavailable:", eventName, String(error?.message || error));
  }
}

async function sanitizeStoredCheckoutProgressDiagnostics() {
  const { checkoutProgressDiagnostics = [] } = await chrome.storage.local.get("checkoutProgressDiagnostics");
  if (!Array.isArray(checkoutProgressDiagnostics)) return;
  const sanitized = checkoutTraceUtils.sanitizeCheckoutProgressDiagnostics(checkoutProgressDiagnostics);
  if (JSON.stringify(sanitized) !== JSON.stringify(checkoutProgressDiagnostics)) {
    await chrome.storage.local.set({ checkoutProgressDiagnostics: sanitized });
  }
}

registerCheckoutTraceListener(chrome.webNavigation, "onBeforeNavigate", details => {
  if (details.frameId !== 0 || details.tabId < 0) return;
  recordCheckoutNavigationEvent(details.tabId, navigationTraceEvent("navigation-start", details));
});
registerCheckoutTraceListener(chrome.webNavigation, "onBeforeRedirect", details => {
  if (details.frameId !== 0 || details.tabId < 0) return;
  const destination = checkoutTraceUtils.classifyNavigationUrl(details.redirectUrl);
  recordCheckoutNavigationEvent(details.tabId, navigationTraceEvent("redirect", details, {
    destination: destination.hostClass + ":" + destination.routeClass,
    statusCode: Number(details.statusCode) || null
  }));
});
registerCheckoutTraceListener(chrome.webNavigation, "onCommitted", details => {
  if (details.frameId !== 0 || details.tabId < 0) return;
  recordCheckoutNavigationEvent(details.tabId, navigationTraceEvent("navigation-committed", details));
});
registerCheckoutTraceListener(chrome.webNavigation, "onCompleted", details => {
  if (details.frameId !== 0 || details.tabId < 0) return;
  recordCheckoutNavigationEvent(details.tabId, navigationTraceEvent("navigation-completed", details));
});
registerCheckoutTraceListener(chrome.webNavigation, "onErrorOccurred", details => {
  if (details.frameId !== 0 || details.tabId < 0) return;
  recordCheckoutNavigationEvent(details.tabId, navigationTraceEvent("navigation-error", details, {
    error: String(details.error || "").slice(0, 120)
  }));
});


const { validateCartSnapshot, buildVerifiedVariantMappings } = globalThis.MellojoyCartValidationUtils;
const CHECKOUT_NAVIGATION_TIMEOUT_ALARM = "mellojoy-checkout-navigation-timeout";
const DEFAULTS = {
  enabled: false, detectionOnlyMode: false, directBuyEnabled: false, detectionTestRuns: [], monitorStart: "11:55", replenishTime: "12:00", monitorEnd: "12:10",
  lastDetections: {}, discoveredProducts: [], discoveryKeywords: [], variantMappings: {}, purchaseSession: { status: "idle" }, prioritySlots: ["", "", ""], communicationLogs: [], lastAutoStartDate: "", dailyConfirmedDate: "", status: "Stopped"
};
async function markCartAddAttemptUncertainForSession(session, reason) {
  const utils = globalThis.MellojoyCartAddUncertaintyUtils;
  const key = utils.STORAGE_KEY;
  const stored = await chrome.storage.local.get(key);
  const lock = stored[key];
  if (!utils.matchesSession(lock, session)) return false;
  const uncertain = utils.markUncertain(lock, lock.attemptId, reason, Date.now());
  if (!uncertain) return false;
  await chrome.storage.local.set({ [key]: uncertain });
  return true;
}
async function clearCartAddAttemptLockAfterVerifiedCart(session, verified) {
  if (verified !== true) return false;
  const utils = globalThis.MellojoyCartAddUncertaintyUtils;
  const key = utils.STORAGE_KEY;
  const stored = await chrome.storage.local.get(key);
  const lock = stored[key];
  if (!utils.canResolveByCartVerification(lock, session, true)) return false;
  await chrome.storage.local.remove(key);
  return true;
}
function mergePurchaseCandidateResults(existing, updates) {
  const results = new Map((Array.isArray(existing) ? existing : [])
    .filter(item => item?.code).map(item => [String(item.code), item]));
  for (const update of Array.isArray(updates) ? updates : []) {
    const code = String(update?.code || "").trim().toUpperCase();
    if (!code) continue;
    results.set(code, { ...(results.get(code) || {}), ...update, code, updatedAt: Number(update.updatedAt) || Date.now() });
  }
  return [...results.values()].slice(0, 3);
}
function updatePurchaseCandidateResults(existing, predicate, patch) {
  return (Array.isArray(existing) ? existing : []).map(item =>
    predicate(item) ? { ...item, ...patch, updatedAt: Date.now() } : item
  );
}
function buildManualBatchCancellationSession(purchaseSession, message, updatedAt = Date.now()) {
  if (!purchaseSession || purchaseSession.mode !== "batch" || purchaseSession.status !== "adding-to-cart" ||
      Number(message?.tabId) !== Number(purchaseSession.tabId) ||
      String(message?.sessionId || "") !== String(purchaseSession.sessionId || "") ||
      Number(message?.sessionStartedAt) !== Number(purchaseSession.startedAt)) return null;
  const reason = "Manual cancel: the batch purchase was stopped. If requests were already sent, check the cart.";
  const candidateResults = updatePurchaseCandidateResults(
    purchaseSession.candidateResults,
    item => !["stopped", "cart-verification-failed"].includes(item.status),
    { status: "stopped", stage: "manual-cancel", reason }
  );
  return { ...purchaseSession, status: "stopped", reason, candidateResults, updatedAt };
}
function isPurchaseResultApplicable(purchaseSession, message, senderTabId, senderUrl = "") {
  if (!purchaseSession || purchaseSession.tabId !== senderTabId) return false;
  if (message?.status === "cart-added" && purchaseSession.status !== "adding-to-cart") return false;
  if (message?.status === "stopped" && purchaseSession.status === "stopped") return false;
  if (message?.status === "checkout-ready" &&
      !["checkout-opening", "checkout-arrived", "queue-waiting", "checkout-ready"].includes(purchaseSession.status)) return false;
  if (message?.status === "checkout-ready" && senderUrl &&
      !/^https:\/\/www\.mellojoyjapan\.com\/checkouts?(?:[/?#]|$)/.test(senderUrl)) return false;
  if ((purchaseSession.sessionId && message?.sessionId !== purchaseSession.sessionId) ||
      (Number(purchaseSession.startedAt) > 0 && Number(message?.sessionStartedAt) !== Number(purchaseSession.startedAt))) return false;
  return true;
}
function handleManualBatchPurchaseCancellation(message, sendResponse) {
  const task = purchaseQueue.enqueue(async () => {
    const { purchaseSession } = await chrome.storage.local.get("purchaseSession");
    const cancelled = buildManualBatchCancellationSession(purchaseSession, message);
    if (!cancelled) return { ok: false, reason: "No running batch purchase to cancel, or it has already ended." };
    let contentResponse;
    try {
      contentResponse = await chrome.tabs.sendMessage(purchaseSession.tabId, {
        type: "CANCEL_PURCHASE",
        sessionId: purchaseSession.sessionId,
        sessionStartedAt: purchaseSession.startedAt
      });
    } catch {
      return { ok: false, reason: "Could not pass the cancel to the shop tab. Check the state again." };
    }
    if (!contentResponse?.ok) {
      return { ok: false, reason: "The shop tab has no running batch. Check the state again." };
    }
    const saved = await purchaseSessionStore.update(() => cancelled, {
      inQueue: true, expectedSessionKey: purchaseSessionStore.getSessionKey(purchaseSession),
      expectedTabId: purchaseSession.tabId, expectedStatuses: ["adding-to-cart"],
      extraState: { status: "Batch purchase cancelled manually" }
    });
    return saved.ok ? { ok: true } : { ok: false, reason: "The purchase state changed, so the cancel result could not be saved." };
  });
  task.then(sendResponse).catch(error => {
    console.error("Mellojoy manual batch cancellation failed", error);
    sendResponse({ ok: false, reason: "Manual cancel failed." });
  });
  return true;
}
function japanDate() { return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()); }
let pageComparisonMetricWriteQueue = Promise.resolve();
const STOCK_STATE_CHANGE_DUPLICATE_WINDOW_MS = 5000;
function shouldRecordPageComparisonMetric(metrics) {
  const task = pageComparisonMetricWriteQueue.then(() => evaluatePageComparisonMetric(metrics));
  pageComparisonMetricWriteQueue = task.catch(() => {});
  return task;
}
async function evaluatePageComparisonMetric(metrics) {
  if (metrics?.source !== "page-comparison") return true;
  const event = String(metrics.event || "");
  const isFirstSeen = event === "first-seen";
  const isStockStateChange = event === "stock-state-change";
  if (!isFirstSeen && !isStockStateChange) return true;
  const pageType = String(metrics.pageType || "");
  if (!["homepage", "collection"].includes(pageType)) return true;
  let identity = String(metrics.productCode || "").trim().toUpperCase();
  if (!identity) {
    try { identity = new URL(String(metrics.productUrl || "")).pathname; } catch { return true; }
  }
  const stockState = String(metrics.stockState || "");
  if (isStockStateChange && !["available", "sold-out"].includes(stockState)) return true;
  const today = japanDate();
  const storageKey = isFirstSeen ? "pageComparisonMetricKeys" : "pageComparisonStockChangeKeys";
  const stored = await chrome.storage.session.get(storageKey);
  const keys = { ...(stored[storageKey] || {}) };
  const key = isFirstSeen
    ? today + "|" + pageType + "|" + identity
    : today + "|" + pageType + "|" + identity + "|" + stockState;
  const previousAt = Number(keys[key]);
  if (isFirstSeen && previousAt) return false;
  const observedAtValue = Number(metrics.observedAt);
  const observedAt = Number.isFinite(observedAtValue) && observedAtValue > 0
    ? observedAtValue : Date.now();
  if (isStockStateChange && Number.isFinite(previousAt) && previousAt > 0) {
    if (observedAt <= previousAt ||
        observedAt - previousAt <= STOCK_STATE_CHANGE_DUPLICATE_WINDOW_MS) return false;
  }
  for (const existingKey of Object.keys(keys)) {
    if (!existingKey.startsWith(today + "|")) delete keys[existingKey];
  }
  keys[key] = isFirstSeen ? Date.now() : observedAt;
  const entries = Object.entries(keys).sort((a, b) => a[1] - b[1]).slice(-1000);
  await chrome.storage.session.set({ [storageKey]: Object.fromEntries(entries) });
  return true;
}
async function buildPageComparisonDeltaMetric(metrics) {
  if (metrics?.source !== "page-comparison" || metrics?.event !== "first-seen") return null;
  const pageType = String(metrics.pageType || "");
  if (!["homepage", "collection"].includes(pageType)) return null;
  let identity = String(metrics.productCode || "").trim().toUpperCase();
  if (!identity) {
    try { identity = new URL(String(metrics.productUrl || "")).pathname; } catch { return null; }
  }
  const firstSeenAt = Number(metrics.firstSeenAt ?? metrics.observedAt);
  if (!Number.isFinite(firstSeenAt) || firstSeenAt <= 0) return null;
  const today = japanDate();
  const stored = await chrome.storage.session.get(["pageComparisonFirstSeenAt", "pageComparisonDeltaKeys"]);
  const firstSeen = { ...(stored.pageComparisonFirstSeenAt || {}) };
  const deltaKeys = { ...(stored.pageComparisonDeltaKeys || {}) };
  for (const key of Object.keys(firstSeen)) {
    if (!key.startsWith(today + "|")) delete firstSeen[key];
  }
  for (const key of Object.keys(deltaKeys)) {
    if (!key.startsWith(today + "|")) delete deltaKeys[key];
  }
  firstSeen[today + "|" + pageType + "|" + identity] = firstSeenAt;
  const firstSeenEntries = Object.entries(firstSeen).sort((a, b) => a[1] - b[1]).slice(-1000);
  await chrome.storage.session.set({ pageComparisonFirstSeenAt: Object.fromEntries(firstSeenEntries) });
  const homepageFirstSeenAt = Number(firstSeen[today + "|homepage|" + identity]);
  const collectionFirstSeenAt = Number(firstSeen[today + "|collection|" + identity]);
  if (!Number.isFinite(homepageFirstSeenAt) || homepageFirstSeenAt <= 0 ||
      !Number.isFinite(collectionFirstSeenAt) || collectionFirstSeenAt <= 0) return null;
  const deltaKey = today + "|" + identity;
  if (deltaKeys[deltaKey]) return null;
  deltaKeys[deltaKey] = Date.now();
  const deltaEntries = Object.entries(deltaKeys).sort((a, b) => a[1] - b[1]).slice(-1000);
  await chrome.storage.session.set({ pageComparisonDeltaKeys: Object.fromEntries(deltaEntries) });
  const collectionMinusHomepageMs = collectionFirstSeenAt - homepageFirstSeenAt;
  return {
    source: "page-comparison",
    event: "first-seen-delta",
    productCode: String(metrics.productCode || "").trim().toUpperCase(),
    productUrl: String(metrics.productUrl || ""),
    homepageFirstSeenAt,
    collectionFirstSeenAt,
    collectionMinusHomepageMs,
    deltaMs: collectionMinusHomepageMs,
    absoluteDeltaMs: Math.abs(collectionMinusHomepageMs),
    firstSeenEarlierOn: collectionMinusHomepageMs >= 0 ? "homepage" : "collection",
    comparedAt: Date.now()
  };
}

function japanClock() {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(new Date());
}
// The daily window (start / restock / end, JST) is set by the user in the Control room.
// It is cached in memory and kept in step with storage; async callers await the first load.
const monitorWindowUtils = globalThis.MellojoyMonitorWindowUtils;
const MONITOR_WINDOW_KEYS = Object.values(monitorWindowUtils.STORAGE_KEYS);
let monitorWindowRaw = {};
let monitorWindowCache = monitorWindowUtils.normalizeWindow({});
const monitorWindowLoaded = chrome.storage.local.get(MONITOR_WINDOW_KEYS).then(stored => {
  monitorWindowRaw = { ...stored, ...monitorWindowRaw };
  monitorWindowCache = monitorWindowUtils.normalizeWindow(monitorWindowRaw);
}).catch(() => {});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !MONITOR_WINDOW_KEYS.some(key => changes[key])) return;
  for (const key of MONITOR_WINDOW_KEYS) if (changes[key]) monitorWindowRaw[key] = changes[key].newValue;
  monitorWindowCache = monitorWindowUtils.normalizeWindow(monitorWindowRaw);
});
async function loadMonitorWindow() {
  await monitorWindowLoaded;
  return monitorWindowCache;
}
function nextJapanStartEpoch(win = monitorWindowCache) {
  return monitorWindowUtils.nextJstEpoch(win.start);
}
// A purchase session from an earlier day must not block today's run. An unconfirmed cart add stays locked.
async function retireEarlierPurchaseSession() {
  const recovery = globalThis.MellojoyPurchaseSessionRecoveryUtils;
  const lockKey = globalThis.MellojoyCartAddUncertaintyUtils.STORAGE_KEY;
  const { [lockKey]: cartAddAttemptLock } = await chrome.storage.local.get(lockKey);
  const result = await purchaseSessionStore.update(current =>
    recovery.isFromEarlierRun(current, cartAddAttemptLock, Date.now()) ? { status: "idle" } : null);
  if (result.ok) {
    addCommunicationLog({
      direction: "Session",
      message: "Purchase session from an earlier day cleared (was: " + String(result.previousSession.status) + ")"
    }).catch(() => {});
  }
  return result.ok;
}
async function scheduleDailyStart(immediateIfInWindow = false) {
  const { enabled, dailyConfirmedDate } = await chrome.storage.local.get(["enabled", "dailyConfirmedDate"]);
  const win = await loadMonitorWindow();
  const today = japanDate();
  const clock = japanClock();
  if (!enabled || dailyConfirmedDate !== today || monitorWindowUtils.isAfterWindow(win, clock)) {
    await chrome.alarms.clear("mellojoy-daily-start");
    if (enabled && dailyConfirmedDate !== today) {
      await chrome.storage.local.set({ enabled: false, status: "Today's run not armed" });
    }
    return;
  }
  if (immediateIfInWindow && monitorWindowUtils.isInWindow(win, clock)) {
    await startMonitoringForToday();
    return;
  }
  if (monitorWindowUtils.isBeforeWindow(win, clock)) chrome.alarms.create("mellojoy-daily-start", { when: nextJapanStartEpoch(win) });
  else await chrome.alarms.clear("mellojoy-daily-start");
}
function createSerialExecutor() {
  let tail = Promise.resolve();
  return task => {
    const next = tail.then(task, task);
    tail = next.catch(() => {});
    return next;
  };
}
const runMonitorOwnerTransition = createSerialExecutor();

async function applyMonitorOwner(tabId, { reload = false } = {}) {
  const ownerId = Number.isInteger(tabId) ? tabId : null;
  await chrome.storage.local.set({ monitorOwnerTabId: ownerId });
  const tabs = await chrome.tabs.query({ url: "https://www.mellojoyjapan.com/*" });
  await Promise.all(tabs.filter(tab => Number.isInteger(tab.id)).map(tab =>
    // A tab that is about to be reloaded must not start polling first: the reload would
    // abort its in-flight requests. The reloaded page asks for ownership on its own.
    // A frozen tab never answers; do not let it block the ownership change (or the watchdog).
    Promise.race([
      chrome.tabs.sendMessage(tab.id, { type: "MONITOR_OWNER_CHANGED", isOwner: tab.id === ownerId && !reload }),
      new Promise(resolve => setTimeout(resolve, 1000))
    ]).catch(() => {})
  ));
  if (reload && ownerId !== null) await chrome.tabs.reload(ownerId);
  if (ownerId !== null) await moveRecheckToTab(ownerId);
}
// A stop that is still being re-checked follows the monitoring to its new tab.
async function moveRecheckToTab(tabId) {
  const moved = await purchaseSessionStore.update(current =>
    current.status === "stopped" && current.mode === "batch" && current.preflightRetryEligible === true &&
      current.cartAddAttempted !== true && current.tabId !== tabId ? { ...current, tabId } : null);
  if (moved.ok) scheduleSoldOutRecheck();
}
async function setMonitorOwner(tabId, options = {}) {
  return runMonitorOwnerTransition(() => applyMonitorOwner(tabId, options));
}
async function transferMonitorOwner(excludedTabId = null, expectedOwnerTabId = excludedTabId) {
  return runMonitorOwnerTransition(async () => {
    const state = await chrome.storage.local.get(["enabled", "dailyConfirmedDate", "purchaseSession", "monitorOwnerTabId"]);
    const purchaseSession = state.purchaseSession || { status: "idle" };
    if (!canTransferMonitorOwner({
      enabled: state.enabled,
      dailyConfirmedDate: state.dailyConfirmedDate,
      today: japanDate(),
      purchaseStatus: purchaseSession.status,
      ownerTabId: state.monitorOwnerTabId,
      excludedTabId: expectedOwnerTabId
    })) return false;
    const tabs = await chrome.tabs.query({ url: "https://www.mellojoyjapan.com/" });
    const checkoutTabId = globalThis.MellojoyPurchaseSessionRecoveryUtils.checkoutTabId(purchaseSession);
    const next = selectMonitorOwnerTab(tabs.filter(tab => tab.id !== checkoutTabId && tab.incognito !== true), excludedTabId);
    await applyMonitorOwner(next?.id ?? null, { reload: Boolean(next?.id) });
    return true;
  });
}
// Closing the shop tab ends a purchase that was still in progress there. Without this the session
// would stay "in progress" forever and block every later purchase.
async function stopPurchaseOfClosedTab(tabId) {
  const recovery = globalThis.MellojoyPurchaseSessionRecoveryUtils;
  const reason = "The shop tab was closed while a purchase was in progress. Check the shop's cart and your orders, then unlock.";
  const result = await purchaseSessionStore.update(async current => {
    if (current.tabId !== tabId || !recovery.isActiveStatus(current.status)) return null;
    await markCartAddAttemptUncertainForSession(current, reason);
    return { ...current, status: "stopped", reason, preflightRetryEligible: false, updatedAt: Date.now() };
  }, { extraState: { status: "Purchase needs review" } });
  if (!result.ok) return false;
  await chrome.alarms.clear(CHECKOUT_NAVIGATION_TIMEOUT_ALARM);
  notify("Purchase interrupted", reason).catch(() => {});
  notifyDiscordEvent("purchase-failed", "Shop tab closed during a purchase", reason,
    "tab-closed|" + String(result.previousSession.startedAt || tabId)).catch(() => {});
  return true;
}
chrome.tabs.onRemoved.addListener(tabId => {
  stopPurchaseOfClosedTab(tabId).catch(() => {}).then(() => transferMonitorOwner(tabId, tabId)).catch(() => {});
});
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (!changeInfo.url) return;
  chrome.storage.local.get(["monitorOwnerTabId", "purchaseSession"]).then(async ({ monitorOwnerTabId, purchaseSession = { status: "idle" } }) => {
    if (monitorOwnerTabId !== tabId || ["opening-product", "adding-to-cart", "checking-cart", "checkout-opening"].includes(purchaseSession.status)) return;
    let url;
    try { url = new URL(changeInfo.url); } catch { return; }
    if (url.origin !== "https://www.mellojoyjapan.com" || url.pathname !== "/") {
      await transferMonitorOwner(tabId, tabId);
    }
  }).catch(() => {});
});
// Watchdog: the monitoring tab reports every poll (success or failure). If those reports stop
// during the monitoring window, reload or reopen the shop tab and warn on Discord, instead of
// failing silently until the next morning.
const MONITOR_WATCHDOG_ALARM = "mellojoy-monitor-watchdog";
let monitorWatchdogRunning = false;
async function resetMonitorWatchdog(graceUntil = 0) {
  await chrome.storage.session.set({
    monitorWatchdog: { heartbeatAt: 0, graceUntil, attempts: 0, gaveUp: false, alerted: false }
  });
}
async function recordMonitorHeartbeat(tabId) {
  const { monitorOwnerTabId } = await chrome.storage.local.get("monitorOwnerTabId");
  if (!Number.isInteger(tabId) || tabId !== monitorOwnerTabId) return;
  const { monitorWatchdog = {} } = await chrome.storage.session.get("monitorWatchdog");
  const wasAlerted = monitorWatchdog.alerted === true;
  await chrome.storage.session.set({
    monitorWatchdog: { ...monitorWatchdog, heartbeatAt: Date.now(), attempts: 0, gaveUp: false, alerted: false }
  });
  if (wasAlerted) {
    addCommunicationLog({ direction: "Monitor", message: "Monitoring recovered: the shop tab is polling again" }).catch(() => {});
    notifyDiscordEvent("monitor-recovered", "Monitoring recovered", "The shop tab is checking for products again.",
      "monitor-recovered|" + Date.now()).catch(() => {});
  }
}
// The monitoring tab never opens in a private window (e.g. the one of the sample checkout recording):
// the cart and the sign-in are different there.
async function createMonitorTab(active) {
  const url = "https://www.mellojoyjapan.com/";
  const created = await chrome.tabs.create({ url, active });
  if (created.incognito !== true) return created;
  await chrome.tabs.remove(created.id).catch(() => {});
  const normal = (await chrome.windows.getAll({ windowTypes: ["normal"] })).find(item => item.incognito !== true);
  if (normal) return chrome.tabs.create({ url, active, windowId: normal.id });
  return (await chrome.windows.create({ url, incognito: false })).tabs[0];
}
async function recoverMonitorTab() {
  const { monitorOwnerTabId, purchaseSession } = await chrome.storage.local.get(["monitorOwnerTabId", "purchaseSession"]);
  // Never reload the tab that was sent to checkout; monitoring continues in another tab.
  const checkoutTabId = globalThis.MellojoyPurchaseSessionRecoveryUtils.checkoutTabId(purchaseSession);
  let owner = null;
  if (Number.isInteger(monitorOwnerTabId)) {
    try { owner = await chrome.tabs.get(monitorOwnerTabId); } catch { owner = null; }
  }
  let ownerUrl = null;
  try { ownerUrl = new URL(owner?.url || owner?.pendingUrl || ""); } catch { ownerUrl = null; }
  if (owner && owner.id !== checkoutTabId && ownerUrl?.origin === "https://www.mellojoyjapan.com" && ownerUrl.pathname === "/") {
    await setMonitorOwner(owner.id, { reload: true });
    return "reloaded";
  }
  const tabs = await chrome.tabs.query({ url: "https://www.mellojoyjapan.com/" });
  const existing = tabs.find(tab => Number.isInteger(tab.id) && tab.id !== checkoutTabId && tab.incognito !== true);
  if (existing) {
    await setMonitorOwner(existing.id, { reload: true });
    return "reloaded-other";
  }
  const created = await createMonitorTab(checkoutTabId === null);
  await setMonitorOwner(created.id);
  return "opened";
}
async function runMonitorWatchdog() {
  if (monitorWatchdogRunning) return;
  // Cheap clock check first: outside the monitoring window there is nothing to watch.
  const win = await loadMonitorWindow();
  if (!monitorWindowUtils.isInWindow(win, japanClock())) return;
  monitorWatchdogRunning = true;
  try {
    const state = await chrome.storage.local.get([
      "enabled", "dailyConfirmedDate", "lastAutoStartDate", "purchaseSession"
    ]);
    // The validated window, never a raw stored value.
    state.monitorStart = win.start;
    state.monitorEnd = win.end;
    const { monitorWatchdog = {} } = await chrome.storage.session.get("monitorWatchdog");
    const decision = MellojoyMonitorWatchdogUtils.decideWatchdogAction({
      now: Date.now(), clock: japanClock(), today: japanDate(), state, ...monitorWatchdog
    });
    if (decision.action === "reset") {
      if (monitorWindowUtils.isAfterWindow(win, japanClock())) await chrome.alarms.clear(MONITOR_WATCHDOG_ALARM);
      return;
    }
    if (decision.action === "none") return;
    const silentSeconds = Number.isFinite(decision.silentForMs) ? Math.round(decision.silentForMs / 1000) : null;
    const silentText = silentSeconds === null ? "no check since the start" : "no check for " + silentSeconds + " s";
    if (decision.action === "give-up") {
      await chrome.storage.session.set({ monitorWatchdog: { ...monitorWatchdog, gaveUp: true, alerted: true } });
      addCommunicationLog({ direction: "Monitor", message: "Monitoring stalled and could not be recovered (" + silentText + ")" }).catch(() => {});
      notifyDiscordEvent("monitor-alert", "Monitoring stalled – could not recover",
        "The shop tab stopped checking (" + silentText + ") and " + MellojoyMonitorWatchdogUtils.MAX_RECOVERY_ATTEMPTS +
        " automatic restarts did not help. Please check the PC and the shop tab.",
        "monitor-gave-up|" + japanDate()).catch(() => {});
      await notify("Mellojoy monitoring stalled", "Automatic restarts did not help. Please check the shop tab.");
      return;
    }
    await chrome.storage.session.set({ monitorWatchdog: {
      ...monitorWatchdog, attempts: decision.attempt, alerted: true,
      graceUntil: Date.now() + MellojoyMonitorWatchdogUtils.START_GRACE_MS
    } });
    const attemptText = "attempt " + decision.attempt + "/" + MellojoyMonitorWatchdogUtils.MAX_RECOVERY_ATTEMPTS;
    // Warn first: the restart itself may take a while if the tab is frozen.
    const checkoutTabId = globalThis.MellojoyPurchaseSessionRecoveryUtils.checkoutTabId(state.purchaseSession);
    notifyDiscordEvent("monitor-alert", "Monitoring stalled – " + silentText, checkoutTabId === null
      ? "Restarting the shop tab automatically (" + attemptText + ")."
      : "Continuing in another shop tab (" + attemptText + "). Your shop tab is not touched.", "monitor-stalled|" + Date.now()).catch(() => {});
    let outcome;
    try { outcome = await recoverMonitorTab(); } catch (error) { outcome = "failed: " + String(error?.message || error); }
    addCommunicationLog({ direction: "Monitor", message: "Monitoring stalled (" + silentText + "), " + attemptText + ": " + outcome }).catch(() => {});
    if (outcome.startsWith("failed")) {
      notifyDiscordEvent("monitor-alert", "Monitoring restart failed", outcome + " (" + attemptText + ").",
        "monitor-restart-failed|" + Date.now()).catch(() => {});
    }
  } finally {
    monitorWatchdogRunning = false;
  }
}
// 1 s checks while the worker is awake (poll reports keep it awake); the 30 s alarm wakes it
// again if Chrome suspended the worker because the reports stopped.
if (typeof setInterval === "function") setInterval(() => {
  runMonitorWatchdog().catch(() => {});
  runMonitorTick().catch(() => {});
}, 1000);
// Chrome slows timers in a hidden or covered tab down to one per minute. Messages are not slowed
// down, so the worker gives the monitoring tab its 1 s beat; the tab uses it only while hidden.
async function runMonitorTick() {
  const win = await loadMonitorWindow();
  if (!monitorWindowUtils.isInWindow(win, japanClock())) return;
  const lockKey = globalThis.MellojoyCartAddUncertaintyUtils.STORAGE_KEY;
  const { enabled, dailyConfirmedDate, monitorOwnerTabId, purchaseSession, [lockKey]: cartAddAttemptLock } =
    await chrome.storage.local.get(["enabled", "dailyConfirmedDate", "monitorOwnerTabId", "purchaseSession", lockKey]);
  if (!enabled || dailyConfirmedDate !== japanDate()) return;
  const recovery = globalThis.MellojoyPurchaseSessionRecoveryUtils;
  if (recovery.isInterruptedPreflight(purchaseSession, cartAddAttemptLock, Date.now())) await resumeInterruptedPreflight();
  if (Number.isInteger(monitorOwnerTabId)) await chrome.tabs.sendMessage(monitorOwnerTabId, { type: "MONITOR_TICK" });
}
// Nothing was sent to the cart: leave "adding-to-cart" (which also refuses a late cart add of the old
// attempt) and check the same products again.
async function resumeInterruptedPreflight() {
  const lockKey = globalThis.MellojoyCartAddUncertaintyUtils.STORAGE_KEY;
  const result = await purchaseSessionStore.update(async current => {
    const { [lockKey]: lock } = await chrome.storage.local.get(lockKey);
    if (!globalThis.MellojoyPurchaseSessionRecoveryUtils.isInterruptedPreflight(current, lock, Date.now())) return null;
    const at = Date.now();
    return {
      ...current, status: "stopped", reason: "The product check was interrupted. Nothing was added to the cart.",
      preflightRetryEligible: true, soldOutRecheck: false, dataRecheck: true, preflightRetryAt: at, updatedAt: at,
      transientRecheckCount: Number(current.transientRecheckCount || 0) + 1,
      preflightFailureKinds: (current.batchCandidates || []).map(item => ({ code: item.code, failureKind: "product-data-unavailable" }))
    };
  });
  if (!result.ok) return;
  addCommunicationLog({ direction: "Re-check", message: "The product check was interrupted before any cart add; checking again" }).catch(() => {});
  scheduleSoldOutRecheck();
}
async function startMonitoringForToday() {
  const { enabled, dailyConfirmedDate } = await chrome.storage.local.get(["enabled", "dailyConfirmedDate"]);
  const win = await loadMonitorWindow();
  if (!enabled || dailyConfirmedDate !== japanDate() || !monitorWindowUtils.isInWindow(win, japanClock())) return;
  await chrome.alarms.clear("mellojoy-daily-start");
  await retireEarlierPurchaseSession().catch(error => console.warn("Mellojoy earlier session could not be cleared", error));
  await chrome.storage.local.set({ status: "Monitoring", lastAutoStartDate: japanDate() });
  // The watchdog is a safety net; a failure to arm it must never block the monitoring start.
  try {
    recordRunEvent("monitor-start", "Monitoring started", "The shop tab checks for products until " + win.end + " JST.").catch(() => {});
  await resetMonitorWatchdog(Date.now() + MellojoyMonitorWatchdogUtils.START_GRACE_MS);
    chrome.alarms.create(MONITOR_WATCHDOG_ALARM, { periodInMinutes: 0.5 });
  } catch (error) {
    console.warn("Mellojoy monitor watchdog could not be armed", error);
  }
  // New products are looked for first on the shop's top page; the final check on the product page stays as before.
  const { purchaseSession: savedSession } = await chrome.storage.local.get("purchaseSession");
  const checkoutTabId = globalThis.MellojoyPurchaseSessionRecoveryUtils.checkoutTabId(savedSession);
  const tabs = (await chrome.tabs.query({ url: "https://www.mellojoyjapan.com/" })).filter(tab => tab.id !== checkoutTabId && tab.incognito !== true);
  if (!tabs.length) {
    const created = await createMonitorTab(checkoutTabId === null);
    await setMonitorOwner(created.id);
  } else {
    const owner = tabs.find(tab => Number.isInteger(tab.id));
    await setMonitorOwner(owner?.id ?? null, { reload: Boolean(owner?.id) });
  }
  await notify("Quick Purchase: monitoring started", "Checking the Mellojoy Japan shop with today's armed settings.");
}
// Run history: every notable event of the day is kept per JST day, whether or not Discord is set up.
let runHistoryQueue = Promise.resolve();
function recordRunEvent(event, title, message, options = {}) {
  if (!globalThis.MellojoyRunHistoryUtils) return Promise.resolve();
  runHistoryQueue = runHistoryQueue.catch(() => {}).then(async () => {
    const { runHistory = [] } = await chrome.storage.local.get("runHistory");
    const next = MellojoyRunHistoryUtils.appendRunEvent(runHistory, {
      event, title, message, increment: options.increment
    });
    if (next !== runHistory) await chrome.storage.local.set({ runHistory: next });
  });
  return runHistoryQueue;
}
let discordNotificationQueue = Promise.resolve();
// Wake-up alarm: a looping sound from an offscreen document until the user says "I'm awake".
const wakeAlarmUtils = globalThis.MellojoyWakeAlarmUtils;
const WAKE_ALARM_STOP_ALARM = "mellojoy-wake-alarm-stop";
const WAKE_ALARM_NOTIFICATION_ID = "mellojoy-wake-alarm";
const WAKE_ALARM_DOCUMENT = "offscreen-alarm.html";
let wakeAlarmQueue = Promise.resolve();
async function ensureWakeAlarmDocument() {
  const url = chrome.runtime.getURL(WAKE_ALARM_DOCUMENT);
  if (typeof chrome.runtime.getContexts === "function") {
    const contexts = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"], documentUrls: [url] });
    if (contexts.length) return;
  }
  try {
    await chrome.offscreen.createDocument({
      url: WAKE_ALARM_DOCUMENT, reasons: ["AUDIO_PLAYBACK"],
      justification: "Plays the wake-up alarm the user switched on for the night-time release."
    });
  } catch (error) {
    if (!/single offscreen|already/i.test(String(error?.message || error))) throw error;
  }
}
function sendToWakeAlarmDocument(type, extra = {}) {
  return chrome.runtime.sendMessage({ target: "wake-alarm-offscreen", type, ...extra });
}
function triggerWakeAlarm(trigger, key, title, detail, { test = false } = {}) {
  const task = wakeAlarmQueue.catch(() => {}).then(async () => {
    const stored = await chrome.storage.local.get([wakeAlarmUtils.SETTINGS_KEY, wakeAlarmUtils.STATE_KEY, "purchaseSession"]);
    // After "Take over" the user is awake and at the shop tab.
    if (!test && globalThis.MellojoyPurchaseSessionRecoveryUtils.isTakenOver(stored.purchaseSession)) {
      return { ok: false, ring: false, reason: "user-took-over" };
    }
    const settings = wakeAlarmUtils.normalizeSettings(stored[wakeAlarmUtils.SETTINGS_KEY]);
    const state = stored[wakeAlarmUtils.STATE_KEY] || {};
    const decision = wakeAlarmUtils.decideRing({ settings, state, trigger, key, date: japanDate(), now: Date.now(), test });
    if (!decision.ring) return { ok: false, ...decision };
    let sound;
    try {
      await ensureWakeAlarmDocument();
      sound = await sendToWakeAlarmDocument("PLAY", { volume: settings.volume });
    } catch (error) {
      sound = { ok: false, reason: String(error?.message || error) };
    }
    const now = Date.now();
    await chrome.storage.local.set({ [wakeAlarmUtils.STATE_KEY]: {
      ...state, active: true, test, trigger, key, title: String(title || "").slice(0, 120),
      detail: String(detail || "").slice(0, 400), startedAt: state.active ? state.startedAt : now, updatedAt: now,
      stopAt: decision.stopAt, soundOk: sound?.ok === true,
      soundError: sound?.ok === true ? "" : String(sound?.reason || "no answer from the sound document").slice(0, 160),
      ...(test ? {} : { rungDate: decision.rungDate, rungKeys: decision.rungKeys })
    } });
    await chrome.alarms.create(WAKE_ALARM_STOP_ALARM, { when: decision.stopAt });
    const translate = await loadTranslate();
    chrome.notifications.create(WAKE_ALARM_NOTIFICATION_ID, {
      type: "basic", iconUrl: "icon.svg", title: translate("Wake up: " + String(title || "Quick Purchase")),
      message: translate(String(detail || "Open the extension.")).slice(0, 200), requireInteraction: true, priority: 2,
      buttons: [{ title: translate("I'm awake – stop the alarm") }]
    }).catch(() => {});
    addCommunicationLog({ direction: "Alarm", message: (test ? "Wake-up alarm test" : "Wake-up alarm: " + title) +
      (sound?.ok === true ? "" : " (sound failed: " + String(sound?.reason || "unknown").slice(0, 80) + ")") }).catch(() => {});
    return { ok: true, ...decision, soundOk: sound?.ok === true };
  });
  wakeAlarmQueue = task;
  return task;
}
function stopWakeAlarm(reason = "acknowledged") {
  const task = wakeAlarmQueue.catch(() => {}).then(async () => {
    await chrome.alarms.clear(WAKE_ALARM_STOP_ALARM);
    try { await sendToWakeAlarmDocument("STOP"); } catch {}
    try { await chrome.offscreen.closeDocument(); } catch {}
    chrome.notifications.clear(WAKE_ALARM_NOTIFICATION_ID).catch(() => {});
    const state = (await chrome.storage.local.get(wakeAlarmUtils.STATE_KEY))[wakeAlarmUtils.STATE_KEY] || {};
    if (state.active) {
      await chrome.storage.local.set({ [wakeAlarmUtils.STATE_KEY]: { ...state, active: false, stoppedAt: Date.now(), stopReason: reason } });
      if (!state.test) addCommunicationLog({ direction: "Alarm", message: "Wake-up alarm stopped: " + reason }).catch(() => {});
    }
    return { ok: true };
  });
  wakeAlarmQueue = task;
  return task;
}
chrome.notifications?.onButtonClicked?.addListener(id => {
  if (id === WAKE_ALARM_NOTIFICATION_ID) stopWakeAlarm("acknowledged in the notification").catch(() => {});
});
chrome.notifications?.onClicked?.addListener(id => {
  if (id === WAKE_ALARM_NOTIFICATION_ID) stopWakeAlarm("acknowledged in the notification").catch(() => {});
});
chrome.notifications?.onClosed?.addListener((id, byUser) => {
  if (id === WAKE_ALARM_NOTIFICATION_ID && byUser) stopWakeAlarm("notification dismissed").catch(() => {});
});
chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === WAKE_ALARM_STOP_ALARM) stopWakeAlarm("time limit reached").catch(() => {});
});
// Rings the moment a purchase becomes real: the product data confirmed the stock and the cart add is about
// to be sent, or checkout is requested. Once per purchase; never waited for, so the purchase is not slowed down.
function wakeAlarmForPurchase(trigger, session, title, detail) {
  if (typeof triggerWakeAlarm !== "function") return;
  triggerWakeAlarm(trigger, "purchase|" + String(session?.startedAt || session?.tabId || "session"), title, detail).catch(() => {});
}
// Events that wake the user up (see wake-alarm-utils.js). Manual records come from the user, who is awake.
function wakeAlarmTriggerForEvent(event, identity) {
  const id = String(identity || "");
  if (event === "variant-in-stock") return { trigger: "inStock", key: "in-stock" };
  if (event === "checkout-reached") return { trigger: "checkout", key: "checkout-arrived" };
  if (event === "purchase-failed" && !id.startsWith("purchase-failed-manual|")) return { trigger: "needsYou", key: "needs-you" };
  if (event === "monitor-alert" && (id.startsWith("monitor-gave-up|") || id.startsWith("monitor-blocked|"))) {
    return { trigger: "monitor", key: "monitor-failed" };
  }
  return null;
}
async function notifyDiscordEvent(event, title, message, identity = "session", options = {}) {
  recordRunEvent(event, title, message, options).catch(() => {});
  const wake = wakeAlarmTriggerForEvent(event, identity);
  if (wake) triggerWakeAlarm(wake.trigger, wake.key, title, message).catch(() => {});
  discordNotificationQueue = discordNotificationQueue.catch(() => {}).then(async () => {
    const { discordWebhookUrl = "", discordNotificationPreferences = null } =
      await chrome.storage.local.get(["discordWebhookUrl", "discordNotificationPreferences"]);
    if (!MellojoyDiscordWebhookUtils.shouldNotifyEvent(discordNotificationPreferences, event)) {
      return { ok: false, skipped: "disabled" };
    }
    if (!discordWebhookUrl) return { ok: false, skipped: "not-configured" };
    const dedupeKey = [String(event || "event"), String(identity || "session")].join("|").slice(0, 300);
    const stored = await chrome.storage.session.get("discordNotificationDedupe");
    const now = Date.now();
    const claim = MellojoyDiscordWebhookUtils.claimNotificationDedupe(stored.discordNotificationDedupe, dedupeKey, now);
    if (!claim.claimed) return { ok: false, skipped: "duplicate" };
    await chrome.storage.session.set({ discordNotificationDedupe: claim.entries });
    const result = await MellojoyDiscordWebhookUtils.sendEventWebhook(discordWebhookUrl, { label: event, title, message }, fetch, await loadTranslate());
    if (!result.ok) {
      const retryEntries = { ...claim.entries, [dedupeKey]: now - (12 * 60 * 60 * 1000 - 60 * 1000) };
      await chrome.storage.session.set({ discordNotificationDedupe: retryEntries });
    }
    return result;
  });
  return discordNotificationQueue;
}
// Publishes every product that switches to "available" on the shop pages, independent of the
// purchase priority slots. Runs after the purchase route has been started and never blocks it.
let discordStockNotificationQueue = Promise.resolve();
async function verifyStockInTab(tabId, items) {
  if (!Number.isInteger(tabId)) return null;
  try {
    const response = await Promise.race([
      chrome.tabs.sendMessage(tabId, { type: "VERIFY_STOCK", urls: items.map(item => String(item.url || "")) }),
      new Promise(resolve => setTimeout(() => resolve(null), 4000 + items.length * 6000))
    ]);
    return response?.ok && Array.isArray(response.results) ? response.results : null;
  } catch {
    return null;
  }
}
// Rings the wake alarm when the shop's product data lists the exact Variant ID of a priority slot as
// available. Covers parent product cards and "unknown" page labels, where the page cannot tell.
async function wakeAlarmForVerifiedPriorityStock(results) {
  if (typeof triggerWakeAlarm !== "function" || !Array.isArray(results)) return false;
  const availableIds = new Set(results.filter(result => result?.ok && Array.isArray(result.availableVariantIds))
    .flatMap(result => result.availableVariantIds.map(Number)).filter(id => id > 0));
  if (!availableIds.size) return false;
  const { prioritySlots = [], candidates = [], detectionOnlyMode = false } =
    await chrome.storage.local.get(["prioritySlots", "candidates", "detectionOnlyMode"]);
  const selected = prioritySlots.map(slot => typeof slot === "string" ? slot : slot?.variantCode).filter(Boolean)
    .map(code => candidates.find(item => item.code === code))
    .filter(item => item && availableIds.has(Number(item.variantId)));
  if (!selected.length) return false;
  await triggerWakeAlarm("inStock", "in-stock", "Priority product in stock",
    selected.slice(0, 3).map(item => [item.code, item.name, item.variantName].filter(Boolean).join(" ")).join("\n") +
    "\n(Confirmed by the shop's product data.)" +
    (detectionOnlyMode ? "\n(Detection-only test mode: nothing is bought.)" : ""));
  return true;
}
function notifyDiscordStockAvailability(items, tabId = null) {
  discordStockNotificationQueue = discordStockNotificationQueue.catch(() => {}).then(async () => {
    const utils = globalThis.MellojoyDiscordWebhookUtils;
    const normalizeUrl = url => MellojoyDiscoveryUtils.normalizeProductUrl(url);
    const { discordStockStates = {} } = await chrome.storage.session.get("discordStockStates");
    const selection = utils.selectNewlyInStockItems(items, discordStockStates, normalizeUrl);
    await chrome.storage.session.set({ discordStockStates: selection.states });
    if (!selection.newlyInStock.length) return { ok: true, notified: 0 };
    // Confirm each candidate with the shop's public Product JSON (read-only, from the shop tab).
    const candidates = selection.newlyInStock.slice(0, 10);
    const results = await verifyStockInTab(tabId, candidates);
    const toNotify = [];
    const recheckKeys = [];
    for (const [index, item] of candidates.entries()) {
      const result = results?.[index];
      if (result?.ok && result.available === true) {
        toNotify.push({ ...item, stockNote: "✓ verified in stock" +
          (result.availableVariants?.length ? ": " + result.availableVariants.join(", ") : "") });
      } else if (result?.ok && result.available === false) {
        recheckKeys.push(utils.stockItemKey(item, normalizeUrl));
      } else {
        toNotify.push({ ...item, stockNote: "⚠ not verified (" + (result?.reason || "shop tab did not answer") + ")" });
      }
    }
    for (const item of selection.newlyInStock.slice(10)) toNotify.push({ ...item, stockNote: "⚠ not verified (too many at once)" });
    if (recheckKeys.length) {
      const { discordStockStates: current = {} } = await chrome.storage.session.get("discordStockStates");
      for (const key of recheckKeys) if (key) current[key] = { state: "recheck", at: Date.now() };
      await chrome.storage.session.set({ discordStockStates: current });
      addCommunicationLog({ direction: "Stock", message: "Listed as in stock but Product JSON says unavailable: " + recheckKeys.length }).catch(() => {});
    }
    wakeAlarmForVerifiedPriorityStock(results).catch(() => {});
    if (!toNotify.length) return { ok: true, notified: 0 };
    const verifiedCount = toNotify.filter(item => item.stockNote.startsWith("✓")).length;
    const messages = utils.formatStockMessages(toNotify);
    const notifiedAt = Date.now();
    const sent = [];
    for (const [index, text] of messages.entries()) {
      const suffix = messages.length > 1 ? " (" + (index + 1) + "/" + messages.length + ")" : "";
      sent.push(await notifyDiscordEvent("stock-available",
        toNotify.length + (toNotify.length === 1 ? " product" : " products") + " in stock" +
          (verifiedCount === toNotify.length ? " (verified)" : "") + suffix,
        text, "stock|" + notifiedAt + "|" + index, { increment: index === 0 ? toNotify.length : 0 }));
    }
    addCommunicationLog({ direction: "Stock", message: "In stock: " + toNotify.map(item => item.code || item.url).join(", ") }).catch(() => {});
    return { ok: sent.every(result => result?.ok), notified: toNotify.length };
  });
  return discordStockNotificationQueue;
}
async function notify(title, message) {
  try {
    const translate = await loadTranslate();
    await chrome.notifications.create({ type: "basic", iconUrl: "icon.svg", title: translate(title), message: translate(message) });
  } catch {}
}
chrome.runtime.onInstalled.addListener(async () => {
  await sanitizeStoredCheckoutProgressDiagnostics();
  const current = await chrome.storage.local.get([...Object.keys(DEFAULTS), "candidates", "candidatesSeeded"]);
  const missing = {};
  for (const [key, value] of Object.entries(DEFAULTS)) if (current[key] === undefined) missing[key] = value;
  if (Object.keys(missing).length) await chrome.storage.local.set(missing);
  const catalogResponse = await fetch(chrome.runtime.getURL("catalog.json"));
  const catalogSeed = await catalogResponse.json();
  const catalogByCode = new Map(catalogSeed.map(item => [item.code, item]));
  // Migrate only Variant IDs added in code, keeping the user's purchase settings, priorities and manual fields.
  const sourceCandidates = Array.isArray(current.candidates) && current.candidates.length
    ? current.candidates : catalogSeed;
  let candidatesChanged = !current.candidatesSeeded || !Array.isArray(current.candidates) ||
    current.candidates.length !== sourceCandidates.length;
  const migratedCandidates = sourceCandidates.map(candidate => {
    const catalogItem = catalogByCode.get(candidate.code);
    if (!catalogItem?.variantId || Number(candidate.variantId) === Number(catalogItem.variantId)) return candidate;
    candidatesChanged = true;
    return { ...candidate, variantId: catalogItem.variantId };
  });
  if (candidatesChanged) {
    await chrome.storage.local.set({ candidates: migratedCandidates, candidatesSeeded: true });
  }
  await chrome.alarms.clear("mellojoy-minute-check");
  if (current.enabled) await scheduleDailyStart(true);
  await reconcileProductJsonCollectionAlarm("extension-installed");
});
chrome.runtime.onStartup.addListener(async () => {
  await ensurePerformanceMetricDay();
  await sanitizeStoredCheckoutProgressDiagnostics();
  await chrome.alarms.clear("mellojoy-minute-check");
  await scheduleDailyStart(true);
  await reconcileProductJsonCollectionAlarm("browser-startup");
});
let communicationLogQueue = Promise.resolve();
// Held from the start of a purchase until checkout is requested or the purchase stops, at most this long.
const LOG_HOLD_MAX_MS = 3000;
globalThis.MellojoyLogWriteGate = globalThis.MellojoyPurchaseSessionQueueUtils.createWriteGate();
let pageComparisonMetricQueue = Promise.resolve();
let productJsonSnapshotQueue = Promise.resolve();
let productPageHtmlSnapshotQueue = Promise.resolve();
// Serialise detections that arrive together, so several tabs or DOM events cannot start a purchase twice.
let detectionQueue = Promise.resolve();
// Record each "detected but no priority match" state once, so the log does not grow every second.
const detectionDecisionAuditFingerprints = new Set();
const variantConflictLogKeys = new Set();
// After a sold-out-only stop the shop page may never change again (a parent product card stays
// "available" while another variant is in stock), so the background re-checks by itself.
let soldOutRecheckTimer = null;
function scheduleSoldOutRecheck(delayMs = globalThis.MellojoyBackgroundDetectionDecisionUtils.SOLD_OUT_RECHECK_MS) {
  if (soldOutRecheckTimer) clearTimeout(soldOutRecheckTimer);
  soldOutRecheckTimer = setTimeout(() => {
    soldOutRecheckTimer = null;
    const task = detectionQueue.then(() => runSoldOutRecheck());
    detectionQueue = task.catch(() => {});
  }, delayMs + 50);
}
async function runSoldOutRecheck() {
  const { purchaseSession } = await chrome.storage.local.get("purchaseSession");
  if (purchaseSession?.status !== "stopped" ||
      (purchaseSession.soldOutRecheck !== true && purchaseSession.dataRecheck !== true)) return false;
  const waitMs = Number(purchaseSession.preflightRetryAt || 0) +
    globalThis.MellojoyBackgroundDetectionDecisionUtils.recheckDelayMs(purchaseSession) - Date.now();
  if (waitMs > 0) { scheduleSoldOutRecheck(waitMs); return false; }
  let tab = null;
  try { tab = await chrome.tabs.get(Number(purchaseSession.tabId)); } catch { return false; }
  const now = Date.now();
  // Re-sends what the shop page showed for these products; handleDetections re-applies every gate
  // (armed, today confirmed, inside the window, owner tab, no cart-add lock, strict matching).
  // recheckItems holds every product of this run that is still open, not only those of the last check.
  const watched = Array.isArray(purchaseSession.recheckItems) && purchaseSession.recheckItems.length
    ? purchaseSession.recheckItems : purchaseSession.batchCandidates;
  const items = (Array.isArray(watched) ? watched : [])
    .map(item => ({
      code: String(item.detectedProductCode || ""), name: String(item.name || ""),
      url: String(item.url || ""), variantId: null,
      state: item.detectedState === "available" ? "available" : "unknown",
      isProductPage: false, detectedAt: now, firstDetectedAt: now
    }))
    .filter(item => item.url);
  if (!items.length) return false;
  await handleDetections({ type: "PRODUCT_DETECTIONS", items, sentAt: now, metrics: { source: "sold-out-recheck" } },
    { tab, url: tab.url });
  return true;
}
function addCommunicationLog(entry) {
  // Entries that arrive while a write is running or held are saved together with the next one.
  pendingCommunicationLogs.push({ ...MellojoyPerformanceLogUtils.sanitizeDiagnosticValue(entry), at: Date.now() });
  communicationLogQueue = communicationLogQueue.catch(() => {}).then(async () => {
    await globalThis.MellojoyLogWriteGate?.wait();
    if (!pendingCommunicationLogs.length) return;
    const entries = pendingCommunicationLogs.splice(0);
    const { communicationLogs = [] } = await chrome.storage.local.get("communicationLogs");
    communicationLogs.push(...entries);
    await chrome.storage.local.set({ communicationLogs: communicationLogs.slice(-100) });
  });
  return communicationLogQueue;
}
const pendingCommunicationLogs = [];
async function ensurePerformanceMetricDay() {
  const keys = [MellojoyDailyMetricResetUtils.DATE_KEY, "performanceMetrics", "criticalPerformanceMetrics", "performanceMetricsBytes", "criticalPerformanceMetricsBytes", "performanceMetricsSchemaVersion"];
  const storage = await chrome.storage.local.get(keys);
  const result = MellojoyDailyMetricResetUtils.ensureCurrentDay(storage);
  if (result.changed) await chrome.storage.local.set(result.values);
  return { ...storage, ...result.values };
}
function addPerformanceMetric(metrics) {
  pendingPerformanceMetrics.push({ at: Date.now(), metrics: MellojoyPerformanceLogUtils.sanitizeDiagnosticValue(metrics) });
  communicationLogQueue = communicationLogQueue.catch(() => {}).then(async () => {
    await globalThis.MellojoyLogWriteGate?.wait();
    if (!pendingPerformanceMetrics.length) return;
    const entries = pendingPerformanceMetrics.splice(0);
    let next = await ensurePerformanceMetricDay();
    for (const entry of entries) next = MellojoyPerformanceLogUtils.appendMetric(next, entry);
    await chrome.storage.local.set(next);
  });
  return communicationLogQueue;
}
const pendingPerformanceMetrics = [];
async function stopCheckoutNavigation(reason, failureCode, options = {}) {
  const result = await purchaseSessionStore.update(current => {
    if (current.checkoutPageArrivedAt) return null;
    const stoppedAt = Date.now();
    return {
      ...current, status: "stopped", reason,
      checkoutNavigationFailedAt: stoppedAt, checkoutNavigationFailureCode: failureCode,
      candidateResults: updatePurchaseCandidateResults(current.candidateResults,
        item => ["cart-verified", "checkout-opening"].includes(item.status),
        { status: "checkout-navigation-failed", stage: "checkout", reason }),
      updatedAt: stoppedAt
    };
  }, {
    inQueue: options.inQueue === true, expectedSessionKey: options.expectedSessionKey,
    expectedStatuses: ["checkout-opening"], extraState: { status: "Checkout navigation failed · safety stop" }
  });
  if (!result.ok) return false;
  const purchaseSession = result.previousSession;
  await chrome.alarms.clear(CHECKOUT_NAVIGATION_TIMEOUT_ALARM);
  addCommunicationLog({ direction: "stop", message: reason }).catch(() => {});
  notifyDiscordEvent("purchase-failed", "Safety stop before navigating to Checkout", reason,
    "checkout-navigation-stop|" + String(purchaseSession.startedAt || purchaseSession.tabId || "session")).catch(() => {});
  await notify("Navigation to checkout stopped", reason + " It was not retried automatically. Check the cart and the current page yourself.");
  return true;
}
// Runs every 30 s from the checkout request until checkout, a queue or an error is reported.
async function checkCheckoutNavigation() {
  const { purchaseSession } = await chrome.storage.local.get("purchaseSession");
  if (purchaseSession?.status !== "checkout-opening" || purchaseSession.checkoutPageArrivedAt) return;
  const tab = Number.isInteger(purchaseSession.tabId) ? await chrome.tabs.get(purchaseSession.tabId).catch(() => null) : null;
  const decision = globalThis.MellojoyPurchaseSessionRecoveryUtils.decideCheckoutWait(purchaseSession, tab, Date.now());
  if (decision.action === "stop") {
    await stopCheckoutNavigation(decision.reason, decision.code,
      { expectedSessionKey: purchaseSessionStore.getSessionKey(purchaseSession) });
    return;
  }
  const first = !purchaseSession.checkoutSlowSince;
  const waiting = await purchaseSessionStore.update(current => current.checkoutPageArrivedAt ? null : {
    ...current, checkoutSlowSince: current.checkoutSlowSince || Date.now(), checkoutWaitState: decision.state, updatedAt: Date.now()
  }, { expectedSessionKey: purchaseSessionStore.getSessionKey(purchaseSession), expectedStatuses: ["checkout-opening"],
    extraState: { status: decision.state === "loading" ? "Checkout is still loading" : "Waiting page or checkout open" } });
  if (!waiting.ok) return;
  await chrome.alarms.create(CHECKOUT_NAVIGATION_TIMEOUT_ALARM, { delayInMinutes: 0.5 });
  if (!first) return;
  const title = decision.state === "loading" ? "Checkout is loading slowly" : "The shop shows a waiting page";
  const detail = "Your products are in the cart. Leave the shop tab open and do not reload it; look at it now.";
  notifyDiscordEvent("queue-started", title, detail, "checkout-slow|" + String(purchaseSession.startedAt || purchaseSession.tabId)).catch(() => {});
  // Normally this purchase has already rung; this covers the case that only "needs you" is switched on.
  wakeAlarmForPurchase("needsYou", purchaseSession, title, detail);
  await notify(title, detail);
}
chrome.alarms.onAlarm.addListener(async alarm => {
  if (alarm.name === CHECKOUT_NAVIGATION_TIMEOUT_ALARM) {
    await checkCheckoutNavigation();
    return;
  }
  if (alarm.name === MONITOR_WATCHDOG_ALARM) {
    await runMonitorWatchdog();
    return;
  }
  if (alarm.name !== "mellojoy-daily-start") return;
  const { enabled, dailyConfirmedDate } = await chrome.storage.local.get(["enabled", "dailyConfirmedDate"]);
  if (!enabled || dailyConfirmedDate !== japanDate() || monitorWindowUtils.isAfterWindow(await loadMonitorWindow(), japanClock())) {
    await chrome.alarms.clear("mellojoy-daily-start");
    await chrome.storage.local.set({ enabled: false, status: "Today's run not armed" });
    return;
  }
  await startMonitoringForToday();
});

async function handleDetections(message, sender, backgroundReceivedAt = Date.now()) {
  const backgroundHandlingStartedAt = Date.now();
  const state = await chrome.storage.local.get([
    "enabled", "dailyConfirmedDate", "monitorOwnerTabId", "lastDetections", "candidates",
    "discoveredProducts", "deletedDiscoveries", "discoveryKeywords", "variantMappings", "purchaseSession", "prioritySlots", "detectionOnlyMode",
    globalThis.MellojoyCartAddUncertaintyUtils.STORAGE_KEY
  ]);
  const {
    enabled, candidates = [], lastDetections = {},
    discoveredProducts = [], deletedDiscoveries = [], discoveryKeywords = [], variantMappings = {},
    purchaseSession = { status: "idle" }, prioritySlots = [], detectionOnlyMode = false,
    cartAddAttemptLock = null
  } = state;
  const win = await loadMonitorWindow();
  if (!enabled || state.dailyConfirmedDate !== japanDate() || !monitorWindowUtils.isInWindow(win, japanClock()) ||
      !isAllowedDetectionSender(sender.tab?.url, sender.tab?.id, state.monitorOwnerTabId, purchaseSession)) return;

  if (detectionOnlyMode && purchaseSession.status !== "idle") return;

  const items = (Array.isArray(message.items) ? message.items : [])
    .filter(item => item && typeof item === "object" && !Array.isArray(item))
    .map(item => {
      const officialUrl = MellojoyDiscoveryUtils.normalizeProductUrl(item.url || item.productUrl);
      const officialImageUrl = globalThis.MellojoyThumbnailUtils.isOfficialImageUrl(item.imageUrl)
        ? item.imageUrl : "";
      return { ...item, url: officialUrl, productUrl: officialUrl, imageUrl: officialImageUrl };
    });
  if (message.metrics?.source !== "sold-out-recheck") {
    rememberListingItems(items);
    globalThis.MellojoyCheckoutSample?.offer(items);
  }
  const preflightAttemptedCandidateCodes = Array.isArray(purchaseSession.preflightAttemptedCandidateCodes)
    ? purchaseSession.preflightAttemptedCandidateCodes.map(code => String(code || "").trim().toUpperCase()).filter(Boolean)
    : (Array.isArray(purchaseSession.batchCandidates)
      ? purchaseSession.batchCandidates.map(item => String(item?.code || "").trim().toUpperCase()).filter(Boolean)
      : []);
  const soldOutRecheck = globalThis.MellojoyBackgroundDetectionDecisionUtils
    .isSoldOutRecheckSession(purchaseSession, sender.tab.id, cartAddAttemptLock, Date.now());
  const canReevaluatePreflight = soldOutRecheck || globalThis.MellojoyBackgroundDetectionDecisionUtils
    .canReevaluatePreflightSession(purchaseSession, sender.tab.id, cartAddAttemptLock, 2);
  const decision = globalThis.MellojoyBackgroundDetectionDecisionUtils.decideDetectionAction({
    items: soldOutRecheck ? withWatchedItems(items, purchaseSession) : items, candidates, prioritySlots, variantMappings, purchaseSession, detectionOnlyMode,
    senderTabId: sender.tab.id,
    allowPreflightRetry: canReevaluatePreflight,
    allowSoldOutRecheck: soldOutRecheck,
    // A sold-out re-check looks at the same variants again; other retries only try untried products.
    excludeCandidateCodes: canReevaluatePreflight && !soldOutRecheck ? preflightAttemptedCandidateCodes : []
  });
  const variantConflicts = Array.isArray(decision.diagnostics?.variantConflicts) ? decision.diagnostics.variantConflicts : [];
  for (const conflict of variantConflicts) {
    const key = conflict.code + "|" + conflict.detectedVariantId;
    if (variantConflictLogKeys.has(key)) continue;
    variantConflictLogKeys.add(key);
    addCommunicationLog({
      direction: "Not matched",
      message: "Selected product " + conflict.code + " is on the shop page, but the page points to Variant ID " +
        conflict.detectedVariantId + " instead of the registered " + conflict.registeredVariantId + ". Not bought."
    }).catch(() => {});
  }

  if (decision.kind === "none" && decision.reasonCode && decision.diagnostics) {
    const audit = decision.diagnostics;
    const fingerprint = JSON.stringify({
      reasonCode: decision.reasonCode,
      selectedPriorityCodes: audit.selectedPriorityCodes || [],
      priorityCandidateCodes: audit.priorityCandidateCodes || [],
      detectedProductCodes: audit.detectedProductCodes || [],
      matchedCandidateCodes: audit.matchedCandidateCodes || [],
      priorityCandidatePurchaseFlags: audit.priorityCandidatePurchaseFlags || []
    });
    if (!detectionDecisionAuditFingerprints.has(fingerprint)) {
      detectionDecisionAuditFingerprints.add(fingerprint);
      if (detectionDecisionAuditFingerprints.size > 100) {
        detectionDecisionAuditFingerprints.delete(detectionDecisionAuditFingerprints.values().next().value);
      }
      addPerformanceMetric({
        source: "detection-decision-audit",
        extensionVersion: chrome.runtime?.getManifest?.()?.version || "",
        reasonCode: decision.reasonCode,
        selectedPriorityCodes: audit.selectedPriorityCodes || [],
        priorityCandidateCodes: audit.priorityCandidateCodes || [],
        detectedProductCodes: audit.detectedProductCodes || [],
        matchedCandidateCodes: audit.matchedCandidateCodes || [],
        priorityCandidatePurchaseFlags: audit.priorityCandidatePurchaseFlags || [],
        candidateMatchingMs: decision.candidateMatchingMs
      }).catch(() => {});
    }
  }

  // The page's "available" says something about the selected variant only for an exact match;
  // a parent product card is available as soon as any variant is. Those wait for the product data.
  const pageSaysSelectedInStock = item => item.detectedState === "available" &&
    item.detectionMatchMode !== "parent-code";
  if (typeof triggerWakeAlarm === "function" &&
      (decision.kind === "batch-start" || decision.kind === "detection-only") &&
      decision.batchCandidates.some(pageSaysSelectedInStock)) {
    const inStock = decision.batchCandidates.filter(pageSaysSelectedInStock);
    triggerWakeAlarm("inStock", "in-stock", "Priority product in stock",
      inStock.slice(0, 3).map(item => [item.code, item.name, item.variantName].filter(Boolean).join(" ")).join("\n") +
      (decision.kind === "detection-only" ? "\n(Detection-only test mode: nothing is bought.)" : "")).catch(() => {});
  }
  if (decision.kind === "batch-start" && cartAddAttemptLock) {
    addCommunicationLog({
      direction: "stop",
      message: "No new purchase starts: the previous cart add result is still unconfirmed (attempt " +
        String(cartAddAttemptLock.attemptId || "").slice(0, 12) + ")."
    }).catch(() => {});
    notify("Cart add result needs checking",
      "The previous cart add result is unconfirmed. No new cart add is sent until you check the shop's cart and unlock the purchase in the extension.").catch(() => {});
  } else if (decision.kind === "legacy-stop") {
    const stoppedAt = Date.now();
    const stopped = await purchaseSessionStore.update(current => ({
      ...current,
      status: "stopped",
      reason: "A single-product purchase session from an older version was found and stopped, because it skipped the safety checks. Start again from a new monitoring session.",
      updatedAt: stoppedAt
    }), {
      expectedSessionKey: purchaseSessionStore.getSessionKey(purchaseSession),
      expectedTabId: sender.tab.id,
      expectedStatuses: ["opening-product"],
      extraState: { status: "Old single-product session stopped" }
    });
    if (stopped.ok) {
      addCommunicationLog({ direction: "stop", message: "Old single-product purchase session stopped (the batch purchase path is required now)" }).catch(() => {});
      await notify("Old single-product purchase stopped", "Old purchase steps without safety checks are not run. Check the page and the cart, then start again from a new monitoring session.");
    }
  } else if (decision.kind === "detection-only") {
    const batchCandidates = decision.batchCandidates;
    const testRun = {
      at: Date.now(),
      source: message.metrics?.source || "unknown",
      sourcePages: Array.isArray(message.metrics?.sourcePages) ? message.metrics.sourcePages : [],
      sourceSnapshotCount: Number(message.metrics?.sourceSnapshotCount) || 0,
      sourceSnapshotAgeMs: Number.isFinite(message.metrics?.sourceSnapshotAgeMs) ? message.metrics.sourceSnapshotAgeMs : null,
      mergeWindowMs: Number(message.metrics?.mergeWindowMs) || 0,
      initialMergeFallback: message.metrics?.initialMergeFallback === true,
      candidates: batchCandidates.map(item => ({
        code: item.code, name: item.name, variantName: item.variantName || "",
        url: item.url, variantId: item.variantId || null, detectedState: item.detectedState
      }))
    };
    const { detectionTestRuns = [] } = await chrome.storage.local.get("detectionTestRuns");
    await chrome.storage.local.set({
      detectionTestRuns: [...detectionTestRuns, testRun].slice(-100),
      status: "Detection test: candidates recorded (no purchase)"
    });
    addCommunicationLog({
      direction: "Detection test",
      message: "Merged candidates " + batchCandidates.length + ": " +
        (batchCandidates.map(item => item.code).join(" / ") || "no match with priority products") +
        " / source " + testRun.sourcePages.join("+")
    }).catch(() => {});
    addPerformanceMetric({
      source: "detection-only-test",
      candidateCount: batchCandidates.length,
      candidateCodes: batchCandidates.map(item => item.code),
      candidateVariantIds: batchCandidates.map(item => item.variantId || null),
      sourcePages: testRun.sourcePages,
      sourceSnapshotCount: testRun.sourceSnapshotCount,
      sourceSnapshotAgeMs: testRun.sourceSnapshotAgeMs,
      mergeWindowMs: testRun.mergeWindowMs,
      initialMergeFallback: testRun.initialMergeFallback
    }).catch(() => {});
  } else if (decision.kind === "batch-start") {
    globalThis.MellojoyLogWriteGate?.hold(LOG_HOLD_MAX_MS);
    const batchCandidates = decision.batchCandidates;
    const uniqueMatches = decision.matches;
    const candidateMatchingMs = decision.candidateMatchingMs;
    const detectionObservedAt = Math.min(...uniqueMatches.map(match => Number(match.page.inventoryDetectedAt) || Number(match.page.detectedAt) || Date.now()));
    const candidateMatchedAt = Date.now();
    const startedAt = candidateMatchedAt;
    const session = {
      sessionId: crypto.randomUUID(),
      status: "adding-to-cart",
      mode: "batch",
      code: batchCandidates[0].code,
      name: "Batch purchase (" + batchCandidates.length + " products)",
      batchCandidates,
      batchSize: batchCandidates.length,
      candidateResults: batchCandidates.map(item => ({
        code: item.code, name: item.name, variantName: item.variantName || "",
        variantId: Number(item.variantId) || null,
        status: "verifying", stage: "variant-check", updatedAt: startedAt
      })),
      sourceUrl: sender.tab.url || "",
      tabId: sender.tab.id,
      startedAt,
      detectionObservedAt,
      candidateMatchedAt,
      candidateMatchingMs,
      extensionVersion: chrome.runtime?.getManifest?.()?.version || "",
      cartAddAttempted: false,
      // Sold-out re-checks repeat until the window ends and do not use up the retry budget.
      preflightRetryCount: soldOutRecheck ? Number(purchaseSession.preflightRetryCount || 0)
        : canReevaluatePreflight ? Number(purchaseSession.preflightRetryCount || 0) + 1 : 0,
      recheckItems: mergeRecheckItems(canReevaluatePreflight ? purchaseSession : null, batchCandidates),
      transientRecheckCount: canReevaluatePreflight ? Number(purchaseSession.transientRecheckCount || 0) : 0,
      soldOutRecheckCount: soldOutRecheck ? Number(purchaseSession.soldOutRecheckCount || 0) + 1 : 0,
      preflightAttemptedCandidateCodes: [...new Set([
        ...preflightAttemptedCandidateCodes,
        ...batchCandidates.map(item => String(item.code || "").trim().toUpperCase()).filter(Boolean)
      ])],
      preflightRetrySourceSessionId: canReevaluatePreflight ? String(purchaseSession.sessionId || "") : ""
    };
    const sessionSaved = await purchaseSessionStore.update(current =>
      Number(current.userTookOverAt) > 0 ? null : session, {
      expectedSessionKey: purchaseSessionStore.getSessionKey(purchaseSession),
      expectedStatuses: canReevaluatePreflight ? ["stopped"] : ["idle"],
      extraState: { status: "Checking several products at once" }
    });
    if (!sessionSaved.ok) { globalThis.MellojoyLogWriteGate?.release(); return; }
    if (soldOutRecheck) {
      if (session.soldOutRecheckCount === 1 || session.soldOutRecheckCount % 20 === 0) {
        addCommunicationLog({
          direction: "Re-check",
          message: "Re-checking selected variants with fresh product data (check " + session.soldOutRecheckCount + "): " +
            batchCandidates.map(item => item.code).join(" / ")
        }).catch(() => {});
      }
    } else if (canReevaluatePreflight) {
      addCommunicationLog({
        direction: "Re-evaluate",
        message: "The previous pre-check sent no cart add; re-evaluating untried priority products: " +
          batchCandidates.map(item => item.code).join(" / ")
      }).catch(() => {});
      addPerformanceMetric({
        source: "late-priority-candidate-re-evaluation",
        previousSessionId: String(purchaseSession.sessionId || ""),
        previousCandidateCodes: preflightAttemptedCandidateCodes,
        candidateCodes: batchCandidates.map(item => item.code),
        retryCount: session.preflightRetryCount,
        observedAt: Date.now()
      }).catch(() => {});
    }
    try {
      await chrome.tabs.sendMessage(sender.tab.id, {
        type: "START_BATCH_PURCHASE",
        candidates: batchCandidates,
        sessionStartedAt: Number(session.startedAt) || null,
        sessionId: session.sessionId || null,
        purchaseSession: {
          sessionId: session.sessionId,
          status: session.status,
          mode: session.mode,
          startedAt: session.startedAt,
          tabId: session.tabId,
          sourceUrl: session.sourceUrl,
          batchCandidates: session.batchCandidates
        },
        detectionTiming: {
          detectionObservedAt,
          candidateMatchedAt,
          sentAt: Number(message.sentAt) || 0,
          backgroundReceivedAt,
          backgroundHandlingStartedAt,
          candidateMatchingMs,
          candidateMatchedAt: Date.now(),
          detectionSourcePages: Array.isArray(message.metrics?.sourcePages) ? message.metrics.sourcePages : [],
          pageStateObservedAt: Number(message.metrics?.pageStateObservedAt) || 0
        }
      });
    } catch {
      if (soldOutRecheck) {
        // The tab is just being reloaded: nothing was sent, so keep watching instead of giving up.
        const restored = await purchaseSessionStore.update(() => ({ ...purchaseSession, preflightRetryAt: Date.now() }), {
          expectedSessionKey: purchaseSessionStore.getSessionKey(session), expectedStatuses: ["adding-to-cart"]
        });
        if (restored.ok) scheduleSoldOutRecheck();
        return;
      }
      await purchaseSessionStore.update(current => ({
        ...current, status: "error", reason: "Could not start the batch purchase",
        candidateResults: mergePurchaseCandidateResults(current.candidateResults,
          batchCandidates.map(item => ({ code: item.code, status: "error", stage: "start", reason: "Could not reach the product page" })))
      }), {
        expectedSessionKey: purchaseSessionStore.getSessionKey(session), expectedStatuses: ["adding-to-cart"],
        extraState: { status: "要確認" }
      });
      await notify("Could not start the batch purchase", "Check the connection to the shop's top page.");
    }
  }

  // Everything below runs after the purchase route has started and never delays it.
  const registered = new Set(candidates.map(item => item.code));
  const discoveries = MellojoyDiscoveryUtils.removeCatalogDuplicates(discoveredProducts, candidates);
  let discoveriesChanged = discoveries.length !== discoveredProducts.length;
  const deletedDiscoveryKeys = new Set(deletedDiscoveries);
  for (const item of items) {
    const matchedKeywords = MellojoyDiscoveryUtils.matchKeywords(item, discoveryKeywords);
    const officialProductUrl = MellojoyDiscoveryUtils.normalizeProductUrl(item.url || item.productUrl);
    // Code-less products are captured only when a user keyword matches an official product URL.
    if (!item.code && (!matchedKeywords.length || !officialProductUrl)) continue;
    if (MellojoyDiscoveryUtils.findCatalogDuplicate(item, candidates)) continue;
    if (!officialProductUrl) continue;
    const discoveryUrl = officialProductUrl;
    const discoveryKey = String(item.code || "") + "|" + discoveryUrl;
    if (deletedDiscoveryKeys.has(discoveryKey)) continue;
    const index = discoveries.findIndex(old =>
      String(old.code || "") + "|" + String(old.url || "") === discoveryKey
    );
    const previous = index >= 0 ? discoveries[index] : null;
    const nextDiscovery = {
      ...item,
      name: String(item.name || item.productTitle || item.title || "").trim(),
      url: discoveryUrl,
      matchedKeywords,
      catalogMatchCode: registered.has(item.code) ? item.code : "",
      firstSeenAt: previous?.firstSeenAt || Date.now(),
      lastSeenAt: Date.now()
    };
    if (index < 0) {
      discoveries.unshift(nextDiscovery);
      discoveriesChanged = true;
      if (typeof notifyDiscordEvent === "function") {
        notifyDiscordEvent("product-detected", "New product candidate detected",
          [nextDiscovery.code || "(no code)", nextDiscovery.name || "(no name)", nextDiscovery.url].filter(Boolean).join("\n"),
          discoveryKey).catch(() => {});
      }
    } else if (previous.state !== item.state ||
      JSON.stringify(previous.matchedKeywords || []) !== JSON.stringify(matchedKeywords) ||
      previous.name !== nextDiscovery.name) {
      discoveries[index] = nextDiscovery;
      discoveriesChanged = true;
    }
  }
  if (discoveriesChanged) {
    chrome.storage.local.set({ discoveredProducts: discoveries.slice(0, 200) }).catch(() => {});
  }

  if (typeof notifyDiscordStockAvailability === "function") notifyDiscordStockAvailability(items, sender.tab?.id).catch(() => {});

  const imageByCode = new Map(items.filter(item => item.imageUrl && item.code).map(item => [item.code, item.imageUrl]));
  const variantNameByCode = new Map(items.filter(item => item.variantName && item.code).map(item => [item.code, item.variantName]));
  const enrichedCandidates = candidates.map(item => {
    const parentCode = item.parentCode || "";
    const imageUrl = imageByCode.get(item.code) || imageByCode.get(parentCode) || item.imageUrl;
    const variantName = item.variantName || variantNameByCode.get(item.code) || "";
    return (imageUrl && imageUrl !== item.imageUrl) || (variantName && variantName !== item.variantName)
      ? { ...item, imageUrl, variantName } : item;
  });
  if (enrichedCandidates.some((item, index) => item !== candidates[index])) {
    chrome.storage.local.set({ candidates: enrichedCandidates }).catch(() => {});
  }

  const relevant = items.filter(item => registered.has(item.code));
  const fresh = relevant.filter(item =>
    !lastDetections[item.code] ||
    lastDetections[item.code].url !== item.url ||
    lastDetections[item.code].state !== item.state
  );
  if (fresh.length) {
    const next = { ...lastDetections };
    for (const item of fresh) {
      next[item.code] = { url: item.url, seenAt: Date.now(), available: item.available, state: item.state };
    }
    chrome.storage.local.set({ lastDetections: next }).catch(() => {});
    const freshTitle = fresh.some(item => item.state === "available")
      ? "Priority product detected" : "Priority product page detected";
    const freshMessage = fresh.slice(0, 3).map(item => item.code + " " + item.name).join("\n");
    notify(freshTitle, freshMessage).catch(() => {});
    for (const item of fresh.slice(0, 3)) {
      if (typeof notifyDiscordEvent === "function") {
        notifyDiscordEvent("product-detected",
          fresh.some(entry => entry.state === "available") ? "Priority product detected" : "Priority product page detected",
          item.code + " " + item.name,
          item.code + "|" + String(item.url || "")).catch(() => {});
      }
    }
  }
}
// The shop tab reports a product only when it changes. A product that appears while another one is
// being checked would be lost, so the latest state of each listed product is kept for the re-checks.
const latestListingItems = new Map();
function listingItemKey(item) { return String(item.code || "") + "|" + String(item.url || "").split("?")[0]; }
function rememberListingItems(items) {
  for (const item of items) {
    if (!item.url || item.isProductPage === true) continue;
    latestListingItems.delete(listingItemKey(item));
    latestListingItems.set(listingItemKey(item), { ...item, seenOn: japanDate() });
  }
  while (latestListingItems.size > 500) latestListingItems.delete(latestListingItems.keys().next().value);
}
// One entry per product still open in this run, in the form runSoldOutRecheck() sends again.
function mergeRecheckItems(previousSession, batchCandidates) {
  const previous = previousSession?.recheckItems?.length ? previousSession.recheckItems : previousSession?.batchCandidates;
  const merged = new Map();
  for (const item of [...(Array.isArray(previous) ? previous : []), ...batchCandidates]) {
    if (!item?.code || !item.url) continue;
    merged.set(item.code, {
      code: item.code, detectedProductCode: item.detectedProductCode || "", name: item.name || "",
      url: item.url, detectedState: item.detectedState || "unknown"
    });
  }
  return [...merged.values()];
}
// Items for a re-check: what was just reported, the products already being watched, and products that
// appeared in the meantime. Every item still passes the strict matching and the product data check.
function withWatchedItems(items, session) {
  const now = Date.now();
  const watched = mergeRecheckItems(session, []).map(item => ({
    code: item.detectedProductCode, name: item.name, url: item.url, variantId: null,
    state: item.detectedState === "available" ? "available" : "unknown", isProductPage: false
  }));
  const today = japanDate();
  const seen = [...latestListingItems.values()].filter(item => item.seenOn === today);
  const merged = new Map();
  for (const item of [...items, ...watched, ...seen]) {
    if (!merged.has(listingItemKey(item))) merged.set(listingItemKey(item), { ...item, detectedAt: now, firstDetectedAt: now });
  }
  return [...merged.values()];
}
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "PRODUCT_JSON_SNAPSHOT") {
    const messageReceivedAt = performance.now();
    const task = productJsonSnapshotQueue.then(async () => {
      await globalThis.MellojoyLogWriteGate?.wait();
      const backgroundStartedAt = performance.now();
      const productJsonSnapshotQueueWaitMs = Math.max(0, backgroundStartedAt - messageReceivedAt);
      const storageReadStartedAt = performance.now();
      const state = await chrome.storage.local.get(["enabled", "dailyConfirmedDate", "monitorOwnerTabId", "productJsonSnapshots"]);
      const productJsonSnapshotStorageReadMs = performance.now() - storageReadStartedAt;
      let senderUrl;
      try { senderUrl = new URL(sender.tab?.url || ""); } catch { return { ok: false }; }
      if (!state.enabled || state.dailyConfirmedDate !== japanDate() ||
          !monitorWindowUtils.isInPurchaseWindow(await loadMonitorWindow(), japanClock()) ||
          sender.tab?.id !== state.monitorOwnerTabId || senderUrl.origin !== "https://www.mellojoyjapan.com" || senderUrl.pathname !== "/") return { ok: false };
      const snapshotSanitizeStartedAt = performance.now();
      const snapshot = MellojoyProductJsonSnapshotUtils.sanitizeSnapshotRecord(message.snapshot);
      const productJsonSnapshotSanitizeMs = performance.now() - snapshotSanitizeStartedAt;
      const snapshotMergeStartedAt = performance.now();
      const merged = MellojoyProductJsonSnapshotUtils.mergeSnapshotRecords(state.productJsonSnapshots || [], snapshot);
      const productJsonSnapshotMergeMs = performance.now() - snapshotMergeStartedAt;
      const storageWriteStartedAt = performance.now();
      await chrome.storage.local.set({ productJsonSnapshots: merged.records });
      const productJsonSnapshotStorageWriteMs = performance.now() - storageWriteStartedAt;
      const productJsonSnapshotBackgroundMs = performance.now() - backgroundStartedAt;
      const storedEntry = merged.records.find(record => record?.handle === snapshot.handle);
      const storedVersion = storedEntry?.versions?.find(version => version?.fingerprint === snapshot.fingerprint);
      if (merged.changed) addCommunicationLog({ direction: "Saved", message: "Product JSON saved " + snapshot.title.slice(0, 64) + " / Variant " + snapshot.variants.length + "" }).catch(() => {});
      return { ok: true, changed: merged.changed, productCount: merged.productCount, versionCount: merged.versionCount,
        imageAudit: {
          productJsonSanitizedImagesCount: Array.isArray(snapshot.images) ? snapshot.images.length : null,
          productJsonSanitizedFeaturedImagePresent: Boolean(snapshot.featuredImage),
          productJsonStoredImagesCount: Array.isArray(storedVersion?.images) ? storedVersion.images.length : null,
          productJsonStoredFeaturedImagePresent: Boolean(storedVersion?.featuredImage),
          productJsonSnapshotQueueWaitMs,
          productJsonSnapshotStorageReadMs,
          productJsonSnapshotSanitizeMs,
          productJsonSnapshotMergeMs,
          productJsonSnapshotStorageWriteMs,
          productJsonSnapshotBackgroundMs
        }
      };
    });
    productJsonSnapshotQueue = task.catch(() => {});
    task.then(sendResponse).catch(error => { console.warn("Mellojoy Product JSON snapshot save failed", error); sendResponse({ ok: false }); });
    return true;
  }

  if (message?.type === "PRODUCT_PAGE_HTML_SNAPSHOT") {
    const task = productPageHtmlSnapshotQueue.then(async () => {
      const state = await chrome.storage.local.get([
        "monitorOwnerTabId", "productJsonSnapshots", "productPageHtmlSnapshots"
      ]);
      let senderUrl;
      try { senderUrl = new URL(sender.tab?.url || ""); } catch { return { ok: false }; }
      // Only the content script sends this, after a .js request failed. It must come from the monitor tab and an official product page,
      // and the diagnostics are kept even if the purchase session moves on before saving finishes.
      if (!Number.isInteger(sender.tab?.id) || sender.tab.id !== state.monitorOwnerTabId ||
          senderUrl.origin !== "https://www.mellojoyjapan.com" || !/^\/products\/[^/]+\/?$/.test(senderUrl.pathname)) return { ok: false };
      const snapshot = MellojoyProductPageHtmlUtils.sanitizeSnapshot(message.snapshot);
      const senderHandle = MellojoyProductPageHtmlUtils.getOfficialHandle(senderUrl.href);
      if (!senderHandle || senderHandle !== snapshot.handle) return { ok: false };
      const records = Array.isArray(state.productPageHtmlSnapshots) ? [...state.productPageHtmlSnapshots] : [];
      const index = records.findIndex(item => item?.handle === snapshot.handle);
      if (index >= 0 && Number(records[index].fetchedAt) > snapshot.fetchedAt) return { ok: true, changed: false };
      if (index >= 0) records[index] = snapshot; else records.unshift(snapshot);
      records.sort((a, b) => Number(b.fetchedAt || 0) - Number(a.fetchedAt || 0));
      let bounded = records.slice(0, 100);
      while (bounded.length && JSON.stringify(bounded).length * 2 > 1024 * 1024) bounded.pop();
      const comparison = MellojoyProductPageHtmlUtils.compareProductSources(state.productJsonSnapshots || [], bounded);
      await chrome.storage.local.set({
        productPageHtmlSnapshots: bounded,
        productPageHtmlComparison: comparison
      });
      addCommunicationLog({ direction: "Saved", message: "Product page fallback saved " + snapshot.title.slice(0, 56) +
        " / Variant ID " + snapshot.identityEvidence.variantsWithId + "" }).catch(() => {});
      return { ok: true, changed: true, productCount: bounded.length, comparison: comparison.summary };
    });
    productPageHtmlSnapshotQueue = task.catch(() => {});
    task.then(sendResponse).catch(error => {
      console.warn("Mellojoy HTML product snapshot save failed", error);
      sendResponse({ ok: false });
    });
    return true;
  }

  if (message?.type === "MONITOR_ACCESS_BLOCKED") {
    (async () => {
      const { monitorOwnerTabId, enabled } = await chrome.storage.local.get(["monitorOwnerTabId", "enabled"]);
      if (!enabled || sender.tab?.id !== monitorOwnerTabId ||
          !/^https:\/\/www\.mellojoyjapan\.com\//.test(sender.tab?.url || "")) return { ok: false };
      await chrome.alarms.clear("mellojoy-daily-start");
      const reason = String(message.reason || "Stopped because of the shop's responses").slice(0, 180);
      await chrome.storage.local.set({ enabled: false, status: "Monitoring stopped (connection conditions)", monitorStopReason: reason });
      await notify("Quick Purchase: monitoring stopped for safety", reason.slice(0, 120));
      addCommunicationLog({ direction: "stop", message: "Monitoring stopped: " + reason }).catch(() => {});
      notifyDiscordEvent("monitor-alert", "Monitoring stopped",
        "The shop did not respond properly, so monitoring was stopped for safety. Reason: " + reason,
        "monitor-blocked|" + japanDate()).catch(() => {});
      return { ok: true };
    })().then(sendResponse).catch(() => sendResponse({ ok: false }));
    return true;
  }
  // Waits for the monitoring tab while it is hidden (restock burst); at most 1.5 seconds.
  if (message?.type === "BURST_WAIT") {
    setTimeout(() => sendResponse({ ok: true }), Math.min(1500, Math.max(0, Number(message.waitMs) || 0)));
    return true;
  }
  if (message?.type === "CHECK_MONITOR_OWNER") {
    chrome.storage.local.get("monitorOwnerTabId").then(({ monitorOwnerTabId }) => {
      sendResponse({ isOwner: Number.isInteger(sender.tab?.id) && sender.tab.id === monitorOwnerTabId });
    }).catch(() => sendResponse({ isOwner: false }));
    return true;
  }
  if (message?.type === "CONFIRM_DAILY_RUN") {
    if (!isExtensionUiSender(sender)) {
      sendResponse({ ok: false, reason: "Use the extension's own pages for this." });
      return false;
    }
    (async () => {
      const today = japanDate();
      if (monitorWindowUtils.isAfterWindow(await loadMonitorWindow(), japanClock())) {
        await chrome.storage.local.set({ enabled: false, dailyConfirmedDate: "", status: "Outside today's monitoring window" });
        await chrome.alarms.clear("mellojoy-daily-start");
        return { ok: false, reason: "Today's monitoring window has ended" };
      }
      await retireEarlierPurchaseSession();
      await chrome.storage.local.set({ enabled: true, dailyConfirmedDate: today, status: "Today's run is armed" });
      await scheduleDailyStart(true);
      return { ok: true, date: today };
    })().then(sendResponse).catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (message?.type === "SET_MONITOR_WINDOW") {
    if (!isExtensionUiSender(sender)) {
      sendResponse({ ok: false, reason: "Use the extension's own pages for this." });
      return false;
    }
    (async () => {
      const checked = monitorWindowUtils.validateWindow(message.window || {});
      if (!checked.ok) return checked;
      const state = await chrome.storage.local.get([
        "enabled", "dailyConfirmedDate", "lastAutoStartDate", "purchaseSession",
        "productJsonCollectionScheduledDate", "productJsonCollectionStatus"
      ]);
      const today = japanDate(), clock = japanClock();
      const current = await loadMonitorWindow();
      const status = String(state.purchaseSession?.status || "idle");
      if (["opening-product", "adding-to-cart", "checking-cart", "checkout-opening", "checkout-ready"].includes(status)) {
        return { ok: false, reason: "A purchase is in progress. Change the window after it has finished." };
      }
      const live = state.enabled === true && state.dailyConfirmedDate === today && monitorWindowUtils.isInWindow(current, clock);
      if (live) return { ok: false, reason: "Monitoring is running right now. Disarm today's run first, then change the window." };
      if (productJsonCollectionRunning) return { ok: false, reason: "The product data collection is running. Try again when it has finished." };

      await chrome.storage.local.set(monitorWindowUtils.toStorage(checked.window));
      Object.assign(monitorWindowRaw, monitorWindowUtils.toStorage(checked.window));
      monitorWindowCache = monitorWindowUtils.normalizeWindow(monitorWindowRaw);
      const win = monitorWindowCache;
      addCommunicationLog({ direction: "Settings", message: "Monitoring window set to " + monitorWindowUtils.describeWindow(win) }).catch(() => {});

      // An armed run follows the new window right away (and starts now if the new window is open).
      if (state.enabled === true && state.dailyConfirmedDate === today) {
        await chrome.alarms.clear("mellojoy-daily-start");
        await scheduleDailyStart(true);
      }
      // A scheduled product data collection moves with the window start.
      if (state.productJsonCollectionScheduledDate === today && state.productJsonCollectionStatus?.state === "scheduled") {
        await chrome.alarms.clear(PRODUCT_JSON_COLLECTION_ALARM);
        await chrome.storage.local.set({ productJsonCollectionStatus: {
          ...state.productJsonCollectionStatus, scheduledFor: monitorWindowUtils.jstEpoch(today, win.start), updatedAt: Date.now()
        } });
        reconcileProductJsonCollectionAlarm("monitor-window-changed").catch(() => {});
      }
      return { ok: true, window: { start: win.start, release: win.release, end: win.end } };
    })().then(sendResponse).catch(error => sendResponse({ ok: false, reason: String(error?.message || error) }));
    return true;
  }
  if (message?.type === "CANCEL_DAILY_RUN") {
    if (!isExtensionUiSender(sender)) {
      sendResponse({ ok: false, reason: "Use the extension's own pages for this." });
      return false;
    }
    (async () => {
      await chrome.alarms.clear("mellojoy-daily-start");
      await chrome.storage.local.set({ enabled: false, dailyConfirmedDate: "", status: "Today's run not armed" });
      return { ok: true };
    })().then(sendResponse).catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (message?.type === "SCHEDULE_DAILY_START") {
    if (!isExtensionUiSender(sender)) {
      sendResponse({ ok: false, reason: "Use the extension's own pages for this." });
      return false;
    }
    scheduleDailyStart(true).then(() => sendResponse({ ok: true })).catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (message?.type === "PERFORMANCE_METRICS") {
    const metrics = message.metrics || {};
    if (["poll-html", "page-comparison-poll", "poll-paused"].includes(metrics.source)) recordMonitorHeartbeat(sender.tab?.id).catch(() => {});
    if (metrics.source === "page-comparison" && metrics.event === "first-seen") {
      const task = pageComparisonMetricQueue.then(async () => {
        const shouldRecord = await shouldRecordPageComparisonMetric(metrics);
        if (shouldRecord) {
          const parts = [
            metrics.source, metrics.pageType || "",
            metrics.productCode || metrics.productUrl || "",
            metrics.documentStartedAt ? "document " + metrics.documentStartedAt : ""
          ].filter(Boolean);
          addCommunicationLog({ direction: "Metric", message: parts.join(" / ") }).catch(() => {});
          await addPerformanceMetric(metrics);
          const deltaMetric = await buildPageComparisonDeltaMetric(metrics);
          if (deltaMetric) {
            await addPerformanceMetric(deltaMetric);
            addCommunicationLog({
              direction: "Metric",
              message: [
                "page-comparison",
                deltaMetric.productCode || deltaMetric.productUrl,
                "homepage " + deltaMetric.homepageFirstSeenAt,
                "collection " + deltaMetric.collectionFirstSeenAt,
                "diff " + deltaMetric.collectionMinusHomepageMs + "ms"
              ].join(" / ")
            }).catch(() => {});
          }
        }
        sendResponse({ ok: true, duplicate: !shouldRecord });
      });
      pageComparisonMetricQueue = task.catch(error => {
        console.error("Mellojoy page comparison metric save failed", error);
        sendResponse({ ok: false });
      });
      return true;
    }
    const parts = [
      metrics.source || "scan",
      metrics.status !== undefined ? "HTTP " + metrics.status : "",
      metrics.fetchMs !== undefined ? "fetch " + Number(metrics.fetchMs).toFixed(1) + "ms" : "",
      "collect " + Number(metrics.collectMs || 0).toFixed(1) + "ms",
      metrics.parseMs !== undefined ? "parse " + Number(metrics.parseMs).toFixed(1) + "ms" : "",
      "changed " + Number(metrics.changedCount || 0) + "/" + Number(metrics.totalCount || 0) + "",
      "BG " + Number(metrics.backgroundMs || 0).toFixed(1) + "ms",
      metrics.responseBytes !== undefined ? "response " + Number(metrics.responseBytes) + "B" : "",
      metrics.variantCount !== undefined ? "variants " + Number(metrics.variantCount) + "" : "",
      metrics.hasSku !== undefined ? "SKU " + (metrics.hasSku ? "yes" : "no") : "",
      metrics.hasAvailability !== undefined ? "stock state " + (metrics.hasAvailability ? "yes" : "no") : "",
      metrics.error ? "error " + String(metrics.error).slice(0, 100) : "",
      "round trip " + Number(metrics.roundTripMs || 0).toFixed(1) + "ms"
    ].filter(Boolean);
    if (metrics.source !== "page-state-bridge-metrics") {
      addCommunicationLog({ direction: "Metric", message: parts.join(" / "), ms: Number(metrics.roundTripMs || 0) }).catch(() => {});
    }
    addPerformanceMetric(metrics).catch(error => console.error("Mellojoy performance metric save failed", error));
    return false;
  }
  if (message?.type === "PRODUCT_DETECTIONS") {
    const started = Number(message.sentAt) || Date.now();
    addCommunicationLog({ direction: "Received", message: "Detection data " + (message.items?.length || 0) + "" }).catch(() => {});
    const backgroundReceivedAt = Date.now();
    const task = detectionQueue.then(() => handleDetections(message, sender, backgroundReceivedAt));
    detectionQueue = task.catch(() => {});
    task.then(() => {
      const ms = Date.now() - started;
      addCommunicationLog({ direction: "Response", message: "Background processing done", ms }).catch(() => {});
      sendResponse({ ok: true, receivedAt: Date.now(), ms });
    }).catch(error => {
      console.error("Mellojoy detection error", error);
      sendResponse({ ok: false });
    });
    return true;
  }
  if (message?.type === "CART_ADD_ATTEMPT_BEGIN") {
    if (!sender.tab || !/^https:\/\/www\.mellojoyjapan\.com\//.test(sender.tab.url || "")) {
      sendResponse({ ok: false, reason: "The request did not come from the shop's purchase page." });
      return false;
    }
    const task = purchaseQueue.enqueue(async () => {
      const lockKey = globalThis.MellojoyCartAddUncertaintyUtils.STORAGE_KEY;
      const stored = await chrome.storage.local.get(["purchaseSession", lockKey]);
      const session = stored.purchaseSession;
      if (!session || session.status !== "adding-to-cart" || session.mode !== "batch" ||
          session.tabId !== sender.tab.id ||
          String(session.sessionId || "") !== String(message.sessionId || "") ||
          Number(session.startedAt) !== Number(message.sessionStartedAt)) {
        return { ok: false, reason: "Cart add refused: the purchase session does not match." };
      }
      const record = globalThis.MellojoyCartAddUncertaintyUtils.createAttemptRecord({
        attemptId: message.attemptId,
        sessionId: message.sessionId,
        sessionStartedAt: message.sessionStartedAt,
        tabId: sender.tab.id,
        candidates: message.candidates,
        createdAt: Date.now()
      });
      if (!record) return { ok: false, reason: "Invalid cart add attempt identity." };
      if (!globalThis.MellojoyCartAddUncertaintyUtils.canBegin(stored[lockKey], record)) {
        return { ok: false, reason: "The previous cart add result is unconfirmed. Check the shop's cart, then unlock the purchase." };
      }
      await chrome.storage.local.set({ [lockKey]: record });
      wakeAlarmForPurchase("inStock", session, "In stock – buying now",
        (Array.isArray(session.batchCandidates) ? session.batchCandidates : []).slice(0, 3)
          .map(item => [item.code, item.name, item.variantName].filter(Boolean).join(" ")).join("\n") +
        "\nPress \"Take over\" on the shop page to continue by hand.");
      return { ok: true, attemptId: record.attemptId };
    });
    task.then(sendResponse).catch(error => {
      console.error("Mellojoy cart-add attempt lock failed", error);
      sendResponse({ ok: false, reason: "Cart add stopped: the lock for this attempt could not be saved." });
    });
    return true;
  }
  if (message?.type === "DIRECT_BUY_BEGIN") {
    const logGate = globalThis.MellojoyLogWriteGate;
    const task = purchaseQueue.enqueue(async () => {
      const lockKey = globalThis.MellojoyCartAddUncertaintyUtils.STORAGE_KEY;
      const { purchaseSession: session, directBuyEnabled, detectionOnlyMode, [lockKey]: lock } =
        await chrome.storage.local.get(["purchaseSession", "directBuyEnabled", "detectionOnlyMode", lockKey]);
      if (directBuyEnabled !== true || detectionOnlyMode === true) return { ok: false, reason: "Direct buy is switched off." };
      if (!/^https:\/\/www\.mellojoyjapan\.com\/(?:[?#]|$)/.test(sender.url || sender.tab?.url || "") ||
          !session || session.status !== "adding-to-cart" || session.mode !== "batch" || session.tabId !== sender.tab?.id ||
          String(session.sessionId || "") !== String(message.sessionId || "") ||
          Number(session.startedAt) !== Number(message.sessionStartedAt)) {
        return { ok: false, reason: "Direct buy refused: the purchase session does not match." };
      }
      if (lock) return { ok: false, reason: "The previous cart add result is unconfirmed. Check the shop's cart, then unlock the purchase." };
      const batchCandidates = Array.isArray(message.batchCandidates) ? message.batchCandidates.slice(0, 3) : [];
      if (!batchCandidates.length || batchCandidates.some(item => !item?.code || !(Number(item.variantId) > 0))) {
        return { ok: false, reason: "Direct buy refused: the products are not identified." };
      }
      const requestedAt = Date.now(), metrics = message.metrics || {};
      const [saved] = await Promise.all([
        purchaseSessionStore.update(current => ({
          ...current, status: "checkout-opening", directBuy: true, batchCandidates, batchSize: batchCandidates.length,
          candidateResults: mergePurchaseCandidateResults(current.candidateResults, message.candidateResults),
          // Counts as sent: this purchase is never repeated automatically.
          cartAddAttempted: true, preflightRetryEligible: false,
          checkoutNavigationRequestedAt: requestedAt, updatedAt: requestedAt
        }), {
          inQueue: true, expectedSessionKey: purchaseSessionStore.getSessionKey(session), expectedTabId: sender.tab.id,
          expectedStatuses: ["adding-to-cart"], extraState: { status: "Direct buy · opening checkout" }
        }),
        chrome.alarms.create(CHECKOUT_NAVIGATION_TIMEOUT_ALARM, { delayInMinutes: 0.5 })
      ]);
      if (!saved.ok) return { ok: false, reason: "Direct buy refused: the purchase state changed." };
      const products = batchCandidates.map(item => [item.code, item.name, item.variantName].filter(Boolean).join(" ")).join("\n");
      wakeAlarmForPurchase("inStock", session, "In stock – buying now", products +
        "\nPress \"Take over\" on the shop page to continue by hand.");
      wakeAlarmForPurchase("checkout", session, "Direct buy – opening checkout",
        "The cart was not checked. Compare products and quantities at checkout before you pay.");
      const detectionToRequestMs = checkoutTimingUtils.elapsedMs(session.detectionObservedAt, requestedAt);
      addCommunicationLog({ direction: "Direct buy", message: "Checkout requested without a cart check: " +
        batchCandidates.map(item => item.code + " / Variant ID " + item.variantId).join(", ") +
        (detectionToRequestMs === null ? "" : " / detection → request " + detectionToRequestMs.toFixed(0) + "ms") }).catch(() => {});
      addPerformanceMetric({
        source: "purchase-flow", phase: "direct-buy", batchCount: batchCandidates.length,
        purchaseSessionStartedAt: checkoutTimingUtils.toFiniteOrNull(session.startedAt),
        productJsonWallMs: checkoutTimingUtils.toNonNegativeOrNull(metrics.productJsonWallMs),
        cartBaselineMs: checkoutTimingUtils.toNonNegativeOrNull(metrics.cartBaselineMs),
        cartProcessMs: checkoutTimingUtils.toNonNegativeOrNull(metrics.cartProcessMs), detectionToRequestMs
      }).catch(() => {});
      return { ok: true };
    });
    // Answer first: the tab opens checkout with this answer, the logs follow.
    task.then(sendResponse).finally(() => setTimeout(() => logGate?.release(), 100)).catch(error => {
      console.error("Mellojoy direct buy failed", error);
      sendResponse({ ok: false, reason: "Direct buy stopped: the purchase state could not be saved." });
    });
    return true;
  }
  if (message?.type === "CART_ADD_ATTEMPT_UNCERTAIN") {
    const task = purchaseQueue.enqueue(async () => {
      const utils = globalThis.MellojoyCartAddUncertaintyUtils;
      const key = utils.STORAGE_KEY;
      const stored = await chrome.storage.local.get(["purchaseSession", key]);
      const lock = stored[key];
      if (!sender.tab || sender.tab.id !== Number(lock?.tabId) ||
          !utils.matchesSession(lock, stored.purchaseSession)) return { ok: false };
      const uncertain = utils.markUncertain(lock, message.attemptId,
        message.reason || "The cart add response could not be confirmed.", Date.now());
      if (!uncertain) return { ok: false };
      await chrome.storage.local.set({ [key]: uncertain });
      return { ok: true };
    });
    task.then(sendResponse).catch(error => {
      console.error("Mellojoy uncertain cart-add result persistence failed", error);
      sendResponse({ ok: false });
    });
    return true;
  }
  if (message?.type === "CART_PAGE_LOADED") {
    const backgroundMessageReceivedAt = Date.now();
    const purchaseQueueEnteredAt = backgroundMessageReceivedAt;
    const task = purchaseQueue.enqueue(async () => {
      const purchaseQueueStartedAt = Date.now();
      const purchaseQueueWaitMs = checkoutTimingUtils.elapsedMs(purchaseQueueEnteredAt, purchaseQueueStartedAt);
      const lockKey = globalThis.MellojoyCartAddUncertaintyUtils.STORAGE_KEY;
      const sessionStorageReadStartedAt = Date.now();
      const { purchaseSession, candidates = [], variantMappings = {} } =
        await chrome.storage.local.get(["purchaseSession", "candidates", "variantMappings", lockKey]);
      const sessionStorageReadCompletedAt = Date.now();
      // Direct buy landed on the cart page instead of checkout: continue once with the normal cart check.
      const directBuyFallback = purchaseSession?.directBuy === true && purchaseSession.status === "checkout-opening" &&
        !purchaseSession.checkoutPageArrivedAt && !purchaseSession.directBuyFallbackAt &&
        /^https:\/\/www\.mellojoyjapan\.com\/cart\/?(?:[?#]|$)/.test(String(sender.url || sender.tab?.url || ""));
      const cartCheckStatuses = directBuyFallback ? ["checkout-opening"] : ["adding-to-cart", "checking-cart"];
      if (!purchaseSession || !cartCheckStatuses.includes(purchaseSession.status) || purchaseSession.tabId !== sender.tab?.id) return;
      const sessionKey = purchaseSessionStore.getSessionKey(purchaseSession);
      if ((purchaseSession.sessionId && message.sessionId !== purchaseSession.sessionId) ||
          (Number(purchaseSession.startedAt) > 0 && Number(message.sessionStartedAt) !== Number(purchaseSession.startedAt))) return;
      const senderPageUrl = String(sender.url || sender.tab?.url || "");
      const cartPageReadback = /^https:\/\/www\.mellojoyjapan\.com\/cart(?:[/?#]|$)/.test(senderPageUrl);
      const sameTabReadback = message.readbackMode === "same-tab" &&
        purchaseSession.cartReadbackMode === "same-tab" &&
        /^https:\/\/www\.mellojoyjapan\.com\/(?:[?#]|$)/.test(senderPageUrl);
      if (senderPageUrl && !cartPageReadback && !sameTabReadback) return;
      const fallbackCandidate = candidates.find(item => item.code === purchaseSession.code);
      const expectedCandidates = Array.isArray(purchaseSession.batchCandidates) && purchaseSession.batchCandidates.length
        ? purchaseSession.batchCandidates
        : (fallbackCandidate ? [{ ...fallbackCandidate, variantName: fallbackCandidate.variantName || purchaseSession.variantName }] : []);
      if (!expectedCandidates.length) {
        const reason = "Could not read the priority products";
        await markCartAddAttemptUncertainForSession(purchaseSession, reason);
        const saved = await purchaseSessionStore.update(current => ({
          ...current, status: "stopped", reason,
          candidateResults: updatePurchaseCandidateResults(current.candidateResults,
            () => true, { status: "cart-verification-failed", stage: "cart-validation", reason })
        }), {
          inQueue: true, expectedSessionKey: sessionKey, expectedTabId: sender.tab.id,
          expectedStatuses: cartCheckStatuses, extraState: { status: "Purchase needs review" }
        });
        if (!saved.ok) return;
        await notify("Cart check stopped", "The priority products could not be confirmed.");
        notifyDiscordEvent("purchase-failed", "Safety stop during cart check", reason,
          "cart-data-missing|" + String(purchaseSession.startedAt || purchaseSession.tabId || "session")).catch(() => {});
        return;
      }
      const cartValidationStartedAt = Date.now();
      const result = validateCartSnapshot(message.cartData, expectedCandidates);
      const cartValidationCompletedAt = Date.now();
      const metric = {
        source: "cart-validation",
        backgroundMessageReceivedAt,
        purchaseQueueEnteredAt,
        purchaseQueueStartedAt,
        purchaseQueueWaitMs,
        sessionStorageReadStartedAt,
        sessionStorageReadCompletedAt,
        sessionStorageReadMs: checkoutTimingUtils.elapsedMs(sessionStorageReadStartedAt, sessionStorageReadCompletedAt),
        cartReadbackFetchStartedAt: checkoutTimingUtils.toFiniteOrNull(message.cartReadbackFetchStartedAt),
        cartReadbackFetchCompletedAt: checkoutTimingUtils.toFiniteOrNull(message.cartReadbackFetchCompletedAt),
        cartReadbackCompletedAt: checkoutTimingUtils.toFiniteOrNull(message.cartReadbackCompletedAt),
        backgroundMessageSentAt: checkoutTimingUtils.toFiniteOrNull(message.backgroundMessageSentAt),
        backgroundMessageLatencyMs: checkoutTimingUtils.elapsedMs(message.backgroundMessageSentAt, backgroundMessageReceivedAt),
        cartValidationStartedAt,
        cartValidationCompletedAt,
        cartValidationMs: checkoutTimingUtils.elapsedMs(cartValidationStartedAt, cartValidationCompletedAt),
        status: Number(message.cartFetchStatus) || 0,
        fetchMs: Number(message.cartFetchMs) || 0,
        cartReadbackMode: sameTabReadback ? "same-tab" : "cart-page",
        cartReadbackStartDelayMs: Number.isFinite(Number(message.cartReadbackStartedAt)) && Number(message.cartReadbackStartedAt) > 0
          ? checkoutTimingUtils.elapsedMs(purchaseSession.cartAddCompletedAt, Number(message.cartReadbackStartedAt)) : null,
        cartItemCount: Array.isArray(message.cartData?.items) ? message.cartData.items.length : 0,
        cartSku: result.sku || "",
        cartQuantity: result.quantity || 0,
        cartItemObservations: Array.isArray(result.items) ? result.items.map(item => ({
          code: item.code, sku: item.sku, skuMatched: item.skuMatched,
          variantId: item.variantId, variantTitle: item.variantTitle,
          variantTitleObserved: item.variantTitleObserved
        })) : [],
        expectedBatchCount: expectedCandidates.length,
        cartVerified: result.ok,
        error: result.ok ? "" : (message.cartError || result.reason)
      };
      addPerformanceMetric(metric).catch(() => {});
      if (!result.ok || message.cartError) {
        const reason = message.cartError || result.reason;
        await markCartAddAttemptUncertainForSession(purchaseSession, reason);
        const candidateResults = mergePurchaseCandidateResults(purchaseSession.candidateResults,
          expectedCandidates.map(candidate => ({
            code: candidate.code, name: candidate.name, variantName: candidate.variantName || "",
            variantId: Number(candidate.variantId) || null,
            inventoryCheckedAt: Number(candidate.inventoryCheckedAt) || null,
            inventorySource: candidate.inventorySource || "",
            status: "cart-verification-failed", stage: "cart-validation", reason
          })));
        const saved = await purchaseSessionStore.update(current => ({
          ...current, status: "stopped", reason, candidateResults, updatedAt: Date.now()
        }), {
          inQueue: true, expectedSessionKey: sessionKey, expectedTabId: sender.tab.id,
          expectedStatuses: cartCheckStatuses, extraState: { status: "Stopped at cart verification" }
        });
        if (!saved.ok) return;
        await notify("Cannot verify the cart", reason + ". Stopped without going to checkout.");
        notifyDiscordEvent("purchase-failed", "Cart verification failed · safety stop", reason,
          "cart-validation|" + String(purchaseSession.startedAt || purchaseSession.tabId || "session")).catch(() => {});
        return;
      }
      notifyDiscordEvent("cart-verified", "Cart products, variants and quantities verified",
        expectedCandidates.map(item => item.code + " " + (item.name || "")).join("\n") +
        "\nQuantity " + result.quantity,
        "cart-verified|" + String(purchaseSession.startedAt || purchaseSession.tabId || "session")).catch(() => {});
      addCommunicationLog({
        direction: "Metric",
        message: "Cart verified / SKU " + result.sku + " / SKU read " +
          result.items.filter(item => item.sku).length + "/" + result.items.length +
          " / variant title read " + result.items.filter(item => item.variantTitleObserved).length + "/" + result.items.length +
          " / quantity " + result.quantity + " / fetch " + Number(message.cartFetchMs || 0).toFixed(1) + "ms"
      }).catch(() => {});
      // Learned Variant mappings are not needed for checkout, so they are saved after the navigation request.
      const checkoutPreparationStartedAt = Date.now();
      const candidateResults = mergePurchaseCandidateResults(purchaseSession.candidateResults,
        expectedCandidates.map(candidate => {
          const cartItem = result.items.find(item => item.code === candidate.code);
          return {
            code: candidate.code, name: candidate.name, variantName: candidate.variantName || "",
            variantId: Number(candidate.variantId) || Number(cartItem?.variantId) || null,
            inventoryCheckedAt: Number(candidate.inventoryCheckedAt) || null,
            inventorySource: candidate.inventorySource || "",
            cartSku: cartItem?.sku || "",
            status: "cart-verified", stage: "cart-validation", reason: ""
          };
        }));
      const cartVerifiedAt = Date.now();
      const checkoutNavigationRequestedAt = Date.now();
      const checkoutSession = {
        ...purchaseSession, status: "checkout-opening", candidateResults, cartVerifiedAt,
        checkoutPreparationStartedAt, checkoutPreparationMs: checkoutTimingUtils.elapsedMs(checkoutPreparationStartedAt, checkoutNavigationRequestedAt),
        checkoutNavigationRequestedAt,
        ...(directBuyFallback ? { directBuyFallbackAt: checkoutNavigationRequestedAt } : {}),
        cartFetchMs: checkoutTimingUtils.toNonNegativeOrNull(message.cartFetchMs),
        cartSku: result.sku, cartQuantity: result.quantity, updatedAt: checkoutNavigationRequestedAt
      };
      // Save the session and arm the timeout in parallel to avoid serial waiting.
      // The webNavigation listeners are registered when the service worker starts.
      const [checkoutSessionSaved] = await Promise.all([
        purchaseSessionStore.update(() => checkoutSession, {
          inQueue: true, expectedSessionKey: sessionKey, expectedTabId: sender.tab.id,
          expectedStatuses: cartCheckStatuses,
          extraState: { status: "Cart verified · opening checkout" },
          measureStorageWrite: true
        }),
        chrome.alarms.create(CHECKOUT_NAVIGATION_TIMEOUT_ALARM, { delayInMinutes: 0.5 })
      ]);
      const sessionStorageWriteStartedAt = checkoutSessionSaved.storageWriteStartedAt ?? null;
      const sessionStorageWriteCompletedAt = checkoutSessionSaved.storageWriteCompletedAt ?? null;
      const sessionStorageWriteMs = checkoutSessionSaved.storageWriteMs ?? null;
      if (!checkoutSessionSaved.ok) return;
      wakeAlarmForPurchase("checkout", purchaseSession, "In the cart – opening checkout",
        "Your products are in the cart. Leave the shop tab open and get ready to pay.");
      await clearCartAddAttemptLockAfterVerifiedCart(purchaseSession, result.ok === true && !message.cartError);
      const checkoutNavigationDispatchStartedAt = Date.now();
      let checkoutNavigationDispatchCompletedAt = null;
      let checkoutNavigationDispatchMethod = "content-script-message";
      try {
        await chrome.tabs.sendMessage(sender.tab.id, {
          type: "GO_TO_CHECKOUT", requestedAt: checkoutNavigationRequestedAt,
          forceDirectNavigation: sameTabReadback
        });
        checkoutNavigationDispatchCompletedAt = Date.now();
      } catch {
        try {
          checkoutNavigationDispatchMethod = "tabs-update-fallback";
          await chrome.tabs.update(sender.tab.id, { url: "https://www.mellojoyjapan.com/checkout" });
          checkoutNavigationDispatchCompletedAt = Date.now();
          const dispatchedAt = checkoutNavigationDispatchCompletedAt;
          await purchaseSessionStore.update(current => ({
            ...current, checkoutNavigationDispatchedAt: dispatchedAt,
            checkoutNavigationMethod: "tabs-update-fallback",
            checkoutNavigationDispatchMs: checkoutTimingUtils.elapsedMs(checkoutNavigationRequestedAt, dispatchedAt)
          }), {
            inQueue: true, expectedSessionKey: sessionKey, expectedTabId: sender.tab.id,
            expectedStatuses: ["checkout-opening"]
          });
        } catch {
          await stopCheckoutNavigation(
            "The checkout request could not be sent and the checkout page could not be opened.",
            "navigation-dispatch-failed", { inQueue: true, expectedSessionKey: sessionKey }
          );
          return;
        }
      }
      globalThis.MellojoyLogWriteGate?.release();
      addPerformanceMetric({
        source: "purchase-flow",
        phase: "cart-readback-to-checkout-dispatch",
        purchaseSessionStartedAt: checkoutTimingUtils.toFiniteOrNull(purchaseSession.startedAt),
        batchCount: expectedCandidates.length,
        cartReadbackMode: sameTabReadback ? "same-tab" : "cart-page",
        cartAddRequestStartedAt: checkoutTimingUtils.toFiniteOrNull(purchaseSession.purchasePhaseMetrics?.cartAddRequestStartedAt),
        cartAddRequestCompletedAt: checkoutTimingUtils.toFiniteOrNull(purchaseSession.purchasePhaseMetrics?.cartAddRequestCompletedAt),
        cartAddRequestMs: checkoutTimingUtils.toNonNegativeOrNull(purchaseSession.purchasePhaseMetrics?.cartAddRequestMs),
        backgroundMessageReceivedAt,
        purchaseQueueEnteredAt,
        purchaseQueueStartedAt,
        purchaseQueueWaitMs,
        cartReadbackStartedAt: checkoutTimingUtils.toFiniteOrNull(message.cartReadbackStartedAt),
        cartReadbackFetchStartedAt: checkoutTimingUtils.toFiniteOrNull(message.cartReadbackFetchStartedAt),
        cartReadbackFetchCompletedAt: checkoutTimingUtils.toFiniteOrNull(message.cartReadbackFetchCompletedAt),
        cartReadbackCompletedAt: checkoutTimingUtils.toFiniteOrNull(message.cartReadbackCompletedAt),
        backgroundMessageSentAt: checkoutTimingUtils.toFiniteOrNull(message.backgroundMessageSentAt),
        backgroundMessageLatencyMs: checkoutTimingUtils.elapsedMs(message.backgroundMessageSentAt, backgroundMessageReceivedAt),
        cartReadbackFetchMs: checkoutTimingUtils.toFiniteOrNull(message.cartFetchMs),
        cartReadbackStartDelayMs: checkoutTimingUtils.elapsedMs(purchaseSession.cartAddCompletedAt, message.cartReadbackStartedAt),
        cartValidationStartedAt,
        cartValidationCompletedAt,
        cartValidationMs: checkoutTimingUtils.elapsedMs(cartValidationStartedAt, cartValidationCompletedAt),
        sessionStorageReadStartedAt,
        sessionStorageReadCompletedAt,
        sessionStorageReadMs: checkoutTimingUtils.elapsedMs(sessionStorageReadStartedAt, sessionStorageReadCompletedAt),
        sessionStorageWriteStartedAt,
        sessionStorageWriteCompletedAt,
        sessionStorageWriteMs,
        checkoutNavigationRequestedAt,
        checkoutNavigationDispatchStartedAt,
        checkoutNavigationDispatchCompletedAt,
        checkoutNavigationDispatchMethod,
        checkoutNavigationDispatchMs: checkoutTimingUtils.elapsedMs(checkoutNavigationDispatchStartedAt, checkoutNavigationDispatchCompletedAt)
      }).catch(() => {});
      // Build and save learned Variant data after the checkout request, so navigation never waits for it.
      const verifiedVariantMappings = buildVerifiedVariantMappings(expectedCandidates, result.items, variantMappings, Date.now());
      if (JSON.stringify(verifiedVariantMappings) !== JSON.stringify(variantMappings || {})) {
        await chrome.storage.local.set({ variantMappings: verifiedVariantMappings });
      }
    });
    // Shared serial queue preserves order and recovers after an individual task failure.
    task.then(result => sendResponse(result || { ok: true })).catch(error => {
      console.error("Mellojoy cart verification error", error);
      sendResponse({ ok: false });
    });
    return true;
  }
  if (message?.type === "CHECKOUT_PROGRESS") {
    const task = purchaseQueue.enqueue(async () => {
      const state = String(message.state || "");
      const observedAt = Number(message.observedAt) || Date.now();
      const senderPageUrl = String(sender.url || sender.tab?.url || "");
      const senderLocation = checkoutTraceUtils.classifyNavigationUrl(senderPageUrl);
      const recordDiagnostic = async (result, reason = "") => {
        const { checkoutProgressDiagnostics = [] } = await chrome.storage.local.get("checkoutProgressDiagnostics");
        const entry = {
          eventId: Number(message.eventId) || null, state, result, reason: String(reason).slice(0, 120),
          receivedAt: Date.now(), observedAt, senderTabId: Number.isInteger(sender.tab?.id) ? sender.tab.id : null,
          senderHostClass: senderLocation.hostClass,
          senderRouteClass: senderLocation.routeClass
        };
        await chrome.storage.local.set({
          checkoutProgressDiagnostics: [...(Array.isArray(checkoutProgressDiagnostics) ? checkoutProgressDiagnostics : []), entry].slice(-40)
        });
        return { ok: result === "saved", reason: reason || undefined };
      };
      const errorStates = ["queue-error", "checkout-error"];
      if (!["navigation-dispatched", "checkout-diagnostics", "checkout-arrived", "queue-waiting", "queue-passed", "checkout-ready", ...errorStates].includes(state)) {
        return await recordDiagnostic("rejected", "invalid-state");
      }
      const { purchaseSession } = await chrome.storage.local.get("purchaseSession");
      if (!purchaseSession) return await recordDiagnostic("rejected", "purchase-session-missing");
      if (purchaseSession.tabId !== sender.tab?.id) return await recordDiagnostic("rejected", "sender-tab-mismatch");
      if (!["checkout-opening", "checkout-arrived", "queue-waiting"].includes(purchaseSession.status)) {
        return await recordDiagnostic("rejected", "session-status-" + String(purchaseSession.status || "missing"));
      }
      const sessionKey = purchaseSessionStore.getSessionKey(purchaseSession);
      if ((purchaseSession.sessionId && message.sessionId !== purchaseSession.sessionId) ||
          (Number(purchaseSession.startedAt) > 0 && Number(message.sessionStartedAt) !== Number(purchaseSession.startedAt))) {
        return await recordDiagnostic("rejected", "stale-session-message");
      }
      const errorCode = String(message.errorCode || "");
      // At document_start a message can arrive before tab.url updates,
      // so the URL of the document that actually sent the message is checked first.
      // The queue may have an address of its own; everything else must come from a checkout page.
      let senderPath = "";
      try { senderPath = new URL(senderPageUrl).origin === "https://www.mellojoyjapan.com" ? new URL(senderPageUrl).pathname : ""; } catch {}
      const fromQueuePage = ["queue-waiting", "queue-passed", "queue-error"].includes(state) &&
        senderPath !== "" && checkoutTimingUtils.isPossibleQueueRoute(senderPath);
      if (["checkout-diagnostics", "checkout-arrived", "checkout-ready", "queue-waiting", "queue-passed", "queue-error"].includes(state) &&
          senderPageUrl && !fromQueuePage && !/^https:\/\/www\.mellojoyjapan\.com\/checkouts?(?:[/?#]|$)/.test(senderPageUrl)) {
        return await recordDiagnostic("rejected", "sender-route-not-checkout");
      }
      if (state === "checkout-error" && errorCode !== "navigation-dispatch-failed" &&
          senderPageUrl && !/^https:\/\/www\.mellojoyjapan\.com\/checkouts?(?:[/?#]|$)/.test(senderPageUrl)) {
        return await recordDiagnostic("rejected", "sender-route-not-checkout");
      }
      if (state === "checkout-error" && errorCode === "navigation-dispatch-failed" &&
          senderPageUrl &&
          !/^https:\/\/www\.mellojoyjapan\.com\/cart(?:[/?#]|$)/.test(senderPageUrl) &&
          !(purchaseSession.cartReadbackMode === "same-tab" &&
            /^https:\/\/www\.mellojoyjapan\.com\/(?:[?#]|$)/.test(senderPageUrl))) {
        return await recordDiagnostic("rejected", "sender-route-not-cart-or-same-tab-home");
      }
      const next = { ...purchaseSession };
      let queueStockNews = null;
      // Only the page title, the wait-time text and the challenge type are stored; never checkout content or input values.
      if (message.pageTitle) next.checkoutPageTitle = String(message.pageTitle).slice(0, 120);
      if (typeof message.checkoutUiReady === "boolean") next.checkoutUiReady = message.checkoutUiReady;
      if (["visible-checkout-field", "checkout-body-text", "not-ready"].includes(message.checkoutUiReadinessReason)) {
        next.checkoutUiReadinessReason = message.checkoutUiReadinessReason;
      }
      if (["ready", "queue-indicator", "access-challenge", "checkout-ui-not-ready"].includes(message.checkoutUiBlockingReason)) {
        next.checkoutUiBlockingReason = message.checkoutUiBlockingReason;
      }
      if (["loading", "interactive", "complete", "unknown"].includes(message.checkoutDocumentReadyState)) {
        next.checkoutDocumentReadyState = message.checkoutDocumentReadyState;
      }
      if (["visible", "hidden", "prerender", "unloaded", "unknown"].includes(message.checkoutDocumentVisibilityState)) {
        next.checkoutDocumentVisibilityState = message.checkoutDocumentVisibilityState;
      }
      if (message.queueEstimateText) next.queueEstimateText = String(message.queueEstimateText).slice(0, 60);
      if (typeof message.checkoutStructureSignature === "string") next.checkoutStructureSignature = message.checkoutStructureSignature.slice(0, 80);
      if (typeof message.checkoutBodyPresent === "boolean") next.checkoutBodyPresent = message.checkoutBodyPresent;
      if (message.accessChallengeIndicator) next.accessChallengeIndicator = String(message.accessChallengeIndicator).slice(0, 40);
      if (message.checkoutPageRoute) next.checkoutPageRoute = String(message.checkoutPageRoute).slice(0, 24);
      for (const field of [
        "navigationRedirectCount", "navigationRedirectDurationMs", "navigationRequestStartMs",
        "navigationResponseStartMs", "navigationTtfbMs", "navigationResponseStatus", "navigationFirstContentfulPaintMs",
        "navigationDomInteractiveMs", "navigationDomContentLoadedMs", "navigationLoadEventEndMs",
        "checkoutObserverStartToDomContentLoadedMs", "checkoutObserverStartToLoadMs",
        "checkoutObserverStartToArrivalMs", "checkoutObserverStartToReadyMs",
        "checkoutArrivalToReadyMonotonicMs", "checkoutLifecycleElapsedMs",
        "checkoutFormCount", "checkoutVisibleFormCount", "checkoutFieldCount",
        "checkoutVisibleFieldCount", "checkoutIframeCount", "checkoutVisibleIframeCount"
      ]) {
        const value = message[field];
        if (value !== null && value !== undefined && Number.isFinite(Number(value))) next[field] = Number(value);
      }
      if (errorStates.includes(state)) {
        const reason = state === "queue-error"
          ? "The shop showed an error on the queue page. Stopped without retrying."
          : errorCode === "navigation-dispatch-failed"
            ? "Could not navigate to checkout. Stopped without retrying."
            : "The shop showed an error on the checkout page. Stopped without retrying.";
        const failedAt = Date.now();
        next.status = "stopped";
        next.reason = reason;
        next.checkoutErrorCode = errorCode || state;
        next.checkoutErrorAt = failedAt;
        next.candidateResults = updatePurchaseCandidateResults(next.candidateResults,
          item => ["cart-verified", "checkout-opening", "checkout-arrived", "queue-waiting", "queue-passed"].includes(item.status),
          { status: state === "queue-error" ? "queue-failed" : "checkout-failed",
            stage: state === "queue-error" ? "queue" : "checkout", reason });
        next.updatedAt = failedAt;
        await chrome.alarms.clear(CHECKOUT_NAVIGATION_TIMEOUT_ALARM);
        const saved = await purchaseSessionStore.update(() => next, {
          inQueue: true, expectedSessionKey: sessionKey, expectedTabId: sender.tab?.id,
          expectedStatuses: ["checkout-opening", "checkout-arrived", "queue-waiting"],
          extraState: { status: "Error during checkout · safety stop" }
        });
        if (!saved.ok) return await recordDiagnostic("rejected", saved.reason);
        notifyDiscordEvent("purchase-failed", "Error at Checkout / queue · safety stop", reason,
          "checkout-error|" + String(purchaseSession.startedAt || purchaseSession.tabId || "session")).catch(() => {});
        addCommunicationLog({ direction: "stop", message: reason }).catch(() => {});
        await notify("Checkout stopped", reason + " No order was placed and nothing was paid. Check the page yourself.");
        return;
      }
      if (state === "navigation-dispatched") {
        if (!next.checkoutNavigationDispatchedAt) {
          next.checkoutNavigationDispatchedAt = observedAt;
          next.checkoutNavigationMethod = String(message.method || "unknown");
          next.checkoutNavigationDispatchMs = checkoutTimingUtils.elapsedMs(next.checkoutNavigationRequestedAt, observedAt);
          const preArmedAt = Number(message.checkoutButtonPreArmedAt) || 0;
          next.checkoutButtonPreArmedAt = preArmedAt || null;
          next.checkoutButtonPreArmAgeMs = preArmedAt && observedAt >= preArmedAt
            ? observedAt - preArmedAt : null;
        }
      } else if (state === "checkout-arrived") {
        if (!next.checkoutPageArrivedAt) {
          next.checkoutPageArrivedAt = observedAt;
          notifyDiscordEvent("checkout-reached", "Checkout page reached",
            "No order was placed and no payment was made. Please review and complete the checkout yourself.",
            "checkout-arrived|" + String(purchaseSession.startedAt || purchaseSession.tabId || "session")).catch(() => {});
        }
        await chrome.alarms.clear(CHECKOUT_NAVIGATION_TIMEOUT_ALARM);
        next.checkoutRequestToArrivalMs = checkoutTimingUtils.elapsedMs(next.checkoutNavigationRequestedAt, observedAt);
        next.status = "checkout-arrived";
      } else if (state === "queue-waiting") {
        // A queue may take long; the arrival timeout only applies while nothing is known.
        await chrome.alarms.clear(CHECKOUT_NAVIGATION_TIMEOUT_ALARM);
        if (!next.queueStartedAt) {
          next.queueStartedAt = observedAt;
          next.queueWaitMonotonicMs = null;
          next.checkoutReadyAfterQueueMonotonicMs = null;
          notifyDiscordEvent("queue-started", "Shop queue detected",
            String(message.indicator || "The shop's waiting queue is active."),
            "queue-started|" + String(purchaseSession.startedAt || purchaseSession.tabId || "session")).catch(() => {});
        }
        next.queueLastObservedAt = observedAt;
        Object.assign(next, checkoutTimingUtils.deriveCheckoutIntervals(next));
        next.queueIndicator = String(message.indicator || "");
        // An empty state means the page did not say; the last known state is kept.
        if (["available", "partly-sold-out", "sold-out"].includes(message.queueStockState) &&
            message.queueStockState !== purchaseSession.queueStockState) {
          next.queueStockState = message.queueStockState;
          const wasSoldOut = purchaseSession.queueStockState === "sold-out";
          const news = message.queueStockState === "sold-out"
            ? ["queue-sold-out", "Sold out while in the queue", "The shop says the products in the cart are sold out. They may come back, so leave the shop tab open."]
            : message.queueStockState === "partly-sold-out"
              ? ["queue-sold-out", "Part of the cart is sold out", "The shop marks some products in the cart as sold out. The queue goes on; leave the shop tab open."]
              : wasSoldOut ? ["queue-available", "Available again in the queue", "The shop shows the products in the cart as available again. Leave the shop tab open."] : null;
          if (news) queueStockNews = news;
          if (news) next.queueStockChangeCount = Number(purchaseSession.queueStockChangeCount || 0) + 1;
        }
        next.status = "queue-waiting";
        next.candidateResults = updatePurchaseCandidateResults(next.candidateResults,
          item => ["cart-verified", "checkout-arrived", "checkout-opening"].includes(item.status),
          { status: "queue-waiting", stage: "queue", reason: "The shop's waiting queue was detected" });
      } else if (state === "queue-passed") {
        if (next.queueStartedAt && !next.queuePassedAt) {
          next.queuePassedAt = observedAt;
          next.queueWaitMonotonicMs = checkoutTimingUtils.toNonNegativeOrNull(message.queueWaitMonotonicMs);
          notifyDiscordEvent("queue-passed", "Queue passed", "Continuing to watch the Checkout page.",
            "queue-passed|" + String(purchaseSession.startedAt || purchaseSession.tabId || "session")).catch(() => {});
        }
        Object.assign(next, checkoutTimingUtils.deriveCheckoutIntervals(next));
        next.status = "checkout-opening";
        await chrome.alarms.create(CHECKOUT_NAVIGATION_TIMEOUT_ALARM, { delayInMinutes: 0.5 });
        next.candidateResults = updatePurchaseCandidateResults(next.candidateResults,
          item => item.status === "queue-waiting",
          { status: "queue-passed", stage: "queue", reason: "" });
      } else if (state === "checkout-ready") {
        if (!next.checkoutReadyAt) next.checkoutReadyAt = observedAt;
        next.checkoutReadyAfterQueueMonotonicMs =
          checkoutTimingUtils.toNonNegativeOrNull(message.checkoutReadyAfterQueueMonotonicMs);
        // Without an observed queue-passed event, the checkout-ready time is not used as the end of the wait,
        // so the wait stays unknown and is not mixed up with checkout preparation time.
        Object.assign(next, checkoutTimingUtils.deriveCheckoutIntervals(next));
        next.status = "checkout-ready";
        next.candidateResults = updatePurchaseCandidateResults(next.candidateResults,
          item => ["cart-verified", "cart-added", "checkout-opening", "checkout-arrived", "queue-waiting", "queue-passed"].includes(item.status),
          { status: "checkout-ready", stage: "checkout", reason: "" });
      }
      const purchaseFlowTiming = purchaseFlowTimingUtils.derivePurchaseFlowTiming(next, next.checkoutPageArrivedAt);
      if (next.checkoutPageArrivedAt) Object.assign(next, purchaseFlowTiming);
      next.checkoutLastObservedAt = observedAt;
      next.updatedAt = Date.now();
      const statusLabels = {
        "navigation-dispatched": "Checkout requested",
        "checkout-arrived": "Checkout reached · checking for a queue",
        "queue-waiting": "In queue",
        "queue-passed": "Queue passed · checkout loading",
        "checkout-ready": "Waiting for your review at checkout",
        "checkout-diagnostics": "Inspecting the checkout page"
      };
      const saved = await purchaseSessionStore.update(() => next, {
        inQueue: true, expectedSessionKey: sessionKey, expectedTabId: sender.tab?.id,
        expectedStatuses: ["checkout-opening", "checkout-arrived", "queue-waiting"],
        extraState: { status: state === "checkout-diagnostics"
          ? (statusLabels[purchaseSession.status] || "Checkout in progress")
          : (statusLabels[state] || "Recording checkout progress") }
      });
      if (!saved.ok) return await recordDiagnostic("rejected", saved.reason);
      await recordDiagnostic("saved");
      if (queueStockNews) {
        const [event, title, detail] = queueStockNews;
        addCommunicationLog({ direction: "Queue", message: title + ". " + detail }).catch(() => {});
        notifyDiscordEvent(event, title, detail, "queue-stock|" + next.queueStockChangeCount + "|" +
          String(purchaseSession.startedAt || purchaseSession.tabId || "session")).catch(() => {});
        notify(title, detail).catch(() => {});
      }
      addPerformanceMetric({
        source: "checkout-progress", stage: state, observedAt,
        ...purchaseFlowTiming,
        detectionToCartMs: purchaseFlowTiming.detectionToCartMs,
        checkoutObserverCallbackCount: checkoutTimingUtils.toNonNegativeOrNull(message.checkoutObserverCallbackCount),
        checkoutObserverRecordCount: checkoutTimingUtils.toNonNegativeOrNull(message.checkoutObserverRecordCount),
        checkoutObserverInspectCount: checkoutTimingUtils.toNonNegativeOrNull(message.checkoutObserverInspectCount),
        checkoutObserverTextReadMs: checkoutTimingUtils.toNonNegativeOrNull(message.checkoutObserverTextReadMs),
        checkoutObserverInspectElapsedMs: checkoutTimingUtils.toNonNegativeOrNull(message.checkoutObserverInspectElapsedMs),
        checkoutObserverStartToDomContentLoadedMs: checkoutTimingUtils.toNonNegativeOrNull(next.checkoutObserverStartToDomContentLoadedMs),
        checkoutObserverStartToLoadMs: checkoutTimingUtils.toNonNegativeOrNull(next.checkoutObserverStartToLoadMs),
        checkoutObserverStartToArrivalMs: checkoutTimingUtils.toNonNegativeOrNull(next.checkoutObserverStartToArrivalMs),
        checkoutObserverStartToReadyMs: checkoutTimingUtils.toNonNegativeOrNull(next.checkoutObserverStartToReadyMs),
        checkoutArrivalToReadyMonotonicMs: checkoutTimingUtils.toNonNegativeOrNull(next.checkoutArrivalToReadyMonotonicMs),
        checkoutLifecycleElapsedMs: checkoutTimingUtils.toNonNegativeOrNull(next.checkoutLifecycleElapsedMs),
        checkoutDocumentReadyState: next.checkoutDocumentReadyState || "",
        checkoutDocumentVisibilityState: next.checkoutDocumentVisibilityState || "",
        checkoutUiBlockingReason: next.checkoutUiBlockingReason || "",
        checkoutFormCount: checkoutTimingUtils.toNonNegativeOrNull(next.checkoutFormCount),
        checkoutVisibleFormCount: checkoutTimingUtils.toNonNegativeOrNull(next.checkoutVisibleFormCount),
        checkoutFieldCount: checkoutTimingUtils.toNonNegativeOrNull(next.checkoutFieldCount),
        checkoutVisibleFieldCount: checkoutTimingUtils.toNonNegativeOrNull(next.checkoutVisibleFieldCount),
        checkoutIframeCount: checkoutTimingUtils.toNonNegativeOrNull(next.checkoutIframeCount),
        checkoutVisibleIframeCount: checkoutTimingUtils.toNonNegativeOrNull(next.checkoutVisibleIframeCount),
        checkoutBodyPresent: typeof next.checkoutBodyPresent === "boolean" ? next.checkoutBodyPresent : null,
        checkoutStructureSignature: next.checkoutStructureSignature || "",
        checkoutPreparationMs: checkoutTimingUtils.toNonNegativeOrNull(next.checkoutPreparationMs),
        checkoutNavigationDispatchMs: checkoutTimingUtils.toNonNegativeOrNull(next.checkoutNavigationDispatchMs),
        checkoutRequestToArrivalMs: checkoutTimingUtils.toNonNegativeOrNull(next.checkoutRequestToArrivalMs),
        checkoutRequestToReadyMs: checkoutTimingUtils.toNonNegativeOrNull(next.checkoutRequestToReadyMs),
        queueMeasurementStatus: next.queueMeasurementStatus || "not-observed",
        queueTimingClock: next.queueMeasurementStatus === "complete" ? "performance.now" : "unavailable",
        queueEnteredAt: checkoutTimingUtils.toFiniteOrNull(next.queueStartedAt),
        queueReleasedAt: checkoutTimingUtils.toFiniteOrNull(next.queuePassedAt),
        checkoutPageArrivedAt: checkoutTimingUtils.toFiniteOrNull(next.checkoutPageArrivedAt),
        checkoutReadyAt: checkoutTimingUtils.toFiniteOrNull(next.checkoutReadyAt),
        purchaseSessionStartedAt: checkoutTimingUtils.toFiniteOrNull(purchaseSession.startedAt),
        queueWaitMonotonicMs: checkoutTimingUtils.toNonNegativeOrNull(next.queueWaitMonotonicMs),
        checkoutReadyAfterQueueMonotonicMs: checkoutTimingUtils.toNonNegativeOrNull(next.checkoutReadyAfterQueueMonotonicMs),
        queueWaitMs: checkoutTimingUtils.toNonNegativeOrNull(next.queueWaitMs),
        checkoutReadyAfterQueueMs: checkoutTimingUtils.toNonNegativeOrNull(next.checkoutReadyAfterQueueMs),
        cartVerifiedToCheckoutReadyMs: checkoutTimingUtils.toNonNegativeOrNull(next.cartVerifiedToCheckoutReadyMs),
        checkoutNavigationFirstResponseMs: checkoutTimingUtils.toNonNegativeOrNull(next.checkoutNavigationFirstResponseMs),
        checkoutNavigationFirstResponseStatus: checkoutTimingUtils.toFiniteOrNull(next.checkoutNavigationFirstResponseStatus),
        queueIndicator: next.queueIndicator || "",
        queueEstimateText: next.queueEstimateText || "",
        accessChallengeIndicator: next.accessChallengeIndicator || "",
        checkoutPageTitle: next.checkoutPageTitle || "",
        checkoutPageRoute: next.checkoutPageRoute || "",
        checkoutUiReady: typeof message.checkoutUiReady === "boolean" ? message.checkoutUiReady : null,
        checkoutUiReadinessReason: ["visible-checkout-field", "checkout-body-text", "not-ready"].includes(message.checkoutUiReadinessReason)
          ? message.checkoutUiReadinessReason : "",
        navigationRedirectCount: checkoutTimingUtils.toFiniteOrNull(next.navigationRedirectCount),
        navigationRedirectDurationMs: checkoutTimingUtils.toNonNegativeOrNull(next.navigationRedirectDurationMs),
        navigationRequestStartMs: checkoutTimingUtils.toNonNegativeOrNull(next.navigationRequestStartMs),
        navigationResponseStartMs: checkoutTimingUtils.toNonNegativeOrNull(next.navigationResponseStartMs),
        navigationTtfbMs: checkoutTimingUtils.toNonNegativeOrNull(next.navigationTtfbMs),
        navigationResponseStatus: checkoutTimingUtils.toNonNegativeOrNull(next.navigationResponseStatus),
        navigationFirstContentfulPaintMs: checkoutTimingUtils.toNonNegativeOrNull(next.navigationFirstContentfulPaintMs),
        navigationDomInteractiveMs: checkoutTimingUtils.toNonNegativeOrNull(next.navigationDomInteractiveMs),
        navigationDomContentLoadedMs: checkoutTimingUtils.toNonNegativeOrNull(next.navigationDomContentLoadedMs),
        navigationLoadEventEndMs: checkoutTimingUtils.toNonNegativeOrNull(next.navigationLoadEventEndMs)
      }).catch(() => {});
      addCommunicationLog({
        direction: "Metric",
        message: "Checkout progress " + state +
          (checkoutTimingUtils.toNonNegativeOrNull(next.checkoutRequestToArrivalMs) !== null ? " / request → page " + next.checkoutRequestToArrivalMs.toFixed(0) + "ms" : "") +
          (checkoutTimingUtils.toNonNegativeOrNull(next.queueWaitMs) !== null ? " / queue " + next.queueWaitMs.toFixed(0) + "ms" : "")
      }).catch(() => {});
    });
    // Shared serial queue preserves order and recovers after an individual task failure.
    task.then(result => sendResponse(result || { ok: true })).catch(error => {
      console.error("Mellojoy checkout progress error", error);
      sendResponse({ ok: false, reason: "background-exception" });
    });
    return true;
  }
  if (message?.type === "CANCEL_PURCHASE") {
    if (!isExtensionUiSender(sender)) {
      sendResponse({ ok: false, reason: "Use the extension's own pages for this." });
      return false;
    }
    return handleManualBatchPurchaseCancellation(message, sendResponse);
  }
  if (message?.type === "PURCHASE_RESULT") {
    if (message.status === "stopped") globalThis.MellojoyLogWriteGate?.release();
    const task = purchaseQueue.enqueue(async () => {
      const { purchaseSession } = await chrome.storage.local.get("purchaseSession");
      if (!isPurchaseResultApplicable(purchaseSession, message, sender.tab?.id, sender.tab?.url || "")) {
        return { ok: true, cartReadbackAllowed: false, reason: "purchase-session-not-applicable" };
      }
      if (message.status === "cart-added" && message.cartReadbackMode === "same-tab") {
        const senderPageUrl = String(sender.url || sender.tab?.url || "");
        if (!/^https:\/\/www\.mellojoyjapan\.com\/(?:[?#]|$)/.test(senderPageUrl)) {
          return { ok: true, cartReadbackAllowed: false, reason: "same-tab-readback-requires-official-homepage" };
        }
      }
      const sessionKey = purchaseSessionStore.getSessionKey(purchaseSession);
      let cartAddCompletedAt = null;
      let purchasePhaseMetrics = null;
      if (message.status === "cart-added") {
        const verifiedInventory = (Array.isArray(message.candidateResults) ? message.candidateResults : [])
          .filter(item => item?.status === "cart-added" && item.available === true &&
            Number(item.variantId) > 0 && Number(item.inventoryCheckedAt) > 0);
        for (const item of verifiedInventory) {
          notifyDiscordEvent("variant-in-stock", "In-stock variant confirmed",
            [item.code, item.name, item.variantName, "Variant ID " + item.variantId].filter(Boolean).join(" / "),
            "inventory|" + item.code + "|" + item.variantId).catch(() => {});
        }
        const addStatus = Number(message.metrics?.cartAddStatus) || 0;
        const addItems = Number(message.metrics?.cartAddResponseItems) || 0;
        if (addStatus >= 200 && addStatus < 300 && addItems > 0 && !message.metrics?.cartAddError) {
          notifyDiscordEvent("cart-added", "Cart add request succeeded",
            addItems + (addItems === 1 ? " item" : " items") + " added. Verifying the whole cart now.",
            "cart-add|" + String(purchaseSession.startedAt || purchaseSession.tabId || "session")).catch(() => {});
        }
        cartAddCompletedAt = checkoutTimingUtils.toFiniteOrNull(message.metrics?.cartAddRequestCompletedAt) ?? Date.now();
        const cartProcessMs = Number(message.metrics?.cartProcessMs);
        purchasePhaseMetrics = {
          cartProcessMs: Number.isFinite(cartProcessMs) ? cartProcessMs : null,
          cartAddRequestStartedAt: checkoutTimingUtils.toFiniteOrNull(message.metrics?.cartAddRequestStartedAt),
          cartAddRequestCompletedAt: checkoutTimingUtils.toFiniteOrNull(message.metrics?.cartAddRequestCompletedAt),
          cartAddRequestMs: checkoutTimingUtils.toNonNegativeOrNull(message.metrics?.cartAddRequestMs),
          productJsonWallMs: Number.isFinite(Number(message.metrics?.productJsonWallMs)) ? Number(message.metrics.productJsonWallMs) : null,
          productJsonTotalMs: Number.isFinite(Number(message.metrics?.productJsonTotalMs)) ? Number(message.metrics.productJsonTotalMs) : null,
          productJsonMaxMs: Number.isFinite(Number(message.metrics?.productJsonMaxMs)) ? Number(message.metrics.productJsonMaxMs) : null,
          productJsonRequestCount: Number(message.metrics?.productJsonRequestCount) || 0,
          productJsonRetryCount: Number(message.metrics?.productJsonRetryCount) || 0,
          variantValidationMs: Number.isFinite(Number(message.metrics?.variantValidationMs)) ? Number(message.metrics.variantValidationMs) : null,
          cartBaselineMs: Number.isFinite(Number(message.metrics?.cartBaselineMs)) ? Number(message.metrics.cartBaselineMs) : null,
          preCartAddReadyMs: Number.isFinite(Number(message.metrics?.preCartAddReadyMs)) ? Number(message.metrics.preCartAddReadyMs) : null,
          cartAddRequestMs: Number.isFinite(Number(message.metrics?.cartAddRequestMs)) ? Number(message.metrics.cartAddRequestMs) : null,
          batchCount: Number(message.metrics?.batchCount) || purchaseSession.batchSize || 1,
          candidateMatchingMs: checkoutTimingUtils.toNonNegativeOrNull(purchaseSession.candidateMatchingMs)
        };
        const detectionTiming = checkoutTimingUtils.elapsedMs(purchaseSession.detectionObservedAt, cartAddCompletedAt);
        addCommunicationLog({
          direction: "Metric",
          message: "detection → JSON start " +
            (Number.isFinite(Number(message.metrics?.detectionToJsonStartMs)) ? Number(message.metrics.detectionToJsonStartMs).toFixed(1) + "ms" : "n/a") +
            " / sent → JSON start " +
            (Number.isFinite(Number(message.metrics?.mergeDispatchToJsonStartMs)) ? Number(message.metrics.mergeDispatchToJsonStartMs).toFixed(1) + "ms" : "n/a") +
            " / candidate matching " + (Number.isFinite(Number(message.metrics?.candidateMatchingMs)) ? Number(message.metrics.candidateMatchingMs).toFixed(1) + "ms" : "n/a") +
            " / parallel product JSON " + (Number.isFinite(Number(message.metrics?.productJsonWallMs)) ? Number(message.metrics.productJsonWallMs).toFixed(1) + "ms" : "n/a") +
            " / JSON retries " + (Number(message.metrics?.productJsonRetryCount) || 0) + "" +
            " / cart pre-check " + (Number.isFinite(Number(message.metrics?.cartBaselineMs)) ? Number(message.metrics.cartBaselineMs).toFixed(1) + "ms" : "n/a") +
            " / SKU checks " + (Number.isFinite(Number(message.metrics?.variantValidationMs)) ? Number(message.metrics.variantValidationMs).toFixed(1) + "ms" : "n/a") +
            " / cart add POST " + (Number.isFinite(Number(message.metrics?.cartAddRequestMs)) ? Number(message.metrics.cartAddRequestMs).toFixed(1) + "ms" : "n/a") +
            " / detection → cart added " + (detectionTiming === null ? "n/a" : detectionTiming.toFixed(1) + "ms") +
            " / API matching and cart add " + (Number.isFinite(cartProcessMs) ? cartProcessMs.toFixed(1) + "ms" : "n/a")
        }).catch(() => {});
        addPerformanceMetric({
          source: "purchase-flow",
          purchaseSessionStartedAt: checkoutTimingUtils.toFiniteOrNull(purchaseSession.startedAt),
          extensionVersion: String(purchaseSession.extensionVersion || ""),
          batchCount: purchasePhaseMetrics.batchCount,
          detectionObservedAt: checkoutTimingUtils.toFiniteOrNull(purchaseSession.detectionObservedAt),
          candidateMatchedAt: checkoutTimingUtils.toFiniteOrNull(purchaseSession.candidateMatchedAt),
          candidateAggregationMs: checkoutTimingUtils.elapsedMs(purchaseSession.detectionObservedAt, purchaseSession.candidateMatchedAt),
          detectionToCartAddCompletedMs: detectionTiming,
          cartProcessMs: Number.isFinite(cartProcessMs) ? cartProcessMs : null,
          detectionToJsonStartMs: Number.isFinite(Number(message.metrics?.detectionToJsonStartMs)) ? Number(message.metrics.detectionToJsonStartMs) : null,
          mergeDispatchToJsonStartMs: Number.isFinite(Number(message.metrics?.mergeDispatchToJsonStartMs)) ? Number(message.metrics.mergeDispatchToJsonStartMs) : null,
          backgroundQueueMs: Number.isFinite(Number(message.metrics?.backgroundQueueMs)) ? Number(message.metrics.backgroundQueueMs) : null,
          backgroundHandlingMs: Number.isFinite(Number(message.metrics?.backgroundHandlingMs)) ? Number(message.metrics.backgroundHandlingMs) : null,
          candidateMatchingMs: Number.isFinite(Number(message.metrics?.candidateMatchingMs)) ? Number(message.metrics.candidateMatchingMs) : null,
          cartBaselineMs: Number.isFinite(Number(message.metrics?.cartBaselineMs)) ? Number(message.metrics.cartBaselineMs) : null,
          productJsonWallMs: Number.isFinite(Number(message.metrics?.productJsonWallMs)) ? Number(message.metrics.productJsonWallMs) : null,
          productJsonTotalMs: Number.isFinite(Number(message.metrics?.productJsonTotalMs)) ? Number(message.metrics.productJsonTotalMs) : null,
          productJsonMaxMs: Number.isFinite(Number(message.metrics?.productJsonMaxMs)) ? Number(message.metrics.productJsonMaxMs) : null,
          productJsonRequestCount: Number(message.metrics?.productJsonRequestCount) || 0,
          productJsonRetryCount: Number(message.metrics?.productJsonRetryCount) || 0,
          variantValidationMs: Number.isFinite(Number(message.metrics?.variantValidationMs)) ? Number(message.metrics.variantValidationMs) : null,
          inventorySnapshotMaxAgeMs: Number.isFinite(Number(message.metrics?.inventorySnapshotMaxAgeMs)) ? Number(message.metrics.inventorySnapshotMaxAgeMs) : null,
          inventoryFreshnessWindowMs: Number.isFinite(Number(message.metrics?.inventoryFreshnessWindowMs)) ? Number(message.metrics.inventoryFreshnessWindowMs) : null,
          preCartAddReadyMs: Number.isFinite(Number(message.metrics?.preCartAddReadyMs)) ? Number(message.metrics.preCartAddReadyMs) : null,
          cartAddRequestMs: Number.isFinite(Number(message.metrics?.cartAddRequestMs)) ? Number(message.metrics.cartAddRequestMs) : null,
          batchCount: Number(message.metrics?.batchCount) || 1,
          batchSkus: Array.isArray(message.metrics?.batchSkus) ? message.metrics.batchSkus : [],
          skippedCandidates: Array.isArray(message.metrics?.skippedCandidates) ? message.metrics.skippedCandidates : [],
          variantMatches: Array.isArray(message.metrics?.variantMatches) ? message.metrics.variantMatches : [],
          cartAddStatus: Number(message.metrics?.cartAddStatus) || 0,
          cartAddResponseItems: Number(message.metrics?.cartAddResponseItems) || 0,
          cartAddError: String(message.metrics?.cartAddError || "")
        }).catch(() => {});
      }
      let candidateResults = mergePurchaseCandidateResults(purchaseSession.candidateResults, message.candidateResults);
      if (message.status === "checkout-ready") {
        candidateResults = updatePurchaseCandidateResults(candidateResults,
          item => ["cart-verified", "cart-added", "checkout-opening", "checkout-arrived", "queue-waiting", "queue-passed"].includes(item.status),
          { status: "checkout-ready", stage: "checkout", reason: "" });
      } else if (message.status === "stopped" && purchaseSession.mode === "batch" &&
          !Array.isArray(message.candidateResults)) {
        candidateResults = updatePurchaseCandidateResults(candidateResults,
          item => !["stopped", "cart-verification-failed"].includes(item.status),
          { status: "stopped", stage: "purchase", reason: message.reason || "The purchase stopped" });
      }
      let preflightRetryEligible = false;
      if (message.status === "stopped" && message.preflightRetryEligible === true) {
        const uncertaintyState = await chrome.storage.local.get(globalThis.MellojoyCartAddUncertaintyUtils.STORAGE_KEY);
        preflightRetryEligible = globalThis.MellojoyBackgroundDetectionDecisionUtils
          .isPreflightRetryMessageEligible(
            purchaseSession, message,
            uncertaintyState[globalThis.MellojoyCartAddUncertaintyUtils.STORAGE_KEY] || null
          );
      }
      // Every selected variant was sold out and nothing reached the cart: not an error, keep watching.
      const soldOutOnlyStop = message.status === "stopped" && preflightRetryEligible === true &&
        message.cartAddAttempted !== true &&
        globalThis.MellojoyBackgroundDetectionDecisionUtils.isSoldOutOnlyFailure(message.preflightFailureKinds);
      // The shop could not be read for a moment: also not final, checked again with growing pauses.
      const dataRecheckStop = message.status === "stopped" && preflightRetryEligible === true &&
        message.cartAddAttempted !== true && !soldOutOnlyStop &&
        globalThis.MellojoyBackgroundDetectionDecisionUtils.isRecheckableFailure(message.preflightFailureKinds);
      const transientRecheckCount = dataRecheckStop ? Number(purchaseSession.transientRecheckCount || 0) + 1 : 0;
      const next = {
        ...purchaseSession,
        ...(Array.isArray(message.batchCandidates) && message.batchCandidates.length
          ? { batchCandidates: message.batchCandidates, batchSize: message.batchCandidates.length } : {}),
        preflightRetryEligible,
        soldOutRecheck: soldOutOnlyStop,
        dataRecheck: dataRecheckStop,
        transientRecheckCount,
        preflightFailureKinds: Array.isArray(message.preflightFailureKinds) ? message.preflightFailureKinds : [],
        cartAddAttempted: message.status === "cart-added" || message.status === "checkout-ready" ||
          message.cartAddAttempted === true || purchaseSession.cartAddAttempted === true,
        preflightRetryAt: preflightRetryEligible ? Date.now() : null,
        ...(message.status === "cart-added" ? {
          cartAddCompletedAt,
          purchasePhaseMetrics,
          ...(message.cartReadbackMode === "same-tab" ? { cartReadbackMode: "same-tab" } : {})
        } : {}),
        candidateResults,
        status: message.status, updatedAt: Date.now(), reason: message.reason || ""
      };
      const nextStatus = message.status === "cart-added" ? "checking-cart" : message.status;
      const saved = await purchaseSessionStore.update(() => ({ ...next, status: nextStatus }), {
        inQueue: true, expectedSessionKey: sessionKey, expectedTabId: sender.tab?.id,
        expectedStatuses: [purchaseSession.status],
        extraState: { status: message.status === "checkout-ready" ? "Waiting for review at checkout" :
          message.status === "cart-added" ? "Verifying the whole cart" :
          soldOutOnlyStop ? "Selected variant sold out – re-checking" :
          dataRecheckStop ? "Shop data unavailable – re-checking" : "Purchase needs review" }
      });
      if (!saved.ok) return { ok: false, reason: "purchase-session-save-failed" };
      if (message.status === "stopped") {
        await markCartAddAttemptUncertainForSession(purchaseSession, message.reason || "The purchase stopped and the cart add result could not be confirmed.");
      }
      if (message.status === "cart-added") {
        if (message.cartReadbackMode !== "same-tab") {
          try { await chrome.tabs.update(sender.tab.id, { url: "https://www.mellojoyjapan.com/cart" }); }
        catch {
          await markCartAddAttemptUncertainForSession(purchaseSession, "The cart page could not be opened, so the cart add result could not be checked against the whole cart.");
          const stopped = await purchaseSessionStore.update(current => ({
            ...current, status: "stopped", reason: "Could not open the cart page"
          }), {
            inQueue: true, expectedSessionKey: sessionKey, expectedTabId: sender.tab?.id,
            expectedStatuses: ["checking-cart"], extraState: { status: "Stopped at the cart check" }
          });
          if (!stopped.ok) return;
          await notify("Cart check stopped", "The shop's cart page could not be opened.");
          notifyDiscordEvent("purchase-failed", "Cart page could not be opened · safety stop", "The official cart page could not be opened.",
            "cart-page-open-failed|" + String(purchaseSession.startedAt || purchaseSession.tabId || "session")).catch(() => {});
          }
        }
      } else if (message.status === "checkout-ready") {
        await notify("Checkout opened", "Check products, quantities, address and payment, then place the order yourself.");
        triggerWakeAlarm("checkout", "checkout-ready", "Checkout ready – pay now",
          "Check products, quantities, address and payment in the shop tab, then place the order yourself.").catch(() => {});
      } else if (soldOutOnlyStop) {
        // Quiet on purpose: no notification, Discord message or wake alarm for "still sold out".
        if (!Number(purchaseSession.soldOutRecheckCount)) {
          addCommunicationLog({
            direction: "Sold out",
            message: "Selected variant(s) sold out according to the shop's product data: " +
              (message.preflightFailureKinds || []).map(item => item.code).join(" / ") +
              ". Nothing was added to the cart; re-checking every " +
              Math.round(globalThis.MellojoyBackgroundDetectionDecisionUtils.SOLD_OUT_RECHECK_MS / 1000) +
              " s until the window ends."
          }).catch(() => {});
        }
        scheduleSoldOutRecheck();
      } else if (dataRecheckStop) {
        const delayMs = globalThis.MellojoyBackgroundDetectionDecisionUtils.recheckDelayMs(next);
        addCommunicationLog({
          direction: "Re-check",
          message: "The shop's data could not be read (" + String(message.reason || "unknown").slice(0, 160) +
            "). Nothing was added to the cart; checking again in " + Math.round(delayMs / 1000) + " s"
        }).catch(() => {});
        // One short disturbance is not worth waking the user; a lasting one is.
        if (transientRecheckCount === 3) {
          const reason = "The shop's data could not be read 3 times in a row. Nothing was added to the cart; the bot keeps trying.";
          await notify("Shop data unavailable", reason);
          notifyDiscordEvent("purchase-failed", "Shop data unavailable – still trying", reason,
            "data-recheck|" + japanDate()).catch(() => {});
        }
        scheduleSoldOutRecheck(delayMs);
      } else {
        await notify("Purchase stopped", message.reason || "The product state could not be confirmed.");
        notifyDiscordEvent("purchase-failed", "Purchase stopped for safety", message.reason || "The product state could not be confirmed.",
          "purchase-stop|" + String(purchaseSession.startedAt || purchaseSession.tabId || "session")).catch(() => {});
      }
      return {
        ok: true,
        cartReadbackAllowed: message.status === "cart-added" && message.cartReadbackMode === "same-tab"
      };
    });
    // Shared serial queue preserves order and recovers after an individual task failure.
    task.then(result => sendResponse(result || { ok: true })).catch(error => {
      console.error("Mellojoy purchase result error", error);
      sendResponse({ ok: false });
    });
    return true;
  }
  if (message?.type === "GET_STATE") {
    if (!isExtensionUiSender(sender)) {
      sendResponse({ ok: false, reason: "Use the extension's own pages for this." });
      return false;
    }
    chrome.storage.local.get(null).then(sendResponse);
    return true;
  }
});

// The full product data collection is a read-only task, independent of monitoring and purchasing.
let productJsonCollectionRunning = false;
const PRODUCT_JSON_COLLECTION_ALARM = "mellojoy-product-json-collection";
const PRODUCT_JSON_COLLECTION_MAX_PAGES = 10;
const PRODUCT_JSON_COLLECTION_PAGE_SIZE = 250;
const waitForCollectionPage = ms => new Promise(resolve => setTimeout(resolve, ms));
async function setProductJsonCollectionStatus(patch) {
  const current = (await chrome.storage.local.get("productJsonCollectionStatus")).productJsonCollectionStatus || {};
  await chrome.storage.local.set({ productJsonCollectionStatus: { ...current, ...patch, updatedAt: Date.now() } });
}
async function runProductJsonCollection() {
  if (productJsonCollectionRunning) return { ok: false, reason: "The product data collection is already running" };
  const win = await loadMonitorWindow();
  if (!monitorWindowUtils.isInWindow(win, japanClock())) {
    return { ok: false, reason: "The product data collection only runs between " + win.start + " and " + win.end + " JST" };
  }
  productJsonCollectionRunning = true;
  const startedAt = Date.now();
  const seenHandles = new Set();
  let productsFetched = 0, snapshotsSaved = 0, pagesFetched = 0, failedProducts = 0;
  let catalogExhausted = false, globalCompletion = null;
  const allProducts = [];
  await chrome.storage.local.set({ productJsonCatalogAudit: null });
  await setProductJsonCollectionStatus({
    state: "running", startedAt, completedAt: null, productsFetched: 0,
    snapshotsSaved: 0, pagesFetched: 0, failedProducts: 0, collectedHandles: [], complete: false, error: ""
  });
  addCommunicationLog({ direction: "Collect", message: "Product data collection started (read-only, independent of purchasing)" }).catch(() => {});
  try {
    const catalogResponse = await fetch(chrome.runtime.getURL("catalog.json"));
    if (!catalogResponse.ok) throw new Error("Could not read the catalog");
    const auditCatalog = await catalogResponse.json();
    const { variantMappings = {} } = await chrome.storage.local.get("variantMappings");
    for (let page = 1; page <= PRODUCT_JSON_COLLECTION_MAX_PAGES; page += 1) {
      if (monitorWindowUtils.isAfterWindow(win, japanClock())) break;
      const requestUrl = "https://www.mellojoyjapan.com/products.json?limit=" +
        PRODUCT_JSON_COLLECTION_PAGE_SIZE + "&page=" + page;
      const response = await fetch(requestUrl, {
        method: "GET", credentials: "omit", cache: "no-store",
        headers: { Accept: "application/json" }
      });
      if (!response.ok) {
        const reason = "Fetching the product list failed (HTTP " + response.status + "). Not retried automatically.";
        await setProductJsonCollectionStatus({
          state: "partial", error: reason, lastHttpStatus: response.status,
          productsFetched, snapshotsSaved, pagesFetched, failedProducts
        });
        break;
      }
      let payload;
      try { payload = await response.json(); }
      catch { throw new Error("The product list response is not valid JSON"); }
      if (new URL(response.url || requestUrl).origin !== "https://www.mellojoyjapan.com" ||
          !Array.isArray(payload?.products)) throw new Error("The product list has an unexpected format or origin");
      const products = payload.products;
      allProducts.push(...products);
      pagesFetched += 1;
      productsFetched += products.length;
      const pageAudit = MellojoyProductJsonCollectionUtils.auditCatalog(auditCatalog, products, null, variantMappings);
      const relevantHandles = new Set(pageAudit.results.flatMap(item => item.handles || (item.handle ? [item.handle] : [])));
      const pageSnapshots = [];
      for (const product of products) {
        const handle = String(product?.handle || "").trim();
        if (!handle || seenHandles.has(handle) || !relevantHandles.has(handle)) continue;
        seenHandles.add(handle);
        try {
          const sourceUrl = "https://www.mellojoyjapan.com/products/" + encodeURIComponent(handle);
          pageSnapshots.push(MellojoyProductJsonSnapshotUtils.buildSnapshot(product, {
            handle, sourceUrl, fetchedAt: Date.now()
          }));
        } catch (error) {
          failedProducts += 1;
          addCommunicationLog({ direction: "Collect", message: "Product JSON not saved: " + handle + " / " + String(error?.message || error).slice(0, 100) }).catch(() => {});
        }
      }
      if (pageSnapshots.length) {
        const saveTask = productJsonSnapshotQueue.then(async () => {
          let records = (await chrome.storage.local.get("productJsonSnapshots")).productJsonSnapshots || [];
          for (const snapshot of pageSnapshots) {
            records = MellojoyProductJsonSnapshotUtils.mergeSnapshotRecords(records, snapshot).records;
          }
          await chrome.storage.local.set({ productJsonSnapshots: records });
          return records;
        });
        productJsonSnapshotQueue = saveTask.catch(() => {});
        await saveTask;
        snapshotsSaved += pageSnapshots.length;
      }
      await setProductJsonCollectionStatus({
        state: "running", productsFetched, snapshotsSaved, pagesFetched, failedProducts,
        currentPage: page, lastPageProductCount: products.length
      });
      const globalAudit = MellojoyProductJsonCollectionUtils.auditCatalog(
        auditCatalog, allProducts, allProducts.length, variantMappings, { collectionComplete: false }
      );
      globalCompletion = MellojoyProductJsonCollectionUtils.assessGlobalCollectionCompletion(globalAudit);
      await setProductJsonCollectionStatus({
        globalCandidateCount: globalCompletion.candidateCount,
        globalCompletedCount: globalCompletion.completedCount,
        globalUnresolvedCount: globalCompletion.unresolvedCount,
        globalUnresolvedCodes: globalCompletion.unresolvedCodes.slice(0, 120),
        globalCompletionReason: globalCompletion.reason
      });
      if (globalCompletion.complete) break;
      if (products.length < PRODUCT_JSON_COLLECTION_PAGE_SIZE) { catalogExhausted = true; break; }
      if (page < PRODUCT_JSON_COLLECTION_MAX_PAGES) await waitForCollectionPage(350);
    }
    const latestStatus = (await chrome.storage.local.get("productJsonCollectionStatus")).productJsonCollectionStatus || {};
    const completedAt = Date.now();
    const reachedWindowEnd = monitorWindowUtils.isAfterWindow(win, japanClock());
    const complete = latestStatus.state !== "partial" && globalCompletion?.complete === true && failedProducts === 0 && !reachedWindowEnd;
    const state = complete ? "completed" : "partial";
    const stopReason = complete ? "collection-complete" :
      reachedWindowEnd ? "collection-window-ended" :
      catalogExhausted ? "catalog-exhausted-with-unresolved-identities" : "collection-incomplete";
    await setProductJsonCollectionStatus({
      state, startedAt, completedAt, durationMs: completedAt - startedAt,
      productsFetched, snapshotsSaved, pagesFetched, failedProducts,
      collectedHandles: [...seenHandles], complete,
      error: latestStatus.error || (!complete ? (reachedWindowEnd ? "Saved what was fetched before the collection window ended" : "Could not confirm that all pages were fetched") : ""),
      maxPagesReached: pagesFetched >= PRODUCT_JSON_COLLECTION_MAX_PAGES && !catalogExhausted,
      stopReason, globalCandidateCount: globalCompletion?.candidateCount ?? null,
      globalCompletedCount: globalCompletion?.completedCount ?? null,
      globalUnresolvedCount: globalCompletion?.unresolvedCount ?? null,
      globalUnresolvedCodes: globalCompletion?.unresolvedCodes?.slice(0, 120) || []
    });
    await chrome.alarms.clear(PRODUCT_JSON_COLLECTION_ALARM);
    if (complete) {
      const tabs = await chrome.tabs.query({ url: "https://www.mellojoyjapan.com/*" });
      await Promise.all(tabs.filter(tab => Number.isInteger(tab.id)).map(tab =>
        chrome.tabs.sendMessage(tab.id, { type: "STOP_PRODUCT_INFO_COLLECTION", reason: "collection-complete" }).catch(() => {})
      ));
    }
    addCommunicationLog({ direction: "Collect", message: "Product data collection finished: " + stopReason + " / listed " + productsFetched +
      " / saved " + snapshotsSaved + " / failed " + failedProducts + " / " + pagesFetched + " pages" }).catch(() => {});
    return { ok: state === "completed", productsFetched, snapshotsSaved, pagesFetched, failedProducts };
  } catch (error) {
    const reason = String(error?.message || error).slice(0, 220);
    await setProductJsonCollectionStatus({
      state: "error", completedAt: Date.now(), productsFetched, snapshotsSaved,
      pagesFetched, failedProducts, collectedHandles: [...seenHandles], complete: false, error: reason
    });
    addCommunicationLog({ direction: "Collect", message: "Product data collection error: " + reason }).catch(() => {});
    return { ok: false, reason };
  } finally {
    productJsonCollectionRunning = false;
  }
}
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "SCHEDULE_PRODUCT_JSON_COLLECTION") {
    if (!isExtensionUiSender(sender)) {
      sendResponse({ ok: false, reason: "Use the extension's own pages for this." });
      return false;
    }
    (async () => {
      const clock = japanClock(), today = japanDate();
      const win = await loadMonitorWindow();
      if (monitorWindowUtils.isAfterWindow(win, clock)) return { ok: false, reason: "Today's collection window has ended" };
      if (monitorWindowUtils.isBeforeWindow(win, clock)) {
        const when = nextJapanStartEpoch(win);
        await chrome.storage.local.set({
          productJsonCollectionScheduledDate: today,
          productJsonCollectionStatus: { state: "scheduled", scheduledAt: Date.now(), scheduledFor: when, updatedAt: Date.now() }
        });
        await chrome.alarms.create(PRODUCT_JSON_COLLECTION_ALARM, { when });
        return { ok: true, scheduled: true };
      }
      await chrome.storage.local.set({ productJsonCollectionScheduledDate: today });
      return await runProductJsonCollection();
    })().then(sendResponse).catch(error => sendResponse({ ok: false, reason: String(error?.message || error) }));
    return true;
  }
  if (message?.type === "CANCEL_PRODUCT_JSON_COLLECTION") {
    if (!isExtensionUiSender(sender)) {
      sendResponse({ ok: false, reason: "Use the extension's own pages for this." });
      return false;
    }
    chrome.alarms.clear(PRODUCT_JSON_COLLECTION_ALARM).then(async () => {
      await chrome.storage.local.set({ productJsonCollectionScheduledDate: "", productJsonCollectionStatus: { state: "cancelled", updatedAt: Date.now() } });
      sendResponse({ ok: true });
    }).catch(() => sendResponse({ ok: false }));
    return true;
  }
});
async function reconcileProductJsonCollectionAlarm(trigger) {
  const state = await chrome.storage.local.get([
    "productJsonCollectionScheduledDate", "productJsonCollectionStatus"
  ]);
  const status = state.productJsonCollectionStatus || {};
  const alarm = await chrome.alarms.get(PRODUCT_JSON_COLLECTION_ALARM);
  const win = await loadMonitorWindow();
  const decision = globalThis.MellojoyProductJsonCollectionAlarmUtils.decideRecovery({
    windowStart: win.start, windowEnd: win.end,
    scheduledDate: state.productJsonCollectionScheduledDate,
    today: japanDate(),
    clock: japanClock(),
    state: status.state,
    scheduledFor: status.scheduledFor,
    now: Date.now(),
    alarmExists: Boolean(alarm)
  });
  addPerformanceMetric({
    source: "product-json-collection-alarm-recovery",
    trigger, action: decision.action, reason: decision.reason,
    scheduledState: status.state || "none",
    scheduledFor: Number.isFinite(Number(status.scheduledFor)) ? Number(status.scheduledFor) : null,
    alarmExists: Boolean(alarm)
  }).catch(() => {});

  if (decision.action === "none") return decision;
  if (decision.action === "clear-stale" || decision.action === "expire") {
    await chrome.alarms.clear(PRODUCT_JSON_COLLECTION_ALARM);
    await chrome.storage.local.set({
      productJsonCollectionScheduledDate: "",
      productJsonCollectionStatus: {
        ...status, state: "expired", complete: false,
        error: decision.reason === "scheduled-date-mismatch"
          ? "Not started: the schedule is not for today"
          : "Not started: outside today's window or schedule incomplete",
        recoveryAt: Date.now(), recoveryTrigger: trigger, recoveryReason: decision.reason,
        updatedAt: Date.now()
      }
    });
    addCommunicationLog({
      direction: "Collect", message: "Expired collection alarm removed: " + decision.reason
    }).catch(() => {});
    return decision;
  }
  if (decision.action === "ensure-alarm") {
    await chrome.alarms.create(PRODUCT_JSON_COLLECTION_ALARM, { when: decision.when });
    await setProductJsonCollectionStatus({
      recoveryAt: Date.now(), recoveryTrigger: trigger,
      recoveryReason: decision.reason, scheduledFor: decision.when
    });
    addCommunicationLog({
      direction: "Collect", message: "Collection alarm restored: " + decision.reason
    }).catch(() => {});
    return decision;
  }
  if (decision.action === "run-now") {
    await chrome.alarms.clear(PRODUCT_JSON_COLLECTION_ALARM);
    await setProductJsonCollectionStatus({
      recoveryAt: Date.now(), recoveryTrigger: trigger, recoveryReason: decision.reason
    });
    addCommunicationLog({
      direction: "Collect", message: "Missed collection alarm detected inside the window; running it now"
    }).catch(() => {});
    return await runProductJsonCollection();
  }
  return decision;
}
chrome.alarms.onAlarm.addListener(async alarm => {
  if (alarm.name !== PRODUCT_JSON_COLLECTION_ALARM) return;
  await reconcileProductJsonCollectionAlarm("alarm-fired");
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "SAVE_DISCORD_WEBHOOK" || message?.type === "TEST_DISCORD_WEBHOOK") {
    if (!isExtensionUiSender(sender)) {
      sendResponse({ ok: false, reason: "Use the extension's own pages for this." });
      return false;
    }
  }
  if (message?.type === "RESET_PURCHASE_SESSION") {
    if (!isExtensionUiSender(sender)) {
      sendResponse({ ok: false, reason: "Use the extension's own pages for this." });
      return false;
    }
    (async () => {
      const lockKey = globalThis.MellojoyCartAddUncertaintyUtils.STORAGE_KEY;
      const { enabled, purchaseSession, [lockKey]: cartAddAttemptLock } =
        await chrome.storage.local.get(["enabled", "purchaseSession", lockKey]);
      if (cartAddAttemptLock &&
          !globalThis.MellojoyCartAddUncertaintyUtils.canManuallyResolve(
            cartAddAttemptLock, message.attemptId, message.confirmCartAddUncertain === true
          )) {
        return { ok: false, reason: "The cart add result is unconfirmed. Check the shop's cart yourself, then confirm again." };
      }
      if (cartAddAttemptLock && purchaseSession?.status === "adding-to-cart" &&
          Number.isInteger(purchaseSession.tabId) && purchaseSession.sessionId) {
        // Stop any still-running page request before the user performs the explicit
        // manual reconciliation. Aborting cannot retract a request already accepted.
        try {
          await chrome.tabs.sendMessage(purchaseSession.tabId, {
            type: "CANCEL_PURCHASE",
            sessionId: purchaseSession.sessionId,
            sessionStartedAt: purchaseSession.startedAt
          });
        } catch {}
      }
      // An "in progress" purchase whose tab is gone or silent can never finish by itself.
      const sessionTab = Number.isInteger(purchaseSession?.tabId)
        ? await chrome.tabs.get(purchaseSession.tabId).catch(() => null) : null;
      const abandoned = globalThis.MellojoyPurchaseSessionRecoveryUtils.isAbandoned(purchaseSession, sessionTab, Date.now());
      const resettableStatuses = ["checkout-ready", "stopped", "error", "completed", "failed",
        ...(abandoned ? [purchaseSession.status] : []),
        ...(cartAddAttemptLock && message.confirmCartAddUncertain === true ? ["adding-to-cart"] : [])];
      const result = await purchaseSessionStore.update(current =>
        resettableStatuses.includes(current.status) ? { status: "idle" } : null, {
          expectedSessionKey: purchaseSessionStore.getSessionKey(purchaseSession),
          expectedStatuses: resettableStatuses, extraState: { status: enabled ? "Monitoring" : "Stopped" }
        });
      if (!result.ok) {
        return { ok: false, reason: "A purchase is running or the session changed. Check the state again." };
      }
      // The user's explicit confirmation is the only non-automatic way to clear
      // a lock that could not be reconciled by a verified cart snapshot.
      if (cartAddAttemptLock) await chrome.storage.local.remove(lockKey);
      return { ok: true, status: "idle" };
    })().then(sendResponse).catch(error => sendResponse({
      ok: false, reason: String(error?.message || "The purchase lock could not be released.").slice(0, 160)
    }));
    return true;
  }
  if (message?.type === "AUTO_ORDER_OUTCOME_DETECTED") {
    (async () => {
      const outcome = String(message.outcome || "");
      if (!["completed", "failed"].includes(outcome) ||
          !sender.tab || !Number.isInteger(sender.tab.id) ||
          !String(sender.url || sender.tab.url || "").startsWith("https://www.mellojoyjapan.com/")) {
        return { ok: false, reason: "Ignored a result that did not come from the shop's order result page." };
      }
      const expectedStartedAt = Number(message.sessionStartedAt);
      const expectedSessionId = String(message.sessionId || "");
      if (!Number.isFinite(expectedStartedAt) || expectedStartedAt <= 0 || !expectedSessionId) {
        return { ok: false, reason: "The purchase session is missing its identity." };
      }
      const completed = outcome === "completed";
      const at = Date.now();
      const result = await purchaseSessionStore.update(current => {
        if (current.status !== "checkout-ready" || Number(current.startedAt) !== expectedStartedAt) return null;
        return {
          ...current, status: completed ? "completed" : "failed",
          outcomeSource: "official-page-observer", outcomeEvidence: String(message.evidence || "").slice(0, 100),
          ...(completed ? { completedAt: at } : { failedAt: at, failureReason: "The shop's checkout showed a payment failure." }),
          updatedAt: at
        };
      }, {
        expectedSessionKey: "id:" + expectedSessionId, expectedTabId: sender.tab.id,
        expectedStatuses: ["checkout-ready"],
        extraState: { status: completed ? "Order completion detected" : "Payment failure detected" }
      });
      if (!result.ok) return { ok: false, reason: "Not recorded: the purchase is not waiting at checkout." };
      const sessionKey = String(result.previousSession.startedAt || sender.tab.id);
      const notification = await notifyDiscordEvent(
        completed ? "order-completed" : "purchase-failed",
        completed ? "Order completion detected" : "Payment failure detected",
        completed ? "The shop's order confirmation page was detected automatically." : "The shop explicitly showed a declined payment. Please check your order status.",
        "purchase-outcome-auto|" + sessionKey
      );
      await chrome.storage.local.set({
        enabled: false, dailyConfirmedDate: "",
        status: completed ? "Purchase result final · monitoring stopped" : "Payment failure confirmed · monitoring stopped"
      });
      await Promise.all([
        chrome.alarms.clear("mellojoy-daily-start"),
        chrome.alarms.clear("mellojoy-minute-check"),
        chrome.alarms.clear(PRODUCT_JSON_COLLECTION_ALARM)
      ]);
      await setMonitorOwner(null);
      await addCommunicationLog({
        direction: "Purchase result", message: (completed ? "order-completed" : "purchase-failed") +
          " detected on the shop page. Discord notification " + (notification?.ok ? "sent" : "not confirmed / failed") +
          ". Purchase monitoring ended."
      });
      return { ok: true, outcome, notificationDelivered: notification?.ok === true, stopped: true };
    })().then(sendResponse).catch(error => sendResponse({
      ok: false, reason: String(error?.message || "Processing the detected purchase result failed.").slice(0, 160)
    }));
    return true;
  }
  if (message?.type === "RECORD_PURCHASE_OUTCOME") {
    if (!isExtensionUiSender(sender)) {
      sendResponse({ ok: false, reason: "Use the extension's own pages for this." });
      return false;
    }
    (async () => {
      const outcome = String(message.outcome || "");
      if (!["completed", "failed"].includes(outcome)) return { ok: false, reason: "Invalid purchase result." };
      const at = Date.now();
      const orderNumber = String(message.orderNumber || "").trim().slice(0, 80);
      const reason = String(message.reason || "").trim().slice(0, 500);
      const completed = outcome === "completed";
      const expectedTabId = Number(message.tabId);
      const expectedStartedAt = Number(message.sessionStartedAt);
      const expectedSessionId = String(message.sessionId || "");
      if (!Number.isInteger(expectedTabId) || expectedTabId < 0 ||
          !Number.isFinite(expectedStartedAt) || expectedStartedAt <= 0) {
        return { ok: false, reason: "Cannot identify the purchase to record. Refresh and try again." };
      }
      const expectedSessionKey = expectedSessionId
        ? "id:" + expectedSessionId
        : "started:" + expectedStartedAt + ":" + expectedTabId;
      const result = await purchaseSessionStore.update(current => {
        if (current.status !== "checkout-ready" || Number(current.startedAt) !== expectedStartedAt) return null;
        return {
          ...current, status: completed ? "completed" : "failed",
          ...(completed ? { completedAt: at, orderNumber } : { failedAt: at, failureReason: reason || "The order could not be completed." }),
          candidateResults: (current.candidateResults || []).map(item =>
            ["checkout-ready", "cart-verified"].includes(item.status)
              ? { ...item, status: completed ? "completed" : "failed", stage: completed ? "completed" : "failed", updatedAt: at }
              : item
          ),
          updatedAt: at
        };
      }, {
        expectedSessionKey, expectedTabId, expectedStatuses: ["checkout-ready"],
        extraState: { status: completed ? "Order completion recorded" : "Purchase failure recorded" }
      });
      if (!result.ok) return { ok: false, reason: "No purchase is waiting at checkout. The state may have changed." };
      const previous = result.previousSession, next = result.session;
      const sessionId = String(previous.startedAt || previous.tabId || at);
      if (completed) {
        notifyDiscordEvent("order-completed", "Order completed", "Order completion was confirmed manually on the shop.",
          "purchase-completed|" + sessionId).catch(() => {});
      } else {
        notifyDiscordEvent("purchase-failed", "Purchase failure recorded",
          reason || "The order could not be completed on the shop. Please check your order status manually.",
          "purchase-failed-manual|" + sessionId).catch(() => {});
      }
      return { ok: true, status: next.status };
    })().then(sendResponse).catch(error => sendResponse({
      ok: false, reason: String(error?.message || "The purchase result could not be recorded.").slice(0, 160)
    }));
    return true;
  }
  if (message?.type === "SAVE_DISCORD_WEBHOOK") {
    (async () => {
      const value = globalThis.MellojoyDiscordWebhookUtils.normalizeWebhookUrl(message.url);
      if (value) await chrome.storage.local.set({ discordWebhookUrl: value });
      else await chrome.storage.local.remove("discordWebhookUrl");
      return { ok: true, configured: Boolean(value) };
    })().then(sendResponse).catch(error => sendResponse({
      ok: false, reason: String(error?.message || "The webhook URL could not be saved.").slice(0, 120)
    }));
    return true;
  }
  if (message?.type === "TEST_DISCORD_WEBHOOK") {
    (async () => {
      const { discordWebhookUrl = "" } = await chrome.storage.local.get("discordWebhookUrl");
      return await globalThis.MellojoyDiscordWebhookUtils.sendTestWebhook(discordWebhookUrl, fetch, await loadTranslate());
    })().then(sendResponse).catch(() => sendResponse({
      ok: false, reason: "The Discord test message failed."
    }));
    return true;
  }
});

// Wake-up alarm test and stop from the extension's own pages.
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "WAKE_ALARM_TEST" && message?.type !== "WAKE_ALARM_STOP") return false;
  if (!isExtensionUiSender(sender)) {
    sendResponse({ ok: false, reason: "Use the extension's own pages for this." });
    return false;
  }
  const task = message.type === "WAKE_ALARM_TEST"
    ? triggerWakeAlarm("inStock", "test", "Alarm test", "This is how the wake-up alarm sounds. It stops by itself after " +
      wakeAlarmUtils.TEST_SECONDS + " s.", { test: true })
    : stopWakeAlarm("acknowledged in the extension");
  task.then(sendResponse).catch(error => sendResponse({ ok: false, reason: String(error?.message || error) }));
  return true;
});
// "Take over" on the shop page's status badge: silences the alarm and stops the bot from acting. This is
// the only control accepted from a shop page; it can stop the bot, never start or unlock anything.
async function takeOverPurchase(tabId) {
  stopWakeAlarm("taken over by the user").catch(() => {});
  const recovery = globalThis.MellojoyPurchaseSessionRecoveryUtils;
  const result = await purchaseQueue.enqueue(async () => {
    const lockKey = globalThis.MellojoyCartAddUncertaintyUtils.STORAGE_KEY;
    const { purchaseSession, [lockKey]: lock } = await chrome.storage.local.get(["purchaseSession", lockKey]);
    if (recovery.isTakenOver(purchaseSession)) return { ok: true };
    if (purchaseSession?.status === "adding-to-cart" && Number.isInteger(purchaseSession.tabId)) {
      // Aborts product checks still running. A cart add that was already sent cannot be taken back.
      await chrome.tabs.sendMessage(purchaseSession.tabId, {
        type: "CANCEL_PURCHASE", sessionId: purchaseSession.sessionId, sessionStartedAt: purchaseSession.startedAt
      }).catch(() => {});
    }
    return purchaseSessionStore.update(current => recovery.buildTakeOver(current, {
      tabId, now: Date.now(), sessionId: crypto.randomUUID(), cartAddSent: Boolean(lock)
    }), { inQueue: true, extraState: { status: "You took over" } });
  });
  // Again after saving: an alarm that was already on its way must not start now.
  await stopWakeAlarm("taken over by the user");
  if (!result.ok) return { ok: false, reason: "The bot could not be stopped. Try again." };
  addCommunicationLog({ direction: "Take over", message: "The user took over on the shop page; the bot no longer acts." }).catch(() => {});
  return { ok: true };
}
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "TAKE_OVER_PURCHASE") return false;
  if (sender?.id !== chrome.runtime.id || !Number.isInteger(sender.tab?.id) || sender.frameId !== 0 ||
      !/^https:\/\/www\.mellojoyjapan\.com\//.test(String(sender.url || ""))) {
    sendResponse({ ok: false, reason: "Use the button on the shop page." });
    return false;
  }
  takeOverPurchase(sender.tab.id).then(sendResponse)
    .catch(error => sendResponse({ ok: false, reason: String(error?.message || error).slice(0, 160) }));
  return true;
});
// Separate listeners, loaded last so that the purchase flow's own listeners always run first.
importScripts("checkout-recorder-utils.js", "checkout-recorder-store.js", "checkout-recorder-background.js",
  "checkout-sample-utils.js", "checkout-sample-background.js");
