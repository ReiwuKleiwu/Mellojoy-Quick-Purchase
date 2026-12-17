(() => {
  "use strict";
  const CODE_RE = /\b(?:A|B|D|Z)\d{3}(?:-\d{1,2})?\b/g;
  const normalize = value => String(value || "").normalize("NFKC").toLocaleLowerCase("ja").replace(/[\s　·・‐‑–—]+/g, "");
  function resolveVariant(candidate, product, expectedVariantId = null) {
    const result = (status, reasonCode, reason, variant = null) => ({ status, reasonCode, reason, variant });
    const code = String(candidate?.code || "").trim().toUpperCase();
    if (!/^(?:A|B|D|Z)\d{3}(?:-\d{1,2})?$/.test(code) || candidate?.status === "コード不一致") return result("failed", "invalid-code", "Invalid product code");
    if (!product || !Array.isArray(product.variants) || !product.variants.length) return result("failed", "missing-variants", "Cannot read the variant data");
    const actualTitle = normalize(product.title);
    const expectedTitles = [candidate.name, candidate.parentName, candidate.officialTitle, ...(Array.isArray(candidate.productTitleAliases) ? candidate.productTitleAliases : [])]
      .map(normalize).filter(title => title.length >= 4);
    if (!actualTitle || !expectedTitles.some(title => actualTitle === title || actualTitle.includes(title))) {
      return result("failed", "product-title-mismatch", "The registered name or series name is not in the official product name");
    }
    const productCodes = [...new Set(String(product.title || "").toUpperCase().match(CODE_RE) || [])];
    const acceptedCodes = [code, candidate.parentCode].map(value => String(value || "").trim().toUpperCase()).filter(Boolean);
    const skuMatches = product.variants.filter(variant => String(variant?.sku || "").trim().toUpperCase() === code);
    if (productCodes.length) {
      if (!productCodes.every(found => acceptedCodes.includes(found))) {
        return result("failed", "product-code-mismatch", "The code in the official product name does not match the registered code");
      }
    } else if (skuMatches.length > 1) {
      return result("ambiguous", "multiple-product-code-skus", "Several SKUs match the registered code; the product is ambiguous");
    } else if (!skuMatches.length) {
      return result("failed", "product-code-unconfirmed", "The registered code is in neither the official name nor the SKU");
    }
    const hardId = Number(expectedVariantId) || null;
    let matches, matchMode;
    if (hardId) {
      matches = product.variants.filter(variant => Number(variant.id) === hardId);
      matchMode = "variant-id";
      if (!matches.length) return result("failed", "variant-id-mismatch", "The registered Variant ID is not in the product data");
    } else {
      if (skuMatches.length > 1) return result("ambiguous", "multiple-sku-matches", "Several SKUs match the product code");
      if (skuMatches.length === 1) {
        matches = skuMatches;
        matchMode = "sku-hint";
      } else {
        matches = product.variants;
        matchMode = "unique-variant";
        if (matches.length > 1) return result("ambiguous", "variant-id-required", "Stopped: no matching SKU and several variants");
      }
    }
    if (matches.length > 1) return result("ambiguous", "multiple-variants", "Several variant candidates match");
    if (!matches.length) return result("failed", "variant-not-found", "No variant matches");
    const variant = matches[0], variantId = Number(variant.id);
    if (!Number.isSafeInteger(variantId) || variantId <= 0) return result("failed", "invalid-variant-id", "Cannot confirm the Variant ID");
    return { status: "matched", reasonCode: "matched", reason: "", variant, variantId, matchMode };
  }
  function prepareAuditProducts(snapshotEntries, options = {}) {
    const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
    const maxAgeMs = options.maxAgeMs === undefined ? Infinity : Number(options.maxAgeMs);
    const entries = Array.isArray(snapshotEntries) ? snapshotEntries : [];
    return entries.flatMap(entry => {
      const versions = Array.isArray(entry?.versions) ? entry.versions : [];
      const latest = versions.reduce((best, version) =>
        !best || (Number(version?.fetchedAt) || 0) > (Number(best?.fetchedAt) || 0) ? version : best, null);
      if (!latest) return [];
      const fetchedAt = Number(latest.fetchedAt);
      const ageMs = Number.isFinite(fetchedAt) && fetchedAt > 0 ? now - fetchedAt : null;
      const fresh = Number.isFinite(maxAgeMs)
        ? ageMs !== null && ageMs >= 0 && ageMs <= maxAgeMs
        : true;
      return [{
        ...latest,
        handle: String(entry?.handle || latest.handle || ""),
        snapshotFetchedAt: ageMs === null ? null : fetchedAt,
        snapshotAgeMs: ageMs,
        snapshotFresh: fresh
      }];
    });
  }
  function auditCatalog(catalog, products, publishedProductCount = null, variantMappings = {}, options = {}) {
    const all = Array.isArray(catalog) ? catalog : [];
    const published = Array.isArray(products) ? products : [];
    const parentCodes = new Set(all.map(item => String(item.parentCode || "").trim().toUpperCase()).filter(Boolean));
    const byCode = new Map(all.map(item => [String(item.code || "").toUpperCase(), item]));
    const candidates = all.filter(item => {
      const code = String(item.code || "").toUpperCase();
      return /^(?:A|B|D|Z)\d{3}(?:-\d{1,2})?$/.test(code) && !parentCodes.has(code);
    });
    const results = candidates.map(candidate => {
      const code = String(candidate.code).toUpperCase();
      const parent = candidate.parentCode ? byCode.get(String(candidate.parentCode).toUpperCase()) : null;
      const prepared = { ...candidate, parentName: candidate.parentName || parent?.name || "" };
      const learnedId = Number(variantMappings?.[code]?.variantId) || null;
      const expectedId = Number(candidate.variantId) || learnedId || null;
      const expectedHandle = (() => {
        try {
          const url = new URL(String(candidate.productUrl || ""));
          if (url.origin !== "https://www.mellojoyjapan.com") return "";
          const match = url.pathname.match(/^\/products\/([^/]+)\/?$/);
          return match ? decodeURIComponent(match[1]) : "";
        } catch { return ""; }
      })();
      const titleNeedles = [prepared.name, prepared.parentName, prepared.officialTitle]
        .map(normalize).filter(value => value.length >= 4);
      const possible = published.filter(product => {
        const title = String(product?.title || "");
        const codes = [...new Set(title.toUpperCase().match(CODE_RE) || [])];
        const codeHit = codes.includes(code) || (prepared.parentCode && codes.includes(String(prepared.parentCode).toUpperCase()));
        const nameHit = titleNeedles.some(needle => normalize(title).includes(needle) || needle.includes(normalize(title)));
        const idHit = expectedId && (product.variants || []).some(variant => Number(variant.id) === expectedId);
        const handleHit = expectedHandle && String(product.handle || "") === expectedHandle;
        return Boolean(idHit || handleHit || codeHit || nameHit);
      });
      let product = null, matchReason = "";
      const idProducts = possible.filter(item => expectedId && (item.variants || []).some(v => Number(v.id) === expectedId));
      const handleProducts = possible.filter(item => expectedHandle && String(item.handle || "") === expectedHandle);
      if (idProducts.length === 1) { product = idProducts[0]; matchReason = "registered-variant-id"; }
      else if (handleProducts.length === 1) { product = handleProducts[0]; matchReason = "registered-product-url"; }
      else if (possible.length === 1) { product = possible[0]; matchReason = "title-or-code"; }
      else if (possible.length > 1) {
        return { code, name: candidate.name, classification: "要確認", reason: "Several products matched the candidate", matchMode: "", productTitle: "", handle: "", handles: possible.map(item => String(item.handle || "")).filter(Boolean), variantId: null, availability: "unknown", matchReason: "multiple-products" };
      }
      if (!product) return { code, name: candidate.name, classification: options.collectionComplete === false ? "要確認" : "stop", reason: options.collectionComplete === false ? "Collection incomplete: cannot tell whether the product is unpublished or just not fetched" : "The product is not in the collected product data", matchMode: "", productTitle: "", handle: "", handles: [], variantId: null, availability: "unpublished or not fetched", matchReason: "not-found" };
      if (expectedHandle && String(product.handle || "") !== expectedHandle) {
        return { code, name: candidate.name, classification: "stop", reason: "The registered URL's handle does not match the product data", matchMode: "", productTitle: product.title || "", handle: product.handle || "", handles: [String(product.handle || "")].filter(Boolean), variantId: null, availability: "unknown", matchReason };
      }
      const resolved = resolveVariant(prepared, product, expectedId);
      const variant = resolved.variant;
      // Purchasability follows the selected variant's own available flag, not the product-level one.
      const observedAvailable = typeof variant?.available === "boolean" ? variant.available : null;
      const snapshotFresh = product.snapshotFresh !== false;
      const available = snapshotFresh ? observedAvailable : null;
      const classification = resolved.status !== "matched" ? (resolved.status === "ambiguous" ? "要確認" : "stop") :
        !snapshotFresh ? "要確認" :
        available === true ? "proceed" : available === false ? "stop" : "要確認";
      const availabilityReason = !snapshotFresh ? "Stored product data is old; check current stock" :
        available === true ? "" :
        available === false ? "The selected variant is sold out" : "The selected variant's stock is unknown";
      return {
        code, name: candidate.name, classification,
        reason: resolved.reason || availabilityReason,
        handles: [String(product.handle || "")].filter(Boolean),
        matchMode: resolved.matchMode || "", productTitle: String(product.title || ""),
        handle: String(product.handle || ""), variantId: resolved.variantId || null,
        sku: String(variant?.sku || ""), variantTitle: String(variant?.title || ""),
        availability: available === true ? "available" : available === false ? "売り切れ" : "unknown",
        observedAvailability: observedAvailable === true ? "available" : observedAvailable === false ? "売り切れ" : "unknown",
        snapshotFetchedAt: Number(product.snapshotFetchedAt || product.fetchedAt) || null,
        snapshotAgeMs: product.snapshotAgeMs !== null && product.snapshotAgeMs !== undefined && Number.isFinite(Number(product.snapshotAgeMs)) ? Number(product.snapshotAgeMs) : null,
        snapshotFresh,
        matchReason
      };
    });
    const summary = {
      catalogCount: all.length, parentSeriesCount: all.length - candidates.length, collectionComplete: options.collectionComplete !== false,
      candidateCount: candidates.length, publishedProductCount: publishedProductCount !== null && publishedProductCount !== undefined && Number.isFinite(Number(publishedProductCount)) ? Number(publishedProductCount) : published.length,
      proceedable: results.filter(item => item.classification === "proceed").length,
      review: results.filter(item => item.classification === "要確認").length,
      stopped: results.filter(item => item.classification === "stop").length,
      currentAvailable: results.filter(item => item.availability === "available").length,
      currentSoldOut: results.filter(item => item.availability === "売り切れ").length,
      availabilityUnknown: results.filter(item => item.availability === "unknown" || item.availability === "unpublished or not fetched").length
    };
    return { generatedAt: Date.now(), assumption: "\"proceed\" only when product and variant are identified uniquely and the selected variant itself is available=true; available=false is \"stop\", unknown stock is \"要確認\" (needs review).", summary, results };
  }
  function assessGlobalCollectionCompletion(audit) {
    const results = Array.isArray(audit?.results) ? audit.results : [];
    const expected = Number(audit?.summary?.candidateCount);
    const candidateCount = Number.isSafeInteger(expected) && expected >= 0 ? expected : results.length;
    const unresolved = results.filter(item => {
      const variantId = Number(item?.variantId);
      return !String(item?.productTitle || "").trim() ||
        !String(item?.handle || "").trim() ||
        !Number.isSafeInteger(variantId) || variantId <= 0 ||
        !["variant-id", "sku-hint", "unique-variant"].includes(String(item?.matchMode || "")) ||
        !["registered-variant-id", "registered-product-url", "title-or-code"].includes(String(item?.matchReason || "")) ||
        !["available", "売り切れ"].includes(String(item?.observedAvailability || ""));
    });
    const complete = candidateCount > 0 && results.length === candidateCount && unresolved.length === 0;
    return {
      complete, candidateCount, completedCount: Math.max(0, results.length - unresolved.length),
      unresolvedCount: unresolved.length + Math.max(0, candidateCount - results.length),
      unresolvedCodes: unresolved.map(item => String(item?.code || "")).filter(Boolean),
      reason: complete ? "all-leaf-identities-and-variant-inventory-observed" :
        results.length !== candidateCount ? "candidate-result-count-mismatch" :
        "missing-or-ambiguous-official-product-identity"
    };
  }
  globalThis.MellojoyProductJsonCollectionUtils = Object.freeze({
    auditCatalog, resolveVariant, prepareAuditProducts, assessGlobalCollectionCompletion
  });
})();