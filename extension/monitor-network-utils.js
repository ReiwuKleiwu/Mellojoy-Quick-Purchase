// 監視通信だけを対象にしたAbort・世代管理。購入前照合/カートPOSTでは使用しない。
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
    if (!responseOrigin || responseOrigin !== expectedOrigin) return { stop: true, reason: "公式サイト外への転送または不正な応答URLを検知" };
    const code = Number(status) || 0;
    if ([401, 403, 404, 429, 430].includes(code) || (code >= 400 && code < 500 && ![408, 425].includes(code))) {
      return { stop: true, reason: "HTTP " + code + " のため監視を停止" };
    }
    return { stop: false };
  }
  function pollingFailureDecision(error, failureCount) {
    if (error?.stopPolling) return { stop: true, delayMs: null, reason: String(error.message || "公式サイトの応答条件により停止") };
    const delays = [1000, 2000, 4000, 8000, 15000, 30000];
    const delayMs = delays[Math.min(Math.max(failureCount - 1, 0), delays.length - 1)];
    // 公式サーバーの一時的な5xxは負荷・障害からの回復を待つ。30秒を上限に低頻度で再試行し、
    // 成功時はPollingState.onSuccessが連続失敗数をリセットする。4xx等の既存停止条件は維持。
    if (error?.retryableServerError === true) {
      return { stop: false, delayMs, reason: "HTTP 5xx の一時障害として段階的に再試行" };
    }
    if (failureCount >= 3) return { stop: true, delayMs: null, reason: "通信エラーが3回連続したため監視を停止" };
    return { stop: false, delayMs, reason: "" };
  }
  globalThis.MellojoyMonitorNetwork = Object.freeze({ createRequestGate, pollingResponsePolicy, pollingFailureDecision });
})();
