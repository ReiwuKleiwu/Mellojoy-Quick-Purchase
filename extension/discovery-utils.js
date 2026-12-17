(function (root) {
  "use strict";
  function normalizeName(value) {
    return String(value || "").normalize("NFKC").toLocaleLowerCase("ja")
      .replace(/(?:^|\s)(?:A|B|D|Z)\d{3}(?:-\d{1,2})?(?=$|\s)/gi, " ")
      .replace(/[\s　·・‐‑–—:：,，.。()（）\[\]【】「」『』]/g, "");
  }
  function normalizeKeyword(value) {
    return String(value || "").normalize("NFKC").toLocaleLowerCase("ja")
      .replace(/[\s　·・‐‑–—:：,，.。()（）\[\]【】「」『』]/g, "");
  }
  function matchKeywords(item, keywords) {
    const title = normalizeKeyword([item?.name, item?.title, item?.productTitle].filter(Boolean).join(" "));
    if (!title) return [];
    const matches = [];
    const seen = new Set();
    for (const raw of Array.isArray(keywords) ? keywords : []) {
      const keyword = String(raw || "").trim();
      const normalized = normalizeKeyword(keyword);
      if (normalized.length < 2 || seen.has(normalized) || !title.includes(normalized)) continue;
      seen.add(normalized);
      matches.push(keyword);
    }
    return matches;
  }
  function normalizeProductUrl(value) {
    try {
      const url = new URL(String(value || ""));
      if (url.protocol !== "https:" || url.port || url.username || url.password ||
          (url.hostname !== "www.mellojoyjapan.com" && url.hostname !== "mellojoyjapan.com")) return "";
      const match = url.pathname.match(/^\/products\/([^/]+)\/?$/i);
      return match ? "https://www.mellojoyjapan.com/products/" + match[1].toLocaleLowerCase("en") : "";
    } catch { return ""; }
  }
  function findCatalogMatches(item, candidates) {
    const incomingUrl = normalizeProductUrl(item?.url || item?.productUrl);
    const incomingCode = String(item?.code || "").trim().toLocaleUpperCase("en");
    const incomingNames = [item?.productTitle, item?.title, item?.name].map(normalizeName).filter(Boolean);
    const matches = [];
    for (const candidate of Array.isArray(candidates) ? candidates : []) {
      const candidateUrls = [candidate?.productUrl, candidate?.url, candidate?.officialUrl].map(normalizeProductUrl).filter(Boolean);
      const candidateNames = [candidate?.productTitle, candidate?.title, candidate?.name].map(normalizeName).filter(Boolean);
      const urlMatch = Boolean(incomingUrl && candidateUrls.includes(incomingUrl));
      const codeMatch = Boolean(incomingCode && String(candidate?.code || "").trim().toLocaleUpperCase("en") === incomingCode);
      const nameMatch = incomingNames.some(name => candidateNames.includes(name));
      const reasons = [];
      if (urlMatch) reasons.push("url");
      if (codeMatch) reasons.push("code");
      if (nameMatch) reasons.push("name");
      if (reasons.length) matches.push({ candidate, reasons, urlMatch, codeMatch, nameMatch });
    }
    return matches;
  }
  function assessCatalogCandidate(item, candidates) {
    const matches = findCatalogMatches(item, candidates);
    const urlMatches = matches.filter(match => match.urlMatch);
    const codeConflicts = matches.filter(match => match.codeMatch && !match.urlMatch);
    const nameMatches = matches.filter(match => match.nameMatch && !match.urlMatch);
    return {
      matches, urlMatches, codeConflicts, nameMatches,
      status: urlMatches.length ? "already-registered"
        : codeConflicts.length ? "code-conflict"
        : nameMatches.length ? "possible-duplicate" : "new"
    };
  }
  function findCatalogDuplicate(item, candidates) {
    const match = findCatalogMatches(item, candidates).find(entry => entry.urlMatch);
    return match ? { ...match, reason: "url" } : null;
  }
  function removeCatalogDuplicates(discoveries, candidates) {
    // Only an exact URL match counts as an existing product. Name or code matches may be different products or typos, so they stay listed with a warning.
    return (Array.isArray(discoveries) ? discoveries : []).filter(item => !findCatalogDuplicate(item, candidates));
  }
  root.MellojoyDiscoveryUtils = {
    normalizeName, normalizeKeyword, matchKeywords, normalizeProductUrl,
    findCatalogMatches, assessCatalogCandidate, findCatalogDuplicate, removeCatalogDuplicates
  };
})(typeof self !== "undefined" ? self : globalThis);
