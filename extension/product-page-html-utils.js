(() => {
  "use strict";
  const clean = (value, limit = 240) => String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, limit);
  const positiveId = value => { const number = Number(value); return Number.isSafeInteger(number) && number > 0 ? number : null; };
  function getOfficialHandle(value) {
    try { const url = new URL(String(value || "")); if (url.origin !== "https://www.mellojoyjapan.com") return "";
      const match = url.pathname.match(/^\/products\/([^/]+)\/?$/); if (!match) return "";
      const handle = decodeURIComponent(match[1]); return handle && !handle.includes("/") && !handle.includes("\\") ? handle : "";
    } catch { return ""; }
  }
  function attr(tag, name) {
    const match = tag.match(new RegExp("\\s" + name + "\\s*=\\s*(['\"])(.*?)\\1", "i"));
    return clean(match?.[2] ?? "", 2048);
  }
  function variantFrom(value) {
    if (!value || typeof value !== "object") return null;
    let id = positiveId(value.id ?? value.variantId ?? value.variant_id);
    const url = String(value.url || value["@id"] || "");
    if (!id && url) { try { id = positiveId(new URL(url, "https://www.mellojoyjapan.com").searchParams.get("variant")); } catch {} }
    const options = Array.isArray(value.options) ? value.options.map(v => clean(v, 80)).filter(Boolean) :
      (value.options && typeof value.options === "object" ? Object.values(value.options).map(v => clean(v, 80)).filter(Boolean) : []);
    const title = clean(value.title || value.name || value.variantTitle || value.public_title || options.join(" / "), 120);
    const availability = String(value.availability || "").toLowerCase();
    const available = typeof value.available === "boolean" ? value.available :
      (availability.includes("instock") ? true : availability.includes("outofstock") ? false : null);
    const priceValue = value.price ?? value.price_amount;
    const price = Number.isFinite(Number(priceValue)) ? Math.round(Number(priceValue) * (String(priceValue).includes(".") ? 100 : 1)) : null;
    return { id, title, options, sku: clean(value.sku, 64), available, price };
  }
  function productFromObject(value, expectedHandle) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const handle = clean(value.handle || value.url_handle || "", 512);
    if (handle && handle !== expectedHandle) return null;
    const title = clean(value.title || value.name || "", 240);
    const rawVariants = Array.isArray(value.variants) ? value.variants :
      Array.isArray(value.hasVariant) ? value.hasVariant : (value.offers ? (Array.isArray(value.offers) ? value.offers : [value.offers]) : []);
    const variants = rawVariants.map(variantFrom).filter(Boolean);
    if (!title && !variants.length) return null;
    const id = positiveId(value.id ?? value.productId ?? value.product_id);
    const images = (Array.isArray(value.images) ? value.images : [value.image].filter(Boolean))
      .map(item => typeof item === "string" ? item : item?.src || item?.url || "")
      .filter(url => /^https:\/\/(?:www\.mellojoyjapan\.com|cdn\.shopify\.com)\//i.test(String(url))).slice(0, 12);
    const options = (Array.isArray(value.options) ? value.options : []).map(option => ({
      name: clean(option?.name, 80), values: Array.isArray(option?.values) ? option.values.map(v => clean(v, 80)).filter(Boolean).slice(0, 20) : []
    })).filter(option => option.name);
    return { id, handle: expectedHandle, title, variants, available: typeof value.available === "boolean" ? value.available : null,
      price: Number.isFinite(Number(value.price)) ? Number(value.price) : null, images, options };
  }
  function collectObjects(root, expectedHandle, output, seen, depth = 0) {
    if (!root || typeof root !== "object" || depth > 12 || seen.size > 12000 || seen.has(root)) return;
    seen.add(root);
    if (Array.isArray(root)) { for (const item of root) collectObjects(item, expectedHandle, output, seen, depth + 1); return; }
    const candidate = productFromObject(root, expectedHandle); if (candidate) output.push(candidate);
    for (const value of Object.values(root)) if (value && typeof value === "object") collectObjects(value, expectedHandle, output, seen, depth + 1);
  }
  function extractJsonAfterAssignment(source, start) {
    const objectStart = source.indexOf("{", start);
    if (objectStart < 0) return null;
    let depth = 0, inString = false, escaped = false;
    for (let index = objectStart; index < source.length; index += 1) {
      const char = source[index];
      if (inString) {
        if (escaped) escaped = false;
        else if (char === "\\") escaped = true;
        else if (char === '"') inString = false;
        continue;
      }
      if (char === '"') { inString = true; continue; }
      if (char === "{") depth += 1;
      else if (char === "}") {
        depth -= 1;
        if (depth === 0) {
          try { return JSON.parse(source.slice(objectStart, index + 1)); } catch { return null; }
        }
      }
    }
    return null;
  }
  function parseProductPageHtml(html, sourceUrl, fetchedAt = Date.now()) {
    const handle = getOfficialHandle(sourceUrl);
    if (!handle) throw new Error("日本公式の商品ページURLではありません");
    const source = String(html || "");
    if (!source || source.length > 5 * 1024 * 1024) throw new Error("商品ページHTMLが空、またはサイズ上限を超えています");
    const candidates = [], scripts = [...source.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];
    for (const match of scripts) {
      const type = attr(match[1], "type").toLowerCase(), body = match[2].trim();
      if (!body || body.length > 2 * 1024 * 1024) continue;
      if (type.includes("json")) {
        try { collectObjects(JSON.parse(body), handle, candidates, new Set()); } catch {}
      }
      const assignments = /(?:window\.)?ShopifyAnalytics\.meta\.product\s*=\s*/g;
      let assignment;
      while ((assignment = assignments.exec(body))) {
        const embedded = extractJsonAfterAssignment(body, assignment.index + assignment[0].length);
        if (embedded) collectObjects(embedded, handle, candidates, new Set());
      }
    }
    const meta = [...source.matchAll(/<meta\b[^>]*>/gi)].map(match => match[0]);
    const metaValue = (property, name) => {
      const tag = meta.find(item => attr(item, "property").toLowerCase() === property || attr(item, "name").toLowerCase() === name);
      return tag ? attr(tag, "content") : "";
    };
    const titleTag = source.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i);
    const fallbackTitle = clean(metaValue("og:title", "title") || (titleTag ? titleTag[1].replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#39;/g, "'") : ""), 240);
    candidates.sort((a, b) => (b.variants.length - a.variants.length) || (Number(Boolean(b.id)) - Number(Boolean(a.id))));
    const best = candidates[0] || { id: null, handle, title: fallbackTitle, variants: [], available: null, price: null, images: [], options: [] };
    const title = best.title || fallbackTitle;
    if (!title) throw new Error("HTML内に商品名を確認できませんでした");
    const variants = best.variants.slice(0, 50);
    return { productId: best.id, handle, title, price: best.price, available: best.available, variants, images: best.images, options: best.options,
      sourceUrl: "https://www.mellojoyjapan.com/products/" + encodeURIComponent(handle), sourceType: "product-page-html", parserVersion: 1, fetchedAt,
      identityEvidence: { titleSource: best.title ? "embedded-product-data" : "meta-or-title", variantCount: variants.length,
        variantsWithId: variants.filter(v => v.id).length, productIdAvailable: Boolean(best.id) } };
  }
  function sanitizeSnapshot(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("HTML商品スナップショットが不正です");
    const sourceUrl = String(input.sourceUrl || "");
    const handle = getOfficialHandle(sourceUrl);
    if (!handle || handle !== String(input.handle || "")) throw new Error("HTML商品スナップショットのHandle・URLが一致しません");
    const title = clean(input.title, 240);
    if (!title) throw new Error("HTML商品スナップショットの商品名がありません");
    const variants = (Array.isArray(input.variants) ? input.variants : []).slice(0, 50).map(item => ({
      id: positiveId(item?.id), title: clean(item?.title, 120),
      options: (Array.isArray(item?.options) ? item.options : []).slice(0, 6).map(value => clean(value, 80)),
      sku: clean(item?.sku, 64), available: typeof item?.available === "boolean" ? item.available : null,
      price: Number.isFinite(Number(item?.price)) ? Number(item.price) : null
    }));
    const images = (Array.isArray(input.images) ? input.images : []).slice(0, 12)
      .filter(value => /^https:\/\/(?:www\.mellojoyjapan\.com|cdn\.shopify\.com)\//i.test(String(value)))
      .map(value => String(value).slice(0, 2048));
    const options = (Array.isArray(input.options) ? input.options : []).slice(0, 6).map(option => ({
      name: clean(option?.name, 80), values: (Array.isArray(option?.values) ? option.values : []).slice(0, 20).map(value => clean(value, 80))
    })).filter(option => option.name);
    return {
      productId: positiveId(input.productId), handle, title, price: Number.isFinite(Number(input.price)) ? Number(input.price) : null,
      available: typeof input.available === "boolean" ? input.available : null, variants, images, options,
      sourceUrl: "https://www.mellojoyjapan.com/products/" + encodeURIComponent(handle),
      sourceType: "product-page-html", parserVersion: 1,
      fetchedAt: positiveId(input.fetchedAt) || Date.now(),
      identityEvidence: {
        titleSource: input.identityEvidence?.titleSource === "embedded-product-data" ? "embedded-product-data" : "meta-or-title",
        variantCount: variants.length, variantsWithId: variants.filter(item => item.id).length,
        productIdAvailable: Boolean(positiveId(input.productId))
      }
    };
  }
  function latestBulkSnapshots(records) {
    return (Array.isArray(records) ? records : []).map(entry => {
      const versions = Array.isArray(entry?.versions) ? entry.versions : []; return versions.length ? versions[versions.length - 1] : null;
    }).filter(Boolean);
  }
  function compareProductSources(bulkRecords, htmlRecords) {
    const bulk = latestBulkSnapshots(bulkRecords), html = Array.isArray(htmlRecords) ? htmlRecords : [];
    const byHandle = list => new Map(list.map(item => [String(item.handle || ""), item]).filter(([handle]) => handle));
    const bulkMap = byHandle(bulk), htmlMap = byHandle(html), handles = [...new Set([...bulkMap.keys(), ...htmlMap.keys()])].sort();
    const results = handles.map(handle => {
      const a = bulkMap.get(handle), b = htmlMap.get(handle);
      if (!a) return { handle, status: "HTMLのみ", bulkTitle: "", htmlTitle: b.title || "", productIdMatch: null, variantIdOverlap: [] };
      if (!b) return { handle, status: "HTML未取得（JSONのみ記録）", bulkTitle: a.title || "", htmlTitle: "", productIdMatch: null, variantIdOverlap: [] };
      const bulkIds = new Set((a.variants || []).map(v => Number(v.id)).filter(Boolean));
      const htmlIds = (b.variants || []).map(v => v.id).filter(id => id && bulkIds.has(Number(id)));
      const titleMatch = clean(a.title).normalize("NFKC") === clean(b.title).normalize("NFKC");
      const productIdMatch = a.productId && b.productId ? Number(a.productId) === Number(b.productId) : null;
      const status = productIdMatch === false || !titleMatch || (bulkIds.size && (b.variants || []).some(v => v.id) && htmlIds.length === 0)
        ? "内容不一致" : "両方に存在";
      return { handle, status, bulkTitle: a.title || "", htmlTitle: b.title || "", productIdMatch, titleMatch, variantIdOverlap: [...new Set(htmlIds)] };
    });
    return { generatedAt: Date.now(), summary: { bulkCount: bulk.length, htmlCount: html.length,
      both: results.filter(item => item.status === "両方に存在").length, bulkOnly: results.filter(item => item.status === "一括JSONのみ").length,
      htmlOnly: results.filter(item => item.status === "HTMLのみ").length, conflicts: results.filter(item => item.status === "内容不一致").length }, results };
  }
  globalThis.MellojoyProductPageHtmlUtils = Object.freeze({ getOfficialHandle, parseProductPageHtml, sanitizeSnapshot, compareProductSources });
})();