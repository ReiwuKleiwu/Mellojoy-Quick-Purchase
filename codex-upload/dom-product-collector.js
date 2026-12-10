(() => {
  "use strict";
  function parseOfficialVariantId(rawUrl, expectedOrigin = globalThis.location?.origin || "https://www.mellojoyjapan.com") {
    let url;
    try { url = new URL(String(rawUrl || "")); } catch { return null; }
    if (url.origin !== expectedOrigin) return null;
    const values = url.searchParams.getAll("variant");
    if (values.length !== 1 || !/^\d+$/.test(values[0])) return null;
    const id = Number(values[0]);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  }
  function collect(root, pageUrl, metrics, options) {
    const { codeRegex, soldOutRegex, addLabelRegex, visible, buttonText,
      officialImageUrl, expectedOrigin, documentRef, cssEscape } = options;
    function stockState(scope, text, detached = false) {
      const buttons = [...(scope?.querySelectorAll?.('button, input[type="submit"], [role="button"]') || [])];
      const add = buttons.find(button => {
        const style = button.getAttribute("style") || "";
        const shown = detached
          ? !button.hidden && button.getAttribute("aria-hidden") !== "true" &&
            !/display\s*:\s*none|visibility\s*:\s*hidden/i.test(style)
          : visible(button);
        return addLabelRegex.test(buttonText(button)) && shown &&
          !button.disabled && button.getAttribute("aria-disabled") !== "true";
      });
      if (add) return { available: true, state: "available" };
      if (soldOutRegex.test(text)) return { available: false, state: "sold-out" };
      if (/在庫あり|in\s*stock/i.test(text)) return { available: true, state: "available" };
      return { available: false, state: "unknown" };
    }
    function inspectProductCardLinks(card, cache, metricTarget) {
      const cached = cache?.get(card);
      if (cached) {
        if (metricTarget) metricTarget.cardLinkCacheHits = (metricTarget.cardLinkCacheHits || 0) + 1;
        return cached;
      }
      const productPaths = new Map(), variantIds = new Set();
      for (const anchor of card.querySelectorAll('a[href*="/products/"], a[href*="variant="]')) {
        try {
          const url = new URL(anchor.href || anchor.getAttribute("href") || "", pageUrl);
          if (url.origin !== expectedOrigin) continue;
          if (/^\/products\/[^/]+\/?$/.test(url.pathname)) productPaths.set(url.pathname, url);
          const variantId = parseOfficialVariantId(url.href, expectedOrigin);
          if (variantId) variantIds.add(variantId);
        } catch {}
      }
      const result = { productPaths, variantIds };
      cache?.set(card, result);
      if (metricTarget) metricTarget.cardLinkAnalysisCount = (metricTarget.cardLinkAnalysisCount || 0) + 1;
      return result;
    }
    function findProductCard(link, cardLinkCache, metricTarget) {
      const target = new URL(link.href || link.getAttribute("href") || "", pageUrl);
      if (target.origin !== expectedOrigin) return null;
      const targetVariantId = parseOfficialVariantId(target.href, expectedOrigin);
      const isProductPath = /^\/products\/[^/]+\/?$/.test(target.pathname);
      if (!isProductPath && !(target.pathname === "/" && targetVariantId)) return null;
      const selector = '[data-product-card], product-card, .product-card, .card-wrapper, .product-grid__item, .grid__item, .card, li, article';
      let current = link.parentElement;
      for (let depth = 0; current && depth < 7; depth += 1, current = current.parentElement) {
        if (!current.matches?.(selector)) continue;
        const { productPaths, variantIds } = inspectProductCardLinks(current, cardLinkCache, metricTarget);
        if (isProductPath && productPaths.size === 1 && productPaths.has(target.pathname)) return current;
        if (!isProductPath && variantIds.size === 1 && variantIds.has(targetVariantId)) return current;
      }
      return null;
    }
    const found = new Map(), page = new URL(pageUrl);
    const cardLinkCache = new WeakMap(), cardDataCache = new WeakMap();
    if (metrics) Object.assign(metrics, { cardLinkAnalysisCount: 0, cardLinkCacheHits: 0,
      cardMetadataBuildCount: 0, cardMetadataCacheHits: 0 });
    for (const link of root.querySelectorAll('a[href*="/products/"], a[href*="variant="]')) {
      const href = new URL(link.href, pageUrl);
      if (href.origin !== expectedOrigin) continue;
      const card = findProductCard(link, cardLinkCache, metrics);
      if (!card) continue;
      const productPaths = cardLinkCache.get(card)?.productPaths || new Map();
      const productUrl = /^\/products\/[^/]+\/?$/.test(href.pathname)
        ? href : productPaths.size === 1 ? [...productPaths.values()][0] : null;
      if (!productUrl) continue;
      const detectedVariantId = parseOfficialVariantId(href.href, expectedOrigin) ||
        parseOfficialVariantId(productUrl.href, expectedOrigin);
      let cardData = cardDataCache.get(card);
      if (cardData) {
        if (metrics) metrics.cardMetadataCacheHits += 1;
      } else {
        const text = (card.innerText || card.textContent || "").trim();
        const titleNode = card.querySelector("h1, h2, h3, [class*=product-title], [class*=card__heading]");
        cardData = {
          text, codes: [...new Set(text.match(codeRegex) || [])],
          stock: stockState(card, text, root !== documentRef),
          imageUrl: officialImageUrl(card?.querySelector("img"), pageUrl),
          cardName: text.replace(/\s+/g, " ").slice(0, 160),
          productTitle: String(link.getAttribute("aria-label") || titleNode?.innerText ||
            titleNode?.textContent || link.innerText || link.textContent ||
            card?.querySelector("img")?.getAttribute("alt") || "")
            .replace(/\s+/g, " ").trim().slice(0, 160)
        };
        cardDataCache.set(card, cardData);
        if (metrics) metrics.cardMetadataBuildCount += 1;
      }
      const { codes, stock, imageUrl, cardName } = cardData;
      if (!codes.length) found.set("url:" + productUrl.pathname + "|variant:" + (detectedVariantId || ""), {
        code: "", name: cardName, productTitle: cardData.productTitle, url: productUrl.href,
        variantId: detectedVariantId, imageUrl, ...stock, isProductPage: false
      });
      for (const code of codes) found.set(code, {
        code, name: cardName, productTitle: cardData.productTitle, url: productUrl.href,
        variantId: detectedVariantId, imageUrl, ...stock, isProductPage: false
      });
    }
    if (/\/products\//.test(page.pathname)) {
      const h1 = root.querySelector("h1");
      const heading = h1?.innerText || h1?.textContent || root.title;
      const form = root.querySelector('form[action*="/cart/add"]') || root.querySelector("[data-product-form]");
      const area = form?.closest("section") || form || root.querySelector(".product__info-container") ||
        h1?.closest("section") || h1?.parentElement;
      const text = area?.innerText || area?.textContent || heading;
      const codes = [...new Set((heading + " " + text + " " + decodeURIComponent(page.pathname)).match(codeRegex) || [])];
      const stock = stockState(area, text, root !== documentRef);
      const image = root.querySelector('media-gallery img, .product__media img, [class*="product-media"] img, img[src*="cdn.shopify.com"]');
      const imageUrl = officialImageUrl(image, pageUrl), variantLabels = new Map();
      for (const option of form?.querySelectorAll("select option") || []) {
        const label = option.textContent.trim();
        for (const code of label.match(codeRegex) || []) variantLabels.set(code, label);
      }
      for (const input of form?.querySelectorAll('input[type="radio"]') || []) {
        const label = input.id ? form.querySelector('label[for="' + cssEscape(input.id) + '"]') : null;
        const textLabel = (label?.textContent || input.value || "").trim();
        for (const code of textLabel.match(codeRegex) || []) variantLabels.set(code, textLabel);
      }
      for (const code of codes) found.set(code, {
        code, name: (heading + " " + text).replace(/\s+/g, " ").trim().slice(0, 180),
        productTitle: String(heading || "").replace(/\s+/g, " ").trim().slice(0, 160),
        url: pageUrl, variantId: parseOfficialVariantId(pageUrl, expectedOrigin), imageUrl,
        variantName: variantLabels.get(code) || "", ...stock, isProductPage: true
      });
      if (!codes.length) found.set("product:" + page.pathname, {
        code: "", name: (heading + " " + text).replace(/\s+/g, " ").trim().slice(0, 180),
        url: pageUrl, productTitle: String(heading || "").replace(/\s+/g, " ").trim().slice(0, 160),
        variantId: parseOfficialVariantId(pageUrl, expectedOrigin), imageUrl, ...stock, isProductPage: true
      });
    }
    return [...found.values()];
  }
  globalThis.MellojoyDomProductCollector = Object.freeze({ collect, parseOfficialVariantId });
})();
