// The shop's product list as plain data (/collections/all/products.json): the same products as the page
// /collections/all, answered in less than half the time. It is only used to notice stock earlier. Which product and
// variant may be bought is still decided by the strict checks with fresh product data. Pure logic, no requests.
(() => {
  "use strict";
  const PATH = "/collections/all/products.json?limit=250";
  const ORIGIN = "https://www.mellojoyjapan.com";
  const text = value => String(value || "").replace(/\s+/g, " ").trim().slice(0, 160);

  // Items in the shape of the page collector. Throws when the answer cannot tell what is in stock,
  // so that the caller goes back to the page alone.
  function readProducts(payload, { codeRegex, isOfficialImageUrl = () => false } = {}) {
    const products = Array.isArray(payload?.products) ? payload.products : [];
    if (!products.length) throw new Error("The product data list is empty or unreadable");
    const items = [];
    for (const product of products) {
      const handle = String(product?.handle || "");
      const variants = Array.isArray(product?.variants) ? product.variants : [];
      if (!/^[^/?#\s]+$/.test(handle) || !variants.some(variant => typeof variant?.available === "boolean")) continue;
      const available = variants.some(variant => variant?.available === true);
      const title = text(product.title);
      const image = String(product.images?.[0]?.src || "");
      const codes = codeRegex ? [...new Set(title.match(codeRegex) || [])] : [];
      for (const code of codes.length ? codes : [""]) {
        // No Variant ID: the list says nothing about the variant the user selected.
        items.push({ code, name: title, productTitle: title, url: ORIGIN + "/products/" + handle, variantId: null,
          imageUrl: isOfficialImageUrl(image) ? image : "", available, state: available ? "available" : "sold-out", isProductPage: false });
      }
    }
    if (!items.length) throw new Error("The product data list has no stock information");
    return items;
  }

  // Remembers when each list first showed a product as buyable, to compare how fast the lists are. The page often has
  // no stock word for a buyable product, so everything there that is not sold out counts, as in the detection.
  function createStockRace() {
    const inStock = new Map(), first = new Map();
    return Object.freeze({
      record(pageType, items, observedAt, requestStartedAt = null) {
        const previous = inStock.get(pageType), current = new Set(), events = [];
        for (const item of items || []) {
          if (!item || item.state === "sold-out") continue;
          let key = "";
          try { key = new URL(item.url).pathname; } catch { continue; }
          if (current.has(key)) continue;
          current.add(key);
          if (previous?.has(key)) continue;
          if (!first.has(key)) first.set(key, { pageType, observedAt });
          events.push({ event: "first-in-stock", pageType, productCode: String(item.code || ""), productUrl: item.url, observedAt, requestStartedAt,
            // Already in stock at the first look at this list: says nothing about which list is faster.
            atFirstLook: !previous, firstPageType: first.get(key).pageType, behindFirstMs: observedAt - first.get(key).observedAt });
        }
        inStock.set(pageType, current);
        return events;
      }
    });
  }
  globalThis.MellojoyCollectionJsonUtils = Object.freeze({ PATH, readProducts, createStockRace });
})();
