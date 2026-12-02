(() => {
  if (window.__mellojoyQuickPurchaseLoaded) return;
  window.__mellojoyQuickPurchaseLoaded = true;

  const CODE_RE = /\b(?:A\d{3}|Z\d{3}(?:-\d{1,2})?)\b/g;
  const SOLD_OUT = /売り切れ|在庫切れ|sold\s*out|out\s*of\s*stock/i;
  const ADD_LABEL = /カートに追加|add\s*to\s*cart|購入する/i;
  let scanQueued = false;
  let lastSignature = "";

  function stockState(scope, text) {
    if (SOLD_OUT.test(text)) return { available: false, state: "sold-out" };
    if (/在庫あり|in\s*stock/i.test(text)) return { available: true, state: "available" };
    const addButton = [...(scope?.querySelectorAll?.('button, input[type="submit"], [role="button"]') || [])]
      .find(button => ADD_LABEL.test(
        (button.innerText || button.value || button.getAttribute("aria-label") || "").trim()
      ));
    if (addButton && !addButton.disabled && addButton.getAttribute("aria-disabled") !== "true") {
      return { available: true, state: "available" };
    }
    return { available: false, state: "unknown" };
  }

  function collect() {
    const found = new Map();
    const links = [...document.querySelectorAll('a[href*="/products/"]')];
    for (const link of links) {
      const href = new URL(link.href, location.href);
      if (href.origin !== location.origin) continue;
      const card = link.closest('[class*="card"], [class*="product"], li, article') || link.parentElement;
      const text = (card?.innerText || link.innerText || link.getAttribute("aria-label") || "").trim();
      const codes = [...new Set(text.match(CODE_RE) || [])];
      if (!codes.length) continue;
      const stock = stockState(card, text);
      for (const code of codes) {
        found.set(code, {
          code, name: text.replace(/\s+/g, " ").slice(0, 100),
          url: href.href, ...stock
        });
      }
    }

    if (/\/products\//.test(location.pathname)) {
      const headingElement = document.querySelector("h1");
      const heading = headingElement?.innerText || document.title;
      const codes = [...new Set(heading.match(CODE_RE) || [])];
      if (codes.length) {
        const productArea =
          document.querySelector('form[action*="/cart/add"]') ||
          document.querySelector("[data-product-form]") ||
          document.querySelector(".product__info-container") ||
          headingElement?.closest("section") ||
          headingElement?.parentElement;
        const productText = productArea?.innerText || heading;
        const stock = stockState(productArea, productText);
        for (const code of codes) {
          found.set(code, {
            code, name: heading.trim().slice(0, 100),
            url: location.href, ...stock
          });
        }
      }
    }
    return [...found.values()];
  }

  function scheduleScan() {
    if (scanQueued) return;
    scanQueued = true;
    requestAnimationFrame(() => {
      scanQueued = false;
      const items = collect();
      const signature = items.map(x => [x.code, x.url, x.state].join("|")).sort().join(";");
      if (!signature || signature === lastSignature) return;
      lastSignature = signature;
      chrome.runtime.sendMessage({ type: "PRODUCT_DETECTIONS", items }).catch(() => {});
    });
  }

  const observer = new MutationObserver(scheduleScan);
  observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  scheduleScan();
})();