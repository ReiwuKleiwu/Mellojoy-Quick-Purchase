// One script drives both extension pages: the popup ("Today") and the Control room. An element
// that only exists on the other page resolves to a detached placeholder, so shared logic can
// write to it without checks.
const IS_POPUP = document.body?.dataset.page === "popup";
const detachedElements = new Map();
const $ = selector => document.querySelector(selector) || detachedElements.get(selector) ||
  detachedElements.set(selector, document.createElement(/input|Url|Keywords/.test(selector) ? "input" : "div")).get(selector);
const {
  productGroupSearchText, buildProductGroups, normalizePrioritySlots, purchaseProgressState,
  syncPurchaseFlags, canResetPurchase, sessionLabel, buildProductSeriesEntries
} = globalThis.MellojoyPopupStateUtils;
const { alert, confirm, prompt } = globalThis.MellojoyDialog;
const CODE_PATTERN = /^(?:A|B|D|Z)\d{3}(?:-\d{1,2})?$/i;

// Remember the purchase session shown when a manual result starts, to detect a switch while the dialog is open.
let displayedPurchaseSessionIdentity = null;

async function ensureSeedCatalog() {
  // Retired candidates use the corrected Z072 codes. Z027 was never a released product; remove any stale local entries too.
  const obsoleteCodes = new Set(["Z072-5", "Z072-10", "Z067-2", "Z027", "Z027-5", "Z027-8"]);
  const state = await chrome.storage.local.get(["candidatesSeeded", "candidates", "prioritySlots", "productSeries", "variantMappings"]);
  const response = await fetch(chrome.runtime.getURL("catalog.json"));
  const seed = await response.json();
  const migration = MellojoyCatalogMigrationUtils.migrateLegacyZ089(state, seed);
  const existing = (migration.candidates || []).filter(item => !obsoleteCodes.has(item.code));

  // Official product identity always comes from the packaged catalog. Local user settings
  // (purchase flags, status, manual images, notes and custom fields) remain untouched.
  const merged = MellojoyCatalogSyncUtils.mergeCatalogCandidates(existing, seed);

  // Remove retired codes from saved priority slots so they cannot remain selectable.
  const slots = Array.isArray(migration.prioritySlots) ? migration.prioritySlots : ["", "", ""];
  const cleanedSlots = slots.map(slot => {
    const variantCode = typeof slot === "string" ? slot : slot?.variantCode;
    const groupCode = typeof slot === "string" ? "" : slot?.groupCode;
    return obsoleteCodes.has(variantCode) || obsoleteCodes.has(groupCode)
      ? { groupCode: "", variantCode: "" } : slot;
  });
  const obsoleteSlotsRemoved = JSON.stringify(slots) !== JSON.stringify(cleanedSlots);
  const slotsChanged = migration.slotsChanged || obsoleteSlotsRemoved;
  const needsReconfirmation = migration.requiresReconfirmation || obsoleteSlotsRemoved;
  const series = Array.isArray(migration.productSeries) ? migration.productSeries : [];
  const withoutRetiredSeries = series.filter(item => !["Z027"].includes(item.code));
  const managedSeries = [
    ["A029", "カップケーキ（仮）"],
    ["A033", "ながーいシリーズ"],
    ["Z001", "贅沢スフレ"],
    ["Z028", "チーズベアー"],
    ["Z060", "ダブルブレッド極厚仕立て"],
    ["Z062", "バタークリームチーズ"],
    ["Z071", "桜シーズン"],
    ["Z079", "アイス"],
    ["Z072", "メロジョイ贅沢スフレ"]
  ];
  const managedCodes = new Set(managedSeries.map(([code]) => code));
  const withSakura = [
    ...withoutRetiredSeries.filter(item => !managedCodes.has(item.code)),
    ...managedSeries.map(([code, name]) => ({
      ...(withoutRetiredSeries.find(item => item.code === code) || {}),
      code,
      name
    }))
  ];
  // Catalog refresh must not recalculate or overwrite the user's purchase ON/OFF settings.
  const syncedCandidates = merged;
  const candidatesChanged = JSON.stringify(state.candidates || []) !== JSON.stringify(syncedCandidates);

  if (candidatesChanged || !state.candidatesSeeded || slotsChanged || migration.changed ||
      JSON.stringify(series) !== JSON.stringify(withSakura)) {
    await chrome.storage.local.set({
      candidates: syncedCandidates,
      candidatesSeeded: true,
      prioritySlots: cleanedSlots,
      productSeries: withSakura,
      variantMappings: migration.variantMappings,
      ...(needsReconfirmation ? { enabled: false, dailyConfirmedDate: "", status: "Start unconfirmed because old candidates were safely cleaned up" } : {})
    });
  }
}
async function saveCandidates(candidates) {
  const { prioritySlots = [] } = await chrome.storage.local.get("prioritySlots");
  await chrome.storage.local.set({ candidates: syncPurchaseFlags(candidates, prioritySlots) });
  refreshPopup();
}

// DOM changes are detected immediately; the shop page's product data is re-checked conditionally every second.
async function fetchOfficialThumbnails() {
  return globalThis.MellojoyOfficialThumbnailCollector.fetchOfficialThumbnails({
    $,
    chrome,
    fetch: window.fetch.bind(window),
    DOMParser: window.DOMParser,
    MellojoyThumbnailUtils,
    MellojoyDiscoveryUtils,
    refreshPopup,
    now: () => Date.now(),
    setTimeout: window.setTimeout.bind(window)
  });
}

async function savePrioritySlots(candidates, slots) {
  await chrome.storage.local.set({
    candidates: syncPurchaseFlags(candidates, slots),
    prioritySlots: slots, enabled: false, dailyConfirmedDate: "",
    status: "Start unconfirmed because product settings changed"
  });
  await chrome.runtime.sendMessage({ type: "CANCEL_DAILY_RUN" });
  refreshPopup();
  return { ok: true };
}
function renderPrioritySlots(candidates, slots, productSeries = []) {
  // A refresh must not throw away what the user is typing into a slot's search.
  if (document.activeElement?.className === "priority-search" && document.activeElement.value) return;
  return globalThis.MellojoyPopupPrioritySlotsUI.renderPrioritySlots({
    document,
    host: $("#prioritySlots"),
    candidates,
    slots,
    productSeries,
    buildProductGroups,
    normalizePrioritySlots,
    productGroupSearchText,
    isOfficialImageUrl: MellojoyThumbnailUtils.isOfficialImageUrl,
    onGroupChange: async ({ index, groupCode, autoVariant }) => {
      const latest = await chrome.storage.local.get(["prioritySlots", "candidates"]);
      const next = normalizePrioritySlots(latest.prioritySlots || [], latest.candidates || candidates);
      if (autoVariant && next.some((item, i) => i !== index && item.variantCode === autoVariant)) {
        return { ok: false, message: "Products with the same SKU code cannot be set in multiple priority slots." };
      }
      next[index] = { groupCode, variantCode: autoVariant };
      return savePrioritySlots(latest.candidates || candidates, next);
    },
    onVariantChange: async ({ index, groupCode, variantCode }) => {
      const latest = await chrome.storage.local.get(["prioritySlots", "candidates"]);
      const next = normalizePrioritySlots(latest.prioritySlots || [], latest.candidates || candidates);
      if (variantCode && next.some((item, i) => i !== index && item.variantCode === variantCode)) {
        return { ok: false, message: "Products with the same SKU code cannot be set in multiple priority slots." };
      }
      next[index] = { groupCode, variantCode };
      return savePrioritySlots(latest.candidates || candidates, next);
    },
    onMoveUp: async index => {
      const latest = await chrome.storage.local.get(["prioritySlots", "candidates"]);
      const next = normalizePrioritySlots(latest.prioritySlots || [], latest.candidates || candidates);
      [next[index - 1], next[index]] = [next[index], next[index - 1]];
      return savePrioritySlots(latest.candidates || candidates, next);
    }
  });
}

let checkoutTimingTimer = null;
let checkoutTimingSession = null;
function renderCheckoutTiming(session) {
  checkoutTimingSession = session || {};
  const element = $("#checkoutTiming");
  if (!element) return;
  const queueActive = checkoutTimingSession.status === "queue-waiting" && Number(checkoutTimingSession.queueStartedAt) > 0;
  if (queueActive && !checkoutTimingTimer) {
    checkoutTimingTimer = setInterval(() => renderCheckoutTiming(checkoutTimingSession), 1000);
  } else if (!queueActive && checkoutTimingTimer) {
    clearInterval(checkoutTimingTimer);
    checkoutTimingTimer = null;
  }
  const duration = value => globalThis.MellojoyCheckoutTimingUtils.formatDuration(value);
  const lines = [];
  if (checkoutTimingSession.checkoutPreparationMs !== undefined && checkoutTimingSession.checkoutPreparationMs !== null)
    lines.push("Checkout preparation " + duration(checkoutTimingSession.checkoutPreparationMs));
  if (checkoutTimingSession.checkoutNavigationDispatchMs !== undefined && checkoutTimingSession.checkoutNavigationDispatchMs !== null)
    lines.push("Navigation request → dispatch " + duration(checkoutTimingSession.checkoutNavigationDispatchMs));
  if (checkoutTimingSession.checkoutRequestToArrivalMs !== undefined && checkoutTimingSession.checkoutRequestToArrivalMs !== null)
    lines.push("Navigation request → page arrival " + duration(checkoutTimingSession.checkoutRequestToArrivalMs));
  if (Number(checkoutTimingSession.queueStartedAt) > 0) {
    const waitMs = checkoutTimingSession.queueWaitMs !== undefined && checkoutTimingSession.queueWaitMs !== null
      ? checkoutTimingSession.queueWaitMs : Date.now() - checkoutTimingSession.queueStartedAt;
    const start = new Date(checkoutTimingSession.queueStartedAt).toLocaleTimeString("ja-JP");
    lines.push("Queue wait " + duration(waitMs) + (checkoutTimingSession.queueWaitMs == null ? " (started " + start + ")" : ""));
  } else if (checkoutTimingSession.status === "checkout-ready") {
    lines.push("Queue screen not detected");
  }
  if (checkoutTimingSession.checkoutReadyAfterQueueMs !== undefined && checkoutTimingSession.checkoutReadyAfterQueueMs !== null)
    lines.push("Queue end → Checkout ready " + duration(checkoutTimingSession.checkoutReadyAfterQueueMs));
  if (checkoutTimingSession.cartVerifiedToCheckoutReadyMs !== undefined && checkoutTimingSession.cartVerifiedToCheckoutReadyMs !== null)
    lines.push("Cart verified → Checkout ready " + duration(checkoutTimingSession.cartVerifiedToCheckoutReadyMs));
  if (checkoutTimingSession.checkoutNavigationMethod)
    lines.push("Navigation method " + checkoutTimingSession.checkoutNavigationMethod);
  element.textContent = lines.join(" / ");
  element.hidden = lines.length === 0;
}

function renderPurchaseProgress(candidates, slots, session, testRun) {
  const host = $("#purchaseProgressList");
  const selected = normalizePrioritySlots(slots, candidates)
    .map((slot, index) => ({ ...slot, priority: index + 1 }))
    .filter(slot => slot.variantCode);
  host.replaceChildren();
  $("#purchaseProgressCount").textContent = selected.length + (selected.length === 1 ? " item" : " items");
  if (!selected.length) {
    const empty = document.createElement("p");
    empty.className = "purchase-progress-empty";
    empty.textContent = "No priority products yet. Choose up to 3 in Settings → Products.";
    host.append(empty);
    return;
  }
  for (const slot of selected) {
    const item = candidates.find(candidate => candidate.code === slot.variantCode);
    if (!item) continue;
    const state = boardRowState(purchaseProgressState(session, item.code, testRun), session, item.code);
    const result = state.result || null;
    const row = document.createElement("article");
    row.className = "purchase-progress-item";
    row.classList.toggle("is-moving", state.tone === "working");
    row.classList.toggle("is-done", state.tone === "success");
    row.dataset.productCode = item.code;
    const picture = document.createElement("span");
    picture.className = "slot-picture";
    const safeProgressImageUrl = MellojoyThumbnailUtils.isOfficialImageUrl(item.imageUrl) ? item.imageUrl : "";
    if (safeProgressImageUrl) {
      const image = document.createElement("img");
      image.src = safeProgressImageUrl;
      image.alt = "";
      picture.append(image);
    }
    const number = document.createElement("span");
    number.className = "slot-number";
    number.textContent = String(slot.priority);
    const body = document.createElement("div");
    body.className = "purchase-progress-body";
    const heading = document.createElement("strong");
    heading.textContent = item.customName || item.name || item.code;
    heading.title = heading.textContent;
    const meta = document.createElement("small");
    meta.className = "purchase-progress-meta";
    const code = document.createElement("span");
    code.className = "data";
    code.textContent = item.code;
    meta.append(code);
    meta.title = item.code + (item.variantName ? " · " + item.variantName : "");
    const detail = document.createElement("small");
    detail.className = "purchase-progress-detail";
    // One short line in plain words; the technical evidence stays in the tooltip.
    const evidence = [];
    if (result?.variantId) evidence.push("Variant ID " + result.variantId);
    if (result?.inventoryCheckedAt) {
      evidence.push("stock checked " + formatJstTime(result.inventoryCheckedAt) + " JST" +
        (result.inventorySource === "product-html" ? " (page fallback)" : ""));
    }
    detail.textContent = state.detail;
    meta.append(" · ", detail);
    detail.title = [state.longDetail || state.detail, ...evidence].filter(Boolean).join(" · ");
    body.append(heading, meta);
    const status = document.createElement("span");
    status.className = "purchase-progress-status tone-" + state.tone;
    status.textContent = state.word || BOARD_STATUS_WORDS[result?.status] || BOARD_STATUS_WORDS[state.label] || state.label;
    status.title = state.label;
    picture.append(number);
    row.append(picture, body, status);
    if (result) row.append(renderPurchaseSteps(result.status));
    host.append(row);
  }
}

// Stock confirmed, in the cart, at checkout: how far a product got in this run.
const PURCHASE_STEPS_DONE = Object.freeze({ verified: 1, "checkout-opening": 1, "cart-added": 1, "cart-add-uncertain": 1, "cart-verification-failed": 1, "cart-verified": 2,
  "checkout-arrived": 3, "queue-waiting": 3, "queue-passed": 3, "checkout-ready": 3, completed: 3 });
function renderPurchaseSteps(status) {
  const done = PURCHASE_STEPS_DONE[status] || 0;
  const steps = document.createElement("div");
  steps.className = "purchase-steps";
  steps.setAttribute("role", "img");
  steps.setAttribute("aria-label", done + " of 3 steps done: in stock, in cart, checkout");
  for (let index = 0; index < 3; index++) {
    const step = document.createElement("i");
    step.className = index < done ? "done" : "";
    steps.append(step);
  }
  return steps;
}

// Short status words for the rows; the full label stays in the tooltip.
const BOARD_STATUS_WORDS = Object.freeze({
  verifying: "Checking", verified: "In stock", "checkout-opening": "Checkout", "cart-added": "Adding", "cart-verified": "In cart",
  "checkout-arrived": "Checkout", "queue-waiting": "In queue", "queue-passed": "Checkout",
  "checkout-ready": "Checkout", completed: "Ordered", stopped: "Stopped", "cart-add-uncertain": "Check cart",
  "cart-verification-failed": "Cart mismatch", error: "Needs review",
  "Detected (test)": "Detected", "Not detected": "Waiting", "Checking stock / Variant": "Checking",
  "Added to cart": "Adding", "Moving to Checkout": "Checkout", "Reached Checkout": "Checkout",
  "In queue": "In queue", "Checkout reached": "Checkout", "Order completion recorded": "Ordered",
  "Needs review": "Needs review", "Stopped": "Stopped"
});

// "In progress" although its shop tab is gone or silent: the user may unlock it.
async function isPurchaseAbandoned(session) {
  if (!MellojoyPurchaseSessionRecoveryUtils.isActiveStatus(session?.status)) return false;
  const tab = Number.isInteger(session.tabId) ? await chrome.tabs.get(session.tabId).catch(() => null) : null;
  return MellojoyPurchaseSessionRecoveryUtils.isAbandoned(session, tab);
}
// Mirrors the Background's re-evaluation rule: a batch that stopped before any cart add, with
// retry-safe failures only, is retried automatically for the other priority products.
function isRetryableStop(session, cartAddLock) {
  return Boolean(session?.status === "stopped" && session.mode === "batch" &&
    session.preflightRetryEligible === true && session.cartAddAttempted !== true && !cartAddLock &&
    (session.soldOutRecheck === true || session.dataRecheck === true || Number(session.preflightRetryCount || 0) < 2));
}
// Plain-words detail per purchase step, for friends who do not know "Product JSON".
const PLAIN_DETAILS = Object.freeze({
  verifying: "Checking stock and variant", verified: "In stock, variant confirmed",
  "cart-added": "Added, checking the cart", "cart-verified": "Cart checked",
  "checkout-arrived": "At checkout", "queue-waiting": "Waiting in the shop's queue",
  "queue-passed": "Queue passed, checkout loading", "checkout-ready": "Ready at checkout, complete the order",
  completed: "Order recorded", "opening-product": "Checking stock and variant", "adding-to-cart": "Checking stock and variant",
  "checking-cart": "Added, checking the cart", "checkout-opening": "Opening checkout"
});
function formatJstTime(at, withMs = false) {
  const text = new Date(at).toLocaleTimeString("en-GB", { timeZone: "Asia/Tokyo", hourCycle: "h23" });
  return withMs ? text + "." + String(new Date(at).getMilliseconds()).padStart(3, "0") : text;
}
// Rows follow the board: outside a live run they say so instead of "waiting for detection".
let currentBoardWord = "";
let todayStockCodes = new Set();
// Product codes named in today's "in stock" events, so a product that was in stock but not bought
// is never reported as "not found".
function collectStockCodes(run) {
  const codes = new Set();
  for (const event of run?.events || []) {
    if (event.kind !== "stock" && event.kind !== "verified") continue;
    for (const code of String(event.title + " " + event.message).match(/\b[ABDZ]\d{3}(?:-\d{1,2})?\b/g) || []) codes.add(code);
  }
  return codes;
}
function boardRowState(state, session, code = "") {
  const status = state.result?.status || (session?.status !== "idle" ? session?.status : "");
  if (state.tone === "warning") {
    const short = { "cart-add-uncertain": "Unclear, check the cart", "cart-verification-failed": "Cart does not match" }[status];
    return { ...state, detail: short || state.detail, longDetail: state.detail };
  }
  if (state.label !== "Not detected") {
    const queue = status === "queue-waiting" ? globalThis.MellojoyCheckoutTimingUtils.describeQueue(session) : null;
    return { ...state, longDetail: queue?.detail || state.detail, detail: queue?.title || PLAIN_DETAILS[status] || state.detail };
  }
  const byBoard = {
    "NOT ARMED": ["Not armed", "Arm today's run to watch for it"],
    CLOSED: ["Not armed", "Next release tomorrow " + currentMonitorWindow.release + " JST"],
    ARMED: ["Waiting", "Watched from " + currentMonitorWindow.start + " JST"],
    LIVE: ["Waiting", "Not in stock yet"],
    BUYING: ["Waiting", "Not in stock yet"],
    DEPARTED: todayStockCodes.has(code) ? ["Not bought", "In stock, not bought"]
      : ["Not found", "Not seen in stock during this run"]
  }[currentBoardWord] || ["Waiting", "Waiting for the restock"];
  return { ...state, word: byBoard[0], detail: byBoard[1], longDetail: state.detail };
}

// Today's events in the popup ticker, newest first.
function renderRunTicker(runHistory) {
  const host = $("#runTicker");
  const today = MellojoyRunHistoryUtils.japanDate(Date.now());
  const run = MellojoyRunHistoryUtils.runForDate(runHistory, today);
  const events = (run?.events || []).slice(-3).reverse();
  host.replaceChildren();
  if (!events.length) {
    const empty = document.createElement("li");
    empty.className = "ticker-empty";
    empty.textContent = "No events yet today.";
    host.append(empty);
    return;
  }
  for (const event of events) {
    const item = document.createElement("li");
    const time = document.createElement("time");
    time.className = "data";
    time.dateTime = new Date(event.at).toISOString();
    time.textContent = formatJstTime(event.at);
    time.title = "JST · " + new Date(event.at).toLocaleTimeString("en-GB") + " your time";
    const text = document.createElement("span");
    text.className = "ticker-text";
    const label = document.createElement("b");
    label.textContent = event.label;
    text.append(label, event.title && event.title !== event.label ? " " + event.title : "");
    text.title = [event.label, event.title, event.message].filter(Boolean).join(" — ");
    item.append(time, text);
    host.append(item);
  }
}

// Daily monitoring window (JST), edited in the Control room's Schedule section.
let currentMonitorWindow = MellojoyMonitorWindowUtils.normalizeWindow({});
const monitorWindowInputs = { start: "#monitorWindowStart", release: "#monitorWindowRelease", end: "#monitorWindowEnd" };
function readMonitorWindowInputs() {
  return Object.fromEntries(Object.entries(monitorWindowInputs).map(([key, selector]) => [key, $(selector).value]));
}
function renderMonitorWindowLocalTimes() {
  const entered = readMonitorWindowInputs();
  for (const [key, selector] of Object.entries(monitorWindowInputs)) {
    const value = entered[key];
    $(selector + "Local").textContent = MellojoyMonitorWindowUtils.minutesOf(value) >= 0
      ? MellojoyMonitorWindowUtils.localTimeOf(value) + " your time" : "—";
  }
  // The bar shows the entered window to scale: preparing until the restock (the mascot), then buying until the end.
  const minutes = Object.fromEntries(Object.entries(entered).map(([key, value]) => [key, MellojoyMonitorWindowUtils.minutesOf(value)]));
  const valid = MellojoyMonitorWindowUtils.validateWindow(entered).ok;
  $("#windowTimeline").hidden = !valid;
  if (!valid) return;
  const before = minutes.release - minutes.start, after = minutes.end - minutes.release;
  $("#windowBefore").style.flexGrow = String(before);
  $("#windowBefore").hidden = before === 0;
  $("#windowAfter").style.flexGrow = String(after);
  $("#windowBeforeMinutes").textContent = before + " min";
  $("#windowAfterMinutes").textContent = after + " min";
  $("#windowStartTime").textContent = entered.start;
  $("#windowRestockTime").textContent = entered.release;
  $("#windowEndTime").textContent = entered.end;
}
function setMonitorWindowStatus(text, isError = false) {
  const status = $("#monitorWindowStatus");
  status.textContent = text;
  status.classList.toggle("error", isError);
}
let monitorWindowEdited = false;
let monitorWindowSavedAt = 0; // Keeps "Saved" readable instead of replacing it on the next refresh.
function renderMonitorWindow(state) {
  const win = currentMonitorWindow;
  // Keep the user's unsaved input while they are editing.
  if (!monitorWindowEdited) {
    for (const [key, selector] of Object.entries(monitorWindowInputs)) $(selector).value = win[key];
    if (Date.now() - monitorWindowSavedAt > 5000) setMonitorWindowStatus("Current window: " + MellojoyMonitorWindowUtils.describeWindow(win) + " · " +
      MellojoyMonitorWindowUtils.localTimeOf(win.start) + "–" + MellojoyMonitorWindowUtils.localTimeOf(win.end) + " your time" +
      (win.isDefault ? " (default)" : ""));
  }
  renderMonitorWindowLocalTimes();
  $("#productJsonCollectionStart").textContent = win.start;
  const session = state.purchaseSession || { status: "idle" };
  const today = MellojoyMonitorWindowUtils.jstDateOf(Date.now());
  const clock = MellojoyBoardStateUtils.japanParts(Date.now()).clock;
  const live = state.enabled === true && state.dailyConfirmedDate === today && MellojoyMonitorWindowUtils.isInWindow(win, clock);
  const busy = ["opening-product", "adding-to-cart", "checking-cart", "checkout-opening", "checkout-ready"].includes(session.status);
  $("#saveMonitorWindow").disabled = live || busy;
  $("#resetMonitorWindow").disabled = live || busy;
  $("#saveMonitorWindow").title = live ? "Disarm today's run first" : busy ? "A purchase is in progress" : "";
}
for (const selector of Object.values(monitorWindowInputs)) {
  $(selector).addEventListener("input", () => {
    monitorWindowEdited = true;
    renderMonitorWindowLocalTimes();
    const checked = MellojoyMonitorWindowUtils.validateWindow(readMonitorWindowInputs());
    setMonitorWindowStatus(checked.ok ? "Not saved yet: " + MellojoyMonitorWindowUtils.describeWindow(MellojoyMonitorWindowUtils.normalizeWindow(
      MellojoyMonitorWindowUtils.toStorage(checked.window))) : checked.reason, !checked.ok);
  });
}
async function saveMonitorWindow(win) {
  const checked = MellojoyMonitorWindowUtils.validateWindow(win);
  if (!checked.ok) { setMonitorWindowStatus(checked.reason, true); return; }
  const result = await chrome.runtime.sendMessage({ type: "SET_MONITOR_WINDOW", window: checked.window }).catch(error => ({ ok: false, reason: String(error?.message || error) }));
  if (!result?.ok) { setMonitorWindowStatus(result?.reason || "Could not save the window.", true); return; }
  monitorWindowEdited = false;
  monitorWindowSavedAt = Date.now();
  await refreshPopup();
  setMonitorWindowStatus("Saved: " + MellojoyMonitorWindowUtils.describeWindow(currentMonitorWindow) + " · " +
    MellojoyMonitorWindowUtils.localTimeOf(currentMonitorWindow.start) + "–" + MellojoyMonitorWindowUtils.localTimeOf(currentMonitorWindow.end) + " your time");
}
$("#monitorWindowForm").addEventListener("submit", event => {
  event.preventDefault();
  saveMonitorWindow(readMonitorWindowInputs());
});
$("#resetMonitorWindow").addEventListener("click", () => saveMonitorWindow({ ...MellojoyMonitorWindowUtils.DEFAULT_WINDOW }));

// Wake-up alarm: banner with "I'm awake" in the popup and the Control room, settings in Notifications.
const wakeAlarmTriggerInputs = {
  inStock: "#wakeAlarmTriggerInStock", checkout: "#wakeAlarmTriggerCheckout",
  needsYou: "#wakeAlarmTriggerNeedsYou", monitor: "#wakeAlarmTriggerMonitor"
};
function renderWakeAlarm(state) {
  const settings = MellojoyWakeAlarmUtils.normalizeSettings(state[MellojoyWakeAlarmUtils.SETTINGS_KEY]);
  const alarm = state[MellojoyWakeAlarmUtils.STATE_KEY] || {};
  const ringing = alarm.active === true && Number(alarm.stopAt) > Date.now();
  for (const banner of document.querySelectorAll(".wake-alarm-banner")) {
    banner.hidden = !ringing;
    banner.querySelector(".wake-alarm-title").textContent = ringing ? (alarm.test ? "Alarm test" : "Wake up · " + (alarm.title || "")) : "";
    banner.querySelector(".wake-alarm-detail").textContent = ringing
      ? (alarm.detail || "") + (alarm.soundOk === false ? "\nThe sound could not play: " + alarm.soundError : "") : "";
  }
  $("#wakeAlarmEnabled").checked = settings.enabled;
  for (const [key, selector] of Object.entries(wakeAlarmTriggerInputs)) {
    $(selector).checked = settings.triggers[key];
    $(selector).disabled = !settings.enabled;
  }
  if (document.activeElement !== $("#wakeAlarmVolume")) $("#wakeAlarmVolume").value = String(settings.volume);
  $("#wakeAlarmVolumeValue").textContent = settings.volume + " %";
  if (document.activeElement !== $("#wakeAlarmMaxMinutes")) $("#wakeAlarmMaxMinutes").value = String(settings.maxMinutes);
  const status = $("#wakeAlarmStatus");
  const time = at => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  status.classList.toggle("error", alarm.soundOk === false);
  status.textContent = ringing
    ? (alarm.test ? "Test ringing" : "Ringing since " + time(alarm.startedAt) + ": " + alarm.title) +
      (alarm.soundOk === false ? " · sound failed: " + alarm.soundError : "")
    : alarm.stoppedAt
      ? "Last alarm " + (alarm.test ? "(test) " : "") + "stopped at " + time(alarm.stoppedAt) + " (" + (alarm.stopReason || "") + ")" +
        (alarm.soundOk === false ? " · sound failed: " + alarm.soundError : "")
      : settings.enabled ? "On. Not rung yet." : "Off. Nothing rings on this PC.";
}
async function saveWakeAlarmSettings() {
  const triggers = Object.fromEntries(Object.entries(wakeAlarmTriggerInputs).map(([key, selector]) => [key, $(selector).checked]));
  const settings = MellojoyWakeAlarmUtils.normalizeSettings({
    enabled: $("#wakeAlarmEnabled").checked, triggers,
    volume: $("#wakeAlarmVolume").value, maxMinutes: $("#wakeAlarmMaxMinutes").value
  });
  await chrome.storage.local.set({ [MellojoyWakeAlarmUtils.SETTINGS_KEY]: settings });
}
for (const selector of ["#wakeAlarmEnabled", "#wakeAlarmVolume", "#wakeAlarmMaxMinutes", ...Object.values(wakeAlarmTriggerInputs)]) {
  $(selector).addEventListener("change", () => saveWakeAlarmSettings().catch(() => {}));
}
$("#wakeAlarmVolume").addEventListener("input", () => { $("#wakeAlarmVolumeValue").textContent = $("#wakeAlarmVolume").value + " %"; });
for (const button of document.querySelectorAll(".wake-alarm-stop")) {
  button.addEventListener("click", async () => {
    await chrome.runtime.sendMessage({ type: "WAKE_ALARM_STOP" }).catch(() => {});
  });
}
$("#testWakeAlarm").addEventListener("click", async () => {
  await saveWakeAlarmSettings().catch(() => {});
  const result = await chrome.runtime.sendMessage({ type: "WAKE_ALARM_TEST" }).catch(error => ({ ok: false, reason: String(error?.message || error) }));
  if (!result?.ok) alert(result?.reason || "The alarm test could not start.");
  else if (result.soundOk === false) alert("The alarm started, but the sound could not play. See the status line.");
});

// State field of both pages: state word, time, detail, colour, mascot and the primary action.
let boardInput = null;
function renderBoard() {
  if (!boardInput) return;
  const board = MellojoyBoardStateUtils.describeBoard({ ...boardInput, now: Date.now() });
  currentBoardWord = board.word;
  document.body.dataset.look = board.look;
  document.body.dataset.mood = board.mood;
  const values = { title: board.title, time: board.time, label: board.timeLabel, detail: board.detail, alert: board.alert || "" };
  $("#boardDate").textContent = board.dateLabel;
  $("#statusText").textContent = values.title;
  $("#boardTime").textContent = values.time;
  $("#boardTimeLabel").textContent = values.label;
  $("#statusDetail").textContent = values.detail;
  $("#testModeTag").hidden = !board.testMode;
  $("#boardAlert").textContent = values.alert;
  $("#boardAlert").hidden = !values.alert;
  // The Control room shows the same state in its sidebar.
  for (const element of document.querySelectorAll("[data-board]")) {
    element.textContent = values[element.dataset.board];
    element.hidden = !values[element.dataset.board];
  }
  for (const action of [$("#toggleMonitor"), $("#controlRoomAction")]) {
    action.dataset.action = board.action;
    action.textContent = board.actionLabel || (board.word === "BUYING" ? "Buying…" : "No action now");
    action.disabled = board.action === "none";
    // The unlock decision itself is only made in the popup, next to the products it is about.
    if (!IS_POPUP && board.word === "NEEDS YOU" && board.action === "none") action.textContent = "Decide in the popup";
    // Disarming is the exception while a run is armed, so it is not the loudest button.
    action.classList.toggle("primary", !["none", "disarm"].includes(board.action));
  }
}

// Ready check in the popup: what the next run depends on, each with a click to fix it.
const SHOP_TOP_PAGE = "https://www.mellojoyjapan.com/";
const findShopTab = async () => (await chrome.tabs.query({ url: SHOP_TOP_PAGE + "*" }).catch(() => []))
  .find(tab => !tab.incognito) || null;
async function renderReadyCheck(state) {
  if (!IS_POPUP) return;
  const chosen = normalizePrioritySlots(state.prioritySlots || [], state.candidates || []).filter(slot => slot.variantCode).length;
  const alarm = MellojoyWakeAlarmUtils.normalizeSettings(state[MellojoyWakeAlarmUtils.SETTINGS_KEY]);
  const checks = {
    products: [chosen > 0, chosen ? chosen + " of 3" : "Choose"],
    tab: await findShopTab() ? [true, "Open"] : [false, "Open it now"],
    alarm: [alarm.enabled, alarm.enabled ? "On, " + alarm.volume + " %" : "Turn it on"]
  };
  for (const button of document.querySelectorAll("[data-ready]")) {
    const [ok, text] = checks[button.dataset.ready];
    button.classList.toggle("ok", ok);
    button.classList.toggle("missing", !ok);
    button.querySelector("span").textContent = text;
  }
}
setInterval(() => renderBoard(), 1000);

// Shows whether the extension's page script is loaded in the active tab and what it reports.
async function refreshPageConnection() {
  const box = $("#pageConnection");
  const text = $("#pageConnectionText");
  if (!box || !text) return;
  const show = (tone, message) => { box.className = "page-connection " + tone; text.textContent = message; };
  // Popup files are read fresh from disk, but content scripts only change after the extension
  // itself is reloaded. Detect that mismatch instead of suggesting a page reload that cannot help.
  const loadedScripts = (chrome.runtime.getManifest().content_scripts || []).flatMap(entry => entry.js || []);
  if (!loadedScripts.includes("page-status-indicator.js")) {
    show("error", "The extension was updated on disk but Chrome still runs the old version. Open chrome://extensions, click the reload arrow on Mellojoy Quick Purchase, then reload the shop page.");
    return;
  }
  let tab;
  try { [tab] = await chrome.tabs.query({ active: true, currentWindow: true }); } catch { tab = null; }
  let url = null;
  try { url = new URL(tab?.url || ""); } catch { url = null; }
  if (!tab || !url || url.hostname !== "www.mellojoyjapan.com") {
    show("wait", "Open the shop's top page in a tab to see its live status.");
    return;
  }
  try {
    const status = await chrome.tabs.sendMessage(tab.id, { type: "PAGE_STATUS_PING" });
    if (!status?.ok) throw new Error("no status");
    show(status.tone || "ok", "Shop tab connected · " + status.title);
  } catch {
    show("error", "Shop page detected, but the extension is not connected to it. Reload the page (F5). If that does not help, check in chrome://extensions → Details that \"Site access\" allows www.mellojoyjapan.com.");
  }
}

// Catalog search and filter work on the rendered rows, so typing stays instant.
function filterCatalog() {
  const words = $("#catalogSearch").value.trim().toLocaleLowerCase("ja").split(/\s+/).filter(Boolean);
  const filter = $("#catalogFilter").value;
  let shown = 0;
  for (const row of $("#candidateList").children) {
    row.hidden = !words.every(word => row.dataset.search.includes(word)) ||
      (filter === "chosen" && row.dataset.chosen !== "true") || (filter === "no-image" && row.dataset.image === "true");
    if (!row.hidden) shown++;
  }
  $("#catalogEmpty").hidden = shown > 0;
}
$("#catalogSearch").addEventListener("input", filterCatalog);
$("#catalogFilter").addEventListener("change", filterCatalog);

async function refreshPopup() {
  refreshPageConnection().catch(() => {});
  await ensureSeedCatalog();
  const state = await chrome.storage.local.get(["enabled", "dailyConfirmedDate", "status", "candidates", "discoveredProducts", "discoveryKeywords", "purchaseSession", "prioritySlots", "communicationLogs", "performanceMetrics", "criticalPerformanceMetrics", "performanceMetricsBytes", "criticalPerformanceMetricsBytes", "performanceMetricsSchemaVersion", "performanceMetricsDate", "imageLibrary", "productSeries", "detectionOnlyMode", "detectionTestRuns", "productJsonSnapshots", "productJsonCollectionStatus", "productJsonCatalogAudit", "productPageHtmlComparison", "productPageHtmlSnapshots", "discordWebhookUrl", "discordNotificationPreferences", "cartAddAttemptLock", "lastAutoStartDate", "runHistory", "uiTheme", ...Object.values(MellojoyMonitorWindowUtils.STORAGE_KEYS),
    MellojoyWakeAlarmUtils.SETTINGS_KEY, MellojoyWakeAlarmUtils.STATE_KEY]);
  renderWakeAlarm(state);
  renderReadyCheck(state).catch(() => {});
  currentMonitorWindow = MellojoyMonitorWindowUtils.normalizeWindow(state);
  renderMonitorWindow(state);
  const metricDay = MellojoyDailyMetricResetUtils.ensureCurrentDay(state);
  if (metricDay.changed) await chrome.storage.local.set(metricDay.values);
  Object.assign(state, metricDay.values);
  const { monitorWatchdog = {} } = await chrome.storage.session.get("monitorWatchdog").catch(() => ({}));
  const webhookInput = $("#discordWebhookUrl");
  if (webhookInput && document.activeElement !== webhookInput) webhookInput.value = state.discordWebhookUrl || "";
  const webhookStatus = $("#discordWebhookStatus");
  if (webhookStatus) webhookStatus.textContent = state.discordWebhookUrl ? "Webhook URL saved locally (the connection test may not have been confirmed)." : "Not set. Nothing is sent to Discord until you send a connection test.";
  const notificationPreferences = MellojoyDiscordWebhookUtils.normalizeNotificationPreferences(state.discordNotificationPreferences);
  const notificationPreferenceInputs = {
    productDetection: "#discordNotifyProductDetection", inventoryConfirmed: "#discordNotifyInventoryConfirmed",
    cartAdded: "#discordNotifyCartAdded", cartVerified: "#discordNotifyCartVerified",
    checkout: "#discordNotifyCheckout", queue: "#discordNotifyQueue", errors: "#discordNotifyErrors",
    purchaseCompleted: "#discordNotifyPurchaseCompleted", purchaseFailed: "#discordNotifyPurchaseFailed",
    stockAvailable: "#discordNotifyStockAvailable"
  };
  for (const [key, selector] of Object.entries(notificationPreferenceInputs)) {
    const input = $(selector);
    if (input) input.checked = notificationPreferences[key];
  }
  const candidates = state.candidates || [];
  const keywordInput = $("#discoveryKeywords");
  if (keywordInput && document.activeElement !== keywordInput) {
    keywordInput.value = (state.discoveryKeywords || []).join("\n");
  }
  const keywordStatus = $("#discoveryKeywordStatus");
  if (keywordStatus) keywordStatus.textContent = (state.discoveryKeywords || []).length
    ? "Saved: " + state.discoveryKeywords.length + " keywords" : "No keywords set";
  const discoveries = MellojoyDiscoveryUtils.removeCatalogDuplicates(state.discoveredProducts || [], candidates);
  if (discoveries.length !== (state.discoveredProducts || []).length) {
    await chrome.storage.local.set({ discoveredProducts: discoveries });
  }
  const snapshotSummary = MellojoyProductJsonSnapshotUtils.summarize(state.productJsonSnapshots || []);
  $("#productJsonSnapshotCount").textContent = snapshotSummary.products + " products / " + snapshotSummary.versions + " versions";
  const collectionStatus = state.productJsonCollectionStatus || {};
  const collectionLabels = {
    scheduled: "Collection scheduled to start at " + currentMonitorWindow.start + " today",
    running: "Fetching Product JSON for all products",
    completed: "Product JSON for all products fetched",
    partial: "Ended with partial fetch (check responses / time limit)",
    error: "Fetch error",
    cancelled: "Schedule cancelled",
    expired: "Outside today's collection window"
  };
  $("#productJsonCollectionStatus").textContent = (collectionLabels[collectionStatus.state] || "Not scheduled") +
    (collectionStatus.productsFetched !== undefined ? " / listed " + collectionStatus.productsFetched : "") +
    (collectionStatus.snapshotsSaved !== undefined ? " / saved " + collectionStatus.snapshotsSaved : "") +
    (collectionStatus.error ? " / " + collectionStatus.error : "");
  const scheduledForFuture = collectionStatus.state === "scheduled" && Number(collectionStatus.scheduledFor) > Date.now();
  $("#scheduleProductJsonCollection").disabled = collectionStatus.state === "running" || scheduledForFuture;
  $("#cancelProductJsonCollection").disabled = collectionStatus.state !== "scheduled";
  const audit = state.productJsonCatalogAudit;
  const auditSummary = audit?.summary;
  $("#productJsonAuditSummary").textContent = auditSummary
    ? "Matched " + auditSummary.candidateCount + " / can proceed " + auditSummary.proceedable +
      " / needs review " + auditSummary.review + " / stopped " + auditSummary.stopped +
      " / public Product JSON " + auditSummary.publishedProductCount + " products / available " + auditSummary.currentAvailable +
      ", sold out " + auditSummary.currentSoldOut + ", stock unknown " + auditSummary.availabilityUnknown
    : "Matching the collected JSON against the catalog shows counts of proceed / needs review / stop.";
  $("#runProductJsonAudit").disabled = collectionStatus.state === "running";
  const htmlSnapshots = state.productPageHtmlSnapshots || [];
  const htmlComparison = state.productPageHtmlComparison;
  const htmlSummary = htmlComparison?.summary;
  $("#productPageHtmlCollectionStatus").textContent = htmlSummary
    ? "HTML fallback fetched: " + htmlSnapshots.length + " / both " + htmlSummary.both +
      ", HTML not fetched (JSON only) " + htmlSummary.bulkOnly + ", HTML only " + htmlSummary.htmlOnly +
      ", mismatched " + htmlSummary.conflicts + ". HTML is only fetched when .js fails."
    : "No HTML fallback data yet. If a product's .js fetch fails, the regular page HTML result is saved here.";
  $("#exportProductPageHtmlComparison").disabled = !htmlComparison;
  $("#exportProductJsonAudit").disabled = !audit?.results?.length;
  const session = state.purchaseSession || { status: "idle" };
  displayedPurchaseSessionIdentity = {
    sessionId: String(session.sessionId || ""),
    startedAt: Number(session.startedAt) || 0,
    tabId: Number.isInteger(session.tabId) ? session.tabId : null
  };
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const confirmedToday = state.dailyConfirmedDate === today && Boolean(state.enabled);
  const todayRun = MellojoyRunHistoryUtils.runForDate(state.runHistory || [], today);
  todayStockCodes = collectStockCodes(todayRun);
  // An earlier day's session is cleared by arming, so it must not hide the arm button.
  const earlierSession = MellojoyPurchaseSessionRecoveryUtils.isFromEarlierRun(session, state.cartAddAttemptLock);
  const sessionAbandoned = !earlierSession && await isPurchaseAbandoned(session);
  boardInput = {
    sessionAbandoned,
    enabled: state.enabled === true, dailyConfirmedDate: state.dailyConfirmedDate,
    lastAutoStartDate: state.lastAutoStartDate, detectionOnlyMode: state.detectionOnlyMode === true,
    purchaseStatus: earlierSession ? "idle" : session.status, watchdog: monitorWatchdog, cartAddLock: Boolean(state.cartAddAttemptLock),
    retryableStop: isRetryableStop(session, state.cartAddAttemptLock),
    soldOutRecheck: session.soldOutRecheck === true && isRetryableStop(session, state.cartAddAttemptLock),
    runSummaryText: todayRun ? MellojoyRunHistoryUtils.describeRun(todayRun).text : "",
    window: { start: currentMonitorWindow.start, release: currentMonitorWindow.release, end: currentMonitorWindow.end }
  };
  renderBoard();
  renderRunTicker(state.runHistory || []);
  renderRuns(state.runHistory || []);
  renderThemeChoice(state.uiTheme);
  $("#fetchThumbnails").disabled = confirmedToday;
  $("#fetchThumbnails").title = confirmedToday ? "Image fetching is paused while monitoring" : "";
  const detectionOnlyMode = state.detectionOnlyMode === true;
  const testButton = $("#toggleDetectionTest");
  testButton.textContent = "Detection-only mode: " + (detectionOnlyMode ? "ON" : "OFF");
  testButton.classList.toggle("test-mode-on", detectionOnlyMode);
  testButton.disabled = Boolean(state.enabled) || session.status !== "idle";
  const latestTestRun = (state.detectionTestRuns || []).at(-1);
  $("#detectionTestSummary").textContent = latestTestRun
    ? "Last record " + new Date(latestTestRun.at).toLocaleTimeString("ja-JP") +
      " / candidates " + latestTestRun.candidates.length + ": " +
      (latestTestRun.candidates.map(item => item.code).join(", ") || "no match with wished products") +
      " / source " + (latestTestRun.sourcePages.join(" + ") || "not recorded")
    : "No test results yet.";
  const sessionCodes = session.mode === "batch" && Array.isArray(session.batchCandidates)
    ? session.batchCandidates.map(item => item.code).filter(Boolean).join(" / ")
    : (session.code || "");
  $("#purchaseStatus").textContent = sessionLabel(session) +
    (session.mode === "batch" ? " · " + (session.batchSize || session.batchCandidates?.length || 0) + " items" : "") +
    (sessionCodes ? " · " + sessionCodes : "");
  const reasonEl = $("#purchaseReason");
  const reasonText = state.cartAddAttemptLock
    ? "The cart add result is unconfirmed. New cart adds are locked until you check the shop's cart."
    : (session.reason || (session.status === "stopped" ? (state.status || "") : ""));
  reasonEl.textContent = reasonText;
  reasonEl.hidden = !reasonText;
  const canCancelBatch = session.mode === "batch" && session.status === "adding-to-cart";
  $("#cancelPurchase").hidden = !canCancelBatch;
  $("#cancelPurchase").disabled = !canCancelBatch;
  $("#resetPurchase").disabled = !canResetPurchase(session.status) && !state.cartAddAttemptLock && !sessionAbandoned;
  $("#markOrderComplete").disabled = session.status !== "checkout-ready";
  $("#markOrderFailed").disabled = session.status !== "checkout-ready";
  if (IS_POPUP) {
    // The popup shows only what needs a decision now: usable buttons and a stop reason.
    for (const id of ["#markOrderComplete", "#markOrderFailed", "#resetPurchase"]) $(id).hidden = $(id).disabled;
    // "Unlock" is only offered when purchases are actually stuck: an unconfirmed cart add, or a
    // stop the bot will not re-evaluate by itself.
    // A finished purchase of today also blocks new ones; offer it once the user has armed again.
    $("#resetPurchase").hidden = !state.cartAddAttemptLock && !sessionAbandoned &&
      !(["completed", "failed"].includes(session.status) && confirmedToday && !earlierSession) &&
      !(["stopped", "error"].includes(session.status) && !isRetryableStop(session, state.cartAddAttemptLock));
    const anyButton = ["#markOrderComplete", "#markOrderFailed", "#resetPurchase", "#cancelPurchase"].some(id => !$(id).hidden);
    $("#purchaseActions").hidden = !anyButton && reasonEl.hidden;
  }
  renderPurchaseProgress(candidates, state.prioritySlots || ["", "", ""], session, (state.detectionTestRuns || []).at(-1));
  renderCheckoutTiming(session);
  if (IS_POPUP) return;
  renderPrioritySlots(candidates, state.prioritySlots || ["", "", ""], state.productSeries || []);
  renderProductSeries(state.productSeries || [], candidates);
  renderImageLibrary(state.imageLibrary || [], candidates);
  renderCommunication(state.communicationLogs || []);
  updatePerformanceExportStatus(MellojoyPerformanceLogUtils.mergeForExport(state).length);
  $("#candidateCount").textContent = candidates.length;
  $("#candidateList").replaceChildren();
  const catalogSlots = normalizePrioritySlots(state.prioritySlots || [], candidates);
  const freeSlot = catalogSlots.findIndex(slot => !slot.variantCode);

  const ordered = [...candidates]
    .sort((a, b) => String(a.code || "").localeCompare(String(b.code || ""), "en", { numeric: true, sensitivity: "base" }));
  for (let position = 0; position < ordered.length; position++) {
    const item = ordered[position];
    const row = document.createElement("div");
    row.className = "candidate candidate-expanded";
    const thumb = document.createElement("img");
    thumb.className = "candidate-thumb";
    thumb.alt = "";
    thumb.loading = "lazy";
    const safeCandidateImageUrl = MellojoyThumbnailUtils.isOfficialImageUrl(item.imageUrl) ? item.imageUrl : "";
    thumb.src = safeCandidateImageUrl;
    thumb.hidden = !safeCandidateImageUrl;
    const info = document.createElement("div");
    info.className = "candidate-info";
    const title = document.createElement("strong");
    title.textContent = item.customName || item.name;
    const detail = document.createElement("small");
    detail.textContent = [item.code, item.variantName, item.texture].filter(Boolean).join(" · ");
    const slotIndex = catalogSlots.findIndex(slot => slot.variantCode === item.code);
    row.dataset.search = [item.code, item.customName, item.name, item.variantName, item.texture].filter(Boolean).join(" ").toLocaleLowerCase("ja");
    row.dataset.chosen = String(slotIndex >= 0);
    row.dataset.image = String(Boolean(safeCandidateImageUrl));
    info.append(title, detail);
    // The catalog is read-only here; no free-text fields such as variant names.
    const actions = document.createElement("div");
    actions.className = "candidate-actions";
    const choose = document.createElement("button");
    choose.type = "button";
    choose.className = "choose";
    choose.textContent = slotIndex >= 0 ? "Choice " + (slotIndex + 1) : freeSlot >= 0 ? "Use as choice " + (freeSlot + 1) : "All 3 chosen";
    choose.disabled = slotIndex >= 0 || freeSlot < 0;
    // A parent series or a product whose code does not match cannot be bought, so it is not offered.
    choose.hidden = item.status === "コード不一致" || candidates.some(other => other.code !== item.code && other.parentCode === item.code);
    choose.addEventListener("click", async () => {
      const latest = await chrome.storage.local.get(["prioritySlots", "candidates"]);
      const next = normalizePrioritySlots(latest.prioritySlots || [], latest.candidates || []);
      const free = next.findIndex(slot => !slot.variantCode);
      if (free < 0 || next.some(slot => slot.variantCode === item.code)) { await refreshPopup(); return; }
      next[free] = { groupCode: item.parentCode || item.code, variantCode: item.code };
      await savePrioritySlots(latest.candidates || [], next);
    });
    const rename = document.createElement("button");
    rename.type = "button"; rename.textContent = "Rename"; rename.title = "Change product name";
    rename.addEventListener("click", async () => {
      const nextName = await prompt("Enter the product name to display", item.customName || item.name || "");
      if (nextName === null) return;
      const cleanName = nextName.trim();
      if (!cleanName) { alert("The product name cannot be empty."); return; }
      const latest = await chrome.storage.local.get("candidates");
      const updated = (latest.candidates || []).map(candidate => candidate.code === item.code ? { ...candidate, customName: cleanName } : candidate);
      await chrome.storage.local.set({ candidates: updated });
      await refreshPopup();
    });
    const remove = document.createElement("button");
    remove.type = "button"; remove.textContent = "Delete"; remove.title = "Delete from product catalog"; remove.className = "remove";
    remove.addEventListener("click", async () => {
      if (!await confirm("Delete " + item.code + " \"" + (item.customName || item.name) + "\" from the product catalog? If it is set in a purchase priority slot, that slot will also be cleared.", "Delete product", true)) return;
      const latest = await chrome.storage.local.get(["candidates", "prioritySlots"]);
      const updated = (latest.candidates || []).filter(x => x.code !== item.code);
      const slots = normalizePrioritySlots(latest.prioritySlots || [], latest.candidates || []).map(slot =>
        slot.variantCode === item.code ? { groupCode: "", variantCode: "" } : slot
      );
      await chrome.storage.local.set({ candidates: syncPurchaseFlags(updated, slots), prioritySlots: slots, enabled: false, dailyConfirmedDate: "", status: "Start unconfirmed because product settings changed" });
      await chrome.runtime.sendMessage({ type: "CANCEL_DAILY_RUN" });
      await refreshPopup();
    });
    if (item.manualImageUrl) {
      const clearManual = document.createElement("button");
      clearManual.type = "button";
      clearManual.textContent = "Clear manual";
      clearManual.title = "Clear manual image assignment";
      clearManual.addEventListener("click", async () => {
        const latest = await chrome.storage.local.get("candidates");
        const updated = (latest.candidates || []).map(candidate =>
          candidate.code === item.code ? MellojoyThumbnailUtils.clearManual(candidate) : candidate
        );
        await chrome.storage.local.set({ candidates: updated });
        await refreshPopup();
      });
      actions.append(clearManual);
    }
    actions.append(rename, remove, choose);
    row.append(thumb, info, actions);
    $("#candidateList").append(row);
  }
  filterCatalog();

  $("#discoveryCount").textContent = discoveries.length;
  MellojoyPopupDiscoveryUI.renderDiscoveredProducts({
    document,
    host: $("#discoveredList"),
    discoveries,
    candidates,
    series: state.productSeries || [],
    discoveryUtils: MellojoyDiscoveryUtils,
    preparationUtils: MellojoyPopupDiscoveryUtils,
    viewUtils: MellojoyPopupDiscoveryViewUtils,
    thumbnailUtils: MellojoyThumbnailUtils,
    dialogs: {
      alert: (...args) => alert(...args),
      confirm: (...args) => confirm(...args)
    },
    onHold: item => updateDiscoveryResolution(item, "hold"),
    onIgnore: item => updateDiscoveryResolution(item, "ignored"),
    onDelete: async item => {
      await MellojoyPopupDiscoveryStorageUtils.removeDiscovery({
        storage: chrome.storage.local,
        item
      });
      await refreshPopup();
    },
    onLink: async ({ item, selectedTarget, applyImage }) => {
      const latest = await chrome.storage.local.get(["candidates", "discoveredProducts", "deletedDiscoveries", "imageLibrary"]);
      const selected = (latest.candidates || []).find(candidate => candidate.code === selectedTarget);
      if (!selected) { alert("The product to merge into was not found."); return; }
      const discoveredProductUrl = MellojoyDiscoveryUtils.normalizeProductUrl(item.url);
      if (!discoveredProductUrl) {
        alert("Merge stopped: the official product page URL could not be verified.");
        return;
      }
      const updatedCandidates = (latest.candidates || []).map(candidate => {
        if (candidate.code !== selectedTarget) return candidate;
        const existingProductUrl = MellojoyDiscoveryUtils.normalizeProductUrl(candidate.productUrl);
        let updated = { ...candidate, productUrl: existingProductUrl || discoveredProductUrl, productTitle: candidate.productTitle || item.productTitle || item.name };
        if (applyImage && item.imageUrl && MellojoyThumbnailUtils.isOfficialImageUrl(item.imageUrl)) {
          updated = MellojoyThumbnailUtils.applyManual(updated, { url: item.imageUrl, title: item.name, sourceCode: item.code });
        }
        return updated;
      });
      const key = discoveryKey(item);
      await chrome.storage.local.set({
        candidates: updatedCandidates,
        imageLibrary: applyImage
          ? MellojoyThumbnailUtils.pruneAssignedImages(latest.imageLibrary || [], updatedCandidates)
          : (latest.imageLibrary || []),
        discoveredProducts: (latest.discoveredProducts || []).filter(discovery => discoveryKey(discovery) !== key),
        deletedDiscoveries: [...new Set([...(latest.deletedDiscoveries || []), key])].slice(-500)
      });
      await refreshPopup();
    },
    onRegister: async ({ item, code, name, parentName, kind, selectedParent }) => {
      if (!CODE_PATTERN.test(code)) { alert("Enter the product code in the form A089 or A089-1."); return; }
      if (!name) { alert("Enter a product name."); return; }
      if (!MellojoyDiscoveryUtils.normalizeProductUrl(item.url)) {
        alert("The official Japanese product page URL could not be verified, so registration was stopped. Check the official product page and try again.");
        return;
      }
      const latest = await chrome.storage.local.get(["candidates", "discoveredProducts", "productSeries", "imageLibrary"]);
      const current = latest.candidates || [];
      const series = [...(latest.productSeries || [])];
      const assessment = MellojoyDiscoveryUtils.assessCatalogCandidate({ ...item, code }, current);
      if (assessment.codeConflicts.length || current.some(candidate => candidate.code === code)) {
        alert("The same product code is already registered for a different product or URL. New registration is not possible until the code collision is resolved.");
        return;
      }
      if (assessment.nameMatches.length) {
        const matches = assessment.nameMatches.map(match => match.candidate.code + " · " + match.candidate.name).join("\n");
        if (!await confirm("The existing catalog has the same normalized product name, but the official URL differs. Confirm that you want to register it as a separate product?\n\n" + matches)) return;
      }
      if (kind === "series") {
        if (code.includes("-")) { alert("Do not add a branch number to a parent series code."); return; }
        const seriesName = parentName || name;
        if (!seriesName) { alert("The series name cannot be empty."); return; }
        await chrome.storage.local.set({ productSeries: [...series.filter(entry => entry.code !== code), {code,name:seriesName,updatedAt:Date.now()}] });
        await markDiscoveryRegistered(item);
        await refreshPopup(); return;
      }
      let parentCode = "";
      if (kind === "variant") {
        parentCode = selectedParent || code.split("-")[0];
        const suffix = code.split("-")[1];
        if (!parentCode || suffix === undefined || suffix === "" || code !== parentCode + "-" + suffix || !/^\d{1,2}$/.test(suffix)) { alert("Choose the parent series and enter a branch number (0–99)."); return; }
        if (!series.some(entry => entry.code === parentCode)) { alert("Register the parent series first."); return; }
      } else if (code.includes("-")) { alert("For codes with a branch number, choose \"Add child product from parent series\"."); return; }
      const newCandidate = MellojoyPopupDiscoveryUtils.buildNewCandidate({
        code, name, parentCode, item, priority: current.length,
        isOfficialImageUrl: url => MellojoyThumbnailUtils.isOfficialImageUrl(url),
        normalizeProductUrl: url => MellojoyDiscoveryUtils.normalizeProductUrl(url)
      });
      const updatedCandidates = [...current, newCandidate];
      await chrome.storage.local.set({
        candidates: updatedCandidates,
        productSeries: series,
        imageLibrary: MellojoyThumbnailUtils.pruneAssignedImages(latest.imageLibrary || [], updatedCandidates)
      });
      await markDiscoveryRegistered(item);
      await refreshPopup();
    }
  });
}

function discoveryKey(item) { return String(item.code || "") + "|" + String(item.url || ""); }
async function markDiscoveryRegistered(item) {
  // Re-read the latest candidates from storage when registering, so an outdated list never removes others.
  return MellojoyPopupDiscoveryStorageUtils.removeDiscovery({
    storage: chrome.storage.local,
    item
  });
}
function renderProductSeries(series, candidates) {
  MellojoyPopupSeriesUI.renderProductSeries({
    document,
    dialogs: {
      prompt: (...args) => prompt(...args),
      alert: (...args) => alert(...args),
      confirm: (...args) => confirm(...args)
    },
    series,
    candidates,
    buildEntries: buildProductSeriesEntries,
    onRename: (entry, name) => MellojoyPopupSeriesStorageUtils.renameSeries({
      storage: chrome.storage.local,
      entry,
      name,
      refreshPopup
    }),
    onRemove: entry => MellojoyPopupSeriesStorageUtils.removeSeries({
      storage: chrome.storage.local,
      entry,
      refreshPopup
    })
  });
}
async function updateDiscoveryResolution(item, resolution) {
  await MellojoyPopupDiscoveryStorageUtils.updateResolution({
    storage: chrome.storage.local,
    item,
    resolution
  });
  await refreshPopup();
}

function renderImageLibrary(images, candidates) {
  const unassignedImages = MellojoyThumbnailUtils.pruneAssignedImages(images, candidates);
  MellojoyPopupImageLibraryUI.renderImageLibrary({
    document,
    dialogs: { alert: message => alert(message) },
    images: unassignedImages,
    candidates,
    isOfficialImageUrl: MellojoyThumbnailUtils.isOfficialImageUrl,
    onAssign: async (image, code) => {
      return MellojoyPopupImageLibraryStorageUtils.assignImage({
        storage: chrome.storage.local,
        image,
        code,
        thumbnailUtils: MellojoyThumbnailUtils,
        onMissingTarget: () => alert("The product to assign to was not found."),
        refreshPopup
      });
    }
  });
}
function renderCommunication(logs) {
  MellojoyPopupCommunicationUI.renderCommunication({ document, logs });
}
function downloadPerformanceData(format) {
  chrome.storage.local.get([
    "performanceMetrics", "criticalPerformanceMetrics", "performanceMetricsSchemaVersion", "performanceMetricsDate"
  ]).then(async storage => {
    const metricDay = MellojoyDailyMetricResetUtils.ensureCurrentDay(storage);
    if (metricDay.changed) {
      await chrome.storage.local.set(metricDay.values);
      storage = { ...storage, ...metricDay.values };
    }
    const performanceMetrics = MellojoyPerformanceLogUtils.mergeForExport(storage);
    if (!performanceMetrics.length) {
      alert("There is no saved performance measurement data.");
      return;
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    let content;
    let mime;
    let extension;
    if (format === "csv") {
      content = MellojoyPopupExportUtils.buildPerformanceCsv(performanceMetrics);
      mime = "text/csv;charset=utf-8";
      extension = "csv";
    } else {
      content = JSON.stringify({
        exportedAt: new Date().toISOString(),
        recordCount: performanceMetrics.length,
        records: performanceMetrics
      }, null, 2);
      mime = "application/json;charset=utf-8";
      extension = "json";
    }
    const url = URL.createObjectURL(new Blob([content], { type: mime }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "mellojoy-performance-" + stamp + "." + extension;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }).catch(() => alert("Failed to load measurement data."));
}
function updatePerformanceExportStatus(countValue) {
  const count = $("#performanceMetricCount");
  if (count) count.textContent = "Saved measurement data: " + Number(countValue || 0);
}
$("#exportProductJsonSnapshots").addEventListener("click", async () => {
  if (!await ensureDataToolsIdle()) return;
  const status = $("#productJsonSnapshotStatus");
  try {
    const { productJsonSnapshots = [] } = await chrome.storage.local.get("productJsonSnapshots");
    const summary = MellojoyProductJsonSnapshotUtils.summarize(productJsonSnapshots);
    downloadLocalJson("mellojoy-product-json-snapshots-" + new Date().toISOString().slice(0, 10) + ".json", {
      exportedAt: new Date().toISOString(), schemaVersion: 1, summary, products: productJsonSnapshots
    });
    status.textContent = "Exported the saved data. Products: " + summary.products + " / versions: " + summary.versions + ".";
  } catch (error) { status.textContent = "Export failed: " + String(error.message || error); }
});
$("#exportMetricsJson").addEventListener("click", () => downloadPerformanceData("json"));
$("#exportMetricsCsv").addEventListener("click", () => downloadPerformanceData("csv"));
$("#fetchThumbnails").addEventListener("click", fetchOfficialThumbnails);

$("#clearLogs").addEventListener("click", async () => {
  await chrome.storage.local.set({ communicationLogs: [] });
  refreshPopup();
});
// Storage changes arrive several times per second while monitoring; coalesce them into one refresh.
let refreshTimer = null;
function scheduleRefresh() {
  if (refreshTimer) return;
  refreshTimer = setTimeout(() => { refreshTimer = null; refreshPopup(); }, 250);
}
chrome.storage.onChanged.addListener((changes, area) => {
  // The alarm banner must appear at once, without waiting for the full refresh.
  if (area === "local" && (changes[MellojoyWakeAlarmUtils.STATE_KEY] || changes[MellojoyWakeAlarmUtils.SETTINGS_KEY])) {
    chrome.storage.local.get([MellojoyWakeAlarmUtils.SETTINGS_KEY, MellojoyWakeAlarmUtils.STATE_KEY]).then(renderWakeAlarm).catch(() => {});
  }
  if (area === "session" && changes.monitorWatchdog) scheduleRefresh();
  if (area === "local" && (changes.communicationLogs || changes.status || changes.enabled || changes.purchaseSession || changes.detectionOnlyMode || changes.detectionTestRuns || changes.productJsonSnapshots || changes.productJsonCollectionStatus || changes.productJsonCatalogAudit || changes.productPageHtmlCollectionStatus || changes.productPageHtmlComparison || changes.prioritySlots || changes.candidates || changes.runHistory || changes.lastAutoStartDate || changes.dailyConfirmedDate ||
    changes.monitorStart || changes.replenishTime || changes.monitorEnd)) scheduleRefresh();
});

// Navigation between the popup and the Control room.
function openControlRoom(section = "") {
  const url = chrome.runtime.getURL("control.html" + (section ? "#" + section : ""));
  chrome.tabs.create({ url }).catch(() => window.open(url));
  if (IS_POPUP) window.close();
}
$("#openControlRoom").addEventListener("click", () => openControlRoom("products"));
$("#openRuns").addEventListener("click", () => openControlRoom("runs"));

$("#toggleDetectionTest").addEventListener("click", async () => {
  const { enabled, purchaseSession, detectionOnlyMode } = await chrome.storage.local.get(["enabled", "purchaseSession", "detectionOnlyMode"]);
  if (enabled || (purchaseSession && purchaseSession.status !== "idle")) {
    alert("Can only be switched while monitoring is stopped and the purchase process is idle.");
    await refreshPopup();
    return;
  }
  const next = !detectionOnlyMode;
  if (next && !await confirm("Turn detection-only mode ON? Detection candidates are recorded, but product JSON matching, adding to cart, and checkout are not performed. Enable it for tomorrow's detection integration test?")) return;
  await chrome.storage.local.set({
    detectionOnlyMode: next,
    ...(next ? { detectionTestRuns: [], status: "Waiting for detection integration test" } : {})
  });
  await refreshPopup();
});

async function runBoardAction(event) {
  const action = event.currentTarget.dataset.action;
  if (action === "none") return;
  if (action === "open-checkout") {
    const { purchaseSession } = await chrome.storage.local.get("purchaseSession");
    if (Number.isInteger(purchaseSession?.tabId)) {
      await chrome.tabs.update(purchaseSession.tabId, { active: true }).catch(() => {});
      if (IS_POPUP) window.close();
    }
    return;
  }
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const { enabled, dailyConfirmedDate } = await chrome.storage.local.get(["enabled", "dailyConfirmedDate"]);
  const type = enabled && dailyConfirmedDate === today ? "CANCEL_DAILY_RUN" : "CONFIRM_DAILY_RUN";
  const result = await chrome.runtime.sendMessage({ type });
  if (!result?.ok) alert(result?.reason || "Could not change today's start setting.");
  await refreshPopup();
}
$("#toggleMonitor").addEventListener("click", runBoardAction);
$("#controlRoomAction").addEventListener("click", runBoardAction);
for (const button of document.querySelectorAll("[data-ready]")) {
  button.addEventListener("click", async () => {
    if (button.dataset.ready !== "tab") { openControlRoom(button.dataset.ready === "alarm" ? "notifications" : "products"); return; }
    const tab = await findShopTab();
    if (tab) {
      await chrome.tabs.update(tab.id, { active: true }).catch(() => {});
      await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
    } else await chrome.tabs.create({ url: SHOP_TOP_PAGE }).catch(() => {});
    window.close();
  });
}

$("#markOrderComplete").addEventListener("click", async () => {
  const expectedSession = displayedPurchaseSessionIdentity ? { ...displayedPurchaseSessionIdentity } : null;
  if (!expectedSession || !Number.isInteger(expectedSession.tabId) || expectedSession.startedAt <= 0) {
    alert("Cannot read the purchase session. Refresh the page and try again.");
    await refreshPopup();
    return;
  }
  if (!await confirm("Did you confirm the order completion page on the official site? It will be recorded as completed and sent to Discord.", "Order completed")) return;
  const orderNumber = await prompt("Enter the order number (leave blank if unknown or not shown)", "") || "";
  const result = await chrome.runtime.sendMessage({
    type: "RECORD_PURCHASE_OUTCOME", outcome: "completed", orderNumber: orderNumber.trim(),
    sessionId: expectedSession.sessionId, sessionStartedAt: expectedSession.startedAt, tabId: expectedSession.tabId
  });
  if (!result?.ok) alert(result?.reason || "Could not record the order as completed.");
  await refreshPopup();
});

$("#markOrderFailed").addEventListener("click", async () => {
  const expectedSession = displayedPurchaseSessionIdentity ? { ...displayedPurchaseSessionIdentity } : null;
  if (!expectedSession || !Number.isInteger(expectedSession.tabId) || expectedSession.startedAt <= 0) {
    alert("Cannot read the purchase session. Refresh the page and try again.");
    await refreshPopup();
    return;
  }
  if (!await confirm("Did you confirm on the official site that the order did not complete? It will be recorded as a purchase failure and sent to Discord.", "Order failed")) return;
  const reason = await prompt("Reason for failure (optional)", "") || "";
  const result = await chrome.runtime.sendMessage({
    type: "RECORD_PURCHASE_OUTCOME", outcome: "failed", reason: reason.trim(),
    sessionId: expectedSession.sessionId, sessionStartedAt: expectedSession.startedAt, tabId: expectedSession.tabId
  });
  if (!result?.ok) alert(result?.reason || "Could not record the purchase failure.");
  await refreshPopup();
});

$("#cancelPurchase").addEventListener("click", async () => {
  const { purchaseSession } = await chrome.storage.local.get("purchaseSession");
  if (purchaseSession?.mode !== "batch" || purchaseSession.status !== "adding-to-cart" ||
      !Number.isInteger(purchaseSession.tabId) || !purchaseSession.sessionId) {
    await refreshPopup();
    return;
  }
  if (!await confirm("Cancel the running batch purchase? Cart add requests that have already been sent cannot be undone, so check the official cart afterwards.", "Cancel batch", true)) return;
  $("#cancelPurchase").disabled = true;
  const result = await chrome.runtime.sendMessage({
    type: "CANCEL_PURCHASE",
    tabId: purchaseSession.tabId,
    sessionId: purchaseSession.sessionId,
    sessionStartedAt: purchaseSession.startedAt
  });
  if (!result?.ok) alert(result?.reason || "Could not complete the manual cancellation. Check the purchase state.");
  await refreshPopup();
});

$("#resetPurchase").addEventListener("click", async () => {
  const { enabled, purchaseSession, cartAddAttemptLock } =
    await chrome.storage.local.get(["enabled", "purchaseSession", "cartAddAttemptLock"]);
  const abandoned = await isPurchaseAbandoned(purchaseSession);
  if (abandoned) {
    // The tab is gone or silent; the background checks this again before unlocking.
  } else if (!canResetPurchase(purchaseSession?.status) && !cartAddAttemptLock) {
    alert("Cannot unlock while a purchase is running. Once the result is final, check the shop's cart.");
    await refreshPopup();
    return;
  }
  const confirmationText = "Have you checked the shop's cart and checkout yourself?\nUnlocking without checking can add the same products twice." +
    (cartAddAttemptLock
      ? "\n\nThe previous cart add result is unknown. A sent request cannot be taken back and may still appear in the cart later. Reload the shop's cart and unlock only if, after waiting a moment, the variant and quantity have not been added. Unlock now?"
      : "");
  const ok = await confirm(confirmationText, "I checked, unlock");
  if (!ok) return;
  const result = await chrome.runtime.sendMessage({
    type: "RESET_PURCHASE_SESSION",
    attemptId: cartAddAttemptLock?.attemptId || "",
    confirmCartAddUncertain: Boolean(cartAddAttemptLock)
  });
  if (!result?.ok) {
    alert(result?.reason || "Could not release the purchase session. Check the state again.");
    await refreshPopup();
    return;
  }
  await refreshPopup();
});


function downloadLocalJson(filename, value) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function ensureDataToolsIdle({ restoring = false } = {}) {
  const state = await chrome.storage.local.get(["enabled", "dailyConfirmedDate", "purchaseSession", "cartAddAttemptLock",
    "monitorStart", "replenishTime", "monitorEnd"]);
  const japan = MellojoyBoardStateUtils.japanParts(Date.now());
  const reason = MellojoyPurchaseSessionRecoveryUtils.dataToolsBlockReason({
    restoring,
    armedToday: state.enabled === true && state.dailyConfirmedDate === MellojoyMonitorWindowUtils.jstDateOf(Date.now()),
    inWindow: MellojoyMonitorWindowUtils.isInWindow(MellojoyMonitorWindowUtils.normalizeWindow(state), japan.clock),
    session: state.purchaseSession,
    abandoned: await isPurchaseAbandoned(state.purchaseSession),
    cartAddLock: state.cartAddAttemptLock
  });
  if (reason) alert(reason);
  return !reason;
}
$("#exportFullBackup").addEventListener("click", async () => {
  if (!await ensureDataToolsIdle()) return;
  const status = $("#backupStatus");
  try {
    const storage = await chrome.storage.local.get(null);
    const envelope = MellojoyBackupUtils.createBackupEnvelope(storage);
    const serialized = JSON.stringify(envelope, null, 2);
    if (new Blob([serialized]).size > 8 * 1024 * 1024) throw new Error("The backup exceeds 8 MB. Clean up old logs you no longer need and try again.");
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    downloadLocalJson("mellojoy-full-backup-" + stamp + ".json", envelope);
    const summary = MellojoyBackupUtils.summarizeBackup(envelope.data);
    status.textContent = "Backup created. Candidates: " + summary.candidates + " / newly discovered: " +
      summary.discoveredProducts + " / images: " + summary.imageLibrary + " / measurements: " + summary.performanceMetrics + " (regular " + summary.normalPerformanceMetrics + " / important " + summary.criticalPerformanceMetrics + ").";
  } catch (error) {
    status.textContent = "Backup failed: " + String(error.message || error);
    alert(status.textContent);
  }
});
$("#importFullBackup").addEventListener("change", async event => {
  const file = event.target.files?.[0];
  if (!file) return;
  const status = $("#backupStatus");
  try {
    if (!await ensureDataToolsIdle({ restoring: true })) return;
    if (file.size > 8 * 1024 * 1024) throw new Error("The file exceeds 8 MB.");
    const envelope = JSON.parse(await file.text());
    const incoming = MellojoyBackupUtils.validateBackupEnvelope(envelope);
    const summary = MellojoyBackupUtils.summarizeBackup(incoming);
    const confirmText = "The backup will be merged into the current data.\nCandidates: " + summary.candidates +
      " / newly discovered: " + summary.discoveredProducts + " / images: " + summary.imageLibrary +
      " / measurements: " + summary.performanceMetrics + ".\nProducts with the same code are restored from the backup; products that exist only on this PC are kept. Monitoring and purchasing will be stopped. Continue?";
    if (!await confirm(confirmText)) return;
    const current = await chrome.storage.local.get(null);
    const merged = MellojoyBackupUtils.mergeBackupData(current, incoming);
    const estimatedBytes = new Blob([JSON.stringify(merged)]).size;
    if (estimatedBytes > 9 * 1024 * 1024) throw new Error("The restored data would exceed the safe limit (9 MB), so saving was aborted.");
    // Backup merge runs only while idle. Keep purchaseSession out of this bulk write so
    // every session mutation still goes through the background serial queue.
    const { purchaseSession: ignoredPurchaseSession, ...restoredState } = merged;
    await chrome.storage.local.set(restoredState);
    status.textContent = "Restored. Merged with existing data. Monitoring is stopped.";
    await refreshPopup();
  } catch (error) {
    status.textContent = "Could not restore. Check the saved state: " + String(error.message || error);
    alert(status.textContent);
  } finally {
    event.target.value = "";
  }
});
async function exportCatalogProposal(format) {
  if (!await ensureDataToolsIdle()) return;
  const status = $("#backupStatus");
  try {
    const [{ candidates = [] }, response] = await Promise.all([
      chrome.storage.local.get("candidates"),
      fetch(chrome.runtime.getURL("catalog.json"))
    ]);
    if (!response.ok) throw new Error("Cannot load the official catalog.");
    const canonical = await response.json();
    const proposal = MellojoyBackupUtils.buildCatalogProposal(canonical, candidates);
    const stamp = new Date().toISOString().slice(0, 10);
    if (format === "json") {
      downloadLocalJson("mellojoy-catalog-proposal-" + stamp + ".json", {
        generatedAt: new Date().toISOString(),
        baseCatalogCount: canonical.length,
        addedCodes: proposal.addedCodes,
        catalog: proposal.catalog
      });
    } else {
      const blob = new Blob(["\\uFEFF", proposal.markdown], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob), link = document.createElement("a");
      link.href = url;
      link.download = "mellojoy-product-catalog-proposal-" + stamp + ".md";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    status.textContent = "Exported Git catalog update candidates. New candidates: " + proposal.addedCodes.length +
      " (" + (proposal.addedCodes.join(", ") || "none") + "). Review the diff before applying to the official catalog.";
  } catch (error) {
    status.textContent = "Catalog export failed: " + String(error.message || error);
    alert(status.textContent);
  }
}
$("#exportCatalogJson").addEventListener("click", () => exportCatalogProposal("json"));
$("#exportCatalogMarkdown").addEventListener("click", () => exportCatalogProposal("markdown"));


$("#scheduleProductJsonCollection").addEventListener("click", async () => {
  const ok = await confirm("Between " + currentMonitorWindow.start + " and " + currentMonitorWindow.end + " JST today, the list of public Product JSON on the official site will be fetched read-only. Purchasing, adding to cart, and checkout are not touched. Schedule it?");
  if (!ok) return;
  const result = await chrome.runtime.sendMessage({ type: "SCHEDULE_PRODUCT_JSON_COLLECTION" });
  if (!result?.ok) alert(result?.reason || "Could not schedule the collection.");
  await refreshPopup();
});
$("#cancelProductJsonCollection").addEventListener("click", async () => {
  const result = await chrome.runtime.sendMessage({ type: "CANCEL_PRODUCT_JSON_COLLECTION" });
  if (!result?.ok) alert("Could not cancel the collection schedule.");
  await refreshPopup();
});
$("#exportProductPageHtmlComparison").addEventListener("click", async () => {
  const { productPageHtmlSnapshots = [], productPageHtmlComparison = {} } =
    await chrome.storage.local.get(["productPageHtmlSnapshots", "productPageHtmlComparison"]);
  if (!productPageHtmlComparison?.summary) return;
  downloadLocalJson("mellojoy-product-page-html-comparison-" + new Date().toISOString().replace(/[:.]/g, "-") + ".json", {
    exportedAt: new Date().toISOString(), comparison: productPageHtmlComparison, htmlProducts: productPageHtmlSnapshots
  });
});
$("#runProductJsonAudit").addEventListener("click", async () => {
  const status = $("#productJsonAuditSummary");
  const button = $("#runProductJsonAudit");
  button.disabled = true;
  status.textContent = "Matching the saved Product JSON against the official catalog…";
  try {
    const [{ productJsonSnapshots = [], variantMappings = [] , productJsonCollectionStatus = {}, productJsonCollectionScheduledDate = "" }, response] = await Promise.all([
      chrome.storage.local.get(["productJsonSnapshots", "variantMappings", "productJsonCollectionStatus", "productJsonCollectionScheduledDate"]),
      fetch(chrome.runtime.getURL("catalog.json"))
    ]);
    if (!response.ok) throw new Error("Could not load the official catalog");
    const catalog = await response.json();
    // Stored snapshots from every source (full collection, pre-purchase checks, …) are audited.
    // collectedHandles only lists this collection's targets, so an empty list must not exclude all snapshots.
    const auditNow = Date.now();
    const products = MellojoyProductJsonCollectionUtils.prepareAuditProducts(productJsonSnapshots, {
      now: auditNow, maxAgeMs: 5 * 60 * 1000
    });
    const todayJst = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo" }).format(new Date(auditNow));
    const collectionComplete = productJsonCollectionStatus.state === "completed" &&
      productJsonCollectionStatus.complete === true && productJsonCollectionScheduledDate === todayJst;
    const fetchedCount = Math.max(
      Number(productJsonCollectionStatus.productsFetched) || 0,
      products.length
    );
    const audit = MellojoyProductJsonCollectionUtils.auditCatalog(catalog, products, fetchedCount, variantMappings, {
      collectionComplete
    });
    await chrome.storage.local.set({ productJsonCatalogAudit: audit });
    const s = audit.summary;
    status.textContent = "Matched " + s.candidateCount + " / can proceed " + s.proceedable +
      " / needs review " + s.review + " / stopped " + s.stopped +
      " / public Product JSON " + s.publishedProductCount + " products. Available " + s.currentAvailable +
      ", sold out " + s.currentSoldOut + ", stock unknown " + s.availabilityUnknown + ".";
  } catch (error) {
    status.textContent = "Matching failed: " + String(error?.message || error);
  } finally {
    button.disabled = false;
    await refreshPopup();
  }
});
$("#exportProductJsonAudit").addEventListener("click", async () => {
  const { productJsonCatalogAudit: audit } = await chrome.storage.local.get("productJsonCatalogAudit");
  if (!audit?.results?.length) return;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  downloadLocalJson("mellojoy-product-json-catalog-audit-" + stamp + ".json", audit);
  const csv = MellojoyPopupExportUtils.buildProductJsonAuditCsv(audit.results);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob), link = document.createElement("a");
  link.href = url; link.download = "mellojoy-product-json-catalog-audit-" + stamp + ".csv";
  link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
});

$("#saveDiscoveryKeywords").addEventListener("click", async () => {
  const values = $("#discoveryKeywords").value.split(/\r?\n/)
    .map(value => value.trim()).filter(Boolean);
  const unique = new Map();
  let ignoredShort = 0;
  for (const value of values) {
    const normalized = MellojoyDiscoveryUtils.normalizeKeyword(value);
    if (normalized.length < 2) { ignoredShort++; continue; }
    if (!unique.has(normalized)) unique.set(normalized, value);
  }
  const keywords = [...unique.values()];
  await chrome.storage.local.set({ discoveryKeywords: keywords });
  $("#discoveryKeywordStatus").textContent = "Saved: " + keywords.length + " keywords" +
    (ignoredShort ? " / " + ignoredShort + " of one character or less excluded" : "");
  await refreshPopup();
});

$("#saveDiscordWebhook").addEventListener("click", async () => {
  const status = $("#discordWebhookStatus");
  const button = $("#saveDiscordWebhook");
  button.disabled = true;
  try {
    const value = MellojoyDiscordWebhookUtils.normalizeWebhookUrl($("#discordWebhookUrl").value);
    const result = await chrome.runtime.sendMessage({ type: "SAVE_DISCORD_WEBHOOK", url: value });
    if (!result?.ok) throw new Error(result?.reason || "Could not save the Webhook URL.");
    status.textContent = value ? "Webhook URL saved on this PC. The connection test has not been sent yet." : "Webhook URL deleted. Discord notifications are disabled.";
    await refreshPopup();
  } catch (error) {
    status.textContent = String(error?.message || error);
  } finally {
    button.disabled = false;
  }
});
$("#testDiscordWebhook").addEventListener("click", async () => {
  const status = $("#discordWebhookStatus");
  const button = $("#testDiscordWebhook");
  button.disabled = true;
  status.textContent = "Sending connection test to Discord…";
  try {
    const result = await chrome.runtime.sendMessage({ type: "TEST_DISCORD_WEBHOOK" });
    status.textContent = result?.ok
      ? "Connection test succeeded (HTTP " + result.status + "). Check your Discord channel."
      : (result?.reason || "Connection test failed.");
  } catch {
    status.textContent = "Connection test failed. Check the extension state.";
  } finally {
    button.disabled = false;
  }
});

const discordNotificationPreferenceInputs = {
  productDetection: "#discordNotifyProductDetection", inventoryConfirmed: "#discordNotifyInventoryConfirmed",
  cartAdded: "#discordNotifyCartAdded", cartVerified: "#discordNotifyCartVerified",
  checkout: "#discordNotifyCheckout", queue: "#discordNotifyQueue", errors: "#discordNotifyErrors",
  purchaseCompleted: "#discordNotifyPurchaseCompleted", purchaseFailed: "#discordNotifyPurchaseFailed",
  stockAvailable: "#discordNotifyStockAvailable"
};
for (const [key, selector] of Object.entries(discordNotificationPreferenceInputs)) {
  $(selector).addEventListener("change", async () => {
    const current = await chrome.storage.local.get("discordNotificationPreferences");
    const next = MellojoyDiscordWebhookUtils.normalizeNotificationPreferences(current.discordNotificationPreferences);
    next[key] = $(selector).checked;
    await chrome.storage.local.set({ discordNotificationPreferences: next });
  });
}

// Control room: past runs, theme choice and section navigation.
let selectedRunDate = "";
function formatDuration(ms) {
  const total = Math.round(ms / 1000);
  return total < 60 ? total + " s" : Math.floor(total / 60) + " min " + String(total % 60).padStart(2, "0") + " s";
}
function renderRuns(runHistory) {
  const list = $("#runList");
  if (!list.isConnected) return;
  const runs = [...(runHistory || [])].reverse();
  $("#runCount").textContent = runs.length + (runs.length === 1 ? " run" : " runs");
  list.replaceChildren();
  if (!runs.length) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 4;
    cell.className = "empty";
    cell.textContent = "No runs recorded yet. The first run appears here after today's release window.";
    row.append(cell);
    list.append(row);
  }
  if (!selectedRunDate || !runs.some(run => run.date === selectedRunDate)) selectedRunDate = runs[0]?.date || "";
  for (const run of runs) {
    const result = MellojoyRunHistoryUtils.describeRun(run);
    const row = document.createElement("tr");
    row.classList.toggle("selected", run.date === selectedRunDate);
    const dateCell = document.createElement("td");
    const open = document.createElement("button");
    open.type = "button";
    open.className = "text-button data";
    open.textContent = run.date;
    open.setAttribute("aria-pressed", String(run.date === selectedRunDate));
    open.addEventListener("click", () => { selectedRunDate = run.date; renderRuns(runHistory); });
    dateCell.append(open);
    const word = document.createElement("td");
    word.className = "state " + result.tone;
    word.textContent = result.word;
    const text = document.createElement("td");
    text.textContent = result.text;
    const duration = document.createElement("td");
    duration.className = "data muted";
    const ms = MellojoyRunHistoryUtils.runDurationMs(run);
    duration.textContent = ms ? formatDuration(ms) : "—";
    row.append(dateCell, word, text, duration);
    list.append(row);
  }
  const selected = runs.find(run => run.date === selectedRunDate);
  $("#runDetailTitle").textContent = selected ? "Run " + selected.date : "Run log";
  const log = $("#runEvents");
  log.replaceChildren();
  for (const event of selected?.events || []) {
    const item = document.createElement("li");
    item.className = "kind-" + event.kind;
    const time = document.createElement("time");
    time.className = "data";
    time.textContent = formatJstTime(event.at, true);
    time.title = new Date(event.at).toLocaleString("en-GB") + " your time";
    const label = document.createElement("strong");
    label.textContent = event.label;
    const body = document.createElement("span");
    body.textContent = [event.title !== event.label ? event.title : "", event.message].filter(Boolean).join(" — ");
    item.append(time, label, body);
    log.append(item);
  }
  $("#exportRun").disabled = !selected;
}
$("#exportRun").addEventListener("click", async () => {
  const { runHistory = [] } = await chrome.storage.local.get("runHistory");
  const run = MellojoyRunHistoryUtils.runForDate(runHistory, selectedRunDate);
  if (run) downloadLocalJson("quick-purchase-run-" + run.date + ".json", run);
});
function renderThemeChoice(value) {
  const current = ["system", "light", "dark"].includes(value) ? value : "system";
  for (const input of document.querySelectorAll('input[name="uiTheme"]')) input.checked = input.value === current;
}
for (const input of document.querySelectorAll('input[name="uiTheme"]')) {
  input.addEventListener("change", () => { if (input.checked) globalThis.MellojoyTheme?.save(input.value); });
}
function renderLanguageChoice() {
  for (const input of document.querySelectorAll('input[name="uiLanguage"]')) input.checked = input.value === MellojoyI18n.current();
}
for (const input of document.querySelectorAll('input[name="uiLanguage"]')) {
  input.addEventListener("change", () => { if (input.checked) MellojoyI18n.save(input.value); });
}
MellojoyI18n.onChange(renderLanguageChoice);
renderLanguageChoice();
function showSection() {
  const sections = [...document.querySelectorAll("[data-section]")];
  if (!sections.length) return;
  const wanted = location.hash.slice(1);
  const target = sections.find(section => section.dataset.section === wanted) || sections[0];
  for (const section of sections) section.hidden = section !== target;
  for (const link of document.querySelectorAll(".nav a")) {
    if (link.getAttribute("href") === "#" + target.dataset.section) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
}
window.addEventListener("hashchange", showSection);
showSection();

refreshPopup();