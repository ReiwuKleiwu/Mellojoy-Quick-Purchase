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
  globalThis.MellojoyCheckoutTimingUtils = Object.freeze({
    toFiniteOrNull, toNonNegativeOrNull, elapsedMs, deriveCheckoutIntervals, formatDuration
  });
})();
