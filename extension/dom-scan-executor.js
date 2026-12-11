(() => {
  function createScanExecutor(options = {}) {
    const isMonitoringActive = options.isMonitoringActive;
    const isWithinMonitoringWindow = options.isWithinMonitoringWindow;
    const isOwner = options.isOwner;
    const isMonitorablePage = options.isMonitorablePage;
    const collect = options.collect;
    const documentRef = options.documentRef;
    const locationRef = options.locationRef;
    const performanceRef = options.performanceRef || performance;
    const now = typeof options.now === "function" ? options.now : Date.now;

    return Object.freeze({
      execute(input = {}) {
        const { state, clock, session = { status: "idle" } } = input;
        const withinWindow = typeof isWithinMonitoringWindow === "function"
          ? isWithinMonitoringWindow(state, clock) : false;
        if (typeof isMonitoringActive !== "function" || !isMonitoringActive(state, clock)) return null;
        const pathname = String(locationRef?.pathname || "");
        const allowedPage = typeof isMonitorablePage === "function" &&
          isMonitorablePage(pathname, session.status);
        if (typeof isOwner !== "function" || !isOwner() || !allowedPage) return null;

        const mutationObservedAt = Number(input.pendingMutationObservedAt) || 0;
        const mutationRecordCount = Number(input.pendingMutationRecordCount) || 0;
        const mutationTargetCount = Number(input.pendingMutationTargetCount) || 0;
        const mutationAddedNodeCount = Number(input.pendingMutationAddedNodeCount) || 0;
        if (typeof input.resetMutationState === "function") input.resetMutationState();

        const scanStartedAt = now();
        const collectStartedAt = performanceRef.now();
        const collectMetrics = {};
        const items = collect(documentRef, String(locationRef?.href || ""), collectMetrics);
        const collectMs = performanceRef.now() - collectStartedAt;
        const scanCompletedAt = now();
        const force = typeof input.consumeForce === "function" ? input.consumeForce() === true : false;
        const domMutationMetrics = mutationObservedAt ? {
          domMutationObservedAt: mutationObservedAt,
          domScanStartedAt: scanStartedAt,
          domScanCompletedAt: scanCompletedAt,
          domMutationToScanStartMs: Math.max(0, scanStartedAt - mutationObservedAt),
          domMutationToScanCompleteMs: Math.max(0, scanCompletedAt - mutationObservedAt),
          domMutationToScanMs: Math.max(0, scanCompletedAt - mutationObservedAt),
          mutationRecordCount,
          mutationTargetCount,
          mutationAddedNodeCount
        } : null;

        return {
          items, collectMs, collectMetrics, force, withinWindow, pathname, domMutationMetrics
        };
      }
    });
  }

  globalThis.MellojoyDomScanExecutor = Object.freeze({ createScanExecutor });
})();
