(() => {
  "use strict";
  function buildSeriesEntries(candidates, productSeries = []) {
    const entries = new Map((Array.isArray(productSeries) ? productSeries : [])
      .filter(entry => entry?.code).map(entry => [entry.code, entry]));
    for (const candidate of Array.isArray(candidates) ? candidates : []) {
      const parent = candidate.parentCode || candidate.code;
      if (candidate.parentCode && !entries.has(parent)) {
        entries.set(parent, {
          code: parent,
          name: String(candidate.name || "").replace(/\s+[A-Z]?\d{3}-\d+$/, ""),
          inferred: true
        });
      }
    }
    return entries;
  }
  function resolveSeriesImage(code, candidates) {
    const list = Array.isArray(candidates) ? candidates : [];
    const parentCandidate = new Map(list.map(candidate => [candidate.code, candidate])).get(code);
    if (parentCandidate?.imageUrl) return parentCandidate.imageUrl;
    return list.find(candidate => candidate.parentCode === code && candidate.imageUrl)?.imageUrl || "";
  }
  function buildBranchOptions(parentCode, candidates, currentCode) {
    const prefix = parentCode + "-";
    const used = new Set((Array.isArray(candidates) ? candidates : [])
      .filter(candidate => candidate.parentCode === parentCode || String(candidate.code || "").startsWith(prefix))
      .map(candidate => Number(String(candidate.code || "").split("-").at(-1)))
      .filter(Number.isInteger));
    const currentSuffix = String(currentCode || "").startsWith(prefix)
      ? Number(String(currentCode).slice(prefix.length)) : 0;
    const options = Array.from({ length: 20 }, (_, index) => index + 1)
      .filter(number => !used.has(number) || number === currentSuffix);
    return {
      options,
      usedNumbers: [...used],
      currentSuffix,
      selectedValue: currentSuffix && options.includes(currentSuffix) ? String(currentSuffix) : ""
    };
  }
  function findCandidateMatches(query, candidates, discoveryUtils) {
    const terms = String(query || "").split(/\s+/)
      .map(value => discoveryUtils.normalizeKeyword(value)).filter(value => value.length >= 2);
    return (Array.isArray(candidates) ? candidates : []).filter(candidate => terms.some(term =>
      discoveryUtils.normalizeKeyword(candidate.code).includes(term) ||
      discoveryUtils.normalizeName(candidate.name).includes(term)
    )).slice(0, 8);
  }
  function buildNewCandidate({ code, name, parentCode = "", item, priority, isOfficialImageUrl, normalizeProductUrl }) {
    const productUrl = typeof normalizeProductUrl === "function" ? normalizeProductUrl(item?.url) : "";
    const candidate = {
      code, name, ...(parentCode ? { parentCode } : {}),
      productUrl, productTitle: item.productTitle || item.name,
      status: "未確認", enabledForPurchase: false, priority
    };
    if (item.imageUrl && typeof isOfficialImageUrl === "function" && isOfficialImageUrl(item.imageUrl)) {
      candidate.imageUrl = item.imageUrl;
      candidate.thumbnailSource = "official-discovery";
    }
    return candidate;
  }
  globalThis.MellojoyPopupDiscoveryUtils = Object.freeze({
    buildSeriesEntries, resolveSeriesImage, buildBranchOptions,
    findCandidateMatches, buildNewCandidate
  });
})();
