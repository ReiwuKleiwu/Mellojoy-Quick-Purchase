(() => {
  "use strict";
  function selectedCodes(prioritySlots) {
    return (Array.isArray(prioritySlots) ? prioritySlots : [])
      .map(slot => typeof slot === "string" ? slot : slot?.variantCode)
      .map(value => String(value || "").trim().toUpperCase())
      .filter(Boolean)
      .slice(0, 3);
  }
  function selectPostDetectionPrefetchTasks(items, prioritySlots, observedAt, parseHandle) {
    const detectedAt = Number(observedAt);
    if (!Number.isFinite(detectedAt) || detectedAt <= 0 || typeof parseHandle !== "function") return [];
    const sourceItems = Array.isArray(items) ? items : [];
    const tasks = [], seenHandles = new Set();
    const codes = selectedCodes(prioritySlots);
    for (let slotIndex = 0; slotIndex < codes.length; slotIndex += 1) {
      const code = codes[slotIndex];
      const item = sourceItems.find(value =>
        value?.isProductPage !== true &&
        String(value?.code || "").trim().toUpperCase() === code &&
        value?.state === "available" && value?.available === true &&
        /^https:\/\/www\.mellojoyjapan\.com\/products\//.test(String(value?.url || ""))
      );
      if (!item) continue;
      const handle = parseHandle(item.url, "https://www.mellojoyjapan.com");
      if (!handle || seenHandles.has(handle)) continue;
      seenHandles.add(handle);
      tasks.push({ code, handle, item, detectedAt, priorityRank: slotIndex + 1 });
    }
    return tasks;
  }
  function canReusePostDetectionPrefetch(entry, handle, inventoryDetectedAt) {
    const detectedAt = Number(inventoryDetectedAt);
    return Boolean(entry && entry.handle === handle &&
      Number.isFinite(detectedAt) && detectedAt > 0 &&
      Number(entry.detectedAt) > 0 && Number(entry.detectedAt) <= detectedAt &&
      Number(entry.startedAt) >= detectedAt &&
      (entry.state === "pending" || entry.state === "completed" || entry.state === "failed"));
  }
  globalThis.MellojoyDetectionProductJsonPrefetchUtils = Object.freeze({
    selectedCodes, selectPostDetectionPrefetchTasks, canReusePostDetectionPrefetch
  });
})();