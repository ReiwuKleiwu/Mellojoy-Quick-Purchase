(() => {
  "use strict";
  function toFiniteOrNull(value) {
    if (value === null || value === undefined || value === "") return null;
    const number = typeof value === "number" ? value : Number(value);
    return Number.isFinite(number) ? number : null;
  }
  function toNonNegativeOrNull(value) {
    const number = toFiniteOrNull(value);
    return number === null || number < 0 ? null : number;
  }
  function elapsedMs(startAt, endAt) {
    const start = toFiniteOrNull(startAt);
    const end = toFiniteOrNull(endAt);
    if (start === null || end === null || end < start) return null;
    return end - start;
  }
  function deriveCheckoutIntervals(session = {}) {
    const queueEnteredAt = toFiniteOrNull(session.queueStartedAt);
    const queueReleasedAt = toFiniteOrNull(session.queuePassedAt);
    const checkoutReadyAt = toFiniteOrNull(session.checkoutReadyAt);
    const queueWaitMonotonicMs = toNonNegativeOrNull(session.queueWaitMonotonicMs);
    const checkoutReadyAfterQueueMonotonicMs = toNonNegativeOrNull(session.checkoutReadyAfterQueueMonotonicMs);
    const queueMeasurementStatus = queueEnteredAt === null ? "not-observed" :
      queueReleasedAt === null || queueWaitMonotonicMs === null ? "incomplete" :
      "complete";
    return {
      queueMeasurementStatus,
      queueTimingClock: queueMeasurementStatus === "complete" ? "performance.now" : "unavailable",
      queueWaitMs: queueMeasurementStatus === "complete" ? queueWaitMonotonicMs : null,
      checkoutReadyAfterQueueMs: queueReleasedAt !== null
        ? checkoutReadyAfterQueueMonotonicMs : null,
      checkoutRequestToReadyMs: elapsedMs(session.checkoutNavigationRequestedAt, checkoutReadyAt),
      cartVerifiedToCheckoutReadyMs: elapsedMs(session.cartVerifiedAt, checkoutReadyAt)
    };
  }
  function formatDuration(value) {
    const milliseconds = toNonNegativeOrNull(value);
    if (milliseconds === null) return "";
    return milliseconds < 1000
      ? Math.round(milliseconds) + "ms"
      : (milliseconds / 1000).toFixed(1) + " s";
  }
  // Known pages of the shop itself. Any other path the shop opens on the way to checkout may be its
  // waiting queue (Shopify does not promise a fixed address for it).
  const STORE_ROUTE = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:$|(?:products|collections|cart|pages|blogs|search|account|policies|apps|orders|checkouts?|thank[_-]?you)(?:\/|$))/i;
  function isPossibleQueueRoute(pathname) {
    const path = String(pathname || "/");
    return !STORE_ROUTE.test(path) && !/\/thank[_-]?you(?:\/|$)|\/orders\//i.test(path);
  }

  // What the shop's queue page says about the products in the cart. They are not reserved while waiting,
  // and a "sold out" page can turn back into a waiting page.
  function detectQueueStock(pageText) {
    const text = String(pageText || "").normalize("NFKC");
    if (/カートの商品は売り切れ|(?:items?|products?|everything) in your cart (?:is|are|has|have) (?:now )?sold out/i.test(text)) return "sold-out";
    const available = /販売可能/.test(text);
    if (/売り切れ/.test(text) && available) return "partly-sold-out";
    return available ? "available" : "";
  }
  // "92分" / "1時間30分" / "14 minutes" as English display text; "" when nothing readable is there.
  function formatQueueEstimate(value) {
    const text = String(value || "").normalize("NFKC").replace(/\s+/g, "").toLowerCase();
    const part = (pattern, unit) => { const match = text.match(pattern); return match ? match[1] + " " + unit : ""; };
    return [part(/(\d{1,3})(?:時間|hours?)/, "h"), part(/(\d{1,3})(?:分|minutes?|mins?)/, "min"),
      part(/(\d{1,3})(?:秒|seconds?)/, "s")].filter(Boolean).join(" ");
  }
  function describeQueue(session = {}) {
    if (session?.queueStockState === "sold-out") {
      return { soldOut: true, title: "Sold out while in queue", detail: "It may come back. Leave this tab open." };
    }
    const estimate = formatQueueEstimate(session?.queueEstimateText);
    return {
      soldOut: false, title: estimate ? "In queue, about " + estimate : "In queue",
      detail: session?.queueStockState === "partly-sold-out" ? "Part of the cart is sold out. Leave this tab open."
        : "The cart is not reserved. Leave this tab open."
    };
  }

  globalThis.MellojoyCheckoutTimingUtils = Object.freeze({
    detectQueueStock, formatQueueEstimate, describeQueue,
    isPossibleQueueRoute,
    toFiniteOrNull, toNonNegativeOrNull, elapsedMs, deriveCheckoutIntervals, formatDuration
  });
})();
