(() => {
  function createPollingState(options = {}) {
    const intervalMs = Number(options.intervalMs) > 0 ? Number(options.intervalMs) : 1000;
    // The 1 s timer sometimes fires a few ms early. Refusing that beat would leave a 2 s gap, so a
    // poll may start slightly early. The next slot still counts from the planned time, so the average
    // never exceeds one request per interval. Waiting times after a failure are never shortened.
    const toleranceMs = intervalMs / 10;
    let inFlight = false, nextAt = 0, failureCount = 0;
    return Object.freeze({
      tryStart(now = Date.now()) {
        if (inFlight || Number(now) < nextAt - (failureCount ? 0 : toleranceMs)) return false;
        inFlight = true;
        return true;
      },
      onSuccess(startedAt = Date.now()) {
        failureCount = 0;
        const earlyMs = nextAt - Number(startedAt);
        nextAt = (earlyMs > 0 && earlyMs <= toleranceMs ? nextAt : Number(startedAt)) + intervalMs;
        return nextAt;
      },
      onFailure(error, now = Date.now(), decideFailure) {
        failureCount += 1;
        const decision = typeof decideFailure === "function" ? decideFailure(error, failureCount) :
          { stop: true, delayMs: null, reason: "polling failure policy is unavailable" };
        nextAt = decision?.stop ? Number.MAX_SAFE_INTEGER : Number(now) + (Number(decision?.delayMs) || 0);
        return decision;
      },
      stop() { nextAt = Number.MAX_SAFE_INTEGER; return nextAt; },
      finish() { const wasInFlight = inFlight; inFlight = false; return wasInFlight; },
      isInFlight() { return inFlight; },
      getNextAt() { return nextAt; },
      getFailureCount() { return failureCount; }
    });
  }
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
  globalThis.MellojoyPollingStateUtils = Object.freeze({ createPollingState, createRecoveryTracker });
})();
