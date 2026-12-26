// Decisions for the sample checkout recording: one recording of the way to checkout, made with any
// available product that is not a priority product, in a private window with a cart of its own.
// Pure logic, no browser access.
(() => {
  "use strict";
  const SHOP = "https://www.mellojoyjapan.com";
  const MAX_ATTEMPTS_PER_DAY = 3, MAX_PENDING = 20;
  const STEP_TIMEOUT_MS = 3 * 60 * 1000, CHECKOUT_TIMEOUT_MS = 45 * 60 * 1000;
  // Until checkout is reached, the priority purchase has the shop to itself.
  const PURCHASE_BUSY = new Set(["opening-product", "adding-to-cart", "checking-cart", "checkout-opening", "checkout-arrived", "queue-waiting"]);

  const isPurchaseBusy = session => PURCHASE_BUSY.has(session?.status);
  function productHandle(value) {
    try {
      const url = new URL(String(value || ""), SHOP);
      const match = url.origin === SHOP && url.pathname.match(/\/products\/([^/]+)\/?$/);
      return match ? decodeURIComponent(match[1]).toLowerCase() : "";
    } catch { return ""; }
  }
  function priorityHandles(prioritySlots, candidates) {
    const codes = new Set((Array.isArray(prioritySlots) ? prioritySlots : [])
      .map(slot => typeof slot === "string" ? slot : slot?.variantCode).filter(Boolean));
    return new Set((Array.isArray(candidates) ? candidates : []).filter(item => codes.has(item?.code))
      .flatMap(item => [item.productUrl, item.url, item.registeredProductUrl]).map(productHandle).filter(Boolean));
  }
  // Keeps the products last listed as available; one that sells out is dropped again.
  function mergePending(pending, items) {
    const merged = new Map((Array.isArray(pending) ? pending : []).map(item => [item.handle, item]));
    for (const item of Array.isArray(items) ? items : []) {
      const handle = productHandle(item?.url || item?.productUrl);
      if (!handle) continue;
      if (item.state === "sold-out") merged.delete(handle);
      else if (item.state === "available" || item.state === "unknown") {
        merged.set(handle, { handle, code: String(item.code || "").slice(0, 20), name: String(item.name || "").slice(0, 120) });
      }
    }
    return [...merged.values()].slice(-MAX_PENDING);
  }
  const attemptsToday = (sample, today) => sample?.day === today ? Number(sample.attempts) || 0 : 0;
  // start / wait (try again later) / skip (nothing to do)
  function decideStart({ sample, settings = {}, incognitoAllowed, today, now, pending = [] }) {
    if (settings.checkoutSampleEnabled === false || settings.checkoutRecorderEnabled === false) return { action: "skip", reason: "switched-off" };
    if (sample?.status === "done") return { action: "skip", reason: "done" };
    // Older than any timeout: the browser was closed during the sample.
    if (sample?.status === "running" && now - Number(sample.startedAt) < CHECKOUT_TIMEOUT_MS + STEP_TIMEOUT_MS) return { action: "skip", reason: "running" };
    if (settings.detectionOnlyMode === true) return { action: "skip", reason: "detection-only" };
    if (settings.enabled !== true || settings.dailyConfirmedDate !== today || settings.inWindow !== true) return { action: "skip", reason: "not-armed" };
    if (attemptsToday(sample, today) >= MAX_ATTEMPTS_PER_DAY) return { action: "skip", reason: "attempts-used" };
    if (!incognitoAllowed) return { action: "skip", reason: "incognito-not-allowed" };
    if (isPurchaseBusy(settings.purchaseSession)) return { action: "wait", reason: "purchase-running" };
    const excluded = priorityHandles(settings.prioritySlots, settings.candidates);
    const tried = new Set(sample?.day === today ? sample.tried || [] : []);
    const products = pending.filter(item => !excluded.has(item.handle) && !tried.has(item.handle));
    return products.length ? { action: "start", products } : { action: "skip", reason: "no-product" };
  }
  // The shop's product data must be for exactly this product; the first available variant is used.
  function pickVariant(product, handle) {
    if (String(product?.handle || "").toLowerCase() !== handle || !Array.isArray(product.variants)) return null;
    const variant = product.variants.find(item => item?.available === true && Number(item.id) > 0);
    return variant ? Number(variant.id) : null;
  }
  const isEmptyCart = cart => Number(cart?.item_count) === 0 && Array.isArray(cart?.items) && cart.items.length === 0;
  const isExpectedCart = (cart, variantId) => Number(cart?.item_count) === 1 && Array.isArray(cart?.items) && cart.items.length === 1 &&
    Number(variantId) > 0 && Number(cart.items[0].variant_id) === Number(variantId) && Number(cart.items[0].quantity) === 1;
  // What the sample tab shows after checkout was requested.
  function classifyArrival(value) {
    let url;
    try { url = new URL(value); } catch { return ""; }
    if (!/^https?:$/.test(url.protocol)) return "";
    if (url.origin !== SHOP) return "sign-in or external page";
    if (/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?checkouts?(?:\/|$)/i.test(url.pathname)) return "checkout";
    if (/\/account(?:\/|$)/.test(url.pathname)) return "sign-in or external page";
    return globalThis.MellojoyCheckoutTimingUtils?.isPossibleQueueRoute?.(url.pathname) ? "queue" : "";
  }
  globalThis.MellojoyCheckoutSampleUtils = Object.freeze({ SHOP, MAX_ATTEMPTS_PER_DAY, STEP_TIMEOUT_MS, CHECKOUT_TIMEOUT_MS, isPurchaseBusy, productHandle, mergePending,
    attemptsToday, decideStart, pickVariant, isEmptyCart, isExpectedCart, classifyArrival });
})();
