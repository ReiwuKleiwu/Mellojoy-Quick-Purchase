// Abort and generation handling for monitor requests only; not used for pre-purchase checks or the cart POST.
(() => {
  function createRequestGate() {
    let generation = 0;
    const active = new Set();
    const requestEntries = new WeakMap();
    function begin(expectedGeneration) {
      if (expectedGeneration !== undefined && expectedGeneration !== generation) return null;
      const entry = { generation, controller: new AbortController(), invalidated: false, finished: false };
      const request = Object.freeze({
        get generation() { return entry.generation; },
        controller: entry.controller,
        isCurrent: () => !entry.invalidated && entry.generation === generation && !entry.finished,
        isInvalidated: () => entry.invalidated || entry.generation !== generation,
        finish() {
          if (entry.finished) return;
          entry.finished = true;
          active.delete(entry);
        }
      });
      requestEntries.set(request, entry);
      active.add(entry);
      return request;
    }
    function invalidate(options = {}) {
      generation += 1;
      const preserve = new Set((Array.isArray(options.preserveRequests) ? options.preserveRequests : [])
        .map(request => requestEntries.get(request)).filter(Boolean));
      for (const entry of active) {
        if (preserve.has(entry) && !entry.finished && !entry.controller.signal.aborted) {
          entry.generation = generation;
          entry.invalidated = false;
          continue;
        }
        entry.invalidated = true;
        entry.controller.abort();
        active.delete(entry);
      }
      return generation;
    }
    return Object.freeze({ begin, invalidate, getGeneration: () => generation, getActiveCount: () => active.size });
  }
  function pollingResponsePolicy(status, responseUrl, expectedOrigin = "https://www.mellojoyjapan.com") {
    let responseOrigin = "";
    try { responseOrigin = new URL(responseUrl).origin; } catch {}
    if (!responseOrigin || responseOrigin !== expectedOrigin) return { stop: true, reason: "Redirect away from the shop or an unexpected response URL" };
    const code = Number(status) || 0;
    if (code === 429) return { stop: false, rateLimited: true, reason: "HTTP 429: the shop asked for a pause" };
    if ([401, 403, 404, 430].includes(code) || (code >= 400 && code < 500 && ![408, 425].includes(code))) {
      return { stop: true, reason: "HTTP " + code + ": monitoring stopped" };
    }
    return { stop: false };
  }
  // Retry-After is a number of seconds or an HTTP date. 0 when it is missing or unreadable.
  function parseRetryAfterMs(value, now = Date.now()) {
    const text = String(value || "").trim();
    if (/^\d+$/.test(text)) return Number(text) * 1000;
    const at = text ? Date.parse(text) : NaN;
    return Number.isFinite(at) ? Math.max(0, at - now) : 0;
  }
  const MAX_RATE_LIMIT_PAUSE_MS = 60 * 1000;
  function pollingFailureDecision(error, failureCount) {
    if (error?.rateLimited === true) {
      const steps = [5000, 10000, 20000, 40000, 60000];
      const delayMs = Math.max(Number(error.retryAfterMs) || 0, steps[Math.min(Math.max(failureCount - 1, 0), steps.length - 1)]);
      if (delayMs > MAX_RATE_LIMIT_PAUSE_MS) {
        return { stop: true, delayMs: null, reason: "HTTP 429: the shop asked to wait " + Math.ceil(delayMs / 60000) + " minutes, monitoring stopped" };
      }
      return { stop: false, delayMs, reason: "HTTP 429: pausing for " + Math.round(delayMs / 1000) + " s" };
    }
    if (error?.stopPolling) return { stop: true, delayMs: null, reason: String(error.message || "Stopped because of the shop's responses") };
    const delays = [1000, 2000, 4000, 8000, 15000, 30000];
    const delayMs = delays[Math.min(Math.max(failureCount - 1, 0), delays.length - 1)];
    // A temporary 5xx from the shop waits for recovery: retries slow down up to 30 seconds,
    // and PollingState.onSuccess resets the failure count. Existing stop rules (4xx etc.) stay.
    if (error?.retryableServerError === true) {
      return { stop: false, delayMs, reason: "Temporary HTTP 5xx error; retrying with increasing delays" };
    }
    if (failureCount >= 3) return { stop: true, delayMs: null, reason: "Monitoring stopped after 3 connection errors in a row" };
    return { stop: false, delayMs, reason: "" };
  }
  globalThis.MellojoyMonitorNetwork = Object.freeze({ createRequestGate, pollingResponsePolicy, pollingFailureDecision, parseRetryAfterMs });
})();
