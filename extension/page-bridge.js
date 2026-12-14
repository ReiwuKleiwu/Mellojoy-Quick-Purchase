(() => {
  "use strict";
  const SOURCE = "mellojoy-page-state-bridge";
  if (window.__mellojoyPageStateBridgeLoaded) return;
  window.__mellojoyPageStateBridgeLoaded = true;
  const MAX_SCRIPT_COUNT = 60, MAX_SCRIPT_BYTES = 262144, MAX_PRODUCTS = 40, MAX_VARIANTS = 100;
  const METRICS_FLUSH_INTERVAL_MS = 1000;
  const parsedScriptCache = new WeakMap();
  let publishQueued = false, lastPublishedSignature = "", pendingForcePublish = false, pendingPublishReason = "";
  let lastMetricsPublishedAt = 0;
  let pendingMetrics = createEmptyMetrics();
  const textEncoder = new TextEncoder();
  const scriptByteBuffer = new Uint8Array(MAX_SCRIPT_BYTES + 4);
  function createEmptyMetrics() {
    return { jsonScriptCount: 0, jsonScriptBytes: 0, jsonScriptParsedCount: 0,
      jsonScriptCacheHits: 0, jsonScriptOversizeCount: 0, jsonScriptParseMs: 0, extractMs: 0 };
  }
  function accumulateMetrics(metrics, extractMs) {
    pendingMetrics.jsonScriptCount += metrics.jsonScriptCount;
    pendingMetrics.jsonScriptBytes += metrics.jsonScriptBytes;
    pendingMetrics.jsonScriptParsedCount += metrics.jsonScriptParsedCount;
    pendingMetrics.jsonScriptCacheHits += metrics.jsonScriptCacheHits;
    pendingMetrics.jsonScriptOversizeCount += metrics.jsonScriptOversizeCount;
    pendingMetrics.jsonScriptParseMs += metrics.jsonScriptParseMs;
    pendingMetrics.extractMs += extractMs;
  }
  function takeMetrics(productCount) {
    const result = { ...pendingMetrics, productCount };
    pendingMetrics = createEmptyMetrics();
    return result;
  }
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
    const metrics = { jsonScriptCount: 0, jsonScriptBytes: 0, jsonScriptParsedCount: 0,
      jsonScriptCacheHits: 0, jsonScriptOversizeCount: 0, jsonScriptParseMs: 0 };
    const addNormalized = product => {
      if (!product) return;
      const old = products.get(product.handle);
      if (old) {
        if (product.variants.length > old.variants.length) products.set(product.handle, product);
      } else if (products.size < MAX_PRODUCTS) products.set(product.handle, product);
    };
    const add = raw => addNormalized(normalizeProduct(raw));
    try { add(window.ShopifyAnalytics?.meta?.product); } catch {}
    try { add(window.meta?.product); } catch {}
    const scripts = [...document.querySelectorAll('script[type="application/json"], script[type="application/ld+json"], script[data-product-json]')].slice(0, MAX_SCRIPT_COUNT);
    let visitedNodes = 0;
    const walk = (value, scriptProducts, depth = 0) => {
      if (++visitedNodes > 5000 || depth > 5 || scriptProducts.size >= MAX_PRODUCTS) return;
      if (Array.isArray(value)) { for (const item of value.slice(0, 100)) walk(item, scriptProducts, depth + 1); return; }
      if (!isObject(value)) return;
      const product = normalizeProduct(value);
      if (product) {
        const old = scriptProducts.get(product.handle);
        if (!old || product.variants.length > old.variants.length) scriptProducts.set(product.handle, product);
      }
      for (const key of ["product", "products", "data", "props", "initialState", "productData"]) {
        if (value[key] && typeof value[key] === "object") walk(value[key], scriptProducts, depth + 1);
      }
    };
    for (const script of scripts) {
      if (products.size >= MAX_PRODUCTS) break;
      metrics.jsonScriptCount++;
      const raw = String(script.textContent || "");
      if (!raw) continue;
      let cached = parsedScriptCache.get(script);
      if (cached && cached.raw === raw) {
        metrics.jsonScriptBytes += cached.bytes;
        if (cached.oversize) {
          metrics.jsonScriptOversizeCount++;
          continue;
        }
        metrics.jsonScriptCacheHits++;
        for (const product of cached.products) addNormalized(product);
      } else {
        // Count exact UTF-8 bytes for in-limit scripts; for oversized scripts,
        // stop after the limit plus one maximum UTF-8 code point to bound allocation/work.
        const encoded = textEncoder.encodeInto(raw, scriptByteBuffer);
        const bytes = encoded.written;
        const oversize = bytes > MAX_SCRIPT_BYTES || encoded.read < raw.length;
        metrics.jsonScriptBytes += bytes;
        if (oversize) {
          metrics.jsonScriptOversizeCount++;
          parsedScriptCache.set(script, { raw, bytes, oversize: true, products: [] });
          continue;
        }
        const parseStartedAt = performance.now();
        let parsed = null;
        try { parsed = JSON.parse(raw); } catch {}
        metrics.jsonScriptParseMs += Math.max(0, performance.now() - parseStartedAt);
        metrics.jsonScriptParsedCount++;
        const scriptProducts = new Map();
        if (parsed) walk(parsed, scriptProducts);
        const normalizedProducts = [...scriptProducts.values()];
        parsedScriptCache.set(script, { raw, bytes, oversize: false, products: normalizedProducts });
        for (const product of normalizedProducts) addNormalized(product);
      }
      if (products.size >= MAX_PRODUCTS) break;
    }
    return { products: [...products.values()].slice(0, MAX_PRODUCTS), metrics };
  }
  function publish(reason, force = false) {
    publishQueued = false;
    const startedAt = performance.now();
    const collected = collectProducts();
    const extractMs = Math.max(0, performance.now() - startedAt);
    const products = collected.products;
    let signature;
    try { signature = JSON.stringify(products); } catch { return; }
    const changed = signature !== lastPublishedSignature;
    accumulateMetrics(collected.metrics, extractMs);
    const now = performance.now();
    if (!force && !changed) {
      if (now - lastMetricsPublishedAt < METRICS_FLUSH_INTERVAL_MS) return;
      const metrics = takeMetrics(products.length);
      lastMetricsPublishedAt = now;
      try { window.postMessage({ source: SOURCE, type: "metrics", reason: String(reason || "unknown"),
        observedAt: Date.now(), metrics }, location.origin); } catch {}
      return;
    }
    lastPublishedSignature = signature;
    const metrics = takeMetrics(products.length);
    lastMetricsPublishedAt = now;
    try { window.postMessage({ source: SOURCE, type: "snapshot", reason: String(reason || "unknown"),
      observedAt: Date.now(), extractMs: metrics.extractMs, metrics, products }, location.origin); } catch {}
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