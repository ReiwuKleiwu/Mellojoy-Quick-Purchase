(() => {
  "use strict";
  function isAllowedDetectionSender(senderUrl, senderTabId, ownerTabId, purchaseSession = { status: "idle" }) {
    if (!Number.isInteger(senderTabId) || senderTabId < 0 || senderTabId !== ownerTabId) return false;
    let url;
    try { url = new URL(senderUrl); } catch { return false; }
    if (url.origin !== "https://www.mellojoyjapan.com") return false;
    if (url.pathname === "/") return true;
    return /^\\/products\\//.test(url.pathname) &&
      purchaseSession?.status === "opening-product" && purchaseSession?.tabId === senderTabId;
  }
  function selectMonitorOwnerTab(tabs, excludedTabId = null) {
    return (Array.isArray(tabs) ? [...tabs] : [])
      .filter(tab => Number.isInteger(tab?.id) && tab.id >= 0 && tab.id !== excludedTabId)
      .sort((a, b) => (Number.isInteger(a.index) ? a.index : Number.MAX_SAFE_INTEGER) -
        (Number.isInteger(b.index) ? b.index : Number.MAX_SAFE_INTEGER) || a.id - b.id)[0] || null;
  }
  function canTransferMonitorOwner({ enabled, dailyConfirmedDate, today, purchaseStatus, ownerTabId, excludedTabId }) {
    if (!enabled || dailyConfirmedDate !== today || ownerTabId !== excludedTabId) return false;
    return !["opening-product", "adding-to-cart", "checking-cart", "checkout-opening"].includes(purchaseStatus);
  }
  globalThis.MellojoyBackgroundMonitorOwnershipUtils = Object.freeze({
    isAllowedDetectionSender, selectMonitorOwnerTab, canTransferMonitorOwner
  });
})();
