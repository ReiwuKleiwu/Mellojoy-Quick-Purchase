(() => {
  // Keep this gate limited to detection and pre-Checkout actions. Checkout queue/readiness
  // continues through checkout-progress.js and Background navigation listeners independently;
  // adding post-arrival states here would keep DOM scans active beyond the 12:10 monitoring cutoff.
  const PURCHASE_IN_PROGRESS = new Set([
    "opening-product", "adding-to-cart", "checking-cart", "checkout-opening"
  ]);

  function isWithinMonitoringWindow(state, clock) {
    return Boolean(state?.enabled &&
      clock >= (state.monitorStart || "11:55") &&
      clock < "12:10:00");
  }

  function isPurchaseInProgress(session) {
    return PURCHASE_IN_PROGRESS.has(session?.status || "idle");
  }

  function isMonitoringActive(state, clock) {
    return isWithinMonitoringWindow(state, clock) ||
      isPurchaseInProgress(state?.purchaseSession);
  }

  function isMonitorablePage(pathname, sessionStatus) {
    return pathname === "/" ||
      (/^\/products\//.test(pathname) && sessionStatus === "opening-product");
  }

  function createMonitorControl(options = {}) {
    let state = { ...(options.initialState || {}) };
    const setIntervalFn = options.setIntervalFn || setInterval;
    const clearIntervalFn = options.clearIntervalFn || clearInterval;
    const intervalMs = Number(options.intervalMs) > 0 ? Number(options.intervalMs) : 1000;
    let owner = false;
    let timerId = null;
    let tick = typeof options.onTick === "function" ? options.onTick : () => {};

    return Object.freeze({
      getState() { return state; },
      replaceState(patch) {
        if (patch && typeof patch === "object") state = { ...state, ...patch };
        return state;
      },
      updateState(patch) {
        if (patch && typeof patch === "object") Object.assign(state, patch);
        return state;
      },
      setOwner(value) { owner = value === true; return owner; },
      isOwner() { return owner; },
      setTick(callback) { tick = typeof callback === "function" ? callback : () => {}; },
      startPolling(callback) {
        if (timerId !== null) return false;
        if (typeof callback === "function") tick = callback;
        timerId = setIntervalFn(() => {
          if (owner) tick();
        }, intervalMs);
        return true;
      },
      stopPolling() {
        if (timerId === null) return false;
        clearIntervalFn(timerId);
        timerId = null;
        return true;
      },
      isPolling() { return timerId !== null; }
    });
  }

  globalThis.MellojoyMonitorControlUtils = Object.freeze({
    createMonitorControl,
    isWithinMonitoringWindow,
    isPurchaseInProgress,
    isMonitoringActive,
    isMonitorablePage
  });
})();
