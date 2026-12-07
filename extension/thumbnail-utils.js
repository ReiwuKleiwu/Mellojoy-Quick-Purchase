(function (root) {
  function isOfficialImageUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === "https:" &&
        (url.hostname === "cdn.shopify.com" || url.hostname === "www.mellojoyjapan.com");
    } catch {
      return false;
    }
  }
  function isWithinOfficialWindow(hour, minute) {
    const totalMinutes = Number(hour) * 60 + Number(minute);
    return Number.isFinite(totalMinutes) && totalMinutes >= 715 && totalMinutes < 730;
  }
  function extractProductCodes(...values) {
    const codes = new Set();
    const pattern = /(?:^|[^A-Z0-9])((?:A|D|Z)\d{3}(?:-\d{1,2})?)(?=$|[^A-Z0-9])/gi;
    for (const value of values) {
      for (const match of String(value || "").matchAll(pattern)) codes.add(match[1].toUpperCase());
    }
    return [...codes];
  }
  function extractOfficialProductImage(doc, baseUrl) {
    if (!doc || typeof doc.querySelector !== "function") return "";
    const selectors = [
      'meta[property="og:image"]',
      'meta[property="og:image:secure_url"]',
      'meta[name="twitter:image"]'
    ];
    for (const selector of selectors) {
      const element = doc.querySelector(selector);
      const raw = element?.content || element?.getAttribute?.("content") || "";
      if (!raw) continue;
      try {
        const imageUrl = new URL(raw, baseUrl).href;
        if (isOfficialImageUrl(imageUrl)) return imageUrl;
      } catch {}
    }
    return "";
  }
  function applyAuto(item, imageUrl) {
    if (!imageUrl || item.manualImageUrl) return item;
    return { ...item, imageUrl, autoImageUrl: imageUrl, thumbnailSource: "official-exact-sku" };
  }
  function applyManual(item, image) {
    if (!image || !isOfficialImageUrl(image.url)) return item;
    return {
      ...item,
      autoImageUrl: item.autoImageUrl || (item.thumbnailSource === "manual-library" ? "" : item.imageUrl || ""),
      imageUrl: image.url,
      manualImageUrl: image.url,
      thumbnailSource: "manual-library"
    };
  }
  function clearManual(item) {
    if (!item.manualImageUrl) return item;
    const next = { ...item };
    delete next.manualImageUrl;
    if (next.autoImageUrl) {
      next.imageUrl = next.autoImageUrl;
      next.thumbnailSource = "official-exact-sku";
    } else {
      delete next.imageUrl;
      delete next.thumbnailSource;
    }
    return next;
  }
  function assignedImageUrls(candidates) {
    const urls = new Set();
    for (const item of Array.isArray(candidates) ? candidates : []) {
      for (const value of [item?.imageUrl, item?.manualImageUrl, item?.autoImageUrl]) {
        if (typeof value === "string" && value.trim()) urls.add(value.trim());
      }
    }
    return urls;
  }
  function pruneAssignedImages(images, candidates) {
    const assigned = assignedImageUrls(candidates);
    const seen = new Set();
    return (Array.isArray(images) ? images : []).filter(image => {
      const url = typeof image?.url === "string" ? image.url.trim() : "";
      if (!url || assigned.has(url) || seen.has(url)) return false;
      seen.add(url);
      return true;
    });
  }
  root.MellojoyThumbnailUtils = Object.freeze({
    isOfficialImageUrl, isWithinOfficialWindow, extractProductCodes, extractOfficialProductImage, applyAuto, applyManual, clearManual,
    assignedImageUrls, pruneAssignedImages
  });
})(globalThis);
