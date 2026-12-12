// 親AbortSignalで複数の読み取りリクエストをまとめて中断し、個別タイムアウトは各子Controllerに限定する。
(() => {
  function linkAbortController(parentSignal) {
    const controller = new AbortController();
    if (!parentSignal) return { controller, cleanup() {} };
    const abortChild = () => controller.abort();
    if (parentSignal.aborted) abortChild();
    else parentSignal.addEventListener("abort", abortChild, { once: true });
    return { controller, cleanup() { parentSignal.removeEventListener("abort", abortChild); } };
  }
  function abortError(message, code = "request-aborted") {
    const error = new Error(message);
    error.name = "AbortError";
    error.code = code;
    return error;
  }
  function timeoutError() {
    const error = new Error("読み取り通信がタイムアウトしました");
    error.name = "TimeoutError";
    error.code = "read-request-timeout";
    error.timedOut = true;
    return error;
  }
  function isRetryableStatus(status) {
    const code = Number(status) || 0;
    return [408, 425, 500, 502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 527, 529].includes(code);
  }
  function waitForRetry(delayMs, signal, isCurrent) {
    return new Promise((resolve, reject) => {
      let timer = null;
      const cleanup = () => {
        if (timer !== null) clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
      };
      const onAbort = () => {
        cleanup();
        reject(abortError("監視世代または読み取り処理が中断されました",
          isCurrent() ? "request-aborted" : "monitor-generation-changed"));
      };
      if (signal?.aborted || !isCurrent()) return onAbort();
      signal?.addEventListener("abort", onAbort, { once: true });
      if (signal?.aborted || !isCurrent()) return onAbort();
      timer = setTimeout(() => {
        cleanup();
        if (!isCurrent()) reject(abortError("監視世代が変更されたため再試行を中止しました", "monitor-generation-changed"));
        else if (signal?.aborted) reject(abortError("読み取り処理が中断されました"));
        else resolve();
      }, delayMs);
    });
  }
  async function fetchReadWithRetry(fetchImpl, input, init = {}, options = {}) {
    if (typeof fetchImpl !== "function") throw new TypeError("読み取り通信関数が不正です");
    const signal = options.signal || init.signal || null;
    const isCurrent = typeof options.isCurrent === "function" ? options.isCurrent : () => true;
    const maxAttempts = Math.min(2, Math.max(1, Math.floor(Number(options.maxAttempts) || 2)));
    const timeoutMs = Math.max(100, Number(options.timeoutMs) || 5000);
    const retryDelayMs = Math.max(0, Number(options.retryDelayMs) || 350);
    const retryableStatuses = new Set((Array.isArray(options.retryableStatuses) ? options.retryableStatuses : [])
      .map(Number).filter(status => Number.isInteger(status) && status >= 400 && status <= 599));
    let retryCount = 0;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      if (signal?.aborted || !isCurrent()) {
        throw abortError("監視世代または読み取り処理が中断されました",
          isCurrent() ? "request-aborted" : "monitor-generation-changed");
      }
      const controller = new AbortController();
      const abortParent = () => controller.abort();
      if (signal?.aborted) abortParent();
      else signal?.addEventListener("abort", abortParent, { once: true });
      let timedOut = false;
      const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
      let shouldRetry = false;
      try {
        if (signal?.aborted || !isCurrent()) {
          throw abortError("監視世代が変更されたため読み取り通信を中止しました",
            isCurrent() ? "request-aborted" : "monitor-generation-changed");
        }
        const response = await fetchImpl(input, { ...init, signal: controller.signal });
        if (timedOut) throw timeoutError();
        if (signal?.aborted || !isCurrent()) {
          throw abortError("監視世代が変更されたため応答を破棄しました",
            isCurrent() ? "request-aborted" : "monitor-generation-changed");
        }
        if ((isRetryableStatus(response?.status) || retryableStatuses.has(Number(response?.status))) && attempt < maxAttempts) {
          try { await response.body?.cancel?.(); } catch {}
          shouldRetry = true;
        } else {
          return { response, retryCount };
        }
      } catch (error) {
        if (signal?.aborted || !isCurrent()) {
          throw abortError("監視世代が変更されたため再試行を中止しました",
            isCurrent() ? "request-aborted" : "monitor-generation-changed");
        }
        const retryable = timedOut || error?.name === "TypeError";
        if (!retryable || attempt >= maxAttempts) {
          const finalError = timedOut ? timeoutError() : error;
          try { finalError.retryCount = retryCount; } catch {}
          throw finalError;
        }
        shouldRetry = true;
      } finally {
        clearTimeout(timeout);
        signal?.removeEventListener("abort", abortParent);
      }
      if (shouldRetry) {
        retryCount += 1;
        await waitForRetry(retryDelayMs, signal, isCurrent);
      }
    }
    throw new Error("読み取り通信を完了できませんでした");
  }
  globalThis.MellojoyPurchaseNetwork = Object.freeze({ linkAbortController, fetchReadWithRetry, isRetryableStatus });
})();
