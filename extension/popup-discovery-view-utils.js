(() => {
  "use strict";
  function buildDiscoveryCardViewModel(item, candidates, discoveryUtils) {
    const assessment = discoveryUtils.assessCatalogCandidate(item, candidates);
    const keywordNote = Array.isArray(item?.matchedKeywords) && item.matchedKeywords.length
      ? " / matched keywords: " + item.matchedKeywords.join(", ") : "";
    const stateLabel = item?.state === "available" ? "In-stock display detected"
      : item?.state === "sold-out" ? "Sold-out display detected" : "Stock state undetermined";
    let evidenceText;
    let evidenceRisk;
    if (assessment.codeConflicts.length) {
      evidenceText = "Needs review: the same product code is registered under a different URL (" +
        assessment.codeConflicts.map(match => match.candidate.code + " · " + match.candidate.name).join(" / ") +
        "). New registration is not possible until the code is checked.";
      evidenceRisk = "code-conflict";
    } else if (assessment.nameMatches.length) {
      evidenceText = "Existing product with matching name (" +
        assessment.nameMatches.map(match => match.candidate.code + " · " + match.candidate.name).join(" / ") +
        "). The official URL differs, so check whether it is the same product.";
      evidenceRisk = "possible-duplicate";
    } else {
      evidenceText = (item?.code ? "Product code obtained" : "Product code unverified") +
        (discoveryUtils.normalizeProductUrl(item?.url) ? " / Japanese official product URL verified" : " / official product URL unverified");
      evidenceRisk = "new";
    }
    return {
      linkText: (item?.code || "SKU unverified") + " · " + (item?.name || "Product name unverified"),
      detailText: stateLabel + keywordNote + " / match candidates before registration",
      evidenceText,
      evidenceRisk
    };
  }
  globalThis.MellojoyPopupDiscoveryViewUtils = Object.freeze({ buildDiscoveryCardViewModel });
})();
