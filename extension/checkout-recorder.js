// Records how the shop's cart, queue, checkout and payment pages look and behave, for later
// development. Only active while the background worker is recording this tab. It only reads the page:
// it sends no request to the shop, clicks nothing and never stores what the user types.
(() => {
  if (window.__mellojoyCheckoutRecorderLoaded || window.top !== window) return;
  window.__mellojoyCheckoutRecorderLoaded = true;
  if (location.origin !== "https://www.mellojoyjapan.com") return;
  const utils = globalThis.MellojoyCheckoutRecorderUtils;
  const MAX_SNAPSHOTS = 120, FAST_SNAPSHOTS = 20, FAST_GAP_MS = 4000, SLOW_GAP_MS = 30000, MAX_NETWORK = 600;
  const pageId = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  const known = new Set();
  let active = false, snapshots = 0, lastSnapshotAt = 0, lastHtml = "", timer = null, lastPath = "", network = [], networkCount = 0;

  // The shop can answer the cart add before the recording has started; that one entry waits for it.
  let early = [];
  function send(entry) {
    if (!active) {
      if (entry.kind === "cart-response") early = [...early, { at: Date.now(), ...entry }].slice(-3);
      return;
    }
    try {
      chrome.runtime.sendMessage({ type: "CHECKOUT_RECORDER_ENTRY", entry: { at: Date.now(), pageId, url: utils.maskUrl(location.href), ...entry } })
        .then(result => { if (result?.active === false) stop(); }).catch(() => {});
    } catch { stop(); }
  }
  const text = value => utils.maskText(String(value || "").replace(/\s+/g, " ").trim(), [...known]).slice(0, 160);
  function visible(element) {
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && getComputedStyle(element).visibility !== "hidden";
  }
  function describe(element) {
    if (!(element instanceof Element)) return null;
    const isField = /^(?:input|select|textarea)$/.test(element.localName);
    return {
      tag: element.localName, type: element.getAttribute("type") || "", id: text(element.id), name: text(element.getAttribute("name")),
      autocomplete: element.getAttribute("autocomplete") || "", role: element.getAttribute("role") || "",
      testId: text(element.getAttribute("data-testid")), ariaLabel: text(element.getAttribute("aria-label")),
      label: isField ? text(element.labels?.[0]?.textContent) : text(element.textContent),
      href: element.hasAttribute("href") ? utils.maskUrl(element.getAttribute("href")) : "",
      required: isField && element.required === true, disabled: element.disabled === true, visible: visible(element),
      filled: isField && !["checkbox", "radio"].includes(element.type) ? Boolean(element.value) : undefined
    };
  }
  function structure() {
    const list = (selector, map, max = 150) => [...document.querySelectorAll(selector)].slice(0, max).map(map);
    return {
      title: text(document.title), readyState: document.readyState, lang: document.documentElement.lang,
      headings: list("h1,h2,h3", item => item.localName + ": " + text(item.textContent), 60),
      forms: list("form", form => ({ id: text(form.id), action: utils.maskUrl(form.getAttribute("action")), method: form.method, fields: form.elements.length }), 40),
      fields: list("input,select,textarea", describe),
      buttons: list("button,[role=button],input[type=submit]", describe),
      frames: list("iframe", frame => ({ id: text(frame.id), name: text(frame.name), title: text(frame.title), src: utils.maskUrl(frame.src), visible: visible(frame) }), 60),
      scripts: list("script[src]", script => utils.maskUrl(script.src), 150)
    };
  }
  function snapshot(reason) {
    // The shop's home page is the monitoring page; there only events are recorded, so the cart add is never slowed down.
    if (!active || location.pathname === "/" || !document.body || snapshots >= MAX_SNAPSHOTS) return;
    try {
      for (const value of utils.fieldValues(document)) known.add(value);
      const html = utils.sanitizedHtml(document, { known: [...known], pathname: location.pathname });
      if (html === lastHtml) return;
      lastHtml = html; lastSnapshotAt = Date.now(); snapshots += 1;
      send({ kind: "snapshot", reason, number: snapshots, structure: structure(), html });
    } catch (error) {
      send({ kind: "recorder-error", message: text(error?.message || error) });
    }
  }
  function schedule(reason) {
    if (!active || timer !== null) return;
    const gap = snapshots < FAST_SNAPSHOTS ? FAST_GAP_MS : SLOW_GAP_MS;
    timer = setTimeout(() => { timer = null; snapshot(reason); }, Math.max(1200, lastSnapshotAt + gap - Date.now()));
  }
  function flushNetwork() {
    if (!network.length) return;
    send({ kind: "network", requests: network });
    network = [];
  }
  const requestObserver = new PerformanceObserver(list => {
    for (const item of list.getEntries()) {
      if (!["fetch", "xmlhttprequest", "iframe", "beacon", "script"].includes(item.initiatorType) || networkCount >= MAX_NETWORK) continue;
      networkCount += 1;
      network.push({ url: utils.maskUrl(item.name), via: item.initiatorType, startMs: Math.round(item.startTime),
        durationMs: Math.round(item.duration), status: item.responseStatus || null, bytes: item.transferSize || null });
    }
  });
  const pageObserver = new MutationObserver(() => {
    if (location.pathname !== lastPath) {
      lastPath = location.pathname;
      send({ kind: "route-change" });
    }
    schedule("page-changed");
  });
  function pageStart() {
    const entry = performance.getEntriesByType("navigation")[0];
    send({ kind: "page-start", referrer: utils.maskUrl(document.referrer), navigation: entry ? {
      type: entry.type, status: entry.responseStatus || null, redirects: entry.redirectCount,
      responseStartMs: Math.round(entry.responseStart), domReadyMs: Math.round(entry.domContentLoadedEventEnd), loadMs: Math.round(entry.loadEventEnd)
    } : null });
  }
  let flushTimer = null;
  function start() {
    if (active) return;
    active = true;
    lastPath = location.pathname;
    pageStart();
    for (const entry of early.splice(0)) send(entry);
    try { requestObserver.observe({ type: "resource", buffered: true }); } catch {}
    pageObserver.observe(document, { childList: true, subtree: true, characterData: true, attributes: true,
      attributeFilter: ["hidden", "disabled", "aria-hidden", "aria-expanded", "aria-invalid", "open"] });
    flushTimer = setInterval(flushNetwork, 3000);
    if (document.readyState !== "loading") schedule("recording-started");
  }
  function stop() {
    active = false;
    clearInterval(flushTimer); clearTimeout(timer); timer = null;
    requestObserver.disconnect(); pageObserver.disconnect();
  }
  document.addEventListener("DOMContentLoaded", () => snapshot("dom-ready"), { once: true });
  window.addEventListener("load", () => { if (active) { pageStart(); schedule("loaded"); } }, { once: true });
  window.addEventListener("pagehide", () => { if (active) { flushNetwork(); snapshot("page-left"); send({ kind: "page-left" }); } });
  document.addEventListener("visibilitychange", () => send({ kind: "visibility", state: document.visibilityState }));
  const interactive = "a,button,input,select,textarea,label,summary,[role=button],[role=radio],[role=option]";
  document.addEventListener("click", event => {
    if (!active) return;
    const path = event.composedPath?.() || [];
    const target = path.find(item => item instanceof Element && item.matches(interactive));
    if (target) { send({ kind: "click", trusted: event.isTrusted, element: describe(target) }); schedule("after-click"); }
  }, true);
  document.addEventListener("change", event => {
    if (!active) return;
    const target = event.composedPath?.()[0];
    for (const value of utils.fieldValues(document)) known.add(value);
    send({ kind: "field-changed", element: describe(target) });
    schedule("after-input");
  }, true);
  document.addEventListener("submit", event => {
    if (active) send({ kind: "submit", action: utils.maskUrl(event.target?.getAttribute?.("action")), method: event.target?.method || "" });
  }, true);
  chrome.runtime.onMessage.addListener(message => {
    if (message?.type === "CHECKOUT_RECORDER_START") start();
    if (message?.type === "CHECKOUT_RECORDER_STOP") stop();
  });
  // For content.js: what the shop answered to the cart add (field names and product data only).
  globalThis.MellojoyCheckoutRecorder = Object.freeze({
    cartResponse(status, body) {
      try {
        send({ kind: "cart-response", status, shape: utils.jsonShape(body),
          items: (Array.isArray(body?.items) ? body.items : []).slice(0, 10).map(item => ({
            variantId: item.variant_id, sku: item.sku, quantity: item.quantity, price: item.price, title: text(item.title)
          })) });
      } catch {}
    }
  });
  chrome.runtime.sendMessage({ type: "CHECKOUT_RECORDER_HELLO" }).then(result => { if (result?.active) start(); }).catch(() => {});
})();
