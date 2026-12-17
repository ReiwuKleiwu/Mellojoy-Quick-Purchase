(() => {
  "use strict";
  const MAX_PRODUCTS = 250, MAX_VERSIONS_PER_PRODUCT = 3;
  const MAX_TOTAL_BYTES = 3 * 1024 * 1024, MAX_SNAPSHOT_BYTES = 32 * 1024;
  const clean = (v, n) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
  const integer = v => Number.isSafeInteger(Number(v)) && Number(v) >= 0 ? Number(v) : null;
  const officialUrl = value => {
    const raw = String(imageSource(value) || "").trim();
    if (!raw) return "";
    try {
      // Shopify may emit protocol-relative or store-relative image paths.
      // Resolve only against the official storefront, then enforce HTTPS and the existing host allowlist.
      const u = new URL(raw, "https://www.mellojoyjapan.com");
      return u.protocol === "https:" && !u.username && !u.password && !u.port &&
        (u.hostname === "www.mellojoyjapan.com" || u.hostname.endsWith(".shopify.com")) ? u.href : "";
    } catch { return ""; }
  };
  function sanitizeSnapshotRecord(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid product data snapshot");
    const handle = clean(input.handle, 512), sourceUrl = officialUrl(input.sourceUrl), title = clean(input.title, 240), productId = integer(input.productId);
    let source, sourceHandle = "";
    try {
      source = new URL(sourceUrl);
      const match = source.pathname.match(/^\/products\/([^/]+)\/?$/);
      sourceHandle = match ? decodeURIComponent(match[1]) : "";
    } catch {}
    if (!handle || !/^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u.test(handle) || !sourceUrl ||
        source?.origin !== "https://www.mellojoyjapan.com" || sourceHandle !== handle || !title || !productId) throw new Error("The product data lacks identifying fields");
    const variants = (Array.isArray(input.variants) ? input.variants : []).slice(0, 50).map(v => ({
      id: integer(v?.id), title: clean(v?.title, 120),
      options: (Array.isArray(v?.options) ? v.options : []).slice(0, 6).map(x => clean(x, 80)),
      sku: clean(v?.sku, 64), available: typeof v?.available === "boolean" ? v.available : null, price: integer(v?.price)
    })).filter(v => v.id);
    const images = (Array.isArray(input.images) ? input.images : []).slice(0, 12).map(officialUrl).filter(Boolean);
    const featuredImage = officialUrl(input.featuredImage);
    const options = (Array.isArray(input.options) ? input.options : []).slice(0, 6).map(v => ({
      name: clean(v?.name, 80), values: (Array.isArray(v?.values) ? v.values : []).slice(0, 20).map(x => clean(x, 80))
    })).filter(v => v.name);
    const record = { productId, handle, title, price: integer(input.price), available: typeof input.available === "boolean" ? input.available : null,
      variants, images, featuredImage, options, createdAt: clean(input.createdAt, 48), publishedAt: clean(input.publishedAt, 48),
      sourceUrl, fetchedAt: integer(input.fetchedAt) || Date.now() };
    record.fingerprint = JSON.stringify({ productId, handle, title, price: record.price, available: record.available, variants, images, featuredImage, options });
    if (new TextEncoder().encode(JSON.stringify(record)).byteLength > MAX_SNAPSHOT_BYTES) throw new Error("The product data snapshot exceeds the storage limit");
    return record;
  }
  function buildSnapshot(product, meta = {}) {
    if (!product || typeof product !== "object" || Array.isArray(product)) throw new Error("Invalid product data");
    const handle = clean(meta.handle, 512);
    if (!handle || String(product.handle || "") !== handle) throw new Error("The product data handle does not match the detected URL");
    return sanitizeSnapshotRecord({ productId: product.id, handle, title: product.title, price: product.price, available: product.available,
      variants: product.variants, images: product.images, featuredImage: product.featured_image, options: product.options,
      createdAt: product.created_at, publishedAt: product.published_at, sourceUrl: meta.sourceUrl, fetchedAt: meta.fetchedAt });
  }
  const imageFieldType = value => value === undefined ? "undefined" : value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
  function imageSource(value) {
    if (typeof value === "string") return value;
    if (!value || typeof value !== "object" || Array.isArray(value)) return "";
    return value.src || value.url || value.originalSrc || value.original_src || "";
  }
  function imageHost(value) {
    try {
      const url = new URL(String(imageSource(value) || ""), "https://www.mellojoyjapan.com");
      return url.protocol === "https:" ? url.hostname.toLowerCase() : "";
    } catch { return ""; }
  }
  function imageValueFormat(value) {
    const raw = String(imageSource(value) || "").trim();
    if (!raw) return value && typeof value === "object" ? "object-unrecognized" :
      value === undefined ? "undefined" : value === null ? "null" : "empty";
    if (/^https:\/\//i.test(raw)) return "absolute-https";
    if (/^http:\/\//i.test(raw)) return "absolute-http";
    if (/^\/\//.test(raw)) return "protocol-relative";
    if (/^\/(?!\/)/.test(raw)) return "root-relative";
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) return "other-scheme";
    return "relative-path";
  }
  // Raw values and normalized snapshot counts are kept separate so diagnostics
  // can identify whether the source response or normalization removed images.
  // Only value types and hostnames are returned; full image URLs are never logged.
  function inspectImageFields(product, snapshot = null) {
    const rawImages = product?.images;
    const values = Array.isArray(rawImages) ? rawImages.slice(0, 12) : [];
    const valueTypes = [...new Set(values.map(imageFieldType))].sort();
    const formats = [...new Set(values.map(imageValueFormat))].sort();
    const hosts = [...new Set(values.map(imageHost).filter(Boolean))].sort();
    const featured = product?.featured_image;
    return {
      productJsonRawImagesFieldType: imageFieldType(rawImages),
      productJsonRawImagesCount: Array.isArray(rawImages) ? rawImages.length : null,
      productJsonRawImageValueTypes: valueTypes.join("|"),
      productJsonRawImageUrlFormats: formats.join("|"),
      productJsonRawImageHosts: hosts.join("|"),
      productJsonRawFeaturedImageType: imageFieldType(featured),
      productJsonRawFeaturedImagePresent: Boolean(featured),
      productJsonRawFeaturedImageFormat: imageValueFormat(featured),
      productJsonRawFeaturedImageHost: imageHost(featured),
      productJsonNormalizedImagesCount: Array.isArray(snapshot?.images) ? snapshot.images.length : null,
      productJsonNormalizedFeaturedImagePresent: snapshot ? Boolean(snapshot.featuredImage) : null
    };
  }
  const latestAt = item => Math.max(0, ...(Array.isArray(item?.versions) ? item.versions.map(v => Number(v?.fetchedAt) || 0) : []));
  function mergeSnapshotRecords(current, incoming) {
    const snapshot = sanitizeSnapshotRecord(incoming), records = JSON.parse(JSON.stringify(Array.isArray(current) ? current : []));
    const index = records.findIndex(v => v?.handle === snapshot.handle);
    let versions = index >= 0 && Array.isArray(records[index].versions) ? records[index].versions : [];
    const same = versions.findIndex(v => v?.fingerprint === snapshot.fingerprint);
    if (same >= 0) versions[same] = { ...versions[same], fetchedAt: snapshot.fetchedAt, sourceUrl: snapshot.sourceUrl };
    else versions = [...versions, snapshot].slice(-MAX_VERSIONS_PER_PRODUCT);
    const entry = { handle: snapshot.handle, title: snapshot.title, productId: snapshot.productId, versions };
    if (index >= 0) records[index] = entry; else records.push(entry);
    records.sort((a, b) => latestAt(b) - latestAt(a));
    const bytes = v => new TextEncoder().encode(JSON.stringify(v)).byteLength;
    const bounded = records.slice(0, MAX_PRODUCTS);
    while (bounded.length && bytes(bounded) > MAX_TOTAL_BYTES) {
      const oldestIndex = bounded.reduce((old, v, i, all) => latestAt(v) < latestAt(all[old]) ? i : old, 0);
      if (bounded[oldestIndex].versions.length > 1) bounded[oldestIndex].versions.shift(); else bounded.splice(oldestIndex, 1);
    }
    return { records: bounded, changed: same < 0, productCount: bounded.length,
      versionCount: bounded.reduce((sum, v) => sum + v.versions.length, 0), bytes: bytes(bounded) };
  }
  function summarize(records) { const list = Array.isArray(records) ? records : []; return {
    products: list.length, versions: list.reduce((sum, v) => sum + (Array.isArray(v.versions) ? v.versions.length : 0), 0),
    bytes: new TextEncoder().encode(JSON.stringify(list)).byteLength
  }; }
  globalThis.MellojoyProductJsonSnapshotUtils = Object.freeze({ MAX_PRODUCTS, MAX_VERSIONS_PER_PRODUCT, MAX_TOTAL_BYTES,
    MAX_SNAPSHOT_BYTES, sanitizeSnapshotRecord, buildSnapshot, inspectImageFields, mergeSnapshotRecords, summarize });
})();