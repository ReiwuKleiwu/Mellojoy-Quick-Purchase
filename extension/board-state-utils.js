// State field of the popup and the Control room: decides the state word, its colour and mascot mood, the time and
// the one primary action from storage state. Pure, so it can be tested without Chrome.
(() => {
  "use strict";
  // Default window; the user's window arrives as input.window ({ start, release, end }, "HH:MM" JST).
  const DEFAULT_WINDOW = { start: "11:55", release: "12:00", end: "12:10" };
  const JST_OFFSET_HOURS = 9;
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
  // "HH:MM" JST on the JST day of `at`, in the given (or the browser's) time zone. JST has no DST.
  function localTimeOf(time, at, timeZone) {
    const [year, month, day] = japanParts(at).date.split("-").map(Number);
    const [hour, minute] = String(time).split(":").map(Number);
    return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone })
      .format(new Date(Date.UTC(year, month - 1, day, hour - JST_OFFSET_HOURS, minute)));
  }

  /**
   * input: { now, enabled, dailyConfirmedDate, lastAutoStartDate, detectionOnlyMode,
   *          purchaseStatus, watchdog: { heartbeatAt, alerted, gaveUp }, runSummaryText, timeZone,
   *          window: { start, release, end } }
   */
  function decideBoard(input = {}) {
    const now = Number(input.now) || Date.now();
    const jst = japanParts(now);
    const armed = input.enabled === true && input.dailyConfirmedDate === jst.date;
    const win = { ...DEFAULT_WINDOW, ...(input.window || {}) };
    const inWindow = jst.clock >= win.start && jst.clock < win.end;
    const started = input.lastAutoStartDate === jst.date;
    const purchaseStatus = String(input.purchaseStatus || "idle");
    const watchdog = input.watchdog || {};
    const lastCheckAgo = watchdog.heartbeatAt ? Math.max(0, Math.round((now - watchdog.heartbeatAt) / 1000)) : null;
    const localRelease = localTimeOf(win.release, now, input.timeZone);
    const board = {
      dateLabel: (jst.weekday + " " + jst.day + "." + jst.month + ".").toUpperCase(),
      word: "NOT ARMED", tone: "idle", time: win.release, timeLabel: "JST · " + localRelease + " your time",
      detail: "Arm today's run to watch the shop from " + win.start + " to " + win.end + " JST.",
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
    if (input.sessionAbandoned === true) {
      return { ...board, word: "NEEDS YOU", tone: "stop", time: jst.clock.slice(0, 5), timeLabel: "JST",
        detail: "A purchase was interrupted. Check the shop's cart and your orders, then unlock below. No new purchase until then.",
        action: "none", actionLabel: "" };
    }
    if (armed && jst.clock < win.end && (purchaseStatus === "completed" || purchaseStatus === "failed")) {
      return { ...board, word: "NEEDS YOU", tone: "warn", time: jst.clock.slice(0, 5), timeLabel: "JST",
        detail: "Today's purchase already has a result, so nothing more is bought. Unlock below to buy again today.",
        action: "disarm", actionLabel: "Disarm" };
    }
    // A stop before any cart add lets the bot re-evaluate the other priority products by itself.
    if (purchaseStatus === "stopped" && input.retryableStop === true) {
      return { ...board, word: "WATCHING", tone: "warn", time: jst.clock, timeLabel: "JST · live",
        detail: input.soldOutRecheck === true
          ? "Your selected variant is still sold out. Nothing was added to the cart; re-checking every few seconds."
          : "Nothing was added to the cart. Still watching your priority products.",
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
    if (armed && jst.clock < win.start) {
      const wait = Math.max(0, secondsOf(win.release) - secondsOf(jst.clock));
      const h = Math.floor(wait / 3600), m = Math.floor((wait % 3600) / 60), s = wait % 60;
      return { ...board, word: "ARMED", tone: "ok",
        time: (h ? h + ":" + String(m).padStart(2, "0") : String(m)) + ":" + String(s).padStart(2, "0"),
        timeLabel: "until " + win.release + " JST · " + localRelease + " your time",
        detail: "Monitoring starts " + win.start + " JST (" + localTimeOf(win.start, now, input.timeZone) + " your time). Keep a shop tab open.",
        action: "disarm", actionLabel: "Disarm" };
    }
    if (started && jst.clock >= win.end) {
      return { ...board, word: "DEPARTED", tone: "idle", time: win.release, timeLabel: "JST · today's run ended",
        detail: (input.runSummaryText || "Run finished") + ". Arming for tomorrow opens at 00:00 JST.", action: "none", actionLabel: "" };
    }
    if (jst.clock >= win.end) {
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

  // word is the stable key; title is what the user reads, look the colour field, mood the mascot's face.
  const LOOKS = {
    "NOT ARMED": ["Not armed", "idle", "sleepy"], ARMED: ["Armed", "armed", "calm"], LIVE: ["Watching", "live", "awake"],
    WATCHING: ["Still watching", "live", "awake"], BUYING: ["Buying…", "buy", "happy"], "CHECKOUT OPEN": ["Checkout is open", "buy", "happy"],
    "NEEDS YOU": ["Needs you", "stop", "worried"], DEPARTED: ["Run finished", "idle", "sleepy"], CLOSED: ["Closed for today", "idle", "sleepy"]
  };
  function describeBoard(input = {}) {
    const board = decideBoard(input);
    const [title, look, mood] = LOOKS[board.word];
    if (board.word === "LIVE" && board.tone === "stop") return { ...board, title: "Watching stalled", look: "stop", mood: "worried" };
    // The window is open and nothing is armed: the one moment where waiting costs the run.
    if (board.word === "NOT ARMED" && board.tone === "warn") return { ...board, title, look: "buy", mood: "awake" };
    return { ...board, title, look, mood };
  }

  globalThis.MellojoyBoardStateUtils = Object.freeze({ describeBoard, japanParts, formatCountdown, localTimeOf });
})();
