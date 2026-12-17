(() => {
function validateCartSnapshot(cart, candidates) {
  if (!cart || !Array.isArray(cart.items)) return { ok: false, reason: "Could not read the cart" };
  const expected = (Array.isArray(candidates) ? candidates : [candidates]).filter(Boolean);
  if (!expected.length) return { ok: false, reason: "Nothing to verify" };
  if (new Set(expected.map(item => String(item.code || "").trim().toUpperCase())).size !== expected.length) {
    return { ok: false, reason: "Duplicate product codes to verify" };
  }
  if (Number(cart.item_count) !== expected.length || cart.items.length !== expected.length) {
    return { ok: false, reason: "The number of cart items does not match the priority products" };
  }
  const normalize = value => String(value || "").normalize("NFKC")
    .replace(/^mellojoy\s*[-–—:：]\s*/i, "")
    .replace(/【[^】]*】|\[[^\]]*\]/g, " ")
    .replace(/(?:A|B|D|Z)\d{3}(?:-\d{1,2})?/gi, " ")
    .replace(/[|｜]/g, " ")
    .toLocaleLowerCase("ja").replace(/[\s　·・‐‑–—]+/g, "");
  const expectedByVariantId = new Map();
  for (const candidate of expected) {
    const id = Number(candidate.variantId);
    if (!Number.isSafeInteger(id) || id <= 0 || expectedByVariantId.has(id)) {
      return { ok: false, reason: "Variant IDs to verify are missing or duplicated" };
    }
    expectedByVariantId.set(id, candidate);
  }
  const seen = new Set();
  const verified = [];
  for (const item of cart.items) {
    const actualSku = String(item?.sku || "").trim().toUpperCase();
    const actualVariantId = Number(item?.variant_id) || null;
    const candidate = actualVariantId ? expectedByVariantId.get(actualVariantId) : null;
    if (!candidate) {
      return { ok: false, reason: "The cart contains a product with an unexpected Variant ID" };
    }
    const code = String(candidate.code || "").trim().toUpperCase();
    if (seen.has(code)) return { ok: false, reason: "The cart has duplicate lines for the same product code" };
    seen.add(code);
    const quantity = Number(item.quantity);
    if (quantity !== 1) return { ok: false, reason: "Cart quantities do not match (1 of each expected)" };
    const expectedNames = [candidate.name, candidate.parentName, candidate.officialTitle,
      ...(Array.isArray(candidate.productTitleAliases) ? candidate.productTitleAliases : [])]
      .map(normalize).filter(value => value.length >= 4);
    const actualName = normalize(item.product_title || item.title);
    if (!actualName || !expectedNames.some(expectedName => actualName.includes(expectedName))) {
      return { ok: false, reason: "A cart product name does not match the priority product" };
    }
    // SKU, variant title and options are recorded but are not required for a purchase.
    verified.push({
      code, sku: actualSku, skuMatched: actualSku === code, variantId: actualVariantId, quantity,
      title: String(item.product_title || item.title || ""),
      variantTitle: String(item.variant_title || ""),
      variantTitleObserved: Boolean(String(item.variant_title || "").trim())
    });
  }
  const missing = expected.filter(candidate => !seen.has(String(candidate.code || "").trim().toUpperCase()));
  if (missing.length) return { ok: false, reason: "Some priority products are missing from the cart: " + missing.map(item => item.code).join(", ") };
  return {
    ok: true, sku: verified.map(item => item.sku).filter(Boolean).join(", "),
    quantity: verified.reduce((sum, item) => sum + item.quantity, 0), items: verified
  };
}

function buildVerifiedVariantMappings(expectedCandidates, verifiedCartItems, existingMappings = {}, observedAt = Date.now()) {
  const next = { ...(existingMappings || {}) };
  for (const candidate of Array.isArray(expectedCandidates) ? expectedCandidates : []) {
    const code = String(candidate?.code || "").trim().toUpperCase();
    if (!/^(?:A|B|D|Z)\d{3}(?:-\d{1,2})?$/.test(code)) continue;
    const matches = (Array.isArray(verifiedCartItems) ? verifiedCartItems : []).filter(item => String(item?.sku || "").trim().toUpperCase() === code);
    if (matches.length !== 1) continue;
    const item = matches[0];
    const variantId = Number(item.variantId);
    if (!Number.isSafeInteger(variantId) || variantId <= 0) continue;
    if (Number(candidate.variantId) && Number(candidate.variantId) !== variantId) continue;
    let productHandle = "";
    try {
      const url = new URL(String(candidate.url || ""));
      if (url.origin !== "https://www.mellojoyjapan.com") continue;
      const match = url.pathname.match(/^\/products\/([^/]+)\/?$/);
      if (!match) continue;
      productHandle = decodeURIComponent(match[1]);
      if (!productHandle || productHandle.includes("/") || productHandle.includes("\\")) continue;
    } catch { continue; }
    const productTitle = String(item.title || candidate.name || "").trim();
    if (!productTitle) continue;
    const variantName = String(item.variantTitle || candidate.variantName || "").trim();
    next[code] = {
      code, productHandle, productTitle, sku: code, variantId,
      variantName: /^default title$/i.test(variantName) ? "" : variantName,
      source: "official-product-json+verified-cart",
      matchedFields: ["productHandle", "productTitle", "sku", "variantId", "cart", ...(variantName && !/^default title$/i.test(variantName) ? ["variantName"] : [])],
      observedAt, lastVerifiedAt: observedAt
    };
  }
  return next;
}

  globalThis.MellojoyCartValidationUtils = Object.freeze({
    validateCartSnapshot,
    buildVerifiedVariantMappings
  });
})();
