(() => {
  "use strict";

  function createFrameScheduler({ onFrame, requestFrameFn = globalThis.requestAnimationFrame }) {
    if (typeof onFrame !== "function" || typeof requestFrameFn !== "function") {
      throw new TypeError("スキャン処理とrequestAnimationFrame関数が必要です");
    }
    let queued = false;

    return Object.freeze({
      schedule() {
        if (queued) return false;
        queued = true;
        requestFrameFn(() => {
          try {
            onFrame();
          } finally {
            queued = false;
          }
        });
        return true;
      },
      isQueued() { return queued; }
    });
  }

  globalThis.MellojoyDomScanScheduler = Object.freeze({ createFrameScheduler });
})();
