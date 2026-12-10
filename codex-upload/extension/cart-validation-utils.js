(() => {
function validateCartSnapshot(cart, candidates) {
  if (!cart || !Array.isArray(cart.items)) return { ok: false, reason: "カート情報を取得できませんでした" };
  const expected = (Array.isArray(candidates) ? candidates : [candidates]).filter(Boolean);
  if (!expected.length) return { ok: false, reason: "検証対象の商品がありません" };
  if (new Set(expected.map(item => String(item.code || "").trim().toUpperCase())).size !== expected.length) {
    return { ok: false, reason: "検証対象の商品コードが重複しています" };
  }
  if (Number(cart.item_count) !== expected.length || cart.items.length !== expected.length) {
    return { ok: false, reason: "カート内の商品数が希望商品数と一致しません" };
  }
  const normalize = value => String(value || "").normalize("NFKC")
    .replace(/^mellojoy\s*[-–—:：]\s*/i, "")
    .replace(/【[^】]*】|\[[^\]]*\]/g, " ")
    .replace(/(?:A|D|Z)\d{3}(?:-\d{1,2})?/gi, " ")
    .replace(/[|｜]/g, " ")
    .toLocaleLowerCase("ja").replace(/[\s　·・‐‑–—]+/g, "");
  const expectedByVariantId = new Map();
  for (const candidate of expected) {
    const id = Number(candidate.variantId);
    if (!Number.isSafeInteger(id) || id <= 0 || expectedByVariantId.has(id)) {
      return { ok: false, reason: "検証対象のvariant IDが不足または重複しています" };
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
      return { ok: false, reason: "カート内に希望variant IDと一致しない商品があります" };
    }
    const code = String(candidate.code || "").trim().toUpperCase();
    if (seen.has(code)) return { ok: false, reason: "カート内に同一商品コードの商品行が重複しています" };
    seen.add(code);
    const quantity = Number(item.quantity);
    if (quantity !== 1) return { ok: false, reason: "カート内の数量が希望数量（各1個）と一致しません" };
    const expectedNames = [candidate.name, candidate.parentName,
      ...(Array.isArray(candidate.productTitleAliases) ? candidate.productTitleAliases : [])]
      .map(normalize).filter(value => value.length >= 4);
    const actualName = normalize(item.product_title || item.title);
    if (!actualName || !expectedNames.some(expectedName => actualName.includes(expectedName))) {
      return { ok: false, reason: "ショップ名・商品コード・注意書きを除いたカート商品名が希望商品と一致しません" };
    }
    // SKU・variant title/optionsは取得状況を記録するが、購入可否の必須条件にはしない。
    verified.push({
      code, sku: actualSku, skuMatched: actualSku === code, variantId: actualVariantId, quantity,
      title: String(item.product_title || item.title || ""),
      variantTitle: String(item.variant_title || ""),
      variantTitleObserved: Boolean(String(item.variant_title || "").trim())
    });
  }
  const missing = expected.filter(candidate => !seen.has(String(candidate.code || "").trim().toUpperCase()));
  if (missing.length) return { ok: false, reason: "希望商品の一部がカートに追加されていません: " + missing.map(item => item.code).join(", ") };
  return {
    ok: true, sku: verified.map(item => item.sku).filter(Boolean).join(", "),
    quantity: verified.reduce((sum, item) => sum + item.quantity, 0), items: verified
  };
}

function buildVerifiedVariantMappings(expectedCandidates, verifiedCartItems, existingMappings = {}, observedAt = Date.now()) {
  const next = { ...(existingMappings || {}) };
  for (const candidate of Array.isArray(expectedCandidates) ? expectedCandidates : []) {
    const code = String(candidate?.code || "").trim().toUpperCase();
    if (!/^(?:A|D|Z)\d{3}(?:-\d{1,2})?$/.test(code)) continue;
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
