(() => {
  "use strict";
  const OBSERVER_OPTIONS = Object.freeze({
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["disabled", "aria-disabled", "class", "data-available", "data-stock", "src", "href"]
  });

  function hasProductLink(node) {
    return node?.nodeType === 1 && (
      node.matches?.('a[href*="/products/"]') ||
      node.querySelector?.('a[href*="/products/"]')
    );
  }

  function isRelevantMutation(record, locationRef = globalThis.location) {
    const target = record.target?.nodeType === 1 ? record.target : record.target?.parentElement;
    const productAncestor = target?.closest?.('a[href*="/products/"], [class*="card"], [class*="product"], li, article');
    if (productAncestor && (
      productAncestor.matches?.('a[href*="/products/"], [class*="card"], [class*="product"]') ||
      hasProductLink(productAncestor)
    )) return true;
    if (locationRef?.pathname?.includes("/products/") &&
        target?.closest?.('form[action*="/cart/add"], [data-product-form], .product__info-container, media-gallery')) return true;
    if (record.type === "childList") {
      for (const node of record.addedNodes || []) if (hasProductLink(node)) return true;
    }
    return false;
  }

  function observe({ target, onRelevantMutations, locationRef = globalThis.location,
    MutationObserverCtor = globalThis.MutationObserver }) {
    if (!target || typeof onRelevantMutations !== "function" || typeof MutationObserverCtor !== "function") {
      throw new TypeError("MutationObserver needs a target, callback and constructor");
    }
    const observer = new MutationObserverCtor(records => {
      if (!records.some(record => isRelevantMutation(record, locationRef))) return;
      const targetCount = new Set(records.map(record => record.target).filter(Boolean)).size;
      const addedNodeCount = records.reduce((count, record) => count + (record.addedNodes?.length || 0), 0);
      onRelevantMutations(records, {
        observedAt: Date.now(),
        recordCount: records.length,
        targetCount,
        addedNodeCount
      });
    });
    observer.observe(target, OBSERVER_OPTIONS);
    return observer;
  }

  globalThis.MellojoyDomMutationObserver = Object.freeze({ observe, isRelevantMutation, hasProductLink });
})();
