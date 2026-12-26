// Records the way to checkout once with any available product, independent of the priority products.
// It uses a private window: that window has its own cart and session, so the cart the priority purchase
// checks stays empty. It shares no purchase state with it, rings no alarm and never places an order.
(() => {
  "use strict";
  const STATE_KEY = "checkoutSample", PENDING_KEY = "checkoutSamplePending", ALARM = "mellojoy-checkout-sample";
  const START_DELAY_MS = 5000; // A priority product that came in at the same moment goes first.
  const utils = globalThis.MellojoyCheckoutSampleUtils;
  const store = globalThis.MellojoyCheckoutRecorderStore;
  const recorder = globalThis.MellojoyCheckoutRecorderControl;
  const REFUSED = [401, 403, 429, 430];
  let queue = Promise.resolve(), startTimer = null;
  const enqueue = task => { const next = queue.then(task); queue = next.catch(error => { console.warn("Mellojoy sample checkout", error); }); return next; };
  const read = async () => (await chrome.storage.local.get(STATE_KEY))[STATE_KEY] || {};
  const save = sample => chrome.storage.local.set({ [STATE_KEY]: sample });
  const note = message => addCommunicationLog({ direction: "Sample checkout", message }).catch(() => {});
  const incognitoAllowed = async () => (await chrome.extension?.isAllowedIncognitoAccess?.()) === true;
  const later = (minutes = 1) => chrome.alarms.create(ALARM, { delayInMinutes: minutes });

  function soon(delayMs) {
    startTimer ||= setTimeout(() => { startTimer = null; enqueue(tryStart).catch(() => {}); }, delayMs);
  }

  // Called with every product report of the monitoring tab; never awaited by the purchase flow.
  function offer(items) {
    enqueue(async () => {
      if ((await read()).status === "done") return;
      const { [PENDING_KEY]: pending = [] } = await chrome.storage.session.get(PENDING_KEY);
      const next = utils.mergePending(pending, items);
      await chrome.storage.session.set({ [PENDING_KEY]: next });
      if (next.length) soon(START_DELAY_MS);
    }).catch(() => {});
  }
  async function decide(sample) {
    const settings = await chrome.storage.local.get(["checkoutSampleEnabled", store.SETTING_KEY, "detectionOnlyMode", "enabled", "dailyConfirmedDate",
      "purchaseSession", "prioritySlots", "candidates", "monitorOwnerTabId"]);
    settings.inWindow = monitorWindowUtils.isInWindow(await loadMonitorWindow(), japanClock());
    const { [PENDING_KEY]: pending = [] } = await chrome.storage.session.get(PENDING_KEY);
    return { settings, pending, ...utils.decideStart({ sample, settings, pending, incognitoAllowed: await incognitoAllowed(), today: japanDate(), now: Date.now() }) };
  }
  async function tryStart() {
    let sample = await read();
    let decision = await decide(sample);
    if (decision.action === "wait") { await later(); return; }
    if (decision.action !== "start") {
      if (decision.reason === "incognito-not-allowed" && sample.hintDay !== japanDate()) {
        await save({ ...sample, hintDay: japanDate() });
        note("Not started: allow the extension in Incognito first (chrome://extensions → Details)");
      }
      return;
    }
    // Confirm the stock with the shop's product data, one product after the other, before a window opens.
    const checked = decision.products.slice(0, 3);
    const results = await verifyStockInTab(decision.settings.monitorOwnerTabId, checked.map(item => ({ url: utils.SHOP + "/products/" + item.handle })));
    // The shop tab does not answer, e.g. because it is loading. The alarm also survives a worker restart.
    if (!results) { soon(10000); await later(); return; }
    const product = checked.find((_item, index) => results[index]?.ok && results[index].available === true);
    if (!product) {
      const gone = new Set(checked.filter((_item, index) => results[index]?.ok).map(item => item.handle));
      const rest = decision.pending.filter(item => !gone.has(item.handle));
      await chrome.storage.session.set({ [PENDING_KEY]: rest });
      if (rest.length) await later();
      return;
    }
    // The check took a moment: a priority purchase may have started since.
    sample = await read();
    decision = await decide(sample);
    if (decision.action === "wait") { await later(); return; }
    if (decision.action !== "start") return;
    const today = japanDate();
    const next = { status: "running", step: "product", day: today, attempts: utils.attemptsToday(sample, today) + 1,
      tried: [...(sample.day === today ? sample.tried || [] : []), product.handle], product, startedAt: Date.now(), tabId: null, windowId: null };
    await save(next);
    await later(utils.STEP_TIMEOUT_MS / 60000);
    try {
      const opened = await chrome.windows.create({ url: utils.SHOP + "/products/" + encodeURIComponent(product.handle), incognito: true, focused: false });
      const tab = opened?.tabs?.[0];
      if (!Number.isInteger(tab?.id) || tab.incognito !== true) {
        if (Number.isInteger(opened?.id)) await chrome.windows.remove(opened.id).catch(() => {});
        throw new Error("No private window could be opened");
      }
      Object.assign(next, { tabId: tab.id, windowId: opened.id });
      await save(next);
      if (!await recorder.startSample(tab.id)) throw new Error("The recorder did not start");
      note("Recording with " + (product.code || product.handle) + " in a private window. Nothing is ordered.");
    } catch (error) { await fail(next, String(error?.message || error)); }
  }
  async function fail(sample, reason, { giveUpToday = false } = {}) {
    await save({ ...sample, status: "failed", reason: reason.slice(0, 200), tabId: null, windowId: null,
      attempts: giveUpToday ? utils.MAX_ATTEMPTS_PER_DAY : sample.attempts });
    await recorder.discardSample();
    if (Number.isInteger(sample.windowId)) await chrome.windows.remove(sample.windowId).catch(() => {});
    await later();
    note("Not recorded: " + reason.slice(0, 200));
  }
  async function arrived(url) {
    const sample = await read();
    const reached = utils.classifyArrival(url);
    if (!reached && sample.status === "running" && url.startsWith(utils.SHOP + "/")) {
      return fail(sample, "The shop did not open checkout (" + new URL(url).pathname.slice(0, 60) + ")");
    }
    if (!reached || sample.reached === "checkout" || sample.reached === reached) return;
    await save({ ...sample, status: "done", reached, finishedAt: Date.now() });
    await chrome.alarms.clear(ALARM);
    note("Reached: " + reached + ". The recording goes on while the private window stays open (up to 90 min).");
  }
  async function handlePage(tabId, message, url) {
    const sample = await read();
    if (sample.tabId !== tabId) return {};
    // An error page is no sample. A refusal (rate limit, access check) ends the attempts for today.
    if (message.responseStatus >= 400 && (sample.status === "running" || sample.reached === "checkout") && utils.classifyArrival(url) !== "queue") {
      await fail({ ...sample, reached: "" }, "The shop answered HTTP " + message.responseStatus, { giveUpToday: REFUSED.includes(message.responseStatus) });
      return {};
    }
    if (sample.status !== "running") return {};
    if (sample.step === "product") return { action: "add", handle: sample.product.handle };
    if (sample.step === "cart") return { action: "verify-cart", variantId: sample.variantId };
    return {};
  }
  async function handleResult(tabId, message) {
    const sample = await read();
    if (sample.tabId !== tabId || sample.status !== "running") return { ok: false };
    if (message.step === "failed") {
      // Rate limited or refused: leave the shop alone for the rest of the day.
      await fail(sample, String(message.reason || "unknown error"), { giveUpToday: REFUSED.includes(message.status) });
      return { ok: true };
    }
    if (message.step === "ready" && sample.step === "product") {
      const { purchaseSession } = await chrome.storage.local.get("purchaseSession");
      if (utils.isPurchaseBusy(purchaseSession)) {
        // Not a failed attempt: tried again once the priority purchase is through.
        await fail({ ...sample, attempts: sample.attempts - 1, tried: sample.tried.slice(0, -1) }, "A priority purchase started; it goes first");
        return { ok: false };
      }
      await save({ ...sample, step: "adding" });
      return { ok: true };
    }
    if (message.step === "added" && sample.step === "adding" && Number(message.variantId) > 0) {
      await save({ ...sample, step: "cart", variantId: Number(message.variantId) });
      await chrome.tabs.update(tabId, { url: utils.SHOP + "/cart" });
    } else if (message.step === "cart-verified" && sample.step === "cart") {
      await save({ ...sample, step: "checkout" });
      await chrome.tabs.update(tabId, { url: utils.SHOP + "/checkout" });
    } else return { ok: false };
    return { ok: true };
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (sender?.id !== chrome.runtime.id) return false;
    if (message?.type === "CHECKOUT_SAMPLE_PAGE" || message?.type === "CHECKOUT_SAMPLE_RESULT") {
      if (sender.tab?.incognito !== true || sender.frameId !== 0) { sendResponse({ ok: false }); return false; }
      enqueue(() => message.type === "CHECKOUT_SAMPLE_PAGE" ? handlePage(sender.tab.id, message, String(sender.url || "")) : handleResult(sender.tab.id, message))
        .then(sendResponse).catch(() => sendResponse({ ok: false }));
      return true;
    }
    if (message?.type === "CHECKOUT_SAMPLE_CONTROL") {
      if (!isExtensionUiSender(sender)) { sendResponse({ ok: false }); return false; }
      enqueue(async () => {
        if (message.action === "again" && (await read()).status !== "running") {
          await chrome.storage.local.remove(STATE_KEY);
          enqueue(tryStart).catch(() => {});
        }
        return { ok: true, sample: await read(), incognitoAllowed: await incognitoAllowed() };
      }).then(sendResponse).catch(error => sendResponse({ ok: false, reason: String(error?.message || error) }));
      return true;
    }
    return false;
  });
  chrome.webNavigation?.onCommitted?.addListener?.(details => {
    if (details.frameId !== 0) return;
    enqueue(async () => {
      const sample = await read();
      if (sample.tabId === details.tabId && sample.step === "checkout" && ["running", "done"].includes(sample.status)) await arrived(details.url);
    }).catch(() => {});
  });
  chrome.tabs.onRemoved?.addListener?.(tabId => {
    enqueue(async () => {
      const sample = await read();
      if (sample.tabId !== tabId) return;
      if (sample.status === "running") await fail(sample, "The private window was closed", { giveUpToday: true });
      else await save({ ...sample, tabId: null, windowId: null });
    }).catch(() => {});
  });
  chrome.alarms.onAlarm?.addListener?.(alarm => {
    if (alarm.name !== ALARM) return;
    enqueue(async () => {
      const sample = await read();
      if (sample.status === "running" && Date.now() - sample.startedAt >= utils.STEP_TIMEOUT_MS - 1000) {
        // A checkout that is still loading in a busy shop gets more time; the tab is not touched.
        if (sample.step === "checkout" && Date.now() - sample.startedAt < utils.CHECKOUT_TIMEOUT_MS) return later();
        return fail(sample, "No answer from the shop in time (" + sample.step + ")");
      }
      return tryStart();
    }).catch(() => {});
  });
  globalThis.MellojoyCheckoutSample = Object.freeze({ offer });
})();
