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

    // Image metadata is seeded from the canonical catalog only when the local record
    // has no image. Existing local auto-images remain stable; local manual assignments
    // always win. A canonical manual assignment replaces a stale local auto-image.
    const localManualImage = String(local.manualImageUrl || "").trim();
    const canonicalManualImage = String(canonical.manualImageUrl || "").trim();
    const localImage = String(local.imageUrl || "").trim();
    const localAutoImage = String(local.autoImageUrl || "").trim();
    const canonicalImage = String(canonical.imageUrl || "").trim();
    const canonicalAutoImage = String(canonical.autoImageUrl || "").trim();

    if (localManualImage) {
      merged.manualImageUrl = local.manualImageUrl;
      merged.imageUrl = localManualImage;
      merged.thumbnailSource = local.thumbnailSource || "manual-library";
    } else if (canonicalManualImage) {
      merged.manualImageUrl = canonical.manualImageUrl;
      merged.imageUrl = canonicalManualImage;
      merged.thumbnailSource = canonical.thumbnailSource || "manual-library";
    } else {
      if (localImage) merged.imageUrl = local.imageUrl;
      else if (localAutoImage) merged.imageUrl = local.autoImageUrl;
      else if (canonicalImage) merged.imageUrl = canonical.imageUrl;

      if (localAutoImage) merged.autoImageUrl = local.autoImageUrl;
      else if (canonicalAutoImage) merged.autoImageUrl = canonical.autoImageUrl;

      if (local.thumbnailSource) merged.thumbnailSource = local.thumbnailSource;
      else if (canonical.thumbnailSource) merged.thumbnailSource = canonical.thumbnailSource;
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
