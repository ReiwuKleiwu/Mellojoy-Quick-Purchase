(() => {
  "use strict";
  function hasFreshDetectionSourcePair(snapshots, now = Date.now(), ttlMs = 2600) {
    const freshSources = new Set((snapshots || [])
      .filter(snapshot => snapshot && Number.isFinite(snapshot.observedAt) &&
        now - snapshot.observedAt >= 0 && now - snapshot.observedAt <= ttlMs)
      .map(snapshot => snapshot.source));
    return freshSources.has("homepage") && freshSources.has("collection");
  }
  function mergeDetectionSnapshots(snapshots, now = Date.now(), ttlMs = 2600) {
    const merged = new Map();
    for (const snapshot of snapshots || []) {
      if (!snapshot || !["homepage", "collection", "collection-json", "page-state"].includes(snapshot.source) ||
          !Number.isFinite(snapshot.observedAt) || now - snapshot.observedAt < 0 ||
          now - snapshot.observedAt > ttlMs) continue;
      for (const item of Array.isArray(snapshot.items) ? snapshot.items : []) {
        const code = String(item?.code || "").trim().toUpperCase();
        let pathname = "";
        try { pathname = new URL(String(item?.url || "")).pathname; } catch {}
        const identity = code ? "code:" + code : pathname ? "url:" + pathname : "";
        if (!identity) continue;
        const previous = merged.get(identity);
        const firstDetectedAt = previous
          ? Math.min(Number(previous.firstDetectedAt) || previous.observedAt, snapshot.observedAt)
          : snapshot.observedAt;
        if (!previous || snapshot.observedAt > previous.observedAt) {
          merged.set(identity, {
            item: { ...item, detectedAt: snapshot.observedAt, firstDetectedAt },
            observedAt: snapshot.observedAt,
            firstDetectedAt
          });
        } else {
          previous.firstDetectedAt = firstDetectedAt;
          previous.item = { ...previous.item, firstDetectedAt };
          if (snapshot.observedAt === previous.observedAt && previous.item.state !== item.state) {
            // If pages disagree on stock at the same moment, fall back to unknown and let the product data decide.
            previous.item = { ...previous.item, state: "unknown", available: false };
          }
        }
      }
    }
    return [...merged.values()].map(entry => entry.item);
  }
  globalThis.MellojoyDetectionAggregationUtils = Object.freeze({
    hasFreshDetectionSourcePair, mergeDetectionSnapshots
  });
})();
