(() => {
  if (window.__mellojoyQuickPurchaseLoaded) return;
  window.__mellojoyQuickPurchaseLoaded = true;

  const CODE_RE = /\b(?:A\d{3}|Z\d{3}(?:-\d{1,2})?)\b/g;
  const SOLD_OUT = /売り切れ|在庫切れ|sold\s*out|out\s*of\s*stock/i;
  const IN_STOCK = /在庫あり|カートに追加|add\s*to\s*cart|購入する/i;
  let scanQueued = false;
  let lastSignature = "";

  function collect() {
    const links = [...document.querySelectorAll('a[href*="/products/"]')];
    const found = new Map();

    for (const link of links) {
      const href = new URL(link.href, location.href);
      if (href.origin !== location.origin) continue;
      const card = link.closest(
        '[class*="card"], [class*="product"], li, article'
      ) || link.parentElement;
      const text = (card?.innerText || link.innerText || link.getAttribute("aria-label") || "").trim();
      const codes = [...new Set(text.match(CODE_RE) || [])];
      if (!codes.length) continue;

      for (const code of codes) {
        const soldOut = SOLD_OUT.test(text);
        const inStock = !soldOut && IN_STOCK.test(text);
        const name = text.replace(/\s+/g, " ").slice(0, 100);
        found.set(code, {
          code,
          name,
          url: href.href,
          available: inStock,
          state: soldOut ? "sold-out" : inStock ? "available" : "unknown"
        });
      }
    }
    return [...found.values()];
  }

  function scheduleScan() {
    if (scanQueued) return;
    scanQueued = true;
    requestAnimationFrame(async () => {
      scanQueued = false;
      const items = collect();
      const signature = items.map(x => [x.code, x.url, x.state].join("|")).sort().join(";");
      if (!signature || signature === lastSignature) return;
      lastSignature = signature;
      chrome.runtime.sendMessage({ type: "PRODUCT_DETECTIONS", items }).catch(() => {});
      const { enabled } = await chrome.storage.local.get("enabled");
      document.documentElement.dataset.mellojoyMonitor = enabled ? "on" : "off";
    });
  }

  const observer = new MutationObserver(scheduleScan);
  observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  scheduleScan();

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.enabled) scheduleScan();
  });
})();