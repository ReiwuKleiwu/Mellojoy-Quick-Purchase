(() => {
  "use strict";
  function createCollector(options = {}) {
    const collector = options.collector || globalThis.MellojoyDomProductCollector;
    const locationRef = options.locationRef || globalThis.location;
    const documentRef = options.documentRef || globalThis.document;
    const expectedOrigin = options.expectedOrigin || locationRef?.origin || "https://www.mellojoyjapan.com";
    if (typeof collector?.collect !== "function") throw new TypeError("DOM product collector is required");

    function officialImageUrl(image, baseUrl = locationRef?.href || expectedOrigin + "/") {
      const raw = image?.currentSrc || image?.src || image?.getAttribute("data-src") || "";
      if (!raw) return "";
      try {
        const url = new URL(raw, baseUrl);
        return url.protocol === "https:" &&
          (url.hostname === "www.mellojoyjapan.com" || url.hostname.endsWith(".shopify.com"))
          ? url.href : "";
      } catch { return ""; }
    }

    return Object.freeze({
      collect(root = documentRef, pageUrl = locationRef?.href || expectedOrigin + "/", metrics = null) {
        return collector.collect(root, pageUrl, metrics, {
          codeRegex: options.codeRegex,
          soldOutRegex: options.soldOutRegex,
          addLabelRegex: options.addLabelRegex,
          visible: options.visible,
          buttonText: options.buttonText,
          officialImageUrl,
          expectedOrigin,
          documentRef,
          cssEscape: options.cssEscape
        });
      }
    });
  }
  globalThis.MellojoyDomProductCollectorAdapter = Object.freeze({ createCollector });
})();
