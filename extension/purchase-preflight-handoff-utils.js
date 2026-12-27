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

  function selectPriorityDetectionTargets(items, prioritySlots, parseHandle, observedAt = Date.now(), maxTargets = 3) {
    if (typeof parseHandle !== "function") return [];
    const rankByCode = new Map();
    for (const [index, slot] of (Array.isArray(prioritySlots) ? prioritySlots : []).entries()) {
      const values = typeof slot === "string" ? [slot] : [slot?.variantCode, slot?.groupCode];
      for (const value of values) {
        const code = String(value || "").trim().toUpperCase();
        if (code && (!rankByCode.has(code) || index + 1 < rankByCode.get(code))) rankByCode.set(code, index + 1);
      }
    }
    const candidates = (Array.isArray(items) ? items : [])
      .filter(item => item && item.isProductPage !== true && item.state !== "sold-out" &&
        rankByCode.has(String(item.code || "").trim().toUpperCase()))
      .sort((a, b) => rankByCode.get(String(a.code || "").trim().toUpperCase()) -
        rankByCode.get(String(b.code || "").trim().toUpperCase()));
    const targets = new Map();
    const limit = Math.max(1, Math.min(3, Number(maxTargets) || 3));
    for (const item of candidates) {
      const code = String(item.code || "").trim().toUpperCase();
      const handle = parseHandle(item.url);
      if (!handle || targets.has(handle)) continue;
      targets.set(handle, {
        handle,
        code,
        url: String(item.url || ""),
        priorityRank: rankByCode.get(code),
        observedAt: Number(observedAt) || Number(item.detectedAt) || 0
      });
      if (targets.size >= limit) break;
    }
    return [...targets.values()];
  }

  // A selected candidate can appear in repeated 1-second HTML/DOM observations.
  // Keep one post-detection request per Handle until the purchase handoff decides
  // whether it is fresh; stale entries must fall back to a new purchase preflight,
  // not trigger another speculative GET on every repeated observation.
  function shouldStartPostDetectionPreflight(existing) {
    return !existing || existing.controller?.signal?.aborted === true;
  }


  function matchesBatchPurchaseSession(session, entry, parseHandle, officialOrigin = "https://www.mellojoyjapan.com") {
    if (!session || session.status !== "adding-to-cart" || session.mode !== "batch" ||
        !String(session.sessionId || "") || !Number.isFinite(Number(session.startedAt)) ||
        Number(session.startedAt) <= 0 || session.tabId === null || session.tabId === undefined ||
        !Number.isInteger(Number(session.tabId)) ||
        Number(session.tabId) < 0 || typeof parseHandle !== "function") return false;
    try {
      const source = new URL(String(session.sourceUrl || ""));
      if (source.origin !== officialOrigin || source.pathname !== "/") return false;
    } catch { return false; }
    const code = String(entry?.productCode || "");
    const handle = String(entry?.handle || "");
    if (!code || !handle || !Array.isArray(session.batchCandidates)) return false;
    return session.batchCandidates.some(candidate => {
      // A listing card often shows only the parent code (Z001) while the selected variant is Z001-1.
      // The request belongs to the candidate if that very card produced the match; the Handle must
      // still be identical, and the Variant ID is checked against the product data as always.
      const foundByParentCard = candidate?.detectionMatchMode === "parent-code" &&
        String(candidate?.detectedProductCode || "") === code;
      if (String(candidate?.code || "") !== code && !foundByParentCard) return false;
      const url = candidate?.url || candidate?.productUrl || candidate?.registeredProductUrl || "";
      try { return parseHandle(url) === handle; } catch { return false; }
    });
  }


  function canPrefetchForRetryableStoppedSession(session, entry, maxRetries = 2, officialOrigin = "https://www.mellojoyjapan.com") {
    if (!session || session.status !== "stopped" || session.mode !== "batch" ||
        session.preflightRetryEligible !== true || session.cartAddAttempted === true ||
        !String(session.sessionId || "") || !Number.isFinite(Number(session.startedAt)) ||
        Number(session.startedAt) <= 0 || session.tabId === null || session.tabId === undefined ||
        !Number.isInteger(Number(session.tabId)) ||
        Number(session.preflightRetryCount || 0) >= Math.max(0, Number(maxRetries) || 0)) return false;
    try {
      const source = new URL(String(session.sourceUrl || ""));
      if (source.origin !== officialOrigin || source.pathname !== "/") return false;
    } catch { return false; }
    const code = String(entry?.productCode || "").trim().toUpperCase();
    const handle = String(entry?.handle || "");
    if (!code || !handle) return false;
    const attempted = Array.isArray(session.preflightAttemptedCandidateCodes)
      ? session.preflightAttemptedCandidateCodes
      : (Array.isArray(session.batchCandidates) ? session.batchCandidates.map(item => item?.code) : []);
    return !attempted.some(value => String(value || "").trim().toUpperCase() === code);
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
    if (entry.state === "pending") {
      return currentTime >= requestStartedAt && currentTime - requestStartedAt <= maxAge;
    }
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
    selectPriorityDetectionTargets,
    shouldStartPostDetectionPreflight,
    canHandoff,
    matchesBatchPurchaseSession,
    canPrefetchForRetryableStoppedSession,
    canUseCompletedResult
  });
})();
