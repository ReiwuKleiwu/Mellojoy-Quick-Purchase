(() => {
  "use strict";
  const SOURCE = "mellojoy-page-state-bridge";
  if (window.__mellojoyPageStateBridgeLoaded) return;
  window.__mellojoyPageStateBridgeLoaded = true;
  const MAX_SCRIPT_COUNT = 60, MAX_SCRIPT_BYTES = 262144, MAX_PRODUCTS = 40, MAX_VARIANTS = 100;
  let publishQueued = false, lastPublishedSignature = "", pendingForcePublish = false, pendingPublishReason = "";
  function isObject(value) { return Boolean(value) && typeof value === "object" && !Array.isArray(value); }
  function normalizeProduct(value) {
    if (!isObject(value)) return null;
    const handle = String(value.handle || "").trim(), title = String(value.title || value.name || "").trim();
    const variants = Array.isArray(value.variants) ? value.variants.slice(0, MAX_VARIANTS) : [];
    if (!handle || !title || !variants.length) return null;
    const safeVariants = variants.map(variant => {
      if (!isObject(variant)) return null;
      const id = Number(variant.id);
      return { id: Number.isSafeInteger(id) && id > 0 ? id : null,
        sku: String(variant.sku || "").trim().slice(0, 100),
        title: String(variant.title || "").trim().slice(0, 160),
        available: typeof variant.available === "boolean" ? variant.available : null };
    }).filter(Boolean);
    return safeVariants.length ? { handle: handle.slice(0, 200), title: title.slice(0, 240), variants: safeVariants } : null;
  }
  function collectProducts() {
    const products = new Map();
    const add = raw => {
      const product = normalizeProduct(raw);
      if (!product) return;
      const old = products.get(product.handle);
      if (!old || product.variants.length > old.variants.length) products.set(product.handle, product);
    };
    try { add(window.ShopifyAnalytics?.meta?.product); } catch {}
    try { add(window.meta?.product); } catch {}
    const scripts = [...document.querySelectorAll('script[type="application/json"], script[type="application/ld+json"], script[data-product-json]')].slice(0, MAX_SCRIPT_COUNT);
    let visitedNodes = 0;
    const walk = (value, depth = 0) => {
      if (++visitedNodes > 5000 || depth > 5 || products.size >= MAX_PRODUCTS) return;
      if (Array.isArray(value)) { for (const item of value.slice(0, 100)) walk(item, depth + 1); return; }
      if (!isObject(value)) return;
      add(value);
      for (const key of ["product", "products", "data", "props", "initialState", "productData"]) {
        if (value[key] && typeof value[key] === "object") walk(value[key], depth + 1);
      }
    };
    for (const script of scripts) {
      const raw = String(script.textContent || "");
      if (!raw || raw.length > MAX_SCRIPT_BYTES) continue;
      try { walk(JSON.parse(raw)); } catch {}
      if (products.size >= MAX_PRODUCTS) break;
    }
    return [...products.values()].slice(0, MAX_PRODUCTS);
  }
  function publish(reason, force = false) {
    publishQueued = false;
    const startedAt = performance.now(), products = collectProducts(), extractMs = performance.now() - startedAt;
    let signature;
    try { signature = JSON.stringify(products); } catch { return; }
    if (!force && signature === lastPublishedSignature) return;
    lastPublishedSignature = signature;
    try { window.postMessage({ source: SOURCE, type: "snapshot", reason: String(reason || "unknown"),
      observedAt: Date.now(), extractMs, products }, location.origin); } catch {}
  }
  function schedulePublish(reason, force = false) {
    pendingPublishReason = String(reason || pendingPublishReason || "unknown");
    pendingForcePublish = pendingForcePublish || force;
    if (publishQueued) return;
    publishQueued = true;
    requestAnimationFrame(() => {
      const nextReason = pendingPublishReason, nextForce = pendingForcePublish;
      pendingPublishReason = "";
      pendingForcePublish = false;
      publish(nextReason, nextForce);
    });
  }
  const JSON_SCRIPT_SELECTOR = 'script[type="application/json"], script[type="application/ld+json"], script[data-product-json]';
  function isJsonScript(node) {
    return Boolean(node?.nodeType === 1 && node.matches?.(JSON_SCRIPT_SELECTOR));
  }
  function hasJsonScript(node) {
    if (!node || node.nodeType !== 1) return false;
    if (isJsonScript(node)) return true;
    return Boolean(node.querySelector?.(JSON_SCRIPT_SELECTOR));
  }
  function observe() {
    if (!document.documentElement) { document.addEventListener("DOMContentLoaded", observe, { once: true }); return; }
    const observer = new MutationObserver(records => {
      if (records.some(record => isJsonScript(record.target) ||
        [...(record.addedNodes || [])].some(hasJsonScript) ||
        (record.type === "characterData" && hasJsonScript(record.target?.parentElement)))) schedulePublish("json-script-added");
    });
    observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  }
  observe();
  window.addEventListener("message", event => {
    const data = event.data;
    if (event.source === window && event.origin === location.origin &&
        data?.source === "mellojoy-content-script" && data.type === "request-page-state") {
      schedulePublish("content-script-request", true);
    }
  }, false);
  document.addEventListener("DOMContentLoaded", () => schedulePublish("dom-content-loaded"), { once: true });
  window.addEventListener("load", () => schedulePublish("window-load"), { once: true });
  schedulePublish("document-start");
})();