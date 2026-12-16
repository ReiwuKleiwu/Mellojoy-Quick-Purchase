(() => {
  "use strict";
  const PERFORMANCE_COLUMNS = Object.freeze([
    "at", "timestamp", "source", "status", "fetchMs", "parseMs", "collectMs",
    "gapMs", "expectedIntervalMs", "delayBeyondIntervalMs", "lastTickAt", "sinceLastTickMs",
    "isOwner", "previousOwner", "visibilityState", "online", "hasFocus", "persisted",
    "longTaskDurationMs", "longTaskStartTime",
    "outageStartedAt", "recoveredAt", "recoveryDurationMs", "failedAttempts", "recoveredStatus",
    "domCollectMs", "domCardLinkAnalysisCount", "domCardLinkCacheHits",
    "domCardMetadataBuildCount", "domCardMetadataCacheHits", "domDetectedItemCount",
    "duplicateSuppressedCount", "detectionDispatchAttemptCount",
    "productJsonRequestCount", "productJsonRetryCount", "productJsonHttpStatus",
    "productJsonFetchMs", "productJsonBodyReadParseMs", "productJsonSnapshotBuildMs",
    "productJsonImageAuditMs", "productJsonSnapshotSaveRoundTripMs", "productJsonTotalMs",
    "productJsonSnapshotQueueWaitMs", "productJsonPrefetchQueueWaitMs", "productJsonPrefetchFirstSeenToStartMs",
    "productJsonPrefetchPriorityRank", "productJsonPrefetchPrioritySelected",
    "productJsonSnapshotStorageReadMs",
    "productJsonSnapshotSanitizeMs", "productJsonSnapshotMergeMs",
    "productJsonSnapshotStorageWriteMs", "productJsonSnapshotBackgroundMs",
    "productJsonRawImagesFieldType", "productJsonRawImagesCount", "productJsonRawImageValueTypes", "productJsonRawImageUrlFormats",
    "productJsonRawImageHosts", "productJsonRawFeaturedImageType", "productJsonRawFeaturedImagePresent", "productJsonRawFeaturedImageFormat",
    "productJsonRawFeaturedImageHost", "productJsonNormalizedImagesCount",
    "productJsonNormalizedFeaturedImagePresent", "productJsonSnapshotSaveConfirmed",
    "productJsonSnapshotSaveErrorName", "productJsonSanitizedImagesCount",
    "productJsonSanitizedFeaturedImagePresent", "productJsonStoredImagesCount",
    "productJsonStoredFeaturedImagePresent",
    "responseBytes", "totalCount", "changedCount", "variantCount", "hasSku",
    "hasAvailability", "backgroundMs", "roundTripMs", "cartItemCount",
    "cartSku", "cartQuantity", "cartVerified", "expectedBatchCount", "batchCount", "batchSkus", "skippedCandidates", "cartAddStatus", "cartAddResponseItems", "cartAddError", "variantMatches", "variantRejectedCandidates", "reason", "purchaseSessionStartedAt", "extensionVersion", "detectionObservedAt", "candidateMatchedAt", "cartAddCompletedAt", "cartVerifiedAt", "checkoutNavigationRequestedAt", "checkoutPageArrivedAt", "candidateAggregationMs", "detectionToCartAddCompletedMs", "cartAddToCartVerifiedMs", "detectionToCartMs", "cartVerifiedToCheckoutRequestMs", "detectionToCheckoutMs", "cartFetchMs", "cartProcessMs",
    "backgroundQueueMs", "backgroundHandlingMs", "candidateMatchingMs", "cartBaselineMs",
    "checkoutPreparationMs", "checkoutNavigationDispatchMs", "checkoutRequestToArrivalMs",
    "phase", "cartAddRequestStartedAt", "cartAddRequestCompletedAt",
    "backgroundMessageReceivedAt", "purchaseQueueEnteredAt", "purchaseQueueStartedAt", "purchaseQueueWaitMs",
    "cartReadbackStartedAt", "cartReadbackFetchStartedAt", "cartReadbackFetchCompletedAt", "cartReadbackCompletedAt",
    "backgroundMessageSentAt", "backgroundMessageLatencyMs", "cartReadbackFetchMs", "cartReadbackStartDelayMs",
    "cartValidationStartedAt", "cartValidationCompletedAt", "cartValidationMs",
    "sessionStorageReadStartedAt", "sessionStorageReadCompletedAt", "sessionStorageReadMs",
    "sessionStorageWriteStartedAt", "sessionStorageWriteCompletedAt", "sessionStorageWriteMs",
    "checkoutNavigationDispatchStartedAt", "checkoutNavigationDispatchCompletedAt", "checkoutNavigationDispatchMethod",
    "cartReadbackMode",
    "stage", "queueMeasurementStatus", "queueTimingClock", "queueEnteredAt", "queueReleasedAt", "checkoutReadyAt",
    "queueWaitMonotonicMs", "checkoutReadyAfterQueueMonotonicMs", "queueIndicator", "queueEstimateText",
    "accessChallengeIndicator", "checkoutPageRoute", "type", "hostClass", "routeClass",
    "queueWaitMs", "checkoutReadyAfterQueueMs", "cartVerifiedToCheckoutReadyMs",
    "checkoutNavigationFirstResponseMs", "checkoutNavigationFirstResponseStatus",
    "checkoutNavigationDispatchedAt", "checkoutNavigationMethod",
    "checkoutNavigationStartedAt", "checkoutNavigationCommittedAt", "checkoutNavigationCompletedAt",
    "checkoutNavigationRedirectCount", "elapsedFromRequestMs", "responseMs", "statusCode", "redirectCount",
    "navigationRedirectCount", "navigationRedirectDurationMs", "navigationRequestStartMs",
    "navigationResponseStartMs", "navigationTtfbMs", "navigationResponseStatus",
    "navigationFirstContentfulPaintMs", "navigationDomInteractiveMs",
    "navigationDomContentLoadedMs", "navigationLoadEventEndMs",
    "checkoutObserverCallbackCount", "checkoutObserverRecordCount", "checkoutObserverInspectCount",
    "checkoutObserverTextReadMs", "checkoutObserverInspectElapsedMs",
    "checkoutObserverStartToDomContentLoadedMs", "checkoutObserverStartToLoadMs",
    "checkoutObserverStartToArrivalMs", "checkoutObserverStartToReadyMs",
    "checkoutArrivalToReadyMonotonicMs", "checkoutLifecycleElapsedMs",
    "checkoutDocumentReadyState", "checkoutDocumentVisibilityState", "checkoutUiBlockingReason",
    "checkoutFormCount", "checkoutVisibleFormCount", "checkoutFieldCount", "checkoutVisibleFieldCount",
    "checkoutIframeCount", "checkoutVisibleIframeCount", "checkoutBodyPresent", "checkoutStructureSignature",
    "checkoutUiReady", "checkoutUiReadinessReason",
    "productJsonWallMs", "productJsonMaxMs", "productJsonPrefetchHitCount", "productJsonInFlightHandoffCount",
    "productJsonPrefetchOverlapMs", "productJsonPrefetchRemainingMs", "productJsonPrefetchFallbackCount",
    "variantValidationMs", "preCartAddReadyMs", "cartAddRequestMs",
    "domMutationObservedAt", "domScanStartedAt", "domScanCompletedAt",
    "domMutationToScanStartMs", "domMutationToScanCompleteMs", "domMutationToScanMs",
    "domMutationToDetectionDispatchMs", "mutationRecordCount", "mutationTargetCount", "mutationAddedNodeCount",
    "pageStateExtractMs", "pageStateProductCount", "pageStateReason", "pageStateObservedAt",
    "pageStateReceivedAt", "pageStateMessageLatencyMs", "pageStateJsonScriptCount", "pageStateJsonScriptBytes",
    "pageStateJsonParsedScriptCount", "pageStateJsonParseCacheHits", "pageStateJsonOversizeScriptCount",
    "pageStateJsonParseMs", "pageStateToJsonStartMs",
    "detectionSourcePages", "sourcePages",
    "pageType", "pageUrl", "productCode", "productName", "productUrl", "stockState",
    "firstSeenAt", "observedAt", "documentStartedAt", "comparisonEvent", "event", "error",
    "productHandle", "variantsWithId", "productIdAvailable", "fallbackFor", "requestHostClass", "requestRouteClass", "responseHostClass", "responseRouteClass", "contentType", "responseBodyClass", "responseBodyLength",
    "responseBodyTruncated", "errorClass", "elapsedMs"
  ]);
  const PRODUCT_JSON_AUDIT_COLUMNS = Object.freeze([
    "code", "name", "classification", "reason", "availability", "matchMode",
    "productTitle", "handle", "variantId", "sku", "variantTitle"
  ]);
  function quoteCsvCell(value) {
    return '"' + String(value ?? "").replace(/"/g, '""') + '"';
  }
  function buildPerformanceCsv(performanceMetrics) {
    const rows = (Array.isArray(performanceMetrics) ? performanceMetrics : []).map(entry => {
      const metrics = entry.metrics || {};
      return PERFORMANCE_COLUMNS.map(column => quoteCsvCell(column === "at"
        ? new Date(entry.at).toISOString()
        : column === "timestamp" ? entry.at : metrics[column])).join(",");
    });
    return "\uFEFF" + [PERFORMANCE_COLUMNS.join(","), ...rows].join("\r\n");
  }
  function buildProductJsonAuditCsv(results) {
    const rows = (Array.isArray(results) ? results : []).map(row =>
      PRODUCT_JSON_AUDIT_COLUMNS.map(column => quoteCsvCell(row?.[column])).join(",")
    );
    return "\uFEFF" + [PRODUCT_JSON_AUDIT_COLUMNS.join(","), ...rows].join("\r\n");
  }
  globalThis.MellojoyPopupExportUtils = Object.freeze({
    quoteCsvCell, buildPerformanceCsv, buildProductJsonAuditCsv
  });
})();
