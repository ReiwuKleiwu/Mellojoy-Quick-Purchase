(() => {
  "use strict";
  if (window.__mellojoyPageStateUtils) return;
  function normalizePageStateProducts(products, origin = location.origin) {
    if (origin !== "https://www.mellojoyjapan.com" || !Array.isArray(products)) return [];
    const codePattern = /^(?:A|D|Z)\d{3}(?:-\d{1,2})?$/;
    const byCode = new Map(), ambiguousCodes = new Set();
    for (const product of products.slice(0, 40)) {
      if (!product || typeof product !== "object") continue;
      const handle = String(product.handle || "").trim(), name = String(product.title || "").trim();
      if (!handle || !name || !/^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u.test(handle)) continue;
      let url;
      try { url = new URL("/products/" + encodeURIComponent(handle), origin).href; } catch { continue; }
      for (const variant of (Array.isArray(product.variants) ? product.variants.slice(0, 100) : [])) {
        const code = String(variant?.sku || "").trim().toUpperCase();
        if (!codePattern.test(code) || ambiguousCodes.has(code)) continue;
        let entry = byCode.get(code);
        if (!entry) { entry = { code, name, url, variants: new Map() }; byCode.set(code, entry); }
        else if (entry.url !== url) { byCode.delete(code); ambiguousCodes.add(code); continue; }
        const id = Number(variant?.id), key = Number.isSafeInteger(id) && id > 0 ? String(id) : String(variant?.title || "");
        entry.variants.set(key, { title: String(variant?.title || "").trim() });
      }
    }
    return [...byCode.values()].map(entry => {
      const variants = [...entry.variants.values()];
      const variantName = variants.length === 1 && !/^default title$/i.test(variants[0].title) ? variants[0].title : "";
      return { code: entry.code, name: entry.name, url: entry.url, variantId: null, variantName,
        imageUrl: "", available: false, state: "unknown", isProductPage: false, pageStateHint: true };
    });
  }
  window.__mellojoyPageStateUtils = Object.freeze({ normalizePageStateProducts });
})();