(function (root) {
  "use strict";

  // These fields describe the official product identity or official catalog metadata.
  // Their presence/absence is controlled by catalog.json, never by stale local copies.
  const CANONICAL_FIELDS = [
    "code",
    "name",
    "parentCode",
    "texture",
    "textureOptions",
    "variantName",
    "productUrl",
    "officialTitle",
    "variantId",
    "priceJPY"
  ];

  function mergeCatalogCandidate(localCandidate, catalogCandidate) {
    const local = localCandidate && typeof localCandidate === "object" ? localCandidate : {};
    const canonical = catalogCandidate && typeof catalogCandidate === "object" ? catalogCandidate : {};
    const merged = { ...canonical, ...local };

    for (const field of CANONICAL_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(canonical, field)) {
        merged[field] = canonical[field];
      } else {
        // Removing a field from the canonical catalog must also retire stale local data.
        delete merged[field];
      }
    }

    return merged;
  }

  function mergeCatalogCandidates(localCandidates, catalogCandidates) {
    const local = Array.isArray(localCandidates) ? localCandidates : [];
    const catalog = Array.isArray(catalogCandidates) ? catalogCandidates : [];
    const localByCode = new Map();

    for (const candidate of local) {
      const code = String(candidate?.code || "").trim().toUpperCase();
      if (code) localByCode.set(code, candidate);
    }

    const catalogCodes = new Set(catalog.map(item => String(item?.code || "").trim().toUpperCase()).filter(Boolean));
    const mergedCatalog = catalog.map(item => {
      const code = String(item?.code || "").trim().toUpperCase();
      return mergeCatalogCandidate(localByCode.get(code), item);
    });
    const customCandidates = local.filter(item =>
      !catalogCodes.has(String(item?.code || "").trim().toUpperCase())
    );

    return [...mergedCatalog, ...customCandidates];
  }

  root.MellojoyCatalogSyncUtils = {
    CANONICAL_FIELDS,
    mergeCatalogCandidate,
    mergeCatalogCandidates
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
