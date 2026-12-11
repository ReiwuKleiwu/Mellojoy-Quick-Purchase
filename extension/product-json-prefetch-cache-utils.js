(() => {
  function retagFreshEntries(cache, previousGeneration, nextGeneration, now, freshnessWindowMs) {
    if (!(cache instanceof Map)) return 0;
    const currentTime = Number(now);
    const maxAge = Number(freshnessWindowMs);
    if (!Number.isFinite(currentTime) || !Number.isFinite(maxAge) || maxAge < 0) {
      cache.clear();
      return 0;
    }
    let retained = 0;
    for (const [handle, entry] of cache) {
      const fetchedAt = Number(entry?.fetchedAt);
      const age = currentTime - fetchedAt;
      const valid = entry?.generation === previousGeneration &&
        entry?.product && typeof entry.product === "object" &&
        Number.isFinite(fetchedAt) && age >= 0 && age <= maxAge;
      if (!valid) {
        cache.delete(handle);
        continue;
      }
      cache.set(handle, { ...entry, generation: nextGeneration });
      retained += 1;
    }
    return retained;
  }
  globalThis.MellojoyProductJsonPrefetchCacheUtils = Object.freeze({ retagFreshEntries });
})();
