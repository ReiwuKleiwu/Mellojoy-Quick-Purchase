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
  function formatDuration(value) {
    const milliseconds = toNonNegativeOrNull(value);
    if (milliseconds === null) return "";
    return milliseconds < 1000
      ? Math.round(milliseconds) + "ms"
      : (milliseconds / 1000).toFixed(1) + "秒";
  }
  globalThis.MellojoyCheckoutTimingUtils = Object.freeze({
    toFiniteOrNull, toNonNegativeOrNull, elapsedMs, formatDuration
  });
})();
