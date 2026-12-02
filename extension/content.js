(() => {
  if (window.__mellojoyQuickPurchaseLoaded) return;
  window.__mellojoyQuickPurchaseLoaded = true;
  const CODE_RE = /\b(?:A\d{3}|Z\d{3}(?:-\d{1,2})?)\b/g;
  const SOLD_OUT = /売り切れ|在庫切れ|sold\s*out|out\s*of\s*stock/i;
  const ADD_LABEL = /カートに追加|add\s*to\s*cart|購入する/i;
  const CART_SUCCESS = /カートに追加されました|カートに追加しました|追加されました|added to your cart|view cart|カートを見る/i;
  const CHECKOUT_LABEL = /ご購入手続きへ|購入手続きへ|チェックアウト|checkout/i;
  let scanQueued = false, lastSignature = "", purchaseBusy = false;
  function visible(element) {
    if (!element) return false;
    const rect = element.getBoundingClientRect(), style = getComputedStyle(element);
    return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
  }
  function buttonText(element) { return (element.innerText || element.value || element.getAttribute("aria-label") || "").trim(); }
  function officialImageUrl(image) {
    const raw = image?.currentSrc || image?.src || image?.getAttribute("data-src") || "";
    if (!raw) return "";
    try {
      const url = new URL(raw, location.href);
      return url.protocol === "https:" &&
        (url.hostname === "www.mellojoyjapan.com" || url.hostname.endsWith(".shopify.com"))
        ? url.href : "";
    } catch { return ""; }
  }
  function stockState(scope, text) {
    if (SOLD_OUT.test(text)) return { available: false, state: "sold-out" };
    if (/在庫あり|in\s*stock/i.test(text)) return { available: true, state: "available" };
    const add = [...(scope?.querySelectorAll?.('button, input[type="submit"], [role="button"]') || [])]
      .find(button => ADD_LABEL.test(buttonText(button)) && !button.disabled && button.getAttribute("aria-disabled") !== "true");
    return add ? { available: true, state: "available" } : { available: false, state: "unknown" };
  }
  function collect() {
    const found = new Map();
    for (const link of document.querySelectorAll('a[href*="/products/"]')) {
      const href = new URL(link.href, location.href);
      if (href.origin !== location.origin) continue;
      const card = link.closest('[class*="card"], [class*="product"], li, article') || link.parentElement;
      const text = (card?.innerText || link.innerText || link.getAttribute("aria-label") || "").trim();
      const codes = [...new Set(text.match(CODE_RE) || [])];
      if (!codes.length) continue;
      const stock = stockState(card, text);
      const imageUrl = officialImageUrl(card?.querySelector("img"));
      for (const code of codes) found.set(code, { code, name: text.replace(/\s+/g, " ").slice(0, 100), url: href.href, imageUrl, ...stock, isProductPage: false });
    }
    if (/\/products\//.test(location.pathname)) {
      const h1 = document.querySelector("h1");
      const heading = h1?.innerText || document.title;
      const form = document.querySelector('form[action*="/cart/add"]') || document.querySelector("[data-product-form]");
      const area = form?.closest("section") || form || document.querySelector(".product__info-container") || h1?.closest("section") || h1?.parentElement;
      const text = area?.innerText || heading;
      const codes = [...new Set((heading + " " + text + " " + decodeURIComponent(location.pathname)).match(CODE_RE) || [])];
      const stock = stockState(area, text);
      const image = document.querySelector('media-gallery img, .product__media img, [class*="product-media"] img, img[src*="cdn.shopify.com"]');
      const imageUrl = officialImageUrl(image);
      const variantLabels = new Map();
      for (const option of form?.querySelectorAll("select option") || []) {
        const label = option.textContent.trim();
        for (const code of label.match(CODE_RE) || []) variantLabels.set(code, label);
      }
      for (const input of form?.querySelectorAll('input[type="radio"]') || []) {
        const label = input.id ? form.querySelector('label[for="' + CSS.escape(input.id) + '"]') : null;
        const textLabel = (label?.textContent || input.value || "").trim();
        for (const code of textLabel.match(CODE_RE) || []) variantLabels.set(code, textLabel);
      }
      for (const code of codes) found.set(code, {
        code, name: heading.trim().slice(0, 100), url: location.href, imageUrl,
        variantName: variantLabels.get(code) || "", ...stock, isProductPage: true
      });
    }
    return [...found.values()];
  }
  function scheduleScan() {
    if (scanQueued) return;
    scanQueued = true;
    requestAnimationFrame(() => {
      scanQueued = false;
      const items = collect();
      const signature = items.map(x => [x.code, x.url, x.state, x.isProductPage, x.imageUrl].join("|")).sort().join(";");
      if (!signature || signature === lastSignature) return;
      lastSignature = signature;
      chrome.runtime.sendMessage({ type: "PRODUCT_DETECTIONS", items, sentAt: Date.now() }).catch(() => {});
    });
  }
  async function startPurchase(candidate, detected) {
    if (purchaseBusy) return;
    purchaseBusy = true;
    try {
      if (candidate.enabledForPurchase !== true || candidate.status !== "確認済み") throw new Error("購入対象として有効化されていない候補です");
      if (location.origin !== "https://www.mellojoyjapan.com" || !/\/products\//.test(location.pathname)) throw new Error("日本公式の商品ページではありません");
      const h1 = document.querySelector("h1"), heading = h1?.innerText || document.title;
      const form = document.querySelector('form[action*="/cart/add"]') || document.querySelector("[data-product-form]");
      if (!form) throw new Error("商品購入フォームを確認できません");
      const scope = form.closest("section") || form;
      const pageText = (heading + " " + (scope.innerText || "")).toUpperCase();
      const pageCodes = pageText.match(CODE_RE) || [];
      const exactCodeFound = pageCodes.some(code => code.toUpperCase() === candidate.code.toUpperCase());
      const parentCodeFound = candidate.parentCode && pageCodes.some(code => code.toUpperCase() === candidate.parentCode.toUpperCase());
      if (!exactCodeFound && !parentCodeFound) throw new Error("商品コードが商品ページ内で完全一致しません");
      if (parentCodeFound && !candidate.variantName) throw new Error("親シリーズから購入するためのバリエーション指定がありません");
      if ((candidate.parentCode || candidate.name.includes("親シリーズ")) && !candidate.variantName) {
        throw new Error("親シリーズ商品のため、購入するバリエーション名が必要です");
      }
      if (candidate.variantName) {
        const wanted = candidate.variantName.trim().toLowerCase();
        let selected = false;
        for (const select of form.querySelectorAll("select")) {
          const option = [...select.options].find(opt => opt.textContent.trim().toLowerCase() === wanted ||
            opt.textContent.trim().toLowerCase().includes(wanted));
          if (option) {
            select.value = option.value;
            select.dispatchEvent(new Event("input", { bubbles: true }));
            select.dispatchEvent(new Event("change", { bubbles: true }));
            selected = true;
            break;
          }
        }
        if (!selected) {
          for (const input of form.querySelectorAll('input[type="radio"]')) {
            const label = input.id ? form.querySelector('label[for="' + CSS.escape(input.id) + '"]') : null;
            const labelText = (label?.textContent || input.value || "").trim().toLowerCase();
            if (labelText === wanted || labelText.includes(wanted)) {
              input.click();
              selected = true;
              break;
            }
          }
        }
        if (!selected) throw new Error("指定バリエーション「" + candidate.variantName + "」を商品ページで特定できません");
        await new Promise(resolve => setTimeout(resolve, 250));
        const chosenText = [
          ...[...form.querySelectorAll("select")].map(s => s.selectedOptions?.[0]?.textContent?.trim() || ""),
          ...[...form.querySelectorAll('input[type="radio"]:checked')].map(input => {
            const label = input.id ? form.querySelector('label[for="' + CSS.escape(input.id) + '"]') : null;
            return label?.textContent?.trim() || input.value;
          })
        ].join(" ").toLowerCase();
        if (!chosenText.includes(wanted)) throw new Error("バリエーションの選択状態を確認できません");
      }
      if (stockState(scope, scope.innerText || "").state !== "available") throw new Error("在庫ありと判断できる表示がありません");
      const add = [...form.querySelectorAll('button, input[type="submit"], [role="button"]')]
        .find(el => ADD_LABEL.test(buttonText(el)) && visible(el) && !el.disabled && el.getAttribute("aria-disabled") !== "true");
      if (!add) throw new Error("有効なカート追加ボタンが見つかりません");
      add.click();
      const until = Date.now() + 7000;
      let confirmed = false;
      while (Date.now() < until) {
        const confirmationText = [...document.querySelectorAll('cart-drawer, #CartDrawer, .cart-notification, [role="status"], [aria-live]')]
          .filter(visible).map(el => el.innerText || "").join(" ");
        const count = document.querySelector('[aria-label*="カート"] [data-cart-count], [data-cart-count]');
        if (CART_SUCCESS.test(confirmationText) || (count && Number(count.textContent) > 0)) { confirmed = true; break; }
        await new Promise(resolve => setTimeout(resolve, 250));
      }
      if (!confirmed) throw new Error("カート追加の成功表示を確認できませんでした。二重追加を避けるため停止します");
      chrome.runtime.sendMessage({ type: "PURCHASE_RESULT", status: "cart-added" });
    } catch (error) {
      chrome.runtime.sendMessage({ type: "PURCHASE_RESULT", status: "stopped", reason: error?.message || "安全確認で停止しました" });
    } finally { purchaseBusy = false; }
  }
  chrome.runtime.onMessage.addListener(message => {
    if (message?.type === "START_PURCHASE") startPurchase(message.candidate, message.detected);
    if (message?.type === "GO_TO_CHECKOUT" && location.origin === "https://www.mellojoyjapan.com") {
      const button = [...document.querySelectorAll('button, a, input[type="submit"]')]
        .find(el => visible(el) && CHECKOUT_LABEL.test(buttonText(el)) && !el.disabled && el.getAttribute("aria-disabled") !== "true");
      if (button) button.click();
      else location.assign("https://www.mellojoyjapan.com/checkout");
    }
  });
  const observer = new MutationObserver(scheduleScan);
  observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  if (/\/cart(?:\/|$)/.test(location.pathname)) {
    chrome.runtime.sendMessage({
      type: "CART_PAGE_LOADED",
      bodyText: (document.body?.innerText || "").slice(0, 8000)
    }).catch(() => {});
  }
  if (/\/checkouts?(?:\/|$)/.test(location.pathname)) {
    chrome.runtime.sendMessage({ type: "PURCHASE_RESULT", status: "checkout-ready" }).catch(() => {});
  }
  scheduleScan();
  if (/^\/collections(?:\/|$)/.test(location.pathname)) {
    setInterval(async () => {
      const state = await chrome.storage.local.get(["enabled", "monitorStart", "purchaseSession"]);
      const clock = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
      if (state.enabled && clock >= (state.monitorStart || "11:55") &&
          (!state.purchaseSession || state.purchaseSession.status === "idle")) {
        location.reload();
      }
    }, 15000);
  }
})();