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
        hasFocus: typeof context.hasFocus === "boolean" ? context.hasFocus : null,
        extensionVersion: String(context.extensionVersion || "")
      };
    }
    function recordEvent(event, context = {}, details = {}) {
      const observedAt = Number(now());
      sendMetric({
        source: "monitor-lifecycle", event: String(event || "unknown"), observedAt,
        isOwner: ownerState === true, lastTickAt,
        sinceLastTickMs: ownerState === true && lastTickAt > 0 ? Math.max(0, observedAt - lastTickAt) : null,
        ...contextFields(context), ...details
      });
    }
    function recordLongTask(durationMs, startTime, context = {}) {
      const duration = Number(durationMs);
      if (!Number.isFinite(duration) || duration < 250) return false;
      sendMetric({
        source: "monitor-long-task", longTaskDurationMs: duration,
        longTaskStartTime: Number.isFinite(Number(startTime)) ? Number(startTime) : null,
        observedAt: Number(now()), isOwner: ownerState === true, lastTickAt,
        ...contextFields(context)
      });
      return true;
    }
    return Object.freeze({
      setOwner(isOwner, context = {}) {
        const next = isOwner === true;
        if (ownerState === next) return false;
        const previous = ownerState;
        const observedAt = Number(now());
        ownerState = next;
        // Start the gap clock when ownership is confirmed, not at the first interval tick.
        // This also catches a long suspension immediately after the initial owner check.
        lastTickAt = next ? observedAt : 0;
        sendMetric({
          source: "monitor-owner-state",
          event: previous === null ? "initial-check" : "owner-changed",
          isOwner: next,
          previousOwner: previous,
          observedAt,
          ...contextFields(context)
        });
        return true;
      },
      tick(context = {}) {
        const observedAt = Number(now());
        const gapMs = ownerState === true && lastTickAt > 0 ? observedAt - lastTickAt : null;
        if (ownerState === true) lastTickAt = observedAt;
        if (ownerState !== true || gapMs === null || gapMs <= gapThresholdMs) return gapMs;
        sendMetric({
          source: "monitor-loop-gap",
          gapMs,
          expectedIntervalMs: 1000,
          delayBeyondIntervalMs: Math.max(0, gapMs - 1000),
          lastTickAt: observedAt - gapMs,
          observedAt,
          isOwner: true,
          ...contextFields(context)
        });
        return gapMs;
      },
      recordEvent,
      recordLongTask,
      getOwnerState() { return ownerState; },
      getLastTickAt() { return lastTickAt; }
    });
  }
  globalThis.MellojoyMonitorLoopDiagnosticsUtils = Object.freeze({ createMonitorLoopDiagnostics });
})();
