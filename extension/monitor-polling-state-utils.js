(() => {
  function createPollingState(options = {}) {
    const intervalMs = Number(options.intervalMs) > 0 ? Number(options.intervalMs) : 1000;
    let inFlight = false, nextAt = 0, failureCount = 0;
    return Object.freeze({
      tryStart(now = Date.now()) {
        if (inFlight || Number(now) < nextAt) return false;
        inFlight = true;
        return true;
      },
      onSuccess(startedAt = Date.now()) {
        failureCount = 0;
        nextAt = Number(startedAt) + intervalMs;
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
  globalThis.MellojoyPollingStateUtils = Object.freeze({ createPollingState });
})();
