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
  function prioritizeSnapshotTasks(tasks, prioritySlots = []) {
    const slots = Array.isArray(prioritySlots) ? prioritySlots : [];
    const rankFor = item => {
      const code = String(item?.productCode || item?.code || "").trim().toUpperCase();
      if (!code) return null;
      const index = slots.findIndex(slot => {
        const selectedCode = typeof slot === "string" ? slot : slot?.variantCode;
        return String(selectedCode || "").trim().toUpperCase() === code;
      });
      return index >= 0 ? index + 1 : null;
    };
    return (Array.isArray(tasks) ? tasks : [])
      .map((task, index) => ({ task, index, rank: rankFor(task) }))
      .sort((a, b) => (a.rank ?? 4) - (b.rank ?? 4) || a.index - b.index)
      .map(({ task, rank }) => ({ ...task, priorityRank: rank }));
  }
  globalThis.MellojoyProductJsonPrefetchCacheUtils = Object.freeze({ retagFreshEntries, prioritizeSnapshotTasks });
})();
