// Departure-board header for the popup: decides the state word, the "next departure" time and
// the one primary action from storage state. Pure, so it can be tested without Chrome.
(() => {
  "use strict";
  const RELEASE = "12:00:00";
  const WINDOW_START = "11:55";
  const WINDOW_END = "12:10:00";
  const PURCHASE_ACTIVE = new Set(["opening-product", "adding-to-cart", "checking-cart", "checkout-opening"]);

  function japanParts(at) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit", weekday: "short",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
    }).formatToParts(new Date(at)).map(part => [part.type, part.value]));
    return {
      date: parts.year + "-" + parts.month + "-" + parts.day,
      clock: parts.hour + ":" + parts.minute + ":" + parts.second,
      weekday: parts.weekday, day: parts.day, month: parts.month
    };
  }
  function secondsOf(clock) {
    const [h, m, s] = String(clock).split(":").map(Number);
    return (h || 0) * 3600 + (m || 0) * 60 + (s || 0);
  }
  function formatCountdown(seconds) {
    const total = Math.max(0, Math.round(seconds));
    const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
    return h ? h + " h " + String(m).padStart(2, "0") + " min" : m + " min " + String(s).padStart(2, "0") + " s";
  }
  function localTimeOfRelease(at, timeZone) {
    // 12:00 JST is 03:00 UTC.
    const today = japanParts(at).date;
    const release = new Date(today + "T03:00:00Z");
    return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone })
      .format(release);
  }

  /**
   * input: { now, enabled, dailyConfirmedDate, lastAutoStartDate, detectionOnlyMode,
   *          purchaseStatus, watchdog: { heartbeatAt, alerted, gaveUp }, runSummaryText, timeZone }
   */
  function describeBoard(input = {}) {
    const now = Number(input.now) || Date.now();
    const jst = japanParts(now);
    const armed = input.enabled === true && input.dailyConfirmedDate === jst.date;
    const inWindow = jst.clock >= WINDOW_START && jst.clock < WINDOW_END;
    const started = input.lastAutoStartDate === jst.date;
    const purchaseStatus = String(input.purchaseStatus || "idle");
    const watchdog = input.watchdog || {};
    const lastCheckAgo = watchdog.heartbeatAt ? Math.max(0, Math.round((now - watchdog.heartbeatAt) / 1000)) : null;
    const localRelease = localTimeOfRelease(now, input.timeZone);
    const board = {
      dateLabel: (jst.weekday + " " + jst.day + "." + jst.month + ".").toUpperCase(),
      word: "NOT ARMED", tone: "idle", time: "12:00", timeLabel: "JST · " + localRelease + " your time",
      detail: "Arm today's run to watch the shop from 11:55 to 12:10 JST.",
      action: "arm", actionLabel: "Arm today", alert: null, testMode: input.detectionOnlyMode === true
    };

    if (purchaseStatus === "checkout-ready") {
      return { ...board, word: "CHECKOUT OPEN", tone: "warn", time: jst.clock.slice(0, 5), timeLabel: "JST",
        detail: "Review the order in the shop tab and complete it there.", action: "open-checkout", actionLabel: "Open checkout" };
    }
    // An unconfirmed cart add locks all new cart adds (also on later days) until the user unlocks.
    if (input.cartAddLock === true) {
      return { ...board, word: "NEEDS YOU", tone: "stop", time: jst.clock.slice(0, 5), timeLabel: "JST",
        detail: "The last cart add is unconfirmed. Check the shop's cart, then unlock below. No new cart adds until then.",
        action: "none", actionLabel: "" };
    }
    // A stop before any cart add lets the bot re-evaluate the other priority products by itself.
    if (purchaseStatus === "stopped" && input.retryableStop === true) {
      return { ...board, word: "WATCHING", tone: "warn", time: jst.clock, timeLabel: "JST · live",
        detail: "Nothing was added to the cart. Still watching for your other priority products.",
        action: armed && inWindow ? "disarm" : "none", actionLabel: armed && inWindow ? "Disarm" : "" };
    }
    if (purchaseStatus === "stopped" || purchaseStatus === "error") {
      return { ...board, word: "NEEDS YOU", tone: "stop", time: jst.clock.slice(0, 5), timeLabel: "JST",
        detail: "A purchase stopped. Check the shop's cart, then unlock below.", action: "none", actionLabel: "" };
    }
    if (PURCHASE_ACTIVE.has(purchaseStatus)) {
      return { ...board, word: "BUYING", tone: "warn", time: jst.clock, timeLabel: "JST · live",
        detail: "Adding verified products to the cart. Keep the shop tab open.", action: "none", actionLabel: "" };
    }
    if (armed && inWindow) {
      const stalled = watchdog.alerted === true || (lastCheckAgo !== null && lastCheckAgo > 10);
      return { ...board, word: "LIVE", tone: stalled ? "stop" : "ok", time: jst.clock, timeLabel: "JST · live",
        detail: lastCheckAgo === null ? "Waiting for the first check of the shop tab…"
          : "Last check " + lastCheckAgo + " s ago" + (started ? "" : " · starting…"),
        alert: stalled ? (watchdog.gaveUp ? "Monitoring stalled and could not restart. Check the shop tab."
          : "Monitoring stalled – restarting the shop tab automatically.") : null,
        action: "disarm", actionLabel: "Disarm" };
    }
    if (armed && jst.clock < WINDOW_START) {
      const wait = secondsOf(RELEASE) - secondsOf(jst.clock);
      const h = Math.floor(wait / 3600), m = Math.floor((wait % 3600) / 60), s = wait % 60;
      return { ...board, word: "ARMED", tone: "ok",
        time: (h ? h + ":" + String(m).padStart(2, "0") : String(m)) + ":" + String(s).padStart(2, "0"),
        timeLabel: "until 12:00 JST · " + localRelease + " your time",
        detail: "Monitoring starts 11:55 JST. Keep a shop tab open.",
        action: "disarm", actionLabel: "Disarm" };
    }
    if (started && jst.clock >= WINDOW_END) {
      return { ...board, word: "DEPARTED", tone: "idle", time: "12:00", timeLabel: "JST · today's run ended",
        detail: (input.runSummaryText || "Run finished") + ". Arming for tomorrow opens at 00:00 JST.", action: "none", actionLabel: "" };
    }
    if (jst.clock >= WINDOW_END) {
      // A run can only be armed for the current JST day, so arming reopens at 00:00 JST (15:00 UTC).
      const reopen = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: input.timeZone })
        .format(new Date(japanParts(now).date + "T15:00:00Z"));
      return { ...board, word: "CLOSED", detail: "Today's window has ended. Arming for tomorrow opens at 00:00 JST (" + reopen + " your time).",
        action: "none", actionLabel: "" };
    }
    if (inWindow) {
      return { ...board, word: "NOT ARMED", tone: "warn", time: jst.clock, timeLabel: "JST · window open now",
        detail: "The release window is open. Arm now to start monitoring immediately." };
    }
    return board;
  }

  globalThis.MellojoyBoardStateUtils = Object.freeze({ describeBoard, japanParts, formatCountdown });
})();
