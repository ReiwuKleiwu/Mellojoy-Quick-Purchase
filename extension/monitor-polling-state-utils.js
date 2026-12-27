(() => {
  function createPollingState(options = {}) {
    const baseIntervalMs = Number(options.intervalMs) > 0 ? Number(options.intervalMs) : 1000;
    // getIntervalMs may shorten the interval for a while (restock burst).
    const interval = () => {
      const current = typeof options.getIntervalMs === "function" ? Number(options.getIntervalMs()) : 0;
      return current > 0 ? current : baseIntervalMs;
    };
    // The 1 s timer sometimes fires a few ms early. Refusing that beat would leave a 2 s gap, so a
    // poll may start slightly early. The next slot still counts from the planned time, so the average
    // never exceeds one request per interval. Waiting times after a failure are never shortened.
    // In a burst the next poll follows the previous answer, so it may start up to 30 % early.
    const tolerance = () => interval() < 1000 ? interval() * 0.3 : interval() / 10;
    let inFlight = false, nextAt = 0, failureCount = 0, pausedUntil = 0;
    return Object.freeze({
      tryStart(now = Date.now()) {
        if (inFlight || Number(now) < pausedUntil || Number(now) < nextAt - (failureCount ? 0 : tolerance())) return false;
        inFlight = true;
        return true;
      },
      onSuccess(startedAt = Date.now()) {
        failureCount = 0;
        const earlyMs = nextAt - Number(startedAt);
        nextAt = (earlyMs > 0 && earlyMs <= tolerance() ? nextAt : Number(startedAt)) + interval();
        return nextAt;
      },
      onFailure(error, now = Date.now(), decideFailure) {
        failureCount += 1;
        const decision = typeof decideFailure === "function" ? decideFailure(error, failureCount) :
          { stop: true, delayMs: null, reason: "polling failure policy is unavailable" };
        nextAt = decision?.stop ? Number.MAX_SAFE_INTEGER : Number(now) + (Number(decision?.delayMs) || 0);
        return decision;
      },
      // The shop asked for a pause: also applies when a request that is still running succeeds later.
      pauseUntil(at) { pausedUntil = Math.max(pausedUntil, Number(at) || 0); return pausedUntil; },
      isPaused(now = Date.now()) { return Number(now) < pausedUntil; },
      stop() { nextAt = Number.MAX_SAFE_INTEGER; return nextAt; },
      finish() { const wasInFlight = inFlight; inFlight = false; return wasInFlight; },
      isInFlight() { return inFlight; },
      getNextAt() { return nextAt; },
      getFailureCount() { return failureCount; }
    });
  }
  // For the first minute after the restock time, when the lists are likely to change, the shop is asked more often:
  // the product data list every 0.5 s, the product list page every 1.5 s and the home page every 5 s, about 2.9 requests
  // per second together. If the data list cannot be used, the page takes over its 0.5 s. Once the shop answered HTTP 429,
  // the normal pace stays for as long as the page is open.
  const RESTOCK_BURST_MS = 60 * 1000, BURST_INTERVAL_MS = 500, BURST_PAGE_INTERVAL_MS = 1500, BURST_HOME_INTERVAL_MS = 5000, NORMAL_INTERVAL_MS = 1000;
  function isRestockBurst({ clock = "", restockTime = "12:00", rateLimited = false } = {}) {
    const seconds = value => {
      const match = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(String(value));
      return match ? Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3] || 0) : NaN;
    };
    const sinceRestockMs = (seconds(clock) - seconds(restockTime)) * 1000;
    return !rateLimited && sinceRestockMs >= 0 && sinceRestockMs < RESTOCK_BURST_MS;
  }
  const collectionPollIntervalMs = input => !isRestockBurst(input) ? NORMAL_INTERVAL_MS :
    input.dataListWorks === true ? BURST_PAGE_INTERVAL_MS : BURST_INTERVAL_MS;
  const homePollIntervalMs = input => isRestockBurst(input) ? BURST_HOME_INTERVAL_MS : NORMAL_INTERVAL_MS;
  function createRecoveryTracker(options = {}) {
    const sendMetric = typeof options.sendMetric === "function" ? options.sendMetric : () => {};
    const now = typeof options.now === "function" ? options.now : () => Date.now();
    const outages = new Map();
    function onFailure(pageType, error, observedAt = now()) {
      if (error?.retryableServerError !== true) return false;
      const key = String(pageType || "unknown");
      const current = outages.get(key) || { startedAt: Number(observedAt), failedAttempts: 0 };
      current.failedAttempts += 1;
      outages.set(key, current);
      return true;
    }
    function onSuccess(pageType, status, recoveredAt = now()) {
      const key = String(pageType || "unknown");
      const outage = outages.get(key);
      if (!outage) return false;
      outages.delete(key);
      const completedAt = Number(recoveredAt);
      sendMetric({
        source: "poll-recovery", pageType: key,
        outageStartedAt: outage.startedAt, recoveredAt: completedAt,
        recoveryDurationMs: Math.max(0, completedAt - outage.startedAt),
        failedAttempts: outage.failedAttempts,
        recoveredStatus: Number(status) || null
      });
      return true;
    }
    function clear(pageType) { return outages.delete(String(pageType || "unknown")); }
    return Object.freeze({ onFailure, onSuccess, clear, getPendingCount: () => outages.size });
  }
  globalThis.MellojoyPollingStateUtils = Object.freeze({ createPollingState, createRecoveryTracker, isRestockBurst, collectionPollIntervalMs, homePollIntervalMs });
})();
