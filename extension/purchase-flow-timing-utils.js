(() => {
  "use strict";
  const toFiniteOrNull = value => {
    if (value === null || value === undefined || value === "") return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  };
  const elapsedMs = (startAt, endAt) => {
    const start = toFiniteOrNull(startAt), end = toFiniteOrNull(endAt);
    return start === null || end === null || end < start ? null : end - start;
  };
  function derivePurchaseFlowTiming(session = {}, checkoutPageArrivedAt = null) {
    const phases = session.purchasePhaseMetrics && typeof session.purchasePhaseMetrics === "object"
      ? session.purchasePhaseMetrics : {};
    const detectionObservedAt = toFiniteOrNull(session.detectionObservedAt);
    const candidateMatchedAt = toFiniteOrNull(session.candidateMatchedAt);
    const cartAddCompletedAt = toFiniteOrNull(session.cartAddCompletedAt);
    const cartVerifiedAt = toFiniteOrNull(session.cartVerifiedAt);
    const checkoutNavigationRequestedAt = toFiniteOrNull(session.checkoutNavigationRequestedAt);
    const arrivedAt = toFiniteOrNull(checkoutPageArrivedAt ?? session.checkoutPageArrivedAt);
    return {
      purchaseSessionStartedAt: toFiniteOrNull(session.startedAt),
      extensionVersion: String(session.extensionVersion || ""),
      batchCount: Math.max(0, Math.trunc(Number(session.batchSize || session.batchCandidates?.length || 0)) || 0),
      detectionObservedAt,
      candidateMatchedAt,
      cartAddCompletedAt,
      cartVerifiedAt,
      checkoutNavigationRequestedAt,
      checkoutNavigationDispatchedAt: toFiniteOrNull(session.checkoutNavigationDispatchedAt),
      checkoutNavigationMethod: String(session.checkoutNavigationMethod || "").slice(0, 40),
      checkoutNavigationDispatchMs: toFiniteOrNull(session.checkoutNavigationDispatchMs),
      checkoutNavigationStartedAt: toFiniteOrNull(session.checkoutNavigationStartedAt),
      checkoutNavigationCommittedAt: toFiniteOrNull(session.checkoutNavigationCommittedAt),
      checkoutNavigationCompletedAt: toFiniteOrNull(session.checkoutNavigationCompletedAt),
      checkoutNavigationRedirectCount: Math.max(0, Math.trunc(Number(session.checkoutNavigationRedirectCount) || 0)),
      checkoutNavigationFirstResponseMs: toFiniteOrNull(session.checkoutNavigationFirstResponseMs),
      checkoutNavigationFirstResponseStatus: toFiniteOrNull(session.checkoutNavigationFirstResponseStatus),
      checkoutPageArrivedAt: arrivedAt,
      candidateAggregationMs: elapsedMs(detectionObservedAt, candidateMatchedAt),
      candidateMatchingMs: toFiniteOrNull(session.candidateMatchingMs),
      detectionToCartAddCompletedMs: elapsedMs(detectionObservedAt, cartAddCompletedAt),
      cartAddToCartVerifiedMs: elapsedMs(cartAddCompletedAt, cartVerifiedAt),
      detectionToCartMs: elapsedMs(detectionObservedAt, cartVerifiedAt),
      cartVerifiedToCheckoutRequestMs: elapsedMs(cartVerifiedAt, checkoutNavigationRequestedAt),
      checkoutRequestToArrivalMs: elapsedMs(checkoutNavigationRequestedAt, arrivedAt),
      detectionToCheckoutMs: elapsedMs(detectionObservedAt, arrivedAt),
      productJsonWallMs: toFiniteOrNull(phases.productJsonWallMs),
      productJsonTotalMs: toFiniteOrNull(phases.productJsonTotalMs),
      productJsonMaxMs: toFiniteOrNull(phases.productJsonMaxMs),
      productJsonRequestCount: Math.max(0, Math.trunc(Number(phases.productJsonRequestCount) || 0)),
      productJsonRetryCount: Math.max(0, Math.trunc(Number(phases.productJsonRetryCount) || 0)),
      variantValidationMs: toFiniteOrNull(phases.variantValidationMs),
      cartBaselineMs: toFiniteOrNull(phases.cartBaselineMs),
      preCartAddReadyMs: toFiniteOrNull(phases.preCartAddReadyMs),
      cartAddRequestMs: toFiniteOrNull(phases.cartAddRequestMs),
      cartFetchMs: toFiniteOrNull(session.cartFetchMs),
      cartProcessMs: toFiniteOrNull(phases.cartProcessMs),
      checkoutPreparationMs: toFiniteOrNull(session.checkoutPreparationMs)
    };
  }
  globalThis.MellojoyPurchaseFlowTimingUtils = Object.freeze({ toFiniteOrNull, elapsedMs, derivePurchaseFlowTiming });
})();
