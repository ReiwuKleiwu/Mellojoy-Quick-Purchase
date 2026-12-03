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
    return Number.isFinite(totalMinutes) && totalMinutes >= 715 && totalMinutes <= 730;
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
  root.MellojoyThumbnailUtils = Object.freeze({ isOfficialImageUrl, isWithinOfficialWindow, applyAuto, applyManual, clearManual });
})(globalThis);
