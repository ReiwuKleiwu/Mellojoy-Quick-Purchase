(() => {
  "use strict";
  function normalizeMatchText(value) {
    return String(value || "").normalize("NFKC")
      .replace(/^mellojoy\s*[-–—:：]\s*/i, "")
      .replace(/【[^】]*】|\[[^\]]*\]/g, " ")
      .replace(/(?:A|B|D|Z)\d{3}(?:-\d{1,2})?/gi, " ")
      .toLocaleLowerCase("ja").replace(/[\s　·・‐‑–—]+/g, "");
  }
  function decideDetectionAction({
    items = [], candidates = [], prioritySlots = [], variantMappings = {},
    purchaseSession = { status: "idle" }, detectionOnlyMode = false,
    senderTabId = null, now = () => Date.now()
  } = {}) {
    const parentOf = item => item?.parentCode || "";
    const matchesCandidate = (page, candidate) => {
      const detectedVariantId = Number(page.variantId) || null;
      const registeredVariantId = Number(candidate.variantId) || null;
      if (detectedVariantId && registeredVariantId) return detectedVariantId === registeredVariantId;
      if (page.code) return page.code === candidate.code || page.code === parentOf(candidate);
      const wantedNames = [candidate.name, candidate.parentName,
        ...(Array.isArray(candidate.productTitleAliases) ? candidate.productTitleAliases : [])]
        .map(normalizeMatchText).filter(value => value.length >= 4);
      const seen = normalizeMatchText(page.name);
      return seen.length >= 5 && wantedNames.some(wanted =>
        seen.includes(wanted) || wanted.includes(seen));
    };
    if (!detectionOnlyMode && purchaseSession.status === "opening-product" &&
        purchaseSession.tabId === senderTabId) {
      const candidate = candidates.find(item => item.code === purchaseSession.code);
      if (!candidate || candidate.status === "コード不一致") return { kind: "none" };
      const productPage = items.find(item => item.isProductPage && matchesCandidate(item, candidate));
      if (!productPage) return { kind: "none" };
      return {
        kind: "legacy-start", productPage,
        readyCandidate: {
          ...candidate,
          parentCode: parentOf(candidate),
          registeredProductUrl: String(candidate.productUrl || candidate.registeredProductUrl || candidate.url || ""),
          variantName: candidate.variantName || productPage.variantName || ""
        }
      };
    }
    if (purchaseSession.status !== "idle") return { kind: "none" };
    const selectedCodes = prioritySlots
      .map(slot => typeof slot === "string" ? slot : slot?.variantCode)
      .filter(Boolean);
    const priorityCandidates = selectedCodes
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
    for (let index = 0; index < priorityCandidates.length; index++) {
      const candidate = priorityCandidates[index];
      const page = items.find(item =>
        item.isProductPage !== true &&
        String(item.url || "").startsWith("https://www.mellojoyjapan.com/products/") &&
        matchesCandidate(item, candidate)
      );
      if (page) matches.push({
        candidate: {
          ...candidate,
          parentCode: parentOf(candidate),
          detectedProductCode: String(page.code || ""),
          variantName: candidate.variantName || page.variantName || "",
          variantId: Number(candidate.variantId || page.variantId) || null
        },
        page, priorityIndex: index
      });
    }
    matches.sort((a, b) => a.priorityIndex - b.priorityIndex);
    const uniqueMatches = [...new Map(matches.map(match => [match.candidate.code, match])).values()];
    const candidateMatchingMs = Math.max(0, now() - matchingStartedAt);
    if (detectionOnlyMode) {
      return {
        kind: "detection-only", candidateMatchingMs,
        batchCandidates: uniqueMatches.map(match => ({
          ...match.candidate,
          url: match.page.url,
          variantId: Number(match.candidate.variantId || match.page.variantId) || null,
          detectedState: match.page.state,
          inventoryGate: "not-checked"
        }))
      };
    }
    const inStockMatches = uniqueMatches.filter(match => match.page.state === "available");
    if (!inStockMatches.length) return { kind: "none", candidateMatchingMs };
    return {
      kind: "batch-start", candidateMatchingMs, matches: inStockMatches,
      batchCandidates: inStockMatches.map(match => ({
        ...match.candidate,
        url: match.page.url,
        variantId: Number(match.candidate.variantId || match.page.variantId) || null,
        detectedState: match.page.state,
        inventoryDetectedAt: Number(match.page.detectedAt || match.page.observedAt) || Number(now())
      }))
    };
  }
  globalThis.MellojoyBackgroundDetectionDecisionUtils = Object.freeze({ decideDetectionAction });
})();
