// Decides when a saved purchase session no longer describes a running purchase, so that it cannot
// block later runs. Pure logic, shared by the background worker and the extension pages.
// An unconfirmed cart add (cartAddAttemptLock) is never released here: only the user can do that.
(() => {
  "use strict";
  const BEFORE_CHECKOUT = new Set(["opening-product", "adding-to-cart", "checking-cart"]);
  const AT_CHECKOUT = new Set(["checkout-opening", "checkout-arrived", "queue-waiting"]);
  const RETIRE_MIN_AGE_MS = 60 * 60 * 1000;
  // Longer than the slowest product data check (retries, timeouts and the page fallback).
  const INTERRUPTED_AFTER_MS = 90 * 1000;

  function jstDateOf(at) {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" })
      .format(new Date(at));
  }
  function lastActivityAt(session) {
    return Math.max(0, ...[session?.startedAt, session?.updatedAt, session?.checkoutLastObservedAt]
      .map(Number).filter(Number.isFinite));
  }
  function isActiveStatus(status) { return BEFORE_CHECKOUT.has(status) || AT_CHECKOUT.has(status); }

  // A session from an earlier JST day is over. Arming or starting a new day's run clears it.
  function isFromEarlierRun(session, cartAddLock = null, now = Date.now()) {
    if (!session || !session.status || session.status === "idle" || cartAddLock) return false;
    const startedAt = Number(session.startedAt);
    if (!Number.isFinite(startedAt) || startedAt <= 0) return false;
    return jstDateOf(startedAt) < jstDateOf(now) && now - lastActivityAt(session) >= RETIRE_MIN_AGE_MS;
  }

  // An "in progress" session whose shop tab is gone, moved elsewhere or silent. The user may unlock it.
  // tab: the session's tab, or null when it does not exist any more.
  function isAbandoned(session, tab, now = Date.now()) {
    if (!isActiveStatus(session?.status)) return false;
    if (!tab) return true;
    const silentMs = now - lastActivityAt(session);
    if (silentMs < INTERRUPTED_AFTER_MS) return false;
    if (BEFORE_CHECKOUT.has(session.status)) return true;
    // A queue may take long: while the tab still shows a shop page other than the home page, it is alive.
    try {
      const url = new URL(tab.url || tab.pendingUrl || "");
      return url.origin !== "https://www.mellojoyjapan.com" || url.pathname === "/";
    } catch { return true; }
  }

  // The product check never reported back (e.g. the tab was reloaded) and nothing was sent to the cart.
  function isInterruptedPreflight(session, cartAddLock = null, now = Date.now()) {
    return Boolean(session?.status === "adding-to-cart" && session.mode === "batch" &&
      session.cartAddAttempted !== true && !cartAddLock && now - lastActivityAt(session) >= INTERRUPTED_AFTER_MS);
  }

  // Checkout was requested but not reached yet. A busy shop answers slowly or shows a waiting queue,
  // so the bot keeps waiting as long as something is loading or an unknown page is open.
  const MAX_CHECKOUT_LOADING_MS = 3 * 60 * 1000;
  const MAX_CHECKOUT_WAITING_PAGE_MS = 45 * 60 * 1000;
  function decideCheckoutWait(session, tab, now = Date.now()) {
    const waitedMs = Math.max(0, now - (Number(session?.checkoutNavigationRequestedAt) || now));
    if (!tab) return { action: "stop", code: "tab-gone", reason: "The shop tab is gone." };
    const error = String(session?.checkoutNavigationError || "");
    if (error && !/ERR_ABORTED/.test(error)) {
      return { action: "stop", code: "navigation-error", reason: "The checkout page could not be loaded (" + error + ")." };
    }
    let url = null;
    try { url = new URL(tab.url || ""); } catch { url = null; }
    const isCheckout = url && /^\/checkouts?(?:\/|$)/.test(url.pathname);
    const otherPage = url && (url.origin !== "https://www.mellojoyjapan.com" || isCheckout ||
      globalThis.MellojoyCheckoutTimingUtils.isPossibleQueueRoute(url.pathname));
    if (otherPage && waitedMs < MAX_CHECKOUT_WAITING_PAGE_MS) return { action: "wait", state: "waiting-page", waitedMs };
    const loading = tab.status === "loading" || Boolean(tab.pendingUrl) ||
      Boolean(session?.checkoutNavigationStartedAt && !session.checkoutNavigationCommittedAt && !error);
    if (loading && waitedMs < MAX_CHECKOUT_LOADING_MS) return { action: "wait", state: "loading", waitedMs };
    return { action: "stop", code: "arrival-timeout", reason: waitedMs < 60000
      ? "Checkout was not reached within 30 seconds of the navigation request."
      : "Checkout was not reached within " + Math.round(waitedMs / 60000) + " minutes of the navigation request." };
  }
  // The user pressed "Take over" on the shop page and the purchase has not been unlocked since.
  function isTakenOver(session) {
    return Boolean(session?.status && session.status !== "idle" && Number(session.userTookOverAt) > 0);
  }
  // A tab that was sent to checkout, or that the user took over, belongs to the user until the purchase
  // is unlocked: the queue place or a slowly loading checkout would be lost by a reload.
  function checkoutTabId(session) {
    return session?.status && session.status !== "idle" &&
      (Number(session.checkoutNavigationRequestedAt) > 0 || isTakenOver(session)) &&
      Number.isInteger(session.tabId) ? session.tabId : null;
  }
  // The session after "Take over". From the checkout request on, the bot only watches, so the status stays
  // and checkout keeps loading. Before that the purchase is stopped and never retried automatically.
  // Without a purchase, a stopped session is created so that the bot cannot buy in parallel.
  function buildTakeOver(session, { tabId, now = Date.now(), sessionId = "", cartAddSent = false } = {}) {
    if (isTakenOver(session)) return null;
    const mark = { userTookOverAt: now, updatedAt: now };
    if (!session?.status || session.status === "idle") {
      return { ...mark, sessionId, status: "stopped", mode: "take-over", tabId, startedAt: now, preflightRetryEligible: false,
        reason: "You took over. The bot buys nothing until you unlock it." };
    }
    if (AT_CHECKOUT.has(session.status) || ["checkout-ready", "completed", "failed"].includes(session.status)) return { ...session, ...mark };
    return { ...session, ...mark, status: "stopped", preflightRetryEligible: false, soldOutRecheck: false, dataRecheck: false,
      reason: "You took over. The bot buys nothing until you unlock it." +
        (cartAddSent || session.status === "checking-cart" ? " A cart add was already sent: check the shop's cart first." : "") };
  }

  // Why the data tools must wait, or "" when they may run. An export only reads, so it waits just for the
  // monitoring window and a purchase that is really running. A restore overwrites settings: it also needs a
  // disarmed run, no open checkout and no unconfirmed cart add. A finished or stopped purchase stays saved
  // until the next arming and blocks neither.
  function dataToolsBlockReason({ restoring = false, armedToday = false, inWindow = false, session = null, abandoned = false,
    cartAddLock = null, now = Date.now() } = {}) {
    const earlier = isFromEarlierRun(session, cartAddLock, now);
    if (isActiveStatus(session?.status) && !abandoned && !earlier) return "A purchase is running. Try again when it has finished.";
    if (armedToday && inWindow) return "Monitoring is running. Try again after the window ends, or disarm today's run.";
    if (!restoring) return "";
    if (armedToday) return "Today's run is armed. Disarm it before you restore a backup.";
    if (cartAddLock) return "A cart add is unconfirmed. Check the shop's cart and unlock in the popup before you restore a backup.";
    if (session?.status === "checkout-ready" && !earlier) return "Checkout is open. Record the order result in the popup before you restore a backup.";
    return "";
  }

  globalThis.MellojoyPurchaseSessionRecoveryUtils = Object.freeze({
    dataToolsBlockReason,
    decideCheckoutWait, checkoutTabId, isTakenOver, buildTakeOver,
    isActiveStatus, isFromEarlierRun, isAbandoned, isInterruptedPreflight, RETIRE_MIN_AGE_MS, INTERRUPTED_AFTER_MS
  });
})();
