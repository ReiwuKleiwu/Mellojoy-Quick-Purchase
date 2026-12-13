(() => {
  "use strict";
  function summarizeCheckoutArrivalRows(records = []) {
    const sessions = new Map();
    const conflicts = new Set();
    let incompleteRows = 0;
    let duplicateRows = 0;
    for (const row of Array.isArray(records) ? records : []) {
      if (row?.source !== "checkout-progress" || row?.stage !== "checkout-arrived") continue;
      const parseNumber = value => value === null || value === undefined || value === "" ? Number.NaN : Number(value);
      const sessionStartedAt = parseNumber(row.purchaseSessionStartedAt);
      const batchCountValue = parseNumber(row.batchCount);
      const batchCount = Math.trunc(batchCountValue);
      const duration = parseNumber(row.detectionToCheckoutMs);
      if (!Number.isFinite(sessionStartedAt) || sessionStartedAt <= 0 ||
          !Number.isInteger(batchCountValue) || !Number.isInteger(batchCount) || batchCount < 1 || batchCount > 3 ||
          !Number.isFinite(duration) || duration < 0) {
        incompleteRows += 1;
        continue;
      }
      const key = String(sessionStartedAt);
      const previous = sessions.get(key);
      if (!previous) sessions.set(key, { sessionStartedAt, batchCount, detectionToCheckoutMs: duration });
      else if (previous.batchCount === batchCount && previous.detectionToCheckoutMs === duration) duplicateRows += 1;
      else conflicts.add(key);
    }
    for (const key of conflicts) sessions.delete(key);
    const groups = {};
    for (const count of [1, 2, 3]) {
      const samples = [...sessions.values()].filter(item => item.batchCount === count)
        .map(item => item.detectionToCheckoutMs).sort((a, b) => a - b);
      const middle = Math.floor(samples.length / 2);
      const medianMs = samples.length === 0 ? null : samples.length % 2
        ? samples[middle] : (samples[middle - 1] + samples[middle]) / 2;
      groups[count] = { sampleCount: samples.length, medianMs,
        maxMs: samples.length ? samples.at(-1) : null, minMs: samples.length ? samples[0] : null };
    }
    return {
      metric: "detectionToCheckoutMs",
      sampleBoundary: "first product detection to official Checkout page arrival",
      groups, duplicateRows, incompleteRows,
      conflictingSessionsExcluded: conflicts.size,
      sampleThresholdReached: [1, 2, 3].every(count => groups[count].sampleCount >= 3),
      comparabilityNote: "sample counts are grouped by item count only; confirm same sale date, products, extension version, and site/network conditions before treating runs as a controlled comparison"
    };
  }
  globalThis.MellojoyPurchaseFlowKpiSummaryUtils = Object.freeze({ summarizeCheckoutArrivalRows });
})();
