(() => {
  "use strict";
  // Only completed, still-fresh Product JSON may cross the monitor -> batch boundary.
  // In-flight monitor requests remain owned by the monitor gate and are aborted there.
  function adoptFreshCompletedPrefetches(entries, previousGeneration, nextGeneration, now, freshnessWindowMs) {
    const adopted = new Map();
    const currentTime = Number(now);
    const freshness = Number(freshnessWindowMs);
    if (!Number.isSafeInteger(previousGeneration) || !Number.isSafeInteger(nextGeneration) ||
        nextGeneration <= previousGeneration || !Number.isFinite(currentTime) ||
        !Number.isFinite(freshness) || freshness < 0 || !(entries instanceof Map)) return adopted;
    for (const [handle, entry] of entries) {
      const fetchedAt = Number(entry?.fetchedAt);
      if (typeof handle !== "string" || !handle || !entry || entry.generation !== previousGeneration ||
          !entry.product || typeof entry.product !== "object" || Array.isArray(entry.product) ||
          !Number.isFinite(fetchedAt) || fetchedAt <= 0 || fetchedAt > currentTime ||
          currentTime - fetchedAt > freshness) continue;
      adopted.set(handle, { ...entry, generation: nextGeneration });
    }
    return adopted;
  }
  globalThis.MellojoyProductJsonPrefetchUtils = Object.freeze({ adoptFreshCompletedPrefetches });
})();
