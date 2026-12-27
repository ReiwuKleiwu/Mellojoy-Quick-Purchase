(() => {
// Keeps the monitor's prefetch cache; not used for the 5-second purchase freshness limit.
const INVENTORY_FRESHNESS_WINDOW_MS = 5000;
function isInventorySnapshotAfterDetection(checkedAt, detectedAt, now = Date.now()) {
  const fetched = Number(checkedAt);
  const detected = Number(detectedAt);
  const current = Number(now);
  return Number.isFinite(fetched) && fetched > 0 &&
    Number.isFinite(detected) && detected > 0 &&
    Number.isFinite(current) && fetched >= detected && current >= fetched;
}
function buildBatchCartPayload(verifiedCandidates, now = Date.now()) {
    if (!Array.isArray(verifiedCandidates) || verifiedCandidates.length < 1 || verifiedCandidates.length > 3) {
      throw new Error("Invalid number of products for the batch cart add");
    }
    if (verifiedCandidates.some(item => item?.inventoryVerified !== true || item?.available !== true)) {
      throw new Error("A variant not confirmed in stock cannot be added to the cart");
    }
    if (verifiedCandidates.some(item => !isInventorySnapshotAfterDetection(item?.inventoryCheckedAt, item?.inventoryDetectedAt, now))) {
      throw new Error("A variant without product data fetched after the in-stock detection cannot be added to the cart");
    }
    const ids = verifiedCandidates.map(item => Number(item?.variantId));
    if (ids.some(id => !Number.isSafeInteger(id) || id <= 0)) {
      throw new Error("Variant IDs for the batch cart add are missing");
    }
    if (new Set(ids).size !== ids.length) {
      throw new Error("Duplicate Variant IDs in the batch cart add");
    }
    return { items: ids.map(id => ({ id, quantity: 1 })) };
  }

// Shopify's cart permalink: opens checkout for exactly these variants, without a separate cart add.
// Takes the payload of buildBatchCartPayload, so the same stock and Variant ID checks have passed.
function buildDirectBuyUrl(payload) {
    const items = Array.isArray(payload?.items) ? payload.items : [];
    if (!items.length || items.length > 3 ||
        items.some(item => !Number.isSafeInteger(item?.id) || item.id <= 0 || item.quantity !== 1)) {
      throw new Error("Invalid products for direct buy");
    }
    return "https://www.mellojoyjapan.com/cart/" + items.map(item => item.id + ":1").join(",");
  }

function normalizeBatchText(value) {
    return String(value || "").normalize("NFKC").toLocaleLowerCase("ja").replace(/[\s　·・‐‑–—]+/g, "");
  }
  function extractOfficialProductIdentity(value) {
    const rawTitle = String(value || "").normalize("NFKC").trim();
    const productCodes = [...new Set(rawTitle.toUpperCase().match(/(?<![A-Z0-9])(?:A|B|D|Z)\d{3}(?:-\d{1,2})?(?![A-Z0-9])/g) || [])];
    const productName = rawTitle
      .replace(/^mellojoy\s*[-–—:：]\s*/i, "")
      .replace(/【[^】]*】|\[[^\]]*\]/g, " ")
      .replace(/(?<![A-Z0-9])(?:A|B|D|Z)\d{3}(?:-\d{1,2})?(?![A-Z0-9])/gi, " ")
      .replace(/[|｜]/g, " ")
      .replace(/\s*[-–—:：]\s*/g, " ")
      .replace(/[\s　]+/g, " ")
      .trim();
    return { rawTitle, productName, productCodes };
  }
  function resolveProductVariant(candidate, product, expectedVariantId = null, expectedHandle = "") {
    const result = (status, reasonCode, reason, variant = null) => ({ status, reasonCode, reason, variant });
    const code = String(candidate?.code || "").trim().toUpperCase();
    if (!/^(?:A|B|D|Z)\d{3}(?:-\d{1,2})?$/.test(code) || candidate?.status === "コード不一致") return result("failed", "invalid-code", "Invalid product code");
    if (!product || !Array.isArray(product.variants) || !product.variants.length) return result("failed", "missing-variants", "Cannot read the variant data");
    if (!expectedHandle || String(product.handle || "") !== expectedHandle) return result("failed", "product-handle-mismatch", "The product data handle does not match the detected URL");
    const registeredProductUrl = String(candidate.registeredProductUrl || candidate.productUrl || "").trim();
    if (registeredProductUrl) {
      let registeredHandle = "";
      try {
        const registeredUrl = new URL(registeredProductUrl);
        const registeredPath = registeredUrl.pathname.match(/^\/products\/([^/]+)\/?$/);
        if (registeredUrl.origin === "https://www.mellojoyjapan.com" && registeredPath) registeredHandle = decodeURIComponent(registeredPath[1]);
      } catch {}
      if (!registeredHandle) return result("failed", "registered-product-url-invalid", "The catalog URL is not a verifiable official product page");
      if (registeredHandle !== expectedHandle || registeredHandle !== String(product.handle || "")) {
        return result("failed", "registered-product-url-mismatch", "Catalog URL, detected URL and product data handle do not match");
      }
    }
    const officialIdentity = extractOfficialProductIdentity(product.title);
    const actualTitle = normalizeBatchText(officialIdentity.productName);
    const expectedTitles = [
      candidate.name,
      candidate.parentName,
      candidate.officialTitle,
      ...(Array.isArray(candidate.productTitleAliases) ? candidate.productTitleAliases : [])
    ].map(title => normalizeBatchText(extractOfficialProductIdentity(title).productName)).filter(title => title.length >= 4);
    const productCodes = officialIdentity.productCodes;
    const acceptedCodes = [code, candidate.parentCode].map(value => String(value || "").trim().toUpperCase()).filter(Boolean);
    const detectedProductCode = String(candidate.detectedProductCode || "").trim().toUpperCase();
    const detectedProductCodeMatches = acceptedCodes.includes(detectedProductCode);
    const titleProductCodeMatches = productCodes.some(foundCode => acceptedCodes.includes(foundCode));
    const skuMatches = product.variants.filter(variant => String(variant?.sku || "").trim().toUpperCase() === code);
    if (productCodes.some(foundCode => !acceptedCodes.includes(foundCode))) {
      return result("failed", "product-code-mismatch", "The product code in the official title does not match the registered code");
    }
    // Even if the product name is written differently, when the parent's official code and the full child code in the variant title
    // match uniquely, the decision is made later by also matching the Variant ID.
    const extractVariantCodes = value =>
      String(value || "").toUpperCase().match(/(?<![A-Z0-9])(?:A|B|D|Z)\d{3}-\d{1,2}(?![A-Z0-9])/g) || [];
    const variantCodeMatches = product.variants.filter(variant =>
      [variant?.title, ...(Array.isArray(variant?.options) ? variant.options : [])]
        .some(value => extractVariantCodes(value).includes(code)));
    if (variantCodeMatches.length > 1) {
      return result("ambiguous", "multiple-variant-code-matches", "The product code in the variant titles matches several variants");
    }
    const titleMatches = !!actualTitle && expectedTitles.some(expectedTitle =>
      actualTitle === expectedTitle || actualTitle.includes(expectedTitle) ||
      (actualTitle.length >= 5 && expectedTitle.includes(actualTitle)));
    const parentCodeConfirmed = !!candidate.parentCode && productCodes.includes(String(candidate.parentCode).trim().toUpperCase());
    const variantCodeConfirmsIdentity = parentCodeConfirmed && variantCodeMatches.length === 1;
    // A name mismatch is only compensated when parent code and variant child code match uniquely in the product data.
    if (!titleMatches && !variantCodeConfirmsIdentity) {
      return result("failed", "product-title-mismatch", "The official name does not match the registered name, and parent/variant codes do not confirm it either");
    }
    if (!titleProductCodeMatches && !skuMatches.length && !detectedProductCodeMatches) {
      return result("failed", "product-code-unconfirmed", "The registered code cannot be found in the title code, SKU or detected page data");
    }
    if (!titleProductCodeMatches && skuMatches.length > 1 && !detectedProductCodeMatches) {
      return result("ambiguous", "multiple-product-code-skus", "Several SKUs match the registered code; the product is ambiguous");
    }
    const wantedVariantRaw = String(candidate.variantName || candidate.texture || "");
    const wantedVariant = normalizeBatchText(wantedVariantRaw);
    const wantedOptionTokens = wantedVariantRaw.split(/[\/,]/).map(normalizeBatchText).filter(Boolean);
    const optionMatches = wantedVariant ? product.variants.filter(variant => {
      const names = [variant.title, ...(Array.isArray(variant.options) ? variant.options : [])].map(normalizeBatchText).filter(Boolean);
      const tokens = names.flatMap(value => value.split(/[\/,]/).filter(Boolean));
      return names.includes(wantedVariant) || (wantedOptionTokens.length > 0 &&
        wantedOptionTokens.every(token => names.includes(token) || tokens.includes(token)));
    }) : [];
    const hasCompleteOptionTuple = wantedOptionTokens.length >= 2;
    const skuObserved = product.variants.map(variant => String(variant?.sku || "").trim()).filter(Boolean);
    const optionObserved = product.variants.map(variant => ({
      id: Number(variant?.id) || null,
      title: String(variant?.title || ""),
      options: Array.isArray(variant?.options) ? variant.options.map(value => String(value || "")) : []
    }));
    const observations = {
      officialProductName: officialIdentity.productName,
      productCodes,
      productCodeMatches: titleProductCodeMatches,
      detectedProductCode,
      detectedProductCodeMatches,
      skuAvailable: skuObserved.length > 0,
      skuMatchesCode: skuMatches.length > 0,
      skuValues: skuObserved.slice(0, 20),
      optionValues: optionObserved.slice(0, 20),
      requestedVariantName: String(candidate.variantName || candidate.texture || ""),
      variantCodeValues: product.variants.map(variant => ({
        id: Number(variant?.id) || null,
        codes: [...new Set([variant?.title, ...(Array.isArray(variant?.options) ? variant.options : [])].flatMap(extractVariantCodes))]
      })).slice(0, 20),
      variantCodeMatchedIds: variantCodeMatches.map(variant => Number(variant?.id) || null),
      optionMatched: wantedVariant ? optionMatches.length > 0 : null,
      availabilityObserved: product.variants.some(item => typeof item?.available === "boolean"),
      availabilityValues: product.variants.slice(0, 20).map(item => ({ id: Number(item?.id) || null, available: typeof item?.available === "boolean" ? item.available : null }))
    };

    let matches;
    let matchMode;
    const hardVariantId = Number(expectedVariantId) || null;
    const variantCodeVariant = variantCodeMatches.length === 1 ? variantCodeMatches[0] : null;
    if (variantCodeVariant && skuMatches.length === 1 &&
        Number(variantCodeVariant.id) !== Number(skuMatches[0].id)) {
      return result("failed", "variant-evidence-conflict", "The variant code and the matching SKU point to different variants");
    }
    if (variantCodeVariant && hardVariantId && Number(variantCodeVariant.id) !== hardVariantId) {
      return result("failed", "variant-id-code-conflict", "The registered Variant ID does not match the code in the official variant title");
    }
    if (hardVariantId) {
      // A registered ID or the official URL's Variant ID comes first. Missing or different SKU and options do not block a purchase.
      matches = product.variants.filter(variant => Number(variant.id) === hardVariantId);
      matchMode = "variant-id";
      if (!matches.length) return result("failed", "variant-id-mismatch", "The registered or URL Variant ID is not in the product data");
    } else if (variantCodeVariant) {
      matches = [variantCodeVariant];
      matchMode = "variant-code";
    } else {
      // Without an ID, the SKU decides only if exactly one SKU equals the product code.
      // If no SKU matches either, it is accepted only when the product has exactly one variant.
      // Option names are logged but never used to pick one of several variants.
      if (skuMatches.length > 1) {
        if (hasCompleteOptionTuple && optionMatches.length === 1 && skuMatches.some(item => Number(item.id) === Number(optionMatches[0].id))) {
          matches = optionMatches;
          matchMode = "option-tuple";
        } else {
          return result("ambiguous", "multiple-sku-matches", "Several SKUs match the code and the full option set does not decide");
        }
      } else if (skuMatches.length === 1) {
        if (hasCompleteOptionTuple && optionMatches.length === 1 &&
            Number(optionMatches[0].id) !== Number(skuMatches[0].id)) {
          return result("failed", "variant-evidence-conflict", "The matching SKU and the full option set point to different variants");
        }
        matches = skuMatches;
        matchMode = "sku-hint";
      } else if (hasCompleteOptionTuple && optionMatches.length === 1) {
        matches = optionMatches;
        matchMode = "option-tuple";
      } else if (hasCompleteOptionTuple && optionMatches.length > 1) {
        return result("ambiguous", "multiple-option-tuples", "Several variants match the full option set");
      } else {
        matches = product.variants;
        matchMode = "unique-variant";
        if (matches.length > 1) {
          return result("ambiguous", "variant-id-required", "Stopped: no Variant ID, matching SKU or option set, and several variants exist");
        }
      }
    }

    if (matches.length > 1) return result("ambiguous", "multiple-variants", "Several variants match");
    if (!matches.length) return result("failed", "variant-not-found", "No variant matches");
    const variant = matches[0];
    // variant.available is recorded for diagnostics here; it is not the purchase gate in this step.
    const variantId = Number(variant.id);
    if (!Number.isSafeInteger(variantId) || variantId <= 0) return result("failed", "invalid-variant-id", "Cannot confirm the Variant ID");
    return {
      status: "matched", reasonCode: "matched", reason: "", variant, variantId, matchMode, observations,
      matchedFields: ["productHandle", "productTitle", "productCode", "variantId",
        ...(registeredProductUrl ? ["registeredProductUrl"] : []),
        ...(titleProductCodeMatches ? ["titleProductCode"] : []),
        ...(detectedProductCodeMatches ? ["detectedProductCode"] : []),
        ...(skuMatches.some(item => Number(item.id) === variantId) ? ["skuObservedMatch"] : []),
        ...(optionMatches.some(item => Number(item.id) === variantId) ? ["optionObservedMatch"] : []),
        ...(variantCodeVariant && Number(variantCodeVariant.id) === variantId ? ["variantCodeObservedMatch"] : [])]
    };
  }
    function buildVariantFailureDiagnostic(candidate, product, resolution, expectedVariantId) {
    const variants = Array.isArray(product?.variants) ? product.variants : [];
    return {
      reasonCode: String(resolution?.reasonCode || "unknown").slice(0, 64),
      productHandle: String(product?.handle || "").slice(0, 180),
      productTitle: String(product?.title || "").slice(0, 240),
      expectedName: String(candidate?.name || "").slice(0, 180),
      officialProductIdentity: extractOfficialProductIdentity(product?.title || ""),
      expectedTitleAliases: [candidate?.officialTitle, ...(Array.isArray(candidate?.productTitleAliases) ? candidate.productTitleAliases : [])]
        .filter(Boolean).slice(0, 4).map(value => String(value || "").slice(0, 120)),
      expectedVariantId: Number(expectedVariantId) || null,
      expectedVariantName: String(candidate?.variantName || "").slice(0, 180),
      variantCount: variants.length,
      variants: variants.slice(0, 20).map(variant => ({
        id: Number(variant?.id) || null,
        sku: String(variant?.sku || "").slice(0, 64),
        title: String(variant?.title || "").slice(0, 120),
        options: Array.isArray(variant?.options) ? variant.options.slice(0, 6).map(value => String(value || "").slice(0, 80)) : [],
        available: variant?.available === true ? true : variant?.available === false ? false : null
      }))
    };
  }
  function buildRejectedCandidateRecord(candidate, result) {
    const error = result?.reason;
    const gate = error?.purchaseGate || null;
    const reasonCode = String(error?.variantDiagnostic?.reasonCode || gate?.reasonCode || "");
    const detectedAt = Number(gate?.inventoryDetectedAt);
    const checkedAt = Number(gate?.inventoryCheckedAt);
    const freshAvailability = Number.isFinite(detectedAt) && detectedAt > 0 &&
      Number.isFinite(checkedAt) && checkedAt >= detectedAt && Date.now() >= checkedAt;
    const availabilityReason = [
      "variant-sold-out", "product-availability-conflict",
      "variant-availability-unknown", "product-availability-unknown"
    ].includes(reasonCode);
    const failureKind = error?.name === "AbortError" ? "aborted" :
      // Rate limited: never re-checked automatically.
      Number(error?.httpStatus) === 429 ? "rate-limited" :
      error?.productDataUnavailable === true ? "product-data-unavailable" :
      (availabilityReason && !freshAvailability) ? "inventory-snapshot-stale" :
      ["variant-sold-out", "product-availability-conflict"].includes(reasonCode) ? "sold-out" :
      ["variant-availability-unknown", "product-availability-unknown"].includes(reasonCode) ? "availability-unknown" :
      (reasonCode || "preflight-failure");
    return {
      code: String(candidate?.code || "unknown"),
      reason: String(error?.message || error || "no match"),
      diagnostic: error?.variantDiagnostic || null,
      failureKind
    };
  }
  function resolveProductVariantWithLearnedId(candidate, product, hardExpectedVariantId, learnedVariantId, expectedHandle) {
    const primary = resolveProductVariant(candidate, product, hardExpectedVariantId || learnedVariantId || null, expectedHandle);
    // A learned Variant ID is matching evidence too. On mismatch there is no fallback to SKU, options or a single variant.
    if (primary.status === "failed" && primary.reasonCode === "variant-id-mismatch" &&
        !Number(hardExpectedVariantId) && Number(learnedVariantId)) {
      return { ...primary, learnedMappingStale: true };
    }
    return primary;
  }

  // Identity and purchasability are checked separately; the variant itself must be available=true to buy.
  function resolvePurchasableProductVariantWithLearnedId(candidate, product, hardExpectedVariantId, learnedVariantId, expectedHandle, inventoryCheckedAt, inventoryDetectedAt, now = Date.now()) {
    const identity = resolveProductVariantWithLearnedId(candidate, product, hardExpectedVariantId, learnedVariantId, expectedHandle);
    if (identity.status !== "matched") return identity;
    if (!isInventorySnapshotAfterDetection(inventoryCheckedAt, inventoryDetectedAt, now)) {
      return {
        ...identity,
        status: "failed",
        reasonCode: "inventory-snapshot-stale",
        reason: "Cannot confirm a stock check made after the in-stock detection",
        inventoryVerified: false,
        available: false,
        inventoryCheckedAt: Number(inventoryCheckedAt) || null
      };
    }
    if (identity.variant?.available !== true) {
      const soldOut = identity.variant?.available === false;
      return {
        ...identity,
        status: "failed",
        reasonCode: soldOut ? "variant-sold-out" : "variant-availability-unknown",
        reason: soldOut ? "The selected variant is sold out" : "The selected variant's stock cannot be confirmed (not available=true)",
        inventoryVerified: false,
        available: false
      };
    }
    return { ...identity, inventoryVerified: true, available: true, inventoryStatus: "available", inventoryDetectedAt: Number(inventoryDetectedAt), inventoryCheckedAt: Number(inventoryCheckedAt) };
  }

  globalThis.MellojoyProductIdentityUtils = Object.freeze({
    INVENTORY_FRESHNESS_WINDOW_MS,
    isInventorySnapshotAfterDetection,
    buildBatchCartPayload,
    buildDirectBuyUrl,
    normalizeBatchText,
    extractOfficialProductIdentity,
    resolveProductVariant,
    buildVariantFailureDiagnostic,
    buildRejectedCandidateRecord,
    resolveProductVariantWithLearnedId,
    resolvePurchasableProductVariantWithLearnedId
  });
})();
