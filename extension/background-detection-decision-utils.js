(() => {
  "use strict";
  function normalizeMatchText(value) {
    return String(value || "").normalize("NFKC")
      .replace(/^mellojoy\s*[-–—:：]\s*/i, "")
      .replace(/【[^】]*】|\[[^\]]*\]/g, " ")
      .replace(/(?:A|B|D|Z)\d{3}(?:-\d{1,2})?/gi, " ")
      .toLocaleLowerCase("ja").replace(/[\s　·・‐‑–—]+/g, "");
  }
  // Failures before any cart add that can pass by themselves.
  const RECHECKABLE_KINDS = new Set([
    "product-data-unavailable", "availability-unknown", "sold-out", "cart-check-unavailable"
  ]);
  function canReevaluatePreflightSession(purchaseSession, senderTabId, cartAddAttemptLock = null, maxRetries = 2) {
    return Boolean(purchaseSession && purchaseSession.status === "stopped" &&
      purchaseSession.mode === "batch" && purchaseSession.preflightRetryEligible === true &&
      purchaseSession.cartAddAttempted !== true && !cartAddAttemptLock &&
      Number(purchaseSession.tabId) === Number(senderTabId) &&
      Number(purchaseSession.preflightRetryCount || 0) < Math.max(0, Number(maxRetries) || 0));
  }
  function isPreflightRetryMessageEligible(purchaseSession, message, cartAddAttemptLock = null) {
    if (!purchaseSession || !message || message.status !== "stopped" ||
        message.preflightRetryEligible !== true || message.cartAddAttempted !== false ||
        purchaseSession.mode !== "batch" || purchaseSession.status !== "adding-to-cart" ||
        purchaseSession.cartAddAttempted === true || cartAddAttemptLock) return false;
    const retryableKinds = RECHECKABLE_KINDS;
    const expectedCodes = (Array.isArray(purchaseSession.batchCandidates) ? purchaseSession.batchCandidates : [])
      .map(item => String(item?.code || "").trim().toUpperCase()).filter(Boolean);
    const byCode = new Map((Array.isArray(message.preflightFailureKinds) ? message.preflightFailureKinds : [])
      .map(item => [String(item?.code || "").trim().toUpperCase(), String(item?.failureKind || "")])
      .filter(([code]) => Boolean(code)));
    return expectedCodes.length > 0 && byCode.size === expectedCodes.length &&
      expectedCodes.every(code => retryableKinds.has(byCode.get(code)));
  }
  // A stop where every selected variant was sold out (and nothing was sent to the cart) is not final:
  // the background re-checks the same variants with fresh product data after this pause.
  const SOLD_OUT_RECHECK_MS = 3000;
  const MAX_RECHECK_MS = 30000;
  function isSoldOutOnlyFailure(failureKinds) {
    const kinds = Array.isArray(failureKinds) ? failureKinds : [];
    return kinds.length > 0 && kinds.every(item => String(item?.failureKind || "") === "sold-out");
  }
  function isRecheckableFailure(failureKinds) {
    const kinds = Array.isArray(failureKinds) ? failureKinds : [];
    return kinds.length > 0 && kinds.every(item => RECHECKABLE_KINDS.has(String(item?.failureKind || "")));
  }
  // Sold out: a fixed short pause. Shop data unavailable: 6, 12, 24, then 30 s, to go easy on the shop.
  function recheckDelayMs(session) {
    if (session?.dataRecheck !== true) return SOLD_OUT_RECHECK_MS;
    const count = Math.min(10, Math.max(1, Number(session.transientRecheckCount) || 1));
    return Math.min(MAX_RECHECK_MS, SOLD_OUT_RECHECK_MS * 2 ** count);
  }
  function isSoldOutRecheckSession(purchaseSession, senderTabId, cartAddAttemptLock = null, now = Date.now()) {
    return Boolean(purchaseSession && purchaseSession.status === "stopped" &&
      purchaseSession.mode === "batch" && purchaseSession.preflightRetryEligible === true &&
      purchaseSession.cartAddAttempted !== true &&
      !cartAddAttemptLock && Number(purchaseSession.tabId) === Number(senderTabId) &&
      ((purchaseSession.soldOutRecheck === true && isSoldOutOnlyFailure(purchaseSession.preflightFailureKinds)) ||
        (purchaseSession.dataRecheck === true && isRecheckableFailure(purchaseSession.preflightFailureKinds))) &&
      Number(now) - Number(purchaseSession.preflightRetryAt || 0) >= recheckDelayMs(purchaseSession));
  }
  // How a shop page entry was matched to a selected product. Only "variant-id" and "code" say
  // something about the selected variant itself; "parent-code" and "name" only identify the product.
  function candidateMatchMode(page, candidate, parentCode) {
    const detectedVariantId = Number(page.variantId) || null;
    const registeredVariantId = Number(candidate.variantId) || null;
    if (detectedVariantId && registeredVariantId && detectedVariantId === registeredVariantId) return "variant-id";
    if (page.code && page.code === candidate.code) {
      // Same code but a different Variant ID is an identity conflict: never matched.
      return detectedVariantId && registeredVariantId ? "" : "code";
    }
    // A listing card for the parent product often links to one default variant (?variant=…),
    // which says nothing about the selected variant. The product data pre-check decides by Variant ID.
    if (page.code && parentCode && page.code === parentCode) return "parent-code";
    if (page.code) return "";
    return detectedVariantId && registeredVariantId ? "" : "name";
  }
  function decideDetectionAction({
    items = [], candidates = [], prioritySlots = [], variantMappings = {},
    purchaseSession = { status: "idle" }, detectionOnlyMode = false,
    senderTabId = null, now = () => Date.now(), allowPreflightRetry = false,
    allowSoldOutRecheck = false, excludeCandidateCodes = []
  } = {}) {
    const parentOf = item => item?.parentCode || "";
    const matchesCandidate = (page, candidate) => {
      const mode = candidateMatchMode(page, candidate, parentOf(candidate));
      if (mode !== "name") return mode;
      const wantedNames = [candidate.name, candidate.parentName,
        ...(Array.isArray(candidate.productTitleAliases) ? candidate.productTitleAliases : [])]
        .map(normalizeMatchText).filter(value => value.length >= 4);
      const seen = normalizeMatchText(page.name);
      return seen.length >= 5 && wantedNames.some(wanted =>
        seen.includes(wanted) || wanted.includes(seen)) ? "name" : "";
    };
    // opening-product sessions from older versions are never handed to the old DOM purchase path,
    // which skips the strict product data / Variant ID preflight; they are stopped safely.
    if (purchaseSession.status === "opening-product" &&
        purchaseSession.tabId === senderTabId) {
      return { kind: "legacy-stop" };
    }
    const retryableStoppedSession = (allowPreflightRetry === true &&
      canReevaluatePreflightSession(purchaseSession, senderTabId, null, 2)) ||
      (allowSoldOutRecheck === true && isSoldOutRecheckSession(purchaseSession, senderTabId, null, now()));
    if (purchaseSession.status !== "idle" && !retryableStoppedSession) return { kind: "none" };
    const excludedCodes = new Set((Array.isArray(excludeCandidateCodes) ? excludeCandidateCodes : [])
      .map(code => String(code || "").trim().toUpperCase()).filter(Boolean));
    const selectedCodes = prioritySlots
      .map(slot => typeof slot === "string" ? slot : slot?.variantCode)
      .filter(Boolean);
    const priorityCandidates = selectedCodes
      .filter(code => !excludedCodes.has(String(code).trim().toUpperCase()))
      .map(code => candidates.find(item => item.code === code))
      .filter(item => item && item.status !== "コード不一致" &&
        !candidates.some(other => other.code !== item.code && parentOf(other) === item.code))
      .map(item => {
        const inferredParentCode = parentOf(item) ||
          (String(item.code || "").match(/^((?:A|B|D|Z)\d{3})-\d{1,2}$/)?.[1] || "");
        const parentCandidate = inferredParentCode
          ? candidates.find(other => other.code === inferredParentCode)
          : null;
        return {
          ...item,
          parentCode: inferredParentCode,
          parentName: parentCandidate?.name || "",
          registeredProductUrl: String(item.productUrl || item.registeredProductUrl || item.url || ""),
          productTitleAliases: parentCandidate?.name ? [parentCandidate.name] : [],
          learnedVariantId: Number(item.variantId) ? null : (Number(variantMappings?.[item.code]?.variantId) || null)
        };
      });
    const matchingStartedAt = now();
    const matches = [];
    const variantConflicts = [];
    const listingItems = items.filter(item =>
      item.isProductPage !== true &&
      String(item.url || "").startsWith("https://www.mellojoyjapan.com/products/"));
    for (let index = 0; index < priorityCandidates.length; index++) {
      const candidate = priorityCandidates[index];
      let matchMode = "";
      const page = listingItems.find(item => (matchMode = matchesCandidate(item, candidate)) !== "");
      if (!page) {
        const conflict = listingItems.find(item => item.code && item.code === candidate.code &&
          Number(item.variantId) && Number(candidate.variantId) && Number(item.variantId) !== Number(candidate.variantId));
        if (conflict) variantConflicts.push({
          code: candidate.code, detectedVariantId: Number(conflict.variantId), registeredVariantId: Number(candidate.variantId)
        });
      }
      if (page) matches.push({
        candidate: {
          ...candidate,
          parentCode: parentOf(candidate),
          detectionMatchMode: matchMode,
          detectedProductCode: String(page.code || ""),
          variantName: candidate.variantName || (matchMode === "parent-code" ? "" : page.variantName) || "",
          // A parent card's ?variant= link is only the shop's default variant, never the selected one.
          variantId: Number(candidate.variantId ||
            (matchMode === "parent-code" ? 0 : page.variantId)) || null
        },
        page, priorityIndex: index
      });
    }
    matches.sort((a, b) => a.priorityIndex - b.priorityIndex);
    const uniqueMatches = [...new Map(matches.map(match => [match.candidate.code, match])).values()];
    const candidateMatchingMs = Math.max(0, now() - matchingStartedAt);
    const diagnostics = {
      selectedPriorityCodes: selectedCodes,
      priorityCandidateCodes: priorityCandidates.map(candidate => candidate.code),
      detectedProductCodes: [...new Set(items
        .filter(item => item?.isProductPage !== true &&
          String(item.url || "").startsWith("https://www.mellojoyjapan.com/products/"))
        .map(item => String(item.code || "").trim()).filter(Boolean))],
      matchedCandidateCodes: uniqueMatches.map(match => match.candidate.code),
      variantConflicts,
      priorityCandidatePurchaseFlags: priorityCandidates.map(candidate => ({
        code: candidate.code, enabledForPurchase: typeof candidate.enabledForPurchase === "boolean" ? candidate.enabledForPurchase : null
      }))
    };
    if (detectionOnlyMode) {
      return {
        kind: "detection-only", candidateMatchingMs, diagnostics,
        batchCandidates: uniqueMatches.map(match => ({
          ...match.candidate,
          url: match.page.url,
          variantId: Number(match.candidate.variantId) || null,
          detectedState: match.page.state,
          inventoryGate: "not-checked"
        }))
      };
    }
    // The page's stock label can read unknown depending on theme and render timing.
    // Only an explicit sold-out is excluded; unknown goes on to the fresh product data preflight before buying.
    // Nothing is added to the cart unless the product data confirms the selected variant is available=true.
    const preflightMatches = uniqueMatches.filter(match => match.page.state !== "sold-out");
    if (!preflightMatches.length) return {
      kind: "none", candidateMatchingMs,
      reasonCode: uniqueMatches.length ? "all-matched-products-explicitly-sold-out" :
        (priorityCandidates.length ? "no-selected-product-match" : "no-priority-candidates"),
      diagnostics
    };
    return {
      kind: "batch-start", candidateMatchingMs, matches: preflightMatches, diagnostics,
      batchCandidates: preflightMatches.map(match => ({
        ...match.candidate,
        url: match.page.url,
        variantId: Number(match.candidate.variantId) || null,
        detectedState: match.page.state,
        inventoryDetectedAt: Number(match.page.firstDetectedAt || match.page.detectedAt) || Number(now())
      }))
    };
  }
  globalThis.MellojoyBackgroundDetectionDecisionUtils = Object.freeze({
    decideDetectionAction, canReevaluatePreflightSession, isPreflightRetryMessageEligible,
    isSoldOutRecheckSession, isSoldOutOnlyFailure, isRecheckableFailure, recheckDelayMs, candidateMatchMode, SOLD_OUT_RECHECK_MS
  });
})();
