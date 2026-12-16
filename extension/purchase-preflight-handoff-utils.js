(() => {
  "use strict";

  function selectedCodes(prioritySlots = []) {
    const codes = new Set();
    for (const slot of Array.isArray(prioritySlots) ? prioritySlots : []) {
      const values = typeof slot === "string" ? [slot] : [slot?.variantCode, slot?.groupCode];
      for (const value of values) {
        const code = String(value || "").trim().toUpperCase();
        if (code) codes.add(code);
      }
    }
    return codes;
  }

  function isPriorityItem(item, prioritySlots = []) {
    const code = String(item?.code || "").trim().toUpperCase();
    return Boolean(code && selectedCodes(prioritySlots).has(code));
  }

  function selectAvailablePriorityTargets(items, prioritySlots, parseHandle, observedAt = Date.now()) {
    if (typeof parseHandle !== "function") return [];
    const codes = selectedCodes(prioritySlots);
    const targets = new Map();
    for (const item of Array.isArray(items) ? items : []) {
      if (!item || item.isProductPage === true || item.state !== "available") continue;
      const code = String(item.code || "").trim().toUpperCase();
      if (!code || !codes.has(code)) continue;
      const handle = parseHandle(item.url);
      if (!handle || targets.has(handle)) continue;
      targets.set(handle, {
        handle,
        code,
        url: String(item.url || ""),
        observedAt: Number(item.detectedAt) || Number(observedAt) || 0
      });
    }
    return [...targets.values()];
  }

  function canHandoff(entry, inventoryDetectedAt, now = Date.now(), freshnessWindowMs = 5000) {
    const detectedAt = Number(inventoryDetectedAt);
    const currentTime = Number(now);
    const maxAge = Number(freshnessWindowMs);
    const requestStartedAt = Number(entry?.requestStartedAt);
    if (!entry?.purchasePreflight || !Number.isFinite(detectedAt) || detectedAt <= 0 ||
        !Number.isFinite(currentTime) || !Number.isFinite(maxAge) || maxAge < 0 ||
        !Number.isFinite(requestStartedAt) || requestStartedAt < detectedAt ||
        entry.controller?.signal?.aborted === true) return false;
    if (entry.state === "pending") return true;
    if (entry.state === "completed") {
      const fetchedAt = Number(entry.result?.fetchedAt);
      return entry.result?.ok === true && Number.isFinite(fetchedAt) &&
        fetchedAt >= detectedAt && currentTime >= fetchedAt && currentTime - fetchedAt <= maxAge;
    }
    if (entry.state === "failed") {
      const failedAt = Number(entry.result?.failedAt);
      return entry.result?.ok === false && Number.isFinite(failedAt) &&
        failedAt >= detectedAt && currentTime >= failedAt && currentTime - failedAt <= maxAge &&
        entry.result?.error?.name !== "AbortError";
    }
    return false;
  }

  function canUseCompletedResult(entry, inventoryDetectedAt, now = Date.now(), freshnessWindowMs = 5000) {
    if (entry?.state !== "completed" || !canHandoff(entry, inventoryDetectedAt, now, freshnessWindowMs)) return false;
    const fetchedAt = Number(entry.result?.fetchedAt);
    return Number.isFinite(fetchedAt) && fetchedAt >= Number(inventoryDetectedAt);
  }

  globalThis.MellojoyPurchasePreflightHandoffUtils = Object.freeze({
    isPriorityItem,
    selectAvailablePriorityTargets,
    canHandoff,
    canUseCompletedResult
  });
})();
