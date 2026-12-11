// 監視通信だけを対象にしたAbort・世代管理。購入前照合/カートPOSTでは使用しない。
(() => {
  function createRequestGate() {
    let generation = 0;
    const active = new Set();
    function begin(expectedGeneration, options = {}) {
      if (expectedGeneration !== undefined && expectedGeneration !== generation) return null;
      const entry = {
        generation, kind: String(options.kind || ""), handoff: false,
        controller: new AbortController(), invalidated: false, finished: false
      };
      active.add(entry);
      return Object.freeze({
        get generation() { return entry.generation; },
        kind: entry.kind,
        controller: entry.controller,
        isHandoff: () => entry.handoff === true,
        isCurrent: () => !entry.invalidated && entry.generation === generation,
        isInvalidated: () => entry.invalidated || entry.generation !== generation,
        finish() {
          if (entry.finished) return;
          entry.finished = true;
          active.delete(entry);
        }
      });
    }
    function invalidate(options = {}) {
      generation += 1;
      const preserveKinds = new Set(Array.isArray(options.preserveKinds) ? options.preserveKinds.map(String) : []);
      for (const entry of [...active]) {
        if (!entry.finished && preserveKinds.has(entry.kind)) {
          entry.generation = generation;
          entry.handoff = true;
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
    if (failureCount >= 3) return { stop: true, delayMs: null, reason: "通信エラーが3回連続したため監視を停止" };
    const delays = [1000, 2000, 4000, 8000, 15000, 30000];
    return { stop: false, delayMs: delays[Math.min(Math.max(failureCount - 1, 0), delays.length - 1)], reason: "" };
  }
  globalThis.MellojoyMonitorNetwork = Object.freeze({ createRequestGate, pollingResponsePolicy, pollingFailureDecision });
})();
