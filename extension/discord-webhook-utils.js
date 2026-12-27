(() => {
  "use strict";
  function normalizeWebhookUrl(value) {
    const raw = String(value || "").trim();
    if (!raw) return "";
    let url;
    try { url = new URL(raw); } catch { throw new Error("Check the format of the Discord webhook URL."); }
    if (url.protocol !== "https:" || url.hostname !== "discord.com" || url.port || url.username || url.password ||
        url.search || url.hash || !/^\/api\/webhooks\/\d{17,20}\/[A-Za-z0-9._-]{20,}$/.test(url.pathname)) {
      throw new Error("Only discord.com webhook URLs are allowed.");
    }
    return url.href;
  }
  const asWritten = text => text;
  // `translate` turns the English texts into the language the user chose (i18n.js).
  function createTestPayload(translate = asWritten) {
    return {
      content: translate("Mellojoy Quick Purchase: Discord connection test succeeded."),
      allowed_mentions: { parse: [] }
    };
  }
  const DEFAULT_NOTIFICATION_PREFERENCES = Object.freeze({
    productDetection: true, inventoryConfirmed: true, cartAdded: true,
    cartVerified: true, checkout: true, queue: true, errors: true,
    purchaseCompleted: true, purchaseFailed: true, stockAvailable: true
  });
  const NOTIFICATION_EVENT_CATEGORY = Object.freeze({
    "product-detected": "productDetection", "variant-in-stock": "inventoryConfirmed",
    "cart-added": "cartAdded", "cart-verified": "cartVerified",
    "checkout-reached": "checkout", "queue-started": "queue",
    "queue-passed": "queue", "queue-sold-out": "queue", "queue-available": "queue", "safety-stop": "errors",
    "order-completed": "purchaseCompleted", "purchase-failed": "purchaseFailed",
    "stock-available": "stockAvailable",
    "monitor-alert": "errors", "monitor-recovered": "errors"
  });
  const STOCK_STATE_MAX_ENTRIES = 1000;
  const STOCK_RECHECK_MS = 30000;
  function stockItemKey(item, normalizeUrl) {
    const rawUrl = String(item?.url || item?.productUrl || "").trim();
    let url = "";
    try { url = typeof normalizeUrl === "function" ? String(normalizeUrl(rawUrl) || "") : rawUrl; } catch { url = ""; }
    const code = String(item?.code || "").trim();
    return url || (code ? "code:" + code : rawUrl);
  }
  // The shop's product cards only mark sold-out products ("売り切れ"); in-stock cards carry no
  // marker and no buy button, so the collector reports them as "unknown". For this alert a
  // product counts as in stock unless it is marked sold out. It is reported when first seen in
  // stock and again only after it was reported sold out in between.
  function isListedInStock(item) {
    return item?.state === "available" || item?.state === "unknown";
  }
  function selectNewlyInStockItems(items, previousStates, normalizeUrl, now = Date.now()) {
    const states = { ...(previousStates && typeof previousStates === "object" && !Array.isArray(previousStates) ? previousStates : {}) };
    const newlyInStock = [];
    const seenKeys = new Set();
    for (const item of Array.isArray(items) ? items : []) {
      const key = stockItemKey(item, normalizeUrl);
      if (!key || seenKeys.has(key)) continue;
      seenKeys.add(key);
      if (isListedInStock(item)) {
        const previous = states[key];
        // "recheck": the listing looked in stock but the Product JSON said unavailable.
        // Check such a product again at most every STOCK_RECHECK_MS instead of on every poll.
        if (previous?.state === "in-stock" ||
            (previous?.state === "recheck" && now - Number(previous.at || 0) < STOCK_RECHECK_MS)) continue;
        newlyInStock.push(item);
        states[key] = { state: "in-stock", at: now };
      } else if (item?.state === "sold-out") {
        states[key] = { state: "sold-out", at: now };
      }
    }
    const bounded = Object.entries(states)
      .sort((a, b) => Number(a[1]?.at || 0) - Number(b[1]?.at || 0))
      .slice(-STOCK_STATE_MAX_ENTRIES);
    return { newlyInStock, states: Object.fromEntries(bounded) };
  }
  function formatStockMessages(items, maxLength = 1400) {
    const lines = (Array.isArray(items) ? items : []).map(item => {
      const code = String(item?.code || "").replace(/[\r\n]+/g, " ").trim();
      const name = String(item?.name || item?.productTitle || item?.title || "").replace(/[\r\n]+/g, " ").trim().slice(0, 120);
      const url = String(item?.url || item?.productUrl || "").replace(/[\r\n]+/g, "").trim().slice(0, 300);
      const head = [code || "(no code)", name || "(no name)"].join(" ");
      const note = String(item?.stockNote || "").replace(/[\r\n]+/g, " ").trim().slice(0, 200);
      return "- " + head + (note ? "\n  " + note : "") + (url ? "\n  " + url : "");
    });
    const messages = [];
    let current = "";
    for (const line of lines) {
      if (current && current.length + 1 + line.length > maxLength) {
        messages.push(current);
        current = "";
      }
      current = current ? current + "\n" + line : line.slice(0, maxLength);
    }
    if (current) messages.push(current);
    return messages;
  }
  function normalizeNotificationPreferences(value) {
    const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
    return Object.fromEntries(Object.entries(DEFAULT_NOTIFICATION_PREFERENCES)
      .map(([key, fallback]) => [key, typeof source[key] === "boolean" ? source[key] : fallback]));
  }
  function shouldNotifyEvent(preferences, event) {
    const category = NOTIFICATION_EVENT_CATEGORY[String(event || "")];
    if (!category) return true;
    return normalizeNotificationPreferences(preferences)[category];
  }
  function claimNotificationDedupe(existing, key, now = Date.now(), ttlMs = 12 * 60 * 60 * 1000, maxEntries = 500) {
    const entries = { ...(existing && typeof existing === "object" ? existing : {}) };
    for (const [storedKey, timestamp] of Object.entries(entries)) {
      if (!Number.isFinite(Number(timestamp)) || now - Number(timestamp) > ttlMs || Number(timestamp) > now) delete entries[storedKey];
    }
    if (entries[key]) return { claimed: false, entries };
    entries[key] = now;
    const bounded = Object.entries(entries).sort((a, b) => Number(a[1]) - Number(b[1])).slice(-maxEntries);
    return { claimed: true, entries: Object.fromEntries(bounded) };
  }
  // Internal event keys stay Japanese (preferences and dedupe keys depend on them);
  // Discord shows these English labels.
  const EVENT_DISPLAY_LABELS = Object.freeze({
    "product-detected": "Product detected", "variant-in-stock": "In-stock variant confirmed",
    "cart-added": "Added to cart", "cart-verified": "Cart verified",
    "checkout-reached": "Checkout reached", "queue-started": "Queue started",
    "queue-passed": "Queue passed", "queue-sold-out": "Sold out in the queue", "queue-available": "Available again", "safety-stop": "Safety stop",
    "order-completed": "Order completed", "purchase-failed": "Purchase failed",
    "stock-available": "In stock",
    "monitor-alert": "Monitoring alert", "monitor-recovered": "Monitoring recovered"
  });
  function createEventPayload(event, translate = asWritten) {
    const rawLabel = String(event?.label || "");
    const label = translate(String(EVENT_DISPLAY_LABELS[rawLabel] || rawLabel || "Mellojoy notification")).replace(/[\r\n]+/g, " ").slice(0, 80);
    const title = translate(String(event?.title || "")).replace(/[\r\n]+/g, " ").slice(0, 120);
    const message = translate(String(event?.message || "").replace(/\r/g, "")).slice(0, 1500);
    const resultHeading = rawLabel === "order-completed" ? "# " + translate("SUCCESS") : rawLabel === "purchase-failed" ? "# " + translate("FAILED") : "";
    const content = ["**[" + label + "]**", title, message, resultHeading].filter(Boolean).join("\n").slice(0, 1900);
    return { content, allowed_mentions: { parse: [] } };
  }
  async function sendEventWebhook(value, event, fetchImpl, translate) {
    const url = normalizeWebhookUrl(value);
    if (!url) return { ok: false, reason: "No webhook URL is set." };
    if (typeof fetchImpl !== "function") return { ok: false, reason: "Network requests are unavailable." };
    try {
      const response = await fetchImpl(url, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(createEventPayload(event, translate)), credentials: "omit",
        cache: "no-store", redirect: "error", referrerPolicy: "no-referrer"
      });
      return response.ok ? { ok: true, status: response.status }
        : { ok: false, status: response.status, reason: "Discord answered HTTP " + response.status + "." };
    } catch { return { ok: false, reason: "Sending to Discord failed." }; }
  }
  async function sendTestWebhook(value, fetchImpl, translate) {
    const url = normalizeWebhookUrl(value);
    if (!url) return { ok: false, reason: "No webhook URL is set." };
    if (typeof fetchImpl !== "function") return { ok: false, reason: "Network requests are unavailable." };
    try {
      const response = await fetchImpl(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(createTestPayload(translate)),
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
        referrerPolicy: "no-referrer"
      });
      return response.ok
        ? { ok: true, status: response.status }
        : { ok: false, status: response.status, reason: "Discord answered HTTP " + response.status + "." };
    } catch {
      return { ok: false, reason: "Could not reach Discord. Check the URL, the network and the webhook." };
    }
  }
  globalThis.MellojoyDiscordWebhookUtils = Object.freeze({
    normalizeWebhookUrl, createTestPayload, sendTestWebhook,
    DEFAULT_NOTIFICATION_PREFERENCES, normalizeNotificationPreferences, shouldNotifyEvent,
    claimNotificationDedupe, createEventPayload, sendEventWebhook,
    stockItemKey, selectNewlyInStockItems, formatStockMessages, STOCK_RECHECK_MS
  });
})();