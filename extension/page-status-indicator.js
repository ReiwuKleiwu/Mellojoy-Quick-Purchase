// Small on-page badge that proves the extension is loaded on the shop page, that the
// background service worker answers, and what the monitor is currently doing.
// It is rendered inside a closed shadow root so the product collector and the
// MutationObserver never see its content, and it performs no network requests.
(() => {
  "use strict";
  const PURCHASE_IN_PROGRESS = new Set(["opening-product", "adding-to-cart", "checking-cart", "checkout-opening"]);
  const PURCHASE_STEPS = { "opening-product": "Opening the product page.", "adding-to-cart": "Checking stock and adding to the cart.",
    "checking-cart": "Checking the cart.", "checkout-opening": "Opening checkout." };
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
    if (purchaseStatus === "queue-waiting" && input.queue) {
      return { tone: input.queue.soldOut ? "warn" : "busy", title: input.queue.title, detail: input.queue.detail + suffix };
    }
    if (PURCHASE_IN_PROGRESS.has(purchaseStatus)) {
      return { tone: "busy", title: "Purchase in progress", detail: PURCHASE_STEPS[purchaseStatus] + suffix };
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
    takenOver: false, alarmActive: false, queue: null
  };
  let takeOverPending = false, takeOverError = "";
  let collapsed = /^\/checkouts?\//.test(location.pathname);
  let root = null;
  let elements = null;

  const translate = text => globalThis.MellojoyI18n?.translate(text) ?? text;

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
    // Same state colours and mascot as the popup. The button stays at the bottom left of the card,
    // where it is quick to hit.
    style.textContent = `
      .pill{--bg:#17171A;--text:#fff;--text-2:#B6B6C0;--field:#FF7AA2;--on:#3A0017;
        font:13px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--text);background:var(--bg);
        border-radius:20px;overflow:hidden;width:264px;cursor:pointer;user-select:none;box-shadow:0 8px 28px rgb(40 10 20/.32);
        --out:cubic-bezier(.2,.8,.3,1);--spring:cubic-bezier(.3,1.45,.45,1);
        transition:width .48s var(--spring),border-radius .4s var(--out),box-shadow .2s;animation:arrive .4s cubic-bezier(.2,.9,.3,1.2);transform-origin:0 100%}
      .pill.light{--bg:#fff;--text:#3A1420;--text-2:#7B4A58}
      .row{display:flex;align-items:center;gap:10px;box-sizing:border-box;min-height:56px;padding:8px 14px 8px 10px;background:var(--field);color:var(--on);position:relative;
        transition:background-color .4s,color .3s}
      .ok{--field:#11784F;--on:#fff}.busy{--field:#FFCB45;--on:#3B2300}.wait{--field:#3C50D4;--on:#fff}
      .warn{--field:#FFC2CD;--on:#4A1526}.error{--field:#CF1D40;--on:#fff}
      .pill:not(.light).ok{--field:#0B7F54}.pill:not(.light).wait{--field:#4A5CF0}
      .pill:not(.light).warn{--field:#FF7AA2;--on:#3A0017}.pill:not(.light).error{--field:#D81E4A}
      .mark{flex:none;width:36px;position:relative}.face{width:100%;height:auto;display:block;position:relative}
      .beat{position:absolute;inset:-4px 0;border-radius:50%;background:currentColor;opacity:0}
      .ok .face,.busy .face{animation:squish 1.4s ease-in-out infinite;transform-origin:50% 100%}
      .working .face{animation-duration:.7s}
      .bar{position:absolute;inset:auto 0 0;height:3px;overflow:hidden;opacity:0;transition:opacity .2s}
      .bar::after{content:"";display:block;width:40%;height:100%;border-radius:3px;background:currentColor;transform:translateX(-100%)}
      .working .bar{opacity:.55}.working .bar::after{animation:run 1.1s ease-in-out infinite}
      .title{flex:none;width:194px;transition:opacity .28s .12s,transform .42s .08s var(--spring),visibility 0s;font-weight:700;font-size:14px;line-height:1.25}
      .detail{color:var(--text-2);padding:10px 14px;font-variant-numeric:tabular-nums}
      .fold{display:grid;grid-template-rows:1fr;transition:grid-template-rows .42s var(--out),opacity .3s .16s,visibility 0s}
      .detail{transition:transform .45s .12s var(--spring)}.fold>div{min-height:0;overflow:hidden}
      /* Closed: a round bubble with the mascot. The words leave first, then the card shrinks; opening springs back. */
      .collapsed:not(.asks){width:56px;border-radius:28px}
      .collapsed{transition:width .3s .05s var(--out),border-radius .3s .05s var(--out),box-shadow .2s}
      .collapsed .fold{grid-template-rows:0fr;transition:grid-template-rows .28s var(--out),opacity .12s,visibility 0s .28s}
      .collapsed:not(.asks) .title{transform:translateX(-14px);transition:opacity .12s,transform .2s,visibility 0s .2s}
      .collapsed .detail{transform:translateY(12px);transition:transform .2s}
      .collapsed .fold,.collapsed:not(.asks) .title{opacity:0;visibility:hidden}
      .pill:hover{box-shadow:0 12px 34px rgb(40 10 20/.42)}.mark{transition:transform .3s var(--spring)}
      .pill:hover .mark{transform:scale(1.1) rotate(-5deg)}.pill:active .mark{transform:scale(.88)}
      .take-over{display:block;width:calc(100% - 20px);margin:0 10px 10px;min-height:40px;font:inherit;font-size:14px;font-weight:700;cursor:pointer;
        color:#fff;background:#C2214A;border:0;border-radius:99px;
        transition:transform .18s cubic-bezier(.2,.9,.3,1.2),background-color .15s,opacity .15s;animation:pop .28s cubic-bezier(.2,.9,.3,1.2)}
      .take-over:active{transform:scale(.97,.93)}
      .collapsed .take-over{margin-top:10px}
      .take-over:hover{background:#A3183B}
      .take-over[hidden]{display:none}.take-over:disabled{opacity:.6;cursor:default}
      .take-over:focus-visible,.pill:focus-visible{outline:3px solid var(--text);outline-offset:2px}
      @keyframes squish{50%{transform:scale(1.05,.92)}}
      @keyframes arrive{from{opacity:0;transform:translateY(16px) scale(.94)}}
      @keyframes pop{from{opacity:0;transform:scale(.94)}}
      @keyframes run{to{transform:translateX(250%)}}
      @media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition-duration:0s!important;transition-delay:0s!important}}`;
    const make = (tag, className, text = "") => {
      const node = document.createElement(tag);
      node.className = className;
      if (text) node.textContent = text;
      return node;
    };
    const pill = make("div", "pill" + (collapsed ? " collapsed" : "") + (isLightTheme() ? " light" : ""));
    pill.setAttribute("role", "status");
    pill.setAttribute("aria-live", "polite");
    pill.tabIndex = 0;
    const row = make("div", "row");
    const draw = (tag, attributes) => {
      const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
      for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
      return node;
    };
    const face = draw("svg", { class: "face", viewBox: "0 0 160 124", "aria-hidden": "true" });
    face.append(
      draw("path", { d: "M80 4C126 4 156 40 156 82c0 30-28 40-76 40S4 112 4 82C4 40 34 4 80 4Z", fill: "#FFE9D8" }),
      draw("path", { d: "M80 4c40 0 66 24 74 56-8 6-16 2-20-6-6 14-22 14-26 0-6 16-24 16-28 0-6 14-22 14-28 0-8 12-22 12-26-2-6 10-14 12-20 8C14 28 40 4 80 4Z", fill: "#A9521F" }),
      draw("path", { d: "M70 96q10 9 20 0", fill: "none", stroke: "#3A1420", "stroke-width": "6", "stroke-linecap": "round" }),
      draw("ellipse", { cx: "52", cy: "84", rx: "7", ry: "9", fill: "#3A1420" }), draw("ellipse", { cx: "108", cy: "84", rx: "7", ry: "9", fill: "#3A1420" })
    );
    const mark = make("span", "mark"), beat = make("span", "beat");
    mark.append(beat, face);
    row.append(mark, make("span", "title", translate("Connecting…")), make("span", "bar"));
    const fold = make("div", "fold"), foldInner = make("div", "");
    foldInner.append(make("div", "detail"));
    fold.append(foldInner);
    const takeOver = make("button", "take-over");
    takeOver.type = "button";
    takeOver.hidden = true;
    pill.append(row, fold, takeOver);
    root.append(style, pill);
    elements = { pill: root.querySelector(".pill"), title: root.querySelector(".title"), detail: root.querySelector(".detail"), takeOver, mark, face, beat };
    elements.pill.addEventListener("click", () => { collapsed = !collapsed; render(); animateToggle(); });
    takeOver.addEventListener("click", event => {
      event.stopPropagation();
      // Only a real click by the user, never one sent by a script on the page.
      if (event.isTrusted) requestTakeOver();
    });
    labelControls();
    document.documentElement.appendChild(host);
  }

  function labelControls() {
    elements.pill.lang = globalThis.MellojoyI18n?.current() || "en";
    elements.pill.title = translate("Quick Purchase (unofficial) · click to collapse or expand");
    elements.takeOver.textContent = translate("Take over");
    elements.takeOver.title = translate("Stop the alarm and the bot; you continue by hand in this tab");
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
  // Only transform and opacity move, so the browser animates them beside the page's own work.
  const animate = (element, keyframes, options) => {
    return element.animate && !globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? element.animate(keyframes, options) : null;
  };
  // Opening and closing by hand: the size is a CSS transition; the hop of the mascot and the bubble's landing are played here.
  let toggleAnimations = [];
  function animateToggle() {
    for (const animation of toggleAnimations) animation?.cancel();
    toggleAnimations = collapsed ? [
      animate(elements.pill, [{ transform: "none" }, { transform: "scale(1.14,.84)" }, { transform: "scale(.93,1.09)" }, { transform: "scale(1.03,.98)" }, { transform: "none" }],
        { duration: 460, delay: 230, easing: "ease-in-out" }),
      animate(elements.face, [{ transform: "none" }, { transform: "rotate(-14deg)" }, { transform: "none" }], { duration: 380, easing: "ease-in-out" })
    ] : [
      animate(elements.pill, [{ transform: "scale(.9)" }, { transform: "scale(1.025)" }, { transform: "none" }], { duration: 420, easing: "ease-out" }),
      animate(elements.face, [{ transform: "none" }, { transform: "scale(1.12,.84)" }, { transform: "translateY(-12px) rotate(10deg) scale(.95,1.08)" },
        { transform: "scale(1.1,.9)" }, { transform: "none" }], { duration: 620, easing: "ease-in-out" })
    ];
  }
  let shownTone = "", shownScanAt = 0;
  function animateChanges(tone) {
    if (shownTone && shownTone !== tone) {
      animate(elements.title, [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 280, easing: "ease-out" });
      if (tone === "error") animate(elements.pill, [0, -6, 6, -3, 3, 0].map(x => ({ transform: `translateX(${x}px)` })), { duration: 380 });
      else animate(elements.mark, [{ transform: "none" }, { transform: "translateY(-6px) scale(.95,1.06)" }, { transform: "scale(1.06,.92)" }, { transform: "none" }], { duration: 480, easing: "ease-in-out" });
    }
    shownTone = tone;
    // The heartbeat shows real checks: it stops when no check succeeds any more.
    if (tone === "ok" && model.lastScanAt !== shownScanAt) {
      animate(elements.beat, [{ opacity: .45, transform: "scale(.8)" }, { opacity: 0, transform: "scale(1.5)" }], { duration: 800, easing: "ease-out" });
    }
    shownScanAt = model.lastScanAt;
  }
  function render() {
    if (!elements) return;
    const input = currentInput();
    const status = describeStatus(input);
    elements.pill.className = "pill " + status.tone + (collapsed ? " collapsed" : "") + (isLightTheme() ? " light" : "") + (canTakeOver(input) ? " asks" : "") +
      (PURCHASE_IN_PROGRESS.has(input.purchaseStatus) && status.tone === "busy" ? " working" : "");
    elements.title.textContent = translate(status.title);
    elements.detail.textContent = translate(takeOverError || status.detail);
    elements.takeOver.hidden = !canTakeOver(input);
    elements.takeOver.disabled = takeOverPending;
    animateChanges(status.tone);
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
      model.queue = globalThis.MellojoyCheckoutTimingUtils?.describeQueue?.(state.purchaseSession) || null;
      model.takenOver = model.purchaseStatus !== "idle" && Number(state.purchaseSession?.userTookOverAt) > 0;
    }
    if ("wakeAlarmState" in state) model.alarmActive = state.wakeAlarmState?.active === true;
    if ("detectionOnlyMode" in state) model.detectionOnlyMode = state.detectionOnlyMode === true;
  }

  api.markScan = (at = Date.now()) => { model.lastScanAt = Number(at) || Date.now(); };
  api.getStatus = () => ({ ...currentStatus(), backgroundOk: model.backgroundOk, isOwner: model.isOwner });

  chrome.storage.local.get(["enabled", "dailyConfirmedDate", "monitorStart", "monitorEnd", "purchaseSession", "detectionOnlyMode", "wakeAlarmState", "uiTheme"])
    .then(state => { uiTheme = state.uiTheme || "system"; applyState(state); render(); }).catch(() => {});
  globalThis.MellojoyI18n?.onChange(() => { if (elements) { labelControls(); render(); } });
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
