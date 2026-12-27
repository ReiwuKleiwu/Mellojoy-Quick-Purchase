// The daily monitoring window, in Japan time (JST, UTC+9, no daylight saving time).
// start:   monitoring of the shop begins.
// release: the shop's restock time; nothing is added to the cart before it.
// end:     monitoring and purchase starts stop (exclusive).
// The user can change all three in the Control room. Pure logic, shared by the background
// worker, the content scripts and the extension pages, so it can be tested in Node.
(() => {
  "use strict";
  const STORAGE_KEYS = Object.freeze({ start: "monitorStart", release: "replenishTime", end: "monitorEnd" });
  const DEFAULT_WINDOW = Object.freeze({ start: "11:55", release: "12:00", end: "12:10" });
  // The shop is polled about once per second during the window; keep the window short.
  const MAX_DURATION_MINUTES = 60;
  const MIN_PURCHASE_MINUTES = 1;
  const JST_OFFSET_HOURS = 9;
  const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

  function minutesOf(time) {
    const match = TIME_PATTERN.exec(String(time || ""));
    return match ? Number(match[1]) * 60 + Number(match[2]) : NaN;
  }

  // Checks a window the user entered. Times are "HH:MM" in JST within one JST day.
  function validateWindow(input = {}) {
    const start = String(input.start || "").trim();
    const release = String(input.release || "").trim();
    const end = String(input.end || "").trim();
    for (const [label, value] of [["Start", start], ["Restock", release], ["End", end]]) {
      if (!TIME_PATTERN.test(value)) return { ok: false, reason: label + " time must be HH:MM (00:00–23:59)." };
    }
    const s = minutesOf(start), r = minutesOf(release), e = minutesOf(end);
    if (r < s) return { ok: false, reason: "The restock time cannot be before the start time." };
    if (e - r < MIN_PURCHASE_MINUTES) {
      return { ok: false, reason: "The end time must be at least " + MIN_PURCHASE_MINUTES + " minute after the restock time (the window cannot cross midnight JST)." };
    }
    if (e - s > MAX_DURATION_MINUTES) {
      return { ok: false, reason: "The window may last at most " + MAX_DURATION_MINUTES + " minutes, because the shop is checked about once per second." };
    }
    return { ok: true, window: { start, release, end } };
  }

  // Reads the window from storage-shaped state; anything invalid falls back to the default.
  function normalizeWindow(state = {}) {
    const candidate = {
      start: state?.[STORAGE_KEYS.start] ?? DEFAULT_WINDOW.start,
      release: state?.[STORAGE_KEYS.release] ?? DEFAULT_WINDOW.release,
      end: state?.[STORAGE_KEYS.end] ?? DEFAULT_WINDOW.end
    };
    const checked = validateWindow(candidate);
    const win = checked.ok ? checked.window : { ...DEFAULT_WINDOW };
    return Object.freeze({
      ...win,
      startClock: win.start + ":00", releaseClock: win.release + ":00", endClock: win.end + ":00",
      isDefault: win.start === DEFAULT_WINDOW.start && win.release === DEFAULT_WINDOW.release && win.end === DEFAULT_WINDOW.end
    });
  }

  function toStorage(win) {
    return { [STORAGE_KEYS.start]: win.start, [STORAGE_KEYS.release]: win.release, [STORAGE_KEYS.end]: win.end };
  }

  // clock is "HH:MM:SS" in JST.
  function isInWindow(win, clock) {
    const c = String(clock || "");
    return c >= win.startClock && c < win.endClock;
  }
  function isBeforeWindow(win, clock) { return String(clock || "") < win.startClock; }
  function isAfterWindow(win, clock) { return String(clock || "") >= win.endClock; }
  function isInPurchaseWindow(win, clock) {
    const c = String(clock || "");
    return c >= win.releaseClock && c < win.endClock;
  }

  // Epoch milliseconds of "HH:MM" JST on the given JST date ("YYYY-MM-DD").
  function jstEpoch(jstDate, time) {
    const [year, month, day] = String(jstDate).split("-").map(Number);
    const minutes = minutesOf(time);
    return Date.UTC(year, month - 1, day, Math.floor(minutes / 60) - JST_OFFSET_HOURS, minutes % 60);
  }
  function jstDateOf(at) {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" })
      .format(new Date(at));
  }
  // The next moment "HH:MM" JST is reached, today or tomorrow.
  function nextJstEpoch(time, now = Date.now()) {
    const today = jstEpoch(jstDateOf(now), time);
    return today > now ? today : today + 24 * 60 * 60 * 1000;
  }
  // "HH:MM" JST on the JST day of `at`, shown in the given (or the browser's) time zone.
  function localTimeOf(time, at = Date.now(), timeZone) {
    return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone })
      .format(new Date(jstEpoch(jstDateOf(at), time)));
  }
  function describeWindow(win) {
    return win.start + "–" + win.end + " JST (restock " + win.release + ")";
  }

  globalThis.MellojoyMonitorWindowUtils = Object.freeze({
    STORAGE_KEYS, DEFAULT_WINDOW, MAX_DURATION_MINUTES, MIN_PURCHASE_MINUTES,
    validateWindow, normalizeWindow, toStorage, isInWindow, isBeforeWindow, isAfterWindow, isInPurchaseWindow,
    jstEpoch, jstDateOf, nextJstEpoch, localTimeOf, describeWindow, minutesOf
  });
})();
