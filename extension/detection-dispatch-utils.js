(() => {
  "use strict";

  function getDetectionItemSignature(item = {}) {
    return [
      item.code,
      String(item.productTitle || item.name || "").replace(/\s+/g, " ").trim(),
      item.url,
      item.state,
      item.isProductPage,
      item.imageUrl,
      item.variantName
    ].join("|");
  }

  function createDetectionDispatchController({
    now = () => Date.now(),
    setTimeoutFn = setTimeout,
    clearTimeoutFn = clearTimeout,
    sendMessage,
    hasFreshDetectionSourcePair,
    mergeDetectionSnapshots,
    lastItemSignatures = new Map(),
    getLatestDomMutationMetrics = () => null,
    snapshotTtlMs = 2600,
    initialMergeWaitMs = 1500,
    batchSettleMs = 650
  }) {
    if (typeof sendMessage !== "function" ||
        typeof hasFreshDetectionSourcePair !== "function" ||
        typeof mergeDetectionSnapshots !== "function") {
      throw new TypeError("Detection dispatch dependencies are required");
    }

    const latestDetectionSnapshots = new Map();
    let detectionMergeTimer = null;
    let hasSentInitialDetectionSnapshot = false;
    let pendingDetectionForce = false;
    let pendingDetectionMetrics = {};
    let pendingDetectionDispatchAttemptCount = 0;
    let pendingDuplicateSuppressedCount = 0;

    function sendDetectionItems(items, metrics = {}, force = false) {
      const changed = [];
      for (const item of items) {
        const key = item.code ? "code:" + item.code : "url:" + item.url;
        const signature = getDetectionItemSignature(item);
        if (force || lastItemSignatures.get(key) !== signature) changed.push(item);
        lastItemSignatures.set(key, signature);
      }
      pendingDetectionDispatchAttemptCount += 1;
      pendingDuplicateSuppressedCount += Math.max(0, items.length - changed.length);
      if (!changed.length) return;
      const dispatchMetrics = {
        ...metrics,
        changedCount: changed.length,
        totalCount: items.length,
        duplicateSuppressedCount: pendingDuplicateSuppressedCount,
        detectionDispatchAttemptCount: pendingDetectionDispatchAttemptCount
      };
      pendingDuplicateSuppressedCount = 0;
      pendingDetectionDispatchAttemptCount = 0;
      const sentAt = now();
      Promise.resolve(sendMessage({
        type: "PRODUCT_DETECTIONS", items: changed, sentAt,
        metrics: dispatchMetrics
      })).then(response => {
        if (!response?.ok) return;
        const roundTripMs = now() - sentAt;
        return sendMessage({
          type: "PERFORMANCE_METRICS",
          metrics: { ...dispatchMetrics, backgroundMs: response.ms, roundTripMs }
        });
      }).catch(() => {});
    }

    function snapshotsForCurrentTime() {
      const currentTime = now();
      return [...latestDetectionSnapshots.values()].filter(snapshot =>
        currentTime - snapshot.observedAt >= 0 &&
        currentTime - snapshot.observedAt <= snapshotTtlMs
      );
    }

    function flushMergedSnapshot(initialTimeout = false, mergeWindowMs = 0) {
      if (detectionMergeTimer !== null) {
        clearTimeoutFn(detectionMergeTimer);
        detectionMergeTimer = null;
      }
      hasSentInitialDetectionSnapshot = true;
      const flushMetrics = pendingDetectionMetrics;
      const flushForce = pendingDetectionForce;
      pendingDetectionMetrics = {};
      pendingDetectionForce = false;
      const flushAt = now();
      const freshSnapshots = snapshotsForCurrentTime();
      const mergedItems = mergeDetectionSnapshots(freshSnapshots, flushAt, snapshotTtlMs);
      const sourcePages = freshSnapshots.map(snapshot => snapshot.source);
      const newestSnapshotAt = Math.max(0, ...freshSnapshots.map(snapshot => snapshot.observedAt));
      const pageStateSnapshot = freshSnapshots.find(snapshot => snapshot.source === "page-state");
      const domSnapshot = freshSnapshots.find(snapshot =>
        snapshot.source === "homepage" && snapshot.metrics?.source === "dom"
      );
      const domMetrics = domSnapshot?.metrics || getLatestDomMutationMetrics();
      const domMetricsFresh = Number(domMetrics?.domMutationObservedAt) > 0 &&
        flushAt - Number(domMetrics.domMutationObservedAt) <= snapshotTtlMs;
      const domScanMetrics = domSnapshot?.metrics || {};
      const domScanTelemetry = domSnapshot ? {
        domCollectMs: Number.isFinite(Number(domScanMetrics.collectMs)) ? Number(domScanMetrics.collectMs) : null,
        domCardLinkAnalysisCount: Number(domScanMetrics.cardLinkAnalysisCount) || 0,
        domCardLinkCacheHits: Number(domScanMetrics.cardLinkCacheHits) || 0,
        domCardMetadataBuildCount: Number(domScanMetrics.cardMetadataBuildCount) || 0,
        domCardMetadataCacheHits: Number(domScanMetrics.cardMetadataCacheHits) || 0,
        domDetectedItemCount: Array.isArray(domSnapshot.items) ? domSnapshot.items.length : 0
      } : {};
      sendDetectionItems(mergedItems, {
        ...flushMetrics,
        ...domScanTelemetry,
        source: "merged-detection",
        sourcePages,
        pageStateObservedAt: pageStateSnapshot?.observedAt || null,
        pageStateExtractMs: Number(pageStateSnapshot?.metrics?.pageStateExtractMs) || null,
        pageStateProductCount: Number(pageStateSnapshot?.metrics?.pageStateProductCount) || 0,
        domMutationObservedAt: domMetricsFresh ? Number(domMetrics.domMutationObservedAt) : null,
        domMutationToScanMs: domMetricsFresh && Number.isFinite(Number(domMetrics.domMutationToScanMs))
          ? Number(domMetrics.domMutationToScanMs) : null,
        mutationRecordCount: domMetricsFresh ? Number(domMetrics.mutationRecordCount) || 0 : 0,
        mutationTargetCount: domMetricsFresh ? Number(domMetrics.mutationTargetCount) || 0 : 0,
        mutationAddedNodeCount: domMetricsFresh ? Number(domMetrics.mutationAddedNodeCount) || 0 : 0,
        domScanStartedAt: domMetricsFresh ? Number(domMetrics.domScanStartedAt) || null : null,
        domScanCompletedAt: domMetricsFresh ? Number(domMetrics.domScanCompletedAt) || null : null,
        domMutationToScanStartMs: domMetricsFresh && Number.isFinite(Number(domMetrics.domMutationToScanStartMs))
          ? Number(domMetrics.domMutationToScanStartMs) : null,
        domMutationToScanCompleteMs: domMetricsFresh && Number.isFinite(Number(domMetrics.domMutationToScanCompleteMs))
          ? Number(domMetrics.domMutationToScanCompleteMs) : null,
        domMutationToDetectionDispatchMs: domMetricsFresh
          ? Math.max(0, flushAt - Number(domMetrics.domMutationObservedAt)) : null,
        sourceSnapshotCount: freshSnapshots.length,
        sourceSnapshotAgeMs: newestSnapshotAt ? flushAt - newestSnapshotAt : null,
        detectionObservedAt: newestSnapshotAt || null,
        mergeFlushedAt: flushAt,
        mergeWindowMs,
        initialMergeFallback: initialTimeout
      }, flushForce);
    }

    // The collection page lists every product of a restock, the home page only some of them. A product
    // (page or product data) that newly appears there, or changes there to "not sold out", is reported without the settle time.
    function hasNewCollectionStock(previousSnapshot, items) {
      const known = new Set((previousSnapshot?.items || [])
        .filter(item => item?.state !== "sold-out").map(item => item?.code || item?.url));
      return (Array.isArray(items) ? items : []).some(item =>
        item && item.state !== "sold-out" && !known.has(item.code || item.url));
    }

    function dispatch(items, metrics = {}, force = false) {
      const source = metrics.source === "collection-html" ? "collection" :
        metrics.source === "collection-json" ? "collection-json" :
        metrics.source === "page-state" ? "page-state" : "homepage";
      const observedAt = Number(metrics.observedAt) || now();
      const newCollectionStock = ["collection", "collection-json"].includes(source) &&
        hasNewCollectionStock(latestDetectionSnapshots.get(source), items);
      latestDetectionSnapshots.set(source, {
        source, items: Array.isArray(items) ? items : [], observedAt, metrics: { ...metrics }
      });
      pendingDetectionMetrics = metrics;
      pendingDetectionForce = pendingDetectionForce || force;
      const snapshots = [...latestDetectionSnapshots.values()];
      const sourcePairReady = hasFreshDetectionSourcePair(snapshots, observedAt, snapshotTtlMs);

      if (!hasSentInitialDetectionSnapshot) {
        if (sourcePairReady) {
          flushMergedSnapshot(false, 0);
        } else if (detectionMergeTimer === null) {
          detectionMergeTimer = setTimeoutFn(
            () => flushMergedSnapshot(true, initialMergeWaitMs),
            initialMergeWaitMs
          );
        }
        return;
      }

      if (newCollectionStock) {
        flushMergedSnapshot(false, 0);
        return;
      }
      if (detectionMergeTimer === null) {
        detectionMergeTimer = setTimeoutFn(
          () => flushMergedSnapshot(false, batchSettleMs),
          batchSettleMs
        );
      }
    }

    function reset() {
      if (detectionMergeTimer !== null) {
        clearTimeoutFn(detectionMergeTimer);
        detectionMergeTimer = null;
      }
      latestDetectionSnapshots.clear();
      pendingDetectionMetrics = {};
      pendingDetectionForce = false;
      pendingDetectionDispatchAttemptCount = 0;
      pendingDuplicateSuppressedCount = 0;
      hasSentInitialDetectionSnapshot = false;
    }

    return Object.freeze({ dispatch, reset });
  }

  globalThis.MellojoyDetectionDispatchUtils = Object.freeze({ createDetectionDispatchController, getDetectionItemSignature });
})();
