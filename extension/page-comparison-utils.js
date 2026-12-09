(() => {
  "use strict";
  const STOCK_STATE_CONFIRMATION_COUNT = 2;
  const STOCK_STATE_CONFIRMATION_WINDOW_MS = 5000;
  function buildPageComparisonEvents(pageType, items, seen, observedAt) {
    const events = [];
    for (const item of items || []) {
      const code = String(item.code || "").trim().toUpperCase();
      const productUrl = String(item.url || "");
      let pathname = "";
      try { pathname = productUrl ? new URL(productUrl).pathname : ""; } catch {}
      const identity = code ? "code:" + code : pathname ? "url:" + pathname : "";
      if (!identity) continue;
      const key = pageType + "|" + identity;
      const isKnownStockState = item.state === "available" || item.state === "sold-out";
      const stockState = isKnownStockState ? item.state : "unknown";
      const previous = seen.get(key);
      if (!previous) {
        seen.set(key, {
          firstSeenAt: observedAt,
          stockState: isKnownStockState ? stockState : null,
          pendingStockState: null,
          pendingStockCount: 0,
          pendingStockSince: 0
        });
        events.push({
          event: "first-seen", pageType, productCode: code,
          productName: String(item.name || ""), productUrl, stockState,
          firstSeenAt: observedAt, observedAt
        });
      } else if (isKnownStockState) {
        // unknown は既知状態も、確認中の候補状態も上書きしない。
        // 変化は同じ既知状態を2回観測した場合だけ記録し、一時的な表示揺れを除外する。
        if (previous.stockState === null) {
          previous.stockState = stockState;
          previous.pendingStockState = null;
          previous.pendingStockCount = 0;
          previous.pendingStockSince = 0;
        } else if (previous.stockState === stockState) {
          previous.pendingStockState = null;
          previous.pendingStockCount = 0;
          previous.pendingStockSince = 0;
        } else {
          const pendingIsFresh = previous.pendingStockState === stockState &&
            observedAt >= previous.pendingStockSince &&
            observedAt - previous.pendingStockSince <= STOCK_STATE_CONFIRMATION_WINDOW_MS;
          if (pendingIsFresh) {
            previous.pendingStockCount += 1;
          } else {
            previous.pendingStockState = stockState;
            previous.pendingStockCount = 1;
            previous.pendingStockSince = observedAt;
          }
          if (previous.pendingStockCount >= STOCK_STATE_CONFIRMATION_COUNT) {
            previous.stockState = stockState;
            previous.pendingStockState = null;
            previous.pendingStockCount = 0;
            previous.pendingStockSince = 0;
            events.push({
              event: "stock-state-change", pageType, productCode: code,
              productName: String(item.name || ""), productUrl, stockState,
              firstSeenAt: previous.firstSeenAt, observedAt
            });
          }
        }
      }
    }
    return events;
  }
  globalThis.MellojoyPageComparisonUtils = Object.freeze({ buildPageComparisonEvents });
})();
