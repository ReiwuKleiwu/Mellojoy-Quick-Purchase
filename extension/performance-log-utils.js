(() => {
  "use strict";
  const SCHEMA_VERSION = 2;
  const NORMAL_LIMIT = 20000;
  const CRITICAL_LIMIT = 5000;
  // chrome.storage.local has a shared 10 MB quota. Reserve room for the catalog,
  // thumbnails, discoveries and the rest of the user's data.
  const NORMAL_BYTE_LIMIT = 3 * 1024 * 1024;
  const CRITICAL_BYTE_LIMIT = 3 * 1024 * 1024;
  const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
  const recordBytes = value => JSON.stringify(value).length * 2;

  function isCriticalMetric(metrics) {
    if (!isObject(metrics)) return false;
    const source = String(metrics.source || "");
    if (["product-json-fetch", "product-page-html-fetch", "cart-validation", "purchase-flow"].includes(source)) return true;
    if (source === "page-comparison" && metrics.event === "stock-state-change") return true;
    if (source === "ajax-product-json" && (metrics.error || Number(metrics.status) >= 400)) return true;
    if (metrics.error || metrics.errorName || metrics.errorMessage || metrics.cartAddError ||
        metrics.cartVerified === false || metrics.stopped === true || metrics.failureStage) return true;
    return false;
  }

  function trimBucket(records, maxCount, maxBytes) {
    const result = Array.isArray(records) ? records.slice() : [];
    let bytes = result.reduce((sum, item) => sum + recordBytes(item), 2);
    while (result.length > maxCount || bytes > maxBytes) {
      const removed = result.shift();
      if (removed !== undefined) bytes -= recordBytes(removed);
    }
    return { records: result, bytes: Math.max(2, bytes) };
  }

  function appendToBucket(records, entry, maxCount, maxBytes, knownBytes) {
    const result = Array.isArray(records) ? records.slice() : [];
    result.push(entry);
    let bytes = Number.isFinite(knownBytes) && knownBytes >= 2
      ? knownBytes + recordBytes(entry)
      : result.reduce((sum, item) => sum + recordBytes(item), 2);
    while (result.length > maxCount || bytes > maxBytes) {
      const removed = result.shift();
      if (removed !== undefined) bytes -= recordBytes(removed);
    }
    return { records: result, bytes: Math.max(2, bytes) };
  }

  function partitionLegacyMetrics(records, existingCritical = []) {
    const normal = [];
    const critical = Array.isArray(existingCritical) ? existingCritical.slice() : [];
    for (const entry of Array.isArray(records) ? records : []) {
      (isCriticalMetric(entry?.metrics) ? critical : normal).push(entry);
    }
    const normalBucket = trimBucket(normal, NORMAL_LIMIT, NORMAL_BYTE_LIMIT);
    const criticalBucket = trimBucket(critical, CRITICAL_LIMIT, CRITICAL_BYTE_LIMIT);
    return {
      performanceMetrics: normalBucket.records,
      performanceMetricsBytes: normalBucket.bytes,
      criticalPerformanceMetrics: criticalBucket.records,
      criticalPerformanceMetricsBytes: criticalBucket.bytes,
      performanceMetricsSchemaVersion: SCHEMA_VERSION
    };
  }

  function appendMetric(storage, entry) {
    const base = storage && typeof storage === "object" ? storage : {};
    const migrated = base.performanceMetricsSchemaVersion === SCHEMA_VERSION
      ? {
          performanceMetrics: Array.isArray(base.performanceMetrics) ? base.performanceMetrics : [],
          performanceMetricsBytes: base.performanceMetricsBytes,
          criticalPerformanceMetrics: Array.isArray(base.criticalPerformanceMetrics) ? base.criticalPerformanceMetrics : [],
          criticalPerformanceMetricsBytes: base.criticalPerformanceMetricsBytes,
          performanceMetricsSchemaVersion: SCHEMA_VERSION
        }
      : partitionLegacyMetrics(base.performanceMetrics, base.criticalPerformanceMetrics);
    const critical = isCriticalMetric(entry?.metrics);
    if (critical) {
      const bucket = appendToBucket(migrated.criticalPerformanceMetrics, entry,
        CRITICAL_LIMIT, CRITICAL_BYTE_LIMIT, migrated.criticalPerformanceMetricsBytes);
      migrated.criticalPerformanceMetrics = bucket.records;
      migrated.criticalPerformanceMetricsBytes = bucket.bytes;
    } else {
      const bucket = appendToBucket(migrated.performanceMetrics, entry,
        NORMAL_LIMIT, NORMAL_BYTE_LIMIT, migrated.performanceMetricsBytes);
      migrated.performanceMetrics = bucket.records;
      migrated.performanceMetricsBytes = bucket.bytes;
    }
    return migrated;
  }

  function sanitizeMetricEntries(records) {
    return (Array.isArray(records) ? records : []).map(entry => {
      if (!isObject(entry) || !isObject(entry.metrics) || entry.metrics.source !== "product-json-fetch") return entry;
      const metrics = { ...entry.metrics };
      const hadLegacyBody = typeof metrics.responseBodyPreview === "string" && metrics.responseBodyPreview.length > 0;
      for (const key of ["requestUrl", "responseUrl", "responseBodyPreview", "errorName", "errorMessage"]) delete metrics[key];
      if (typeof metrics.error === "string") metrics.error = Boolean(metrics.error);
      if (hadLegacyBody && !metrics.responseBodyClass) metrics.responseBodyClass = "legacy-redacted";
      if (!metrics.errorClass && metrics.error) metrics.errorClass = "legacy-redacted";
      metrics.diagnosticPrivacyRedacted = true;
      return { ...entry, metrics };
    });
  }

  function mergeForExport(storage) {
    const base = storage && typeof storage === "object" ? storage : {};
    const migrated = base.performanceMetricsSchemaVersion === SCHEMA_VERSION
      ? {
          performanceMetrics: Array.isArray(base.performanceMetrics) ? base.performanceMetrics : [],
          criticalPerformanceMetrics: Array.isArray(base.criticalPerformanceMetrics) ? base.criticalPerformanceMetrics : []
        }
      : partitionLegacyMetrics(base.performanceMetrics, base.criticalPerformanceMetrics);
    return sanitizeMetricEntries([...migrated.performanceMetrics, ...migrated.criticalPerformanceMetrics]
      .sort((a, b) => Number(a?.at || 0) - Number(b?.at || 0)));
  }

  function summarize(storage) {
    const buckets = storage?.performanceMetricsSchemaVersion === SCHEMA_VERSION
      ? {
          performanceMetrics: Array.isArray(storage.performanceMetrics) ? storage.performanceMetrics : [],
          criticalPerformanceMetrics: Array.isArray(storage.criticalPerformanceMetrics) ? storage.criticalPerformanceMetrics : []
        }
      : partitionLegacyMetrics(storage?.performanceMetrics, storage?.criticalPerformanceMetrics);
    const normal = buckets.performanceMetrics.length;
    const critical = buckets.criticalPerformanceMetrics.length;
    return { normal, critical, total: normal + critical };
  }

  globalThis.MellojoyPerformanceLogUtils = Object.freeze({
    SCHEMA_VERSION, NORMAL_LIMIT, CRITICAL_LIMIT, NORMAL_BYTE_LIMIT, CRITICAL_BYTE_LIMIT,
    isCriticalMetric, trimBucket, partitionLegacyMetrics, appendMetric, sanitizeMetricEntries, mergeForExport, summarize
  });
})();