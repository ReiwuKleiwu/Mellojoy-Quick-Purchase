(() => {
  "use strict";
  function finite(value) { const number = Number(value); return Number.isFinite(number) && number >= 0 ? number : null; }
  function createTracker(options = {}) {
    const performanceRef = options.performanceRef || globalThis.performance;
    const documentRef = options.documentRef || globalThis.document;
    const startedAt = finite(performanceRef?.now?.());
    const marks = { domContentLoaded: null, load: null, checkoutArrival: null, checkoutReady: null };
    function mark(name) {
      if (!Object.prototype.hasOwnProperty.call(marks, name) || marks[name] !== null) return marks[name];
      marks[name] = finite(performanceRef?.now?.()); return marks[name];
    }
    function elapsed(endAt) { return startedAt === null || endAt === null || endAt < startedAt ? null : endAt - startedAt; }
    function snapshot() {
      const now = finite(performanceRef?.now?.());
      const arrivalToReady = marks.checkoutArrival === null || marks.checkoutReady === null || marks.checkoutReady < marks.checkoutArrival
        ? null : marks.checkoutReady - marks.checkoutArrival;
      return {
        checkoutObserverStartToDomContentLoadedMs: elapsed(marks.domContentLoaded),
        checkoutObserverStartToLoadMs: elapsed(marks.load),
        checkoutObserverStartToArrivalMs: elapsed(marks.checkoutArrival),
        checkoutObserverStartToReadyMs: elapsed(marks.checkoutReady),
        checkoutArrivalToReadyMonotonicMs: arrivalToReady,
        checkoutDocumentReadyState: String(documentRef?.readyState || "unknown").slice(0, 20),
        checkoutDocumentVisibilityState: String(documentRef?.visibilityState || "unknown").slice(0, 20),
        checkoutLifecycleElapsedMs: startedAt === null || now === null || now < startedAt ? null : now - startedAt
      };
    }
    return Object.freeze({
      markDomContentLoaded: () => mark("domContentLoaded"), markLoad: () => mark("load"),
      markCheckoutArrival: () => mark("checkoutArrival"), markCheckoutReady: () => mark("checkoutReady"), snapshot
    });
  }
  globalThis.MellojoyCheckoutLifecycleDiagnosticsUtils = Object.freeze({ createTracker });
})();
