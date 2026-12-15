(() => {
  "use strict";
  function createMonitorLoopDiagnostics(options = {}) {
    const sendMetric = typeof options.sendMetric === "function" ? options.sendMetric : () => {};
    const now = typeof options.now === "function" ? options.now : () => Date.now();
    const gapThresholdMs = Number(options.gapThresholdMs) > 0 ? Number(options.gapThresholdMs) : 2500;
    let lastTickAt = 0;
    let ownerState = null;
    function contextFields(context = {}) {
      return {
        visibilityState: String(context.visibilityState || ""),
        online: typeof context.online === "boolean" ? context.online : null,
        extensionVersion: String(context.extensionVersion || "")
      };
    }
    return Object.freeze({
      setOwner(isOwner, context = {}) {
        const next = isOwner === true;
        if (ownerState === next) return false;
        const previous = ownerState;
        ownerState = next;
        sendMetric({
          source: "monitor-owner-state",
          event: previous === null ? "initial-check" : "owner-changed",
          isOwner: next,
          previousOwner: previous,
          observedAt: Number(now()),
          ...contextFields(context)
        });
        return true;
      },
      tick(context = {}) {
        const observedAt = Number(now());
        const gapMs = lastTickAt > 0 ? observedAt - lastTickAt : null;
        lastTickAt = observedAt;
        if (ownerState !== true || gapMs === null || gapMs <= gapThresholdMs) return gapMs;
        sendMetric({
          source: "monitor-loop-gap",
          gapMs,
          observedAt,
          isOwner: true,
          ...contextFields(context)
        });
        return gapMs;
      },
      getOwnerState() { return ownerState; },
      getLastTickAt() { return lastTickAt; }
    });
  }
  globalThis.MellojoyMonitorLoopDiagnosticsUtils = Object.freeze({ createMonitorLoopDiagnostics });
})();
