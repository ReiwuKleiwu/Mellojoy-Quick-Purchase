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
        if (typeof input.resetMutationState === "function") input.resetMutationState();

        const collectStartedAt = performanceRef.now();
        const collectMetrics = {};
        const items = collect(documentRef, String(locationRef?.href || ""), collectMetrics);
        const collectMs = performanceRef.now() - collectStartedAt;
        const force = typeof input.consumeForce === "function" ? input.consumeForce() === true : false;
        const domMutationMetrics = mutationObservedAt ? {
          domMutationObservedAt: mutationObservedAt,
          domMutationToScanMs: Math.max(0, now() - mutationObservedAt),
          mutationRecordCount
        } : null;

        return {
          items, collectMs, collectMetrics, force, withinWindow, pathname, domMutationMetrics
        };
      }
    });
  }

  globalThis.MellojoyDomScanExecutor = Object.freeze({ createScanExecutor });
})();
