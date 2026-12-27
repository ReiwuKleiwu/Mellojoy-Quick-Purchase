// Decides when the checkout recorder runs: from a cart add (or the button in the Control room) for up
// to 90 minutes, only in that shop tab and in tabs it opens (e.g. a payment window).
(() => {
  "use strict";
  // The sample recording (checkout-sample-background.js) runs beside a purchase recording and never replaces it.
  const STATE_KEY = "checkoutRecording", SAMPLE_KEY = "checkoutSampleRecording";
  const MAX_DURATION_MS = 90 * 60 * 1000;
  const store = globalThis.MellojoyCheckoutRecorderStore;
  const utils = globalThis.MellojoyCheckoutRecorderUtils;
  const SESSION_FIELDS = ["status", "reason", "cartReadbackMode", "checkoutPageRoute", "checkoutUiBlockingReason", "checkoutWaitState",
    "queueIndicator", "queueEstimateText", "queueStockState", "accessChallengeIndicator", "checkoutErrorCode", "checkoutNavigationFailureCode",
    "checkoutNavigationMethod", "checkoutRequestToArrivalMs", "navigationResponseStatus"];
  let queue = Promise.resolve();
  const enqueue = task => { const next = queue.then(task); queue = next.catch(error => { console.warn("Mellojoy checkout recorder", error); }); return next; };

  async function current(key = STATE_KEY) {
    const { [key]: state } = await chrome.storage.session.get(key);
    return state && Date.now() < state.until ? state : null;
  }
  async function recordingOf(tabId) {
    for (const key of [STATE_KEY, SAMPLE_KEY]) {
      const state = await current(key);
      if (state?.tabIds.includes(tabId)) return state;
    }
    return null;
  }
  const keyOf = state => state.trigger === "sample" ? SAMPLE_KEY : STATE_KEY;
  const log = (state, entry) => store.add(state.id, { at: Date.now(), ...entry });
  async function start(tabId, trigger, purchaseSessionId = "") {
    const { [store.SETTING_KEY]: enabled } = await chrome.storage.local.get(store.SETTING_KEY);
    if (!Number.isInteger(tabId) || (enabled === false && trigger !== "manual")) return null;
    const key = trigger === "sample" ? SAMPLE_KEY : STATE_KEY;
    const active = await current(key);
    if (active && (active.tabIds.includes(tabId) && trigger !== "manual" && active.purchaseSessionId === purchaseSessionId)) return active;
    if (active) await finish(active, "replaced");
    const startedAt = Date.now();
    const state = { id: (trigger === "sample" ? "checkout-sample-" : "checkout-") + startedAt, tabIds: [tabId], trigger, purchaseSessionId, startedAt, until: startedAt + MAX_DURATION_MS };
    await store.create({ id: state.id, startedAt, trigger, extensionVersion: chrome.runtime.getManifest().version });
    await chrome.storage.session.set({ [key]: state });
    await log(state, { kind: "recording-started", trigger });
    chrome.tabs.sendMessage(tabId, { type: "CHECKOUT_RECORDER_START" }).catch(() => {});
    return state;
  }
  async function finish(state, reason) {
    await log(state, { kind: "recording-ended", reason });
    await chrome.storage.session.remove(keyOf(state));
    for (const tabId of state.tabIds) chrome.tabs.sendMessage(tabId, { type: "CHECKOUT_RECORDER_STOP" }).catch(() => {});
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    const lock = changes.cartAddAttemptLock?.newValue;
    if (lock && !changes.cartAddAttemptLock.oldValue && Number.isInteger(lock.tabId)) {
      enqueue(() => start(lock.tabId, "cart-add", String(lock.sessionId || ""))).catch(() => {});
    }
    const before = changes.purchaseSession?.oldValue, after = changes.purchaseSession?.newValue;
    // A purchase the user continues by hand is recorded too.
    if (after?.userTookOverAt && !before?.userTookOverAt && Number.isInteger(after.tabId)) {
      enqueue(() => start(after.tabId, "take-over", String(after.sessionId || ""))).catch(() => {});
    }
    // Direct buy has no cart add, so the recording starts with the checkout request.
    if (after?.directBuy === true && before?.directBuy !== true && Number.isInteger(after.tabId)) {
      enqueue(() => start(after.tabId, "direct-buy", String(after.sessionId || ""))).catch(() => {});
    }
    if (after && SESSION_FIELDS.some(field => before?.[field] !== after[field])) {
      enqueue(async () => {
        const state = await current();
        if (state) await log(state, { kind: "purchase-session", ...Object.fromEntries(SESSION_FIELDS
          .filter(field => after[field] !== undefined && after[field] !== "").map(field => [field, after[field]])) });
      }).catch(() => {});
    }
  });
  function navigation(kind) {
    return details => {
      if (details.tabId < 0) return;
      enqueue(async () => {
        const state = await recordingOf(details.tabId);
        if (!state) return;
        await log(state, { kind, tabId: details.tabId, mainFrame: details.frameId === 0, url: utils.maskUrl(details.url),
          transition: details.transitionType || "", qualifiers: details.transitionQualifiers || [], error: details.error || "" });
      }).catch(() => {});
    };
  }
  // Pages of payment providers are not read; only their address (without ids) is noted.
  for (const [event, kind] of [["onBeforeNavigate", "navigation-start"], ["onCommitted", "navigation-committed"],
    ["onCompleted", "navigation-completed"], ["onErrorOccurred", "navigation-error"], ["onHistoryStateUpdated", "navigation-in-page"]]) {
    chrome.webNavigation?.[event]?.addListener?.(navigation(kind));
  }
  chrome.tabs.onCreated?.addListener?.(tab => {
    if (!Number.isInteger(tab.openerTabId)) return;
    enqueue(async () => {
      const state = await recordingOf(tab.openerTabId);
      if (!state) return;
      await chrome.storage.session.set({ [keyOf(state)]: { ...state, tabIds: [...state.tabIds, tab.id] } });
      await log(state, { kind: "tab-opened", tabId: tab.id, url: utils.maskUrl(tab.pendingUrl || tab.url || "") });
    }).catch(() => {});
  });
  chrome.tabs.onRemoved?.addListener?.(tabId => {
    enqueue(async () => {
      const state = await recordingOf(tabId);
      if (!state) return;
      if (tabId === state.tabIds[0]) return finish(state, "shop tab closed");
      await log(state, { kind: "tab-closed", tabId });
    }).catch(() => {});
  });
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (sender?.id !== chrome.runtime.id) return false;
    if (message?.type === "CHECKOUT_RECORDER_HELLO") {
      enqueue(async () => ({ active: Boolean(await recordingOf(sender.tab?.id)) }))
        .then(sendResponse).catch(() => sendResponse({ active: false }));
      return true;
    }
    if (message?.type === "CHECKOUT_RECORDER_ENTRY") {
      enqueue(async () => {
        const state = await recordingOf(sender.tab?.id);
        if (!state || !message.entry || typeof message.entry !== "object") return { active: false };
        await store.add(state.id, message.entry);
        return { active: true };
      }).then(sendResponse).catch(() => sendResponse({ active: true }));
      return true;
    }
    if (message?.type === "CHECKOUT_RECORDER_CONTROL") {
      if (!isExtensionUiSender(sender)) { sendResponse({ ok: false }); return false; }
      enqueue(async () => {
        const state = await current();
        if (message.action === "stop") {
          if (state) await finish(state, "stopped by the user");
          return { ok: true, active: false };
        }
        if (message.action === "start") {
          const tabs = await chrome.tabs.query({ url: "https://www.mellojoyjapan.com/*" });
          const sampleTabs = (await current(SAMPLE_KEY))?.tabIds || [];
          const tab = tabs.filter(item => !sampleTabs.includes(item.id)).sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
          if (!tab) return { ok: false, reason: "Open the shop in a tab first." };
          return { ok: Boolean(await start(tab.id, "manual")), active: true };
        }
        return { ok: true, active: Boolean(state), startedAt: state?.startedAt || null };
      }).then(sendResponse).catch(error => sendResponse({ ok: false, reason: String(error?.message || error) }));
      return true;
    }
    return false;
  });
  globalThis.MellojoyCheckoutRecorderControl = Object.freeze({
    startSample: tabId => enqueue(() => start(tabId, "sample")),
    // A sample that never got to checkout is removed, so that it does not push out a useful recording.
    discardSample: () => enqueue(async () => {
      const state = await current(SAMPLE_KEY);
      if (!state) return;
      await finish(state, "sample not completed");
      await store.remove(state.id);
    })
  });
})();
