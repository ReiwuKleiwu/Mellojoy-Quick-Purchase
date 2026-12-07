(function (root) {
  "use strict";
  function normalizeName(value) {
    return String(value || "").normalize("NFKC").toLocaleLowerCase("ja")
      .replace(/(?:^|\\s)(?:A|D|Z)\\d{3}(?:-\\d{1,2})?(?=$|\\s)/gi, " ")
      .replace(/[\\s　·・‐‑–—ー:：,，.。()（）\\[\\]【】「」『』]/g, "");
  }
  function normalizeProductUrl(value) {
    try {
      const url = new URL(String(value || ""));
      if (url.hostname !== "www.mellojoyjapan.com" && url.hostname !== "mellojoyjapan.com") return "";
      const match = url.pathname.match(/^\\/products\\/([^/]+)\\/?$/i);
      return match ? "https://www.mellojoyjapan.com/products/" + match[1].toLocaleLowerCase("en") : "";
    } catch { return ""; }
  }
  function findCatalogDuplicate(item, candidates) {
    const incomingUrls = [item?.url, item?.productUrl].map(normalizeProductUrl).filter(Boolean);
    const incomingNames = [item?.productTitle, item?.title, item?.name].map(normalizeName).filter(Boolean);
    const incomingCode = String(item?.code || "").trim().toUpperCase();
    for (const candidate of Array.isArray(candidates) ? candidates : []) {
      const candidateUrls = [candidate?.productUrl, candidate?.url, candidate?.officialUrl].map(normalizeProductUrl).filter(Boolean);
      const candidateNames = [candidate?.productTitle, candidate?.title, candidate?.name].map(normalizeName).filter(Boolean);
      if (incomingCode && incomingCode === String(candidate?.code || "").trim().toUpperCase()) return { candidate, reason: "code" };
      if (incomingUrls.some(url => candidateUrls.includes(url))) return { candidate, reason: "url" };
      if (incomingNames.some(name => candidateNames.includes(name))) return { candidate, reason: "name" };
    }
    return null;
  }
  function removeCatalogDuplicates(discoveries, candidates) {
    return (Array.isArray(discoveries) ? discoveries : []).filter(item => !findCatalogDuplicate(item, candidates));
  }
  root.MellojoyDiscoveryUtils = { normalizeName, normalizeProductUrl, findCatalogDuplicate, removeCatalogDuplicates };
})(typeof self !== "undefined" ? self : globalThis);
