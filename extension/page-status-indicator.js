// Small on-page badge that proves the extension is loaded on the shop page, that the
// background service worker answers, and what the monitor is currently doing.
// It is rendered inside a closed shadow root so the product collector and the
// MutationObserver never see its content, and it performs no network requests.
(() => {
  "use strict";
  const PURCHASE_IN_PROGRESS = new Set(["opening-product", "adding-to-cart", "checking-cart", "checkout-opening"]);
  const AT_CHECKOUT = new Set(["checkout-arrived", "queue-waiting", "checkout-ready"]);
  const STALE_SCAN_MS = 10000;
  const PING_INTERVAL_MS = 5000;

  function japanParts(date = new Date()) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
    }).formatToParts(date).map(part => [part.type, part.value]));
    return {
      date: parts.year + "-" + parts.month + "-" + parts.day,
      clock: parts.hour + ":" + parts.minute + ":" + parts.second
    };
  }

  function secondsAgo(timestamp, now) {
    return Math.max(0, Math.round((now - timestamp) / 1000));
  }

  // Pure status decision, kept separate from the DOM so it can be tested in Node.
  function describeStatus(input = {}) {
    const now = Number(input.now) || Date.now();
    const monitorStart = String(input.monitorStart || "11:55");
    const monitorEnd = String(input.monitorEnd || "12:10");
    const suffix = input.detectionOnlyMode ? " · Detection-only mode (no purchase)" : "";
    if (!input.backgroundOk) {
      return { tone: "error", title: "Extension not responding",
        detail: "The page script runs, but the extension background does not answer. Reload the extension, then reload this page." };
    }
    const purchaseStatus = String(input.purchaseStatus || "idle");
    if (input.takenOver) {
      return { tone: "warn", title: "You have control",
        detail: "The bot buys nothing until you unlock it in the extension." };
    }
    if (PURCHASE_IN_PROGRESS.has(purchaseStatus)) {
      return { tone: "busy", title: "Purchase in progress", detail: "Step: " + purchaseStatus + suffix };
    }
    if (!input.enabled || input.dailyConfirmedDate !== input.today) {
      return { tone: "warn", title: "Connected · not armed for today",
        detail: "Open the extension popup and confirm today's bot run." + suffix };
    }
    const clock = String(input.clock || "");
    if (clock >= monitorEnd) {
      return { tone: "wait", title: "Connected · today's window has ended", detail: "Monitoring runs from " + monitorStart + " to " + monitorEnd + " JST." + suffix };
    }
    if (clock < monitorStart) {
      return { tone: "wait", title: "Connected · armed", detail: "Monitoring starts automatically at " + monitorStart + " JST." + suffix };
    }
    if (!input.isOwner) {
      return { tone: "warn", title: "Connected · another tab is monitoring",
        detail: "Only one tab on the shop's top page monitors. Keep that tab open." + suffix };
    }
    const lastScanAt = Number(input.lastScanAt) || 0;
    if (!lastScanAt) {
      return { tone: "ok", title: "Monitoring this tab", detail: "Waiting for the first check…" + suffix };
    }
    const ago = secondsAgo(lastScanAt, now);
    if (now - lastScanAt > STALE_SCAN_MS) {
      return { tone: "warn", title: "Monitoring this tab · no check for " + ago + " s",
        detail: "The shop may be slow or blocking requests. Watch the popup log." + suffix };
    }
    return { tone: "ok", title: "Monitoring this tab", detail: "Last check " + ago + " s ago." + suffix };
  }

  // "Take over" is offered while the bot may act or the alarm rings, never before the window starts:
  // pressing it by accident hours earlier would silently skip the run.
  function canTakeOver(input = {}) {
    if (!input.backgroundOk || input.takenOver) return false;
    const status = String(input.purchaseStatus || "idle");
    if (input.alarmActive || PURCHASE_IN_PROGRESS.has(status) || AT_CHECKOUT.has(status)) return true;
    const clock = String(input.clock || "");
    return Boolean(input.enabled) && input.dailyConfirmedDate === input.today && !["completed", "failed"].includes(status) &&
      clock >= String(input.monitorStart || "11:55") && clock < String(input.monitorEnd || "12:10");
  }

  const api = { describeStatus, canTakeOver, japanParts, STALE_SCAN_MS };
  globalThis.MellojoyPageStatusIndicator = api;
  if (typeof chrome === "undefined" || !chrome.runtime?.id || typeof document === "undefined") return;
  if (chrome.extension?.inIncognitoContext === true) return; // Private windows are only used for the sample checkout recording.

  const model = {
    backgroundOk: false, backgroundCheckedAt: 0, isOwner: false, enabled: false, dailyConfirmedDate: "",
    monitorStart: "11:55", monitorEnd: "12:10", purchaseStatus: "idle", detectionOnlyMode: false, lastScanAt: 0,
    takenOver: false, alarmActive: false
  };
  let takeOverPending = false, takeOverError = "";
  let collapsed = /^\/checkouts?\//.test(location.pathname);
  let root = null;
  let elements = null;

  function currentInput() {
    const japan = japanParts();
    return { ...model, today: japan.date, clock: japan.clock, now: Date.now() };
  }
  const currentStatus = () => describeStatus(currentInput());

  function mount() {
    if (root || !document.documentElement) return;
    const host = document.createElement("div");
    host.id = "mellojoy-quick-purchase-status";
    host.style.cssText = "all:initial;position:fixed;left:12px;bottom:12px;z-index:2147483647;";
    root = host.attachShadow({ mode: "closed" });
    // Built with DOM APIs (no innerHTML) so strict page policies cannot block rendering.
    const style = document.createElement("style");
    // Same Departure Board system as the popup, in a slim strip. System fonts only: the page's
    // own document is never touched, so the extension fonts are not loaded here.
    style.textContent = `
      :host { color-scheme: dark; }
      .pill{--ground:#0E1013;--rule:#2A2E35;--text:#F2F2F2;--text-2:#A3A9B1;--amber:#FFB020;--green:#36C26B;--red:#F0646A;
        font:13px/1.35 system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--text);background:var(--ground);
        border:1px solid var(--text-2);border-radius:0;padding:7px 10px;max-width:300px;
        cursor:pointer;user-select:none}
      .pill.light{--ground:#F3F4F2;--rule:#D5D8DC;--text:#121417;--text-2:#555B63;--amber:#8F5300;--green:#1D7342;--red:#B3242A}
      .row{display:flex;align-items:center;gap:8px}
      .dot{flex:none;width:8px;height:8px;border-radius:50%;background:var(--text-2)}
      .ok .dot{background:var(--green);animation:pulse 1.6s ease-in-out infinite}
      .busy .dot{background:var(--amber);animation:pulse .8s ease-in-out infinite}
      .wait .dot,.warn .dot{background:var(--amber)}.error .dot{background:var(--red)}
      .brand{font-weight:700;font-size:11px;letter-spacing:.08em;color:var(--text-2);text-transform:uppercase;
        font-family:"Arial Narrow","Roboto Condensed",system-ui,sans-serif}
      .title{font-weight:700;letter-spacing:.02em}
      .ok .title{color:var(--green)}.busy .title,.warn .title{color:var(--amber)}.error .title{color:var(--red)}
      .detail{color:var(--text-2);margin-top:3px;font-variant-numeric:tabular-nums}
      .collapsed .detail,.collapsed .title{display:none}
      .take-over{display:block;width:100%;margin-top:7px;padding:5px 10px;font:inherit;font-weight:700;cursor:pointer;
        color:var(--ground);background:var(--amber);border:0;border-radius:0}
      .take-over[hidden]{display:none}.take-over:disabled{opacity:.6;cursor:default}
      .take-over:focus-visible{outline:2px solid var(--text);outline-offset:2px}
      .pill:focus-visible{outline:2px solid var(--amber);outline-offset:2px}
      @keyframes pulse{50%{opacity:.35}}
      @media (prefers-reduced-motion:reduce){.dot{animation:none!important}}`;
    const make = (tag, className, text = "") => {
      const node = document.createElement(tag);
      node.className = className;
      if (text) node.textContent = text;
      return node;
    };
    const pill = make("div", "pill");
    pill.setAttribute("role", "status");
    pill.setAttribute("aria-live", "polite");
    pill.title = "Quick Purchase (unofficial) · click to collapse or expand";
    pill.tabIndex = 0;
    const row = make("div", "row");
    row.append(make("span", "dot"), make("span", "brand", "Quick Purchase"), make("span", "title", "Connecting…"));
    const takeOver = make("button", "take-over", "Take over");
    takeOver.type = "button";
    takeOver.title = "Stop the alarm and the bot; you continue by hand in this tab";
    takeOver.hidden = true;
    pill.append(row, make("div", "detail"), takeOver);
    root.append(style, pill);
    elements = { pill: root.querySelector(".pill"), title: root.querySelector(".title"), detail: root.querySelector(".detail"), takeOver };
    elements.pill.addEventListener("click", () => { collapsed = !collapsed; render(); });
    takeOver.addEventListener("click", event => {
      event.stopPropagation();
      // Only a real click by the user, never one sent by a script on the page.
      if (event.isTrusted) requestTakeOver();
    });
    document.documentElement.appendChild(host);
  }

  async function requestTakeOver() {
    if (takeOverPending) return;
    takeOverPending = true; takeOverError = "";
    collapsed = false; // The result must be readable, also on the checkout page.
    render();
    try {
      const result = await chrome.runtime.sendMessage({ type: "TAKE_OVER_PURCHASE" });
      if (result?.ok) model.takenOver = true;
      else takeOverError = String(result?.reason || "Taking over failed. Try again.");
    } catch {
      takeOverError = "Taking over failed. Reload the extension.";
    }
    takeOverPending = false;
    render();
  }

  let uiTheme = "system";
  function isLightTheme() {
    if (uiTheme === "light") return true;
    if (uiTheme === "dark") return false;
    return globalThis.matchMedia?.("(prefers-color-scheme: light)").matches === true;
  }
  function render() {
    if (!elements) return;
    const input = currentInput();
    const status = describeStatus(input);
    elements.pill.className = "pill " + status.tone + (collapsed ? " collapsed" : "") + (isLightTheme() ? " light" : "");
    elements.title.textContent = status.title;
    elements.detail.textContent = takeOverError || status.detail;
    elements.takeOver.hidden = !canTakeOver(input);
    elements.takeOver.disabled = takeOverPending;
  }

  async function ping() {
    try {
      const result = await chrome.runtime.sendMessage({ type: "CHECK_MONITOR_OWNER" });
      model.backgroundOk = Boolean(result && typeof result === "object");
      model.isOwner = result?.isOwner === true;
    } catch {
      // After an extension reload the old page script loses its connection; say so clearly.
      model.backgroundOk = false;
      model.isOwner = false;
    }
    model.backgroundCheckedAt = Date.now();
    render();
  }

  function applyState(state = {}) {
    if ("enabled" in state) model.enabled = state.enabled === true;
    if ("dailyConfirmedDate" in state) model.dailyConfirmedDate = String(state.dailyConfirmedDate || "");
    if ("monitorStart" in state) model.monitorStart = String(state.monitorStart || "11:55");
    if ("monitorEnd" in state) model.monitorEnd = String(state.monitorEnd || "12:10");
    if ("purchaseSession" in state) {
      model.purchaseStatus = String(state.purchaseSession?.status || "idle");
      model.takenOver = model.purchaseStatus !== "idle" && Number(state.purchaseSession?.userTookOverAt) > 0;
    }
    if ("wakeAlarmState" in state) model.alarmActive = state.wakeAlarmState?.active === true;
    if ("detectionOnlyMode" in state) model.detectionOnlyMode = state.detectionOnlyMode === true;
  }

  api.markScan = (at = Date.now()) => { model.lastScanAt = Number(at) || Date.now(); };
  api.getStatus = () => ({ ...currentStatus(), backgroundOk: model.backgroundOk, isOwner: model.isOwner });

  chrome.storage.local.get(["enabled", "dailyConfirmedDate", "monitorStart", "monitorEnd", "purchaseSession", "detectionOnlyMode", "wakeAlarmState", "uiTheme"])
    .then(state => { uiTheme = state.uiTheme || "system"; applyState(state); render(); }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local") return;
    if (changes.uiTheme) { uiTheme = changes.uiTheme.newValue || "system"; render(); }
    const patch = {};
    for (const key of ["enabled", "dailyConfirmedDate", "monitorStart", "monitorEnd", "purchaseSession", "detectionOnlyMode", "wakeAlarmState"]) {
      if (changes[key]) patch[key] = changes[key].newValue;
    }
    if (Object.keys(patch).length) {
      applyState(patch);
      if ("enabled" in patch || "dailyConfirmedDate" in patch) ping();
      render();
    }
  });
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type === "MONITOR_OWNER_CHANGED") {
      model.isOwner = message.isOwner === true;
      render();
    }
    if (message?.type === "PAGE_STATUS_PING" && sender?.id === chrome.runtime.id) {
      sendResponse({ ok: true, url: location.href, ...api.getStatus() });
      return false;
    }
    return false;
  });

  console.info("[Mellojoy Quick Purchase] page script loaded on", location.href);
  try { mount(); } catch (error) { console.warn("[Mellojoy Quick Purchase] status badge could not be shown", error); }
  ping();
  setInterval(() => {
    if (document.visibilityState === "hidden") return;
    if (Date.now() - model.backgroundCheckedAt >= PING_INTERVAL_MS) ping();
    else render();
  }, 1000);
})();
