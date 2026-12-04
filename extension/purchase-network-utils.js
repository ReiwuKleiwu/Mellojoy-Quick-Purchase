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
  globalThis.MellojoyPurchaseNetwork = Object.freeze({ linkAbortController });
})();
