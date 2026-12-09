(() => {
  if (window.__mellojoyQuickPurchaseLoaded) return;
  window.__mellojoyQuickPurchaseLoaded = true;
  const CODE_RE = /\b(?:A|D|Z)\d{3}(?:-\d{1,2})?\b/g;
  const SOLD_OUT = /売り切れ|在庫切れ|sold\s*out|out\s*of\s*stock/i;
  const ADD_LABEL = /カートに追加|add\s*to\s*cart|購入する/i;
  const CART_SUCCESS = /カートに追加されました|カートに追加しました|追加されました|added to your cart|view cart|カートを見る/i;
  const CHECKOUT_LABEL = /ご購入手続きへ|購入手続きへ|チェックアウト|checkout/i;
  let scanQueued = false, purchaseBusy = false;
  let isMonitorOwner = false;
  let checkoutNavigationRequestHandledAt = 0;
  const lastItemSignatures = new Map();
  let forceNextDispatch = true;
  let pendingMutationObservedAt = 0;
  let pendingMutationRecordCount = 0;
  let latestDomMutationMetrics = null;
  // 初回読み込み後はstorage変更イベントで更新し、スキャン時の待ち時間をなくす。
  let stateCache = { enabled: false, monitorStart: "11:55", detectionOnlyMode: false, purchaseSession: { status: "idle" } };
  const {
    buildBatchCartPayload,
    INVENTORY_FRESHNESS_WINDOW_MS,
    normalizeBatchText,
    extractOfficialProductIdentity,
    resolveProductVariant,
    buildVariantFailureDiagnostic,
    buildRejectedCandidateRecord,
    resolvePurchasableProductVariantWithLearnedId
  } = globalThis.MellojoyProductIdentityUtils;
  // First-seen時に取得した公式Product JSONを短時間だけ保持し、購入直前の再取得を避ける。
  // generationと5秒の在庫鮮度条件が一致する場合に限って再利用する。
  const recentProductJsonByHandle = new Map();
  const monitorRequestGate = MellojoyMonitorNetwork.createRequestGate();
  const { pollingResponsePolicy, pollingFailureDecision } = MellojoyMonitorNetwork;
  function isMonitorRequestCurrent(request) {
    if (!request?.isCurrent() || !isMonitorOwner) return false;
    const state = stateCache;
    const session = state.purchaseSession || { status: "idle" };
    const clock = japanClock();
    const withinWindow = state.enabled &&
      clock >= (state.monitorStart || "11:55") && clock < "12:10:00";
    return withinWindow && isMonitorablePage(location.pathname, session.status) &&
      !["adding-to-cart", "checking-cart", "checkout-opening"].includes(session.status);
  }
  function invalidateMonitorRequests() {
    monitorRequestGate.invalidate();
    recentProductJsonByHandle.clear();
    if (typeof detectionMergeTimer !== "undefined" && detectionMergeTimer !== null) {
      clearTimeout(detectionMergeTimer);
      detectionMergeTimer = null;
    }
    if (typeof latestDetectionSnapshots !== "undefined") latestDetectionSnapshots.clear();
    if (typeof pendingDetectionMetrics !== "undefined") pendingDetectionMetrics = {};
    if (typeof pendingDetectionForce !== "undefined") pendingDetectionForce = false;
    if (typeof hasSentInitialDetectionSnapshot !== "undefined") hasSentInitialDetectionSnapshot = false;
    forceNextDispatch = true;
  }
  function visible(element) {
    if (!element) return false;
    const rect = element.getBoundingClientRect(), style = getComputedStyle(element);
    return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
  }
  function buttonText(element) { return (element.innerText || element.value || element.getAttribute("aria-label") || "").trim(); }
  function officialImageUrl(image, baseUrl = location.href) {
    const raw = image?.currentSrc || image?.src || image?.getAttribute("data-src") || "";
    if (!raw) return "";
    try {
      const url = new URL(raw, baseUrl);
      return url.protocol === "https:" &&
        (url.hostname === "www.mellojoyjapan.com" || url.hostname.endsWith(".shopify.com"))
        ? url.href : "";
    } catch { return ""; }
  }
  // Shopifyの商品ハンドルは日本語を含む場合があるため、URLパスの1セグメントを一度だけデコードして検証する。
  function parseOfficialProductHandle(rawUrl, expectedOrigin = location.origin) {
    let url;
    try { url = new URL(String(rawUrl || "")); } catch { return null; }
    if (url.origin !== expectedOrigin) return null;
    const match = url.pathname.match(/^\/products\/([^/]+)\/?$/);
    if (!match) return null;
    let handle;
    try { handle = decodeURIComponent(match[1]); } catch { return null; }
    if (!handle || handle === "." || handle === ".." ||
        /[\/\\%\u0000-\u001f\u007f]/u.test(handle) ||
        !/^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u.test(handle)) return null;
    return handle;
  }
  function parseOfficialVariantId(rawUrl, expectedOrigin = location.origin) {
    let url;
    try { url = new URL(String(rawUrl || "")); } catch { return null; }
    if (url.origin !== expectedOrigin) return null;
    const values = url.searchParams.getAll("variant");
    if (values.length !== 1 || !/^\d+$/.test(values[0])) return null;
    const raw = values[0];
    const id = Number(raw);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  }
  function stockState(scope, text, detached = false) {
    const buttons = [...(scope?.querySelectorAll?.('button, input[type="submit"], [role="button"]') || [])];
    const add = buttons.find(button => {
      const style = button.getAttribute("style") || "";
      const shown = detached
        ? !button.hidden && button.getAttribute("aria-hidden") !== "true" &&
          !/display\s*:\s*none|visibility\s*:\s*hidden/i.test(style)
        : visible(button);
      return ADD_LABEL.test(buttonText(button)) && shown &&
        !button.disabled && button.getAttribute("aria-disabled") !== "true";
    });
    if (add) return { available: true, state: "available" };
    if (SOLD_OUT.test(text)) return { available: false, state: "sold-out" };
    if (/在庫あり|in\s*stock/i.test(text)) return { available: true, state: "available" };
    return { available: false, state: "unknown" };
  }
  // 同じカード内の画像・タイトル等の複数リンクから呼ばれても、カード内リンク解析は1回だけ行う。
  function inspectProductCardLinks(card, pageUrl, pageOrigin, cache, metrics) {
    const cached = cache?.get(card);
    if (cached) {
      if (metrics) metrics.cardLinkCacheHits = (metrics.cardLinkCacheHits || 0) + 1;
      return cached;
    }
    const productPaths = new Map();
    const variantIds = new Set();
    for (const anchor of card.querySelectorAll('a[href*="/products/"], a[href*="variant="]')) {
      try {
        const url = new URL(anchor.href || anchor.getAttribute("href") || "", pageUrl);
        if (url.origin !== pageOrigin) continue;
        if (/^\/products\/[^/]+\/?$/.test(url.pathname)) productPaths.set(url.pathname, url);
        const variantId = parseOfficialVariantId(url.href, pageOrigin);
        if (variantId) variantIds.add(variantId);
      } catch {}
    }
    const result = { productPaths, variantIds };
    cache?.set(card, result);
    if (metrics) metrics.cardLinkAnalysisCount = (metrics.cardLinkAnalysisCount || 0) + 1;
    return result;
  }
  function findProductCard(link, pageUrl, cardLinkCache = null, metrics = null) {
    const pageOrigin = new URL(pageUrl).origin;
    const target = new URL(link.href || link.getAttribute("href") || "", pageUrl);
    if (target.origin !== pageOrigin) return null;
    const targetVariantId = parseOfficialVariantId(target.href, pageOrigin);
    const isProductPath = /^\/products\/[^/]+\/?$/.test(target.pathname);
    if (!isProductPath && !(target.pathname === "/" && targetVariantId)) return null;
    const selector = '[data-product-card], product-card, .product-card, .card-wrapper, .product-grid__item, .grid__item, .card, li, article';
    let current = link.parentElement;
    for (let depth = 0; current && depth < 7; depth += 1, current = current.parentElement) {
      if (!current.matches?.(selector)) continue;
      const { productPaths, variantIds } = inspectProductCardLinks(
        current, pageUrl, pageOrigin, cardLinkCache, metrics
      );
      if (isProductPath && productPaths.size === 1 && productPaths.has(target.pathname)) return current;
      if (!isProductPath && variantIds.size === 1 && variantIds.has(targetVariantId)) return current;
    }
    return null;
  }
  function collect(root = document, pageUrl = location.href, metrics = null) {
    const found = new Map();
    const page = new URL(pageUrl);
    const cardLinkCache = new WeakMap();
    const cardDataCache = new WeakMap();
    if (metrics) Object.assign(metrics, {
      cardLinkAnalysisCount: 0, cardLinkCacheHits: 0,
      cardMetadataBuildCount: 0, cardMetadataCacheHits: 0
    });
    for (const link of root.querySelectorAll('a[href*="/products/"], a[href*="variant="]')) {
      const href = new URL(link.href, pageUrl);
      if (href.origin !== location.origin) continue;
      const card = findProductCard(link, pageUrl, cardLinkCache, metrics);
      // 商品リンクを一意に含むカードを特定できない場合は、隣接商品との誤紐付けを避けるため除外する。
      if (!card) continue;
      const productPaths = cardLinkCache.get(card)?.productPaths || new Map();
      const productUrl = /^\/products\/[^/]+\/?$/.test(href.pathname)
        ? href : productPaths.size === 1 ? [...productPaths.values()][0] : null;
      // variantリンクだけで商品ハンドルを特定できない場合は、商品JSON照合ができないため候補にしない。
      if (!productUrl) continue;
      const detectedVariantId = parseOfficialVariantId(href.href) || parseOfficialVariantId(productUrl.href);
      let cardData = cardDataCache.get(card);
      if (cardData) {
        if (metrics) metrics.cardMetadataCacheHits += 1;
      } else {
        const text = (card.innerText || card.textContent || "").trim();
        const titleNode = card.querySelector("h1, h2, h3, [class*=product-title], [class*=card__heading]");
        cardData = {
          text,
          codes: [...new Set(text.match(CODE_RE) || [])],
          stock: stockState(card, text, root !== document),
          imageUrl: officialImageUrl(card?.querySelector("img"), pageUrl),
          cardName: text.replace(/\s+/g, " ").slice(0, 160),
          productTitle: String(link.getAttribute("aria-label") || titleNode?.innerText || titleNode?.textContent || link.innerText || link.textContent || card?.querySelector("img")?.getAttribute("alt") || "").replace(/\s+/g, " ").trim().slice(0, 160)
        };
        cardDataCache.set(card, cardData);
        if (metrics) metrics.cardMetadataBuildCount += 1;
      }
      const { codes, stock, imageUrl, cardName } = cardData;
      if (!codes.length) found.set("url:" + productUrl.pathname + "|variant:" + (detectedVariantId || ""), {
        code: "", name: cardName, productTitle: cardData.productTitle, url: productUrl.href, variantId: detectedVariantId, imageUrl, ...stock, isProductPage: false
      });
      for (const code of codes) found.set(code, {
        code, name: cardName, productTitle: cardData.productTitle, url: productUrl.href, variantId: detectedVariantId, imageUrl, ...stock, isProductPage: false
      });
    }
    if (/\/products\//.test(page.pathname)) {
      const h1 = root.querySelector("h1");
      const heading = h1?.innerText || h1?.textContent || root.title;
      const form = root.querySelector('form[action*="/cart/add"]') || root.querySelector("[data-product-form]");
      const area = form?.closest("section") || form || root.querySelector(".product__info-container") || h1?.closest("section") || h1?.parentElement;
      const text = area?.innerText || area?.textContent || heading;
      const codes = [...new Set((heading + " " + text + " " + decodeURIComponent(page.pathname)).match(CODE_RE) || [])];
      const stock = stockState(area, text, root !== document);
      const image = root.querySelector('media-gallery img, .product__media img, [class*="product-media"] img, img[src*="cdn.shopify.com"]');
      const imageUrl = officialImageUrl(image, pageUrl);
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
        code, name: (heading + " " + text).replace(/\s+/g, " ").trim().slice(0, 180), productTitle: String(heading || "").replace(/\s+/g, " ").trim().slice(0, 160), url: location.href, variantId: parseOfficialVariantId(pageUrl), imageUrl,
        variantName: variantLabels.get(code) || "", ...stock, isProductPage: true
      });
      if (!codes.length) found.set("product:" + location.pathname, {
        code: "", name: (heading + " " + text).replace(/\s+/g, " ").trim().slice(0, 180),
        url: location.href, productTitle: String(heading || "").replace(/\s+/g, " ").trim().slice(0, 160), variantId: parseOfficialVariantId(pageUrl), imageUrl, ...stock, isProductPage: true
      });
    }
    return [...found.values()];
  }
  const STOCK_STATE_CONFIRMATION_COUNT = 2;
  const STOCK_STATE_CONFIRMATION_WINDOW_MS = 5000;
  function isMonitorablePage(pathname, sessionStatus) {
    return pathname === "/" ||
      (/^\/products\//.test(pathname) && sessionStatus === "opening-product");
  }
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
  const comparisonSeen = new Map();
  const snapshotCaptureQueued = new Set();
  const snapshotCaptureFailedAt = new Map();
  const snapshotCaptureSaved = new Set();
  const snapshotCaptureQueue = [];
  let snapshotCaptureActive = 0, snapshotCaptureCount = 0;
  const SNAPSHOT_CAPTURE_CONCURRENCY = 2, SNAPSHOT_CAPTURE_LIMIT = 20;
  function queueProductJsonSnapshot(item, generation) {
    if (stateCache.detectionOnlyMode || japanClock() < "12:00:00" || japanClock() >= "12:10:00" ||
        !isMonitorOwner || snapshotCaptureCount >= SNAPSHOT_CAPTURE_LIMIT) return;
    const handle = parseOfficialProductHandle(item?.url, "https://www.mellojoyjapan.com");
    if (!handle || snapshotCaptureSaved.has(handle) || snapshotCaptureQueued.has(handle) || Date.now() - (snapshotCaptureFailedAt.get(handle) || 0) < 30000) return;
    snapshotCaptureQueued.add(handle);
    snapshotCaptureQueue.push({ item, handle, generation });
    pumpProductJsonSnapshotQueue();
  }
  function pumpProductJsonSnapshotQueue() {
    while (snapshotCaptureActive < SNAPSHOT_CAPTURE_CONCURRENCY && snapshotCaptureQueue.length && snapshotCaptureCount < SNAPSHOT_CAPTURE_LIMIT) {
      const task = snapshotCaptureQueue.shift();
      snapshotCaptureActive += 1;
      snapshotCaptureCount += 1;
      void (async () => {
        const request = monitorRequestGate.begin(task.generation);
        if (!request || !isMonitorRequestCurrent(request)) {
          request?.finish(); snapshotCaptureQueued.delete(task.handle); snapshotCaptureActive -= 1; pumpProductJsonSnapshotQueue(); return;
        }
        const requestStartedAt = Date.now();
        const requestStartedPerfAt = performance.now();
        let response = null;
        let retryCount = 0;
        try {
          const requestPath = shopifyAjaxPath("products/" + encodeURIComponent(task.handle) + ".js");
          const fetched = await MellojoyPurchaseNetwork.fetchReadWithRetry(fetch, requestPath, {
            method: "GET", credentials: "same-origin", cache: "no-cache",
            headers: { Accept: "application/json" }
          }, {
            signal: request.controller.signal, timeoutMs: 5000, maxAttempts: 2, retryDelayMs: 350,
            isCurrent: () => isMonitorRequestCurrent(request)
          });
          response = fetched.response;
          retryCount = fetched.retryCount;
          if (!isMonitorRequestCurrent(request)) return;
          if (!response.ok || new URL(response.url).origin !== "https://www.mellojoyjapan.com") {
            const httpError = new Error("Product JSON取得失敗（HTTP " + response.status + "）");
            httpError.httpStatus = response.status;
            throw httpError;
          }
          const product = await response.json();
          if (!isMonitorRequestCurrent(request)) return;
          const fetchedAt = Date.now();
          recentProductJsonByHandle.set(task.handle, {
            product, generation: task.generation, startedAt: requestStartedAt, fetchedAt,
            durationMs: performance.now() - requestStartedPerfAt
          });
          while (recentProductJsonByHandle.size > 20) {
            recentProductJsonByHandle.delete(recentProductJsonByHandle.keys().next().value);
          }
          const snapshot = MellojoyProductJsonSnapshotUtils.buildSnapshot(product, {
            handle: task.handle, sourceUrl: new URL(task.item.url, location.href).href, fetchedAt: Date.now()
          });
          const saved = await chrome.runtime.sendMessage({ type: "PRODUCT_JSON_SNAPSHOT", snapshot });
          if (!saved?.ok) throw new Error("Product JSON保存を確認できませんでした");
          if (retryCount > 0) chrome.runtime.sendMessage({ type: "PERFORMANCE_METRICS",
            metrics: { source: "product-json-snapshot", productHandle: task.handle,
              httpStatus: Number(response?.status) || null, retryCount, recovered: true }
          }).catch(() => {});
          snapshotCaptureFailedAt.delete(task.handle);
          snapshotCaptureSaved.add(task.handle);
        } catch (error) {
          recentProductJsonByHandle.delete(task.handle);
          if (!request.isInvalidated()) {
            snapshotCaptureFailedAt.set(task.handle, Date.now());
            chrome.runtime.sendMessage({ type: "PERFORMANCE_METRICS",
              metrics: { source: "product-json-snapshot", productHandle: task.handle,
                httpStatus: Number(response?.status) || null, retryCount,
                error: String(error?.message || error).slice(0, 180) }
            }).catch(() => {});
          }
        } finally {
          request.finish(); snapshotCaptureQueued.delete(task.handle);
          snapshotCaptureActive -= 1; pumpProductJsonSnapshotQueue();
        }
      })();
    }
  }
  function recordPageComparison(pageType, items, observedAt = Date.now()) {
    for (const event of buildPageComparisonEvents(pageType, items, comparisonSeen, observedAt)) {
      if (event.event === "first-seen" && event.productUrl) {
        const item = (items || []).find(candidate => String(candidate.url || "") === event.productUrl);
        if (item) queueProductJsonSnapshot(item, monitorRequestGate.getGeneration());
      }
      chrome.runtime.sendMessage({
        type: "PERFORMANCE_METRICS",
        metrics: { source: "page-comparison", pageUrl: pageType === "homepage"
          ? "https://www.mellojoyjapan.com/"
          : "https://www.mellojoyjapan.com/collections/all",
          documentStartedAt: Math.round(performance.timeOrigin), ...event }
      }).catch(() => {});
    }
    // 失敗した商品のみ、30秒の間隔を空けて再取得する。
    for (const item of items || []) {
      const handle = parseOfficialProductHandle(item?.url, "https://www.mellojoyjapan.com");
      if (handle && snapshotCaptureFailedAt.has(handle)) queueProductJsonSnapshot(item, monitorRequestGate.getGeneration());
    }
  }
  function dispatchCollectionDetections(items, metrics = {}, observedAt = Date.now()) {
    recordPageComparison("collection", items, observedAt);
    dispatchDetections(items, { ...metrics, source: "collection-html" });
  }



  function japanClock() {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
    }).format(new Date());
  }
  const DETECTION_SNAPSHOT_TTL_MS = 2600;
  const INITIAL_DETECTION_MERGE_WAIT_MS = 1500;
  const DETECTION_BATCH_SETTLE_MS = 650;
  const latestDetectionSnapshots = new Map();
  let detectionMergeTimer = null;
  let hasSentInitialDetectionSnapshot = false;
  let pendingDetectionForce = false;
  let pendingDetectionMetrics = {};

  function hasFreshDetectionSourcePair(snapshots, now = Date.now()) {
    const freshSources = new Set((snapshots || [])
      .filter(snapshot => snapshot && Number.isFinite(snapshot.observedAt) &&
        now - snapshot.observedAt >= 0 && now - snapshot.observedAt <= DETECTION_SNAPSHOT_TTL_MS)
      .map(snapshot => snapshot.source));
    return freshSources.has("homepage") && freshSources.has("collection");
  }

  function mergeDetectionSnapshots(snapshots, now = Date.now()) {
    const merged = new Map();
    for (const snapshot of snapshots || []) {
      if (!snapshot || !["homepage", "collection", "page-state"].includes(snapshot.source) ||
          !Number.isFinite(snapshot.observedAt) || now - snapshot.observedAt < 0 ||
          now - snapshot.observedAt > DETECTION_SNAPSHOT_TTL_MS) continue;
      for (const item of Array.isArray(snapshot.items) ? snapshot.items : []) {
        const code = String(item?.code || "").trim().toUpperCase();
        let pathname = "";
        try { pathname = new URL(String(item?.url || "")).pathname; } catch {}
        const identity = code ? "code:" + code : pathname ? "url:" + pathname : "";
        if (!identity) continue;
        const previous = merged.get(identity);
        if (!previous || snapshot.observedAt > previous.observedAt) {
          merged.set(identity, { item: { ...item, detectedAt: snapshot.observedAt }, observedAt: snapshot.observedAt });
        } else if (snapshot.observedAt === previous.observedAt && previous.item.state !== item.state) {
          // 同時刻にページ間で在庫表示が食い違う場合はunknownに倒し、Product JSONで再確認する。
          previous.item = { ...previous.item, state: "unknown", available: false };
        }
      }
    }
    return [...merged.values()].map(entry => entry.item);
  }

  function sendDetectionItems(items, metrics = {}, force = false) {
    const changed = [];
    for (const item of items) {
      const key = item.code ? "code:" + item.code : "url:" + item.url;
      const signature = [item.code, item.name, item.url, item.state, item.isProductPage, item.imageUrl, item.variantName].join("|");
      if (force || lastItemSignatures.get(key) !== signature) changed.push(item);
      lastItemSignatures.set(key, signature);
    }
    if (!changed.length) return;
    const sentAt = Date.now();
    chrome.runtime.sendMessage({
      type: "PRODUCT_DETECTIONS", items: changed, sentAt,
      metrics: { ...metrics, changedCount: changed.length, totalCount: items.length }
    }).then(response => {
      if (!response?.ok) return;
      const roundTripMs = Date.now() - sentAt;
      chrome.runtime.sendMessage({
        type: "PERFORMANCE_METRICS",
        metrics: { ...metrics, changedCount: changed.length, totalCount: items.length,
          backgroundMs: response.ms, roundTripMs }
      }).catch(() => {});
    }).catch(() => {});
  }

  function dispatchDetections(items, metrics = {}, force = false) {
    const source = metrics.source === "collection-html" ? "collection" :
      metrics.source === "page-state" ? "page-state" : "homepage";
    const observedAt = Number(metrics.observedAt) || Date.now();
    latestDetectionSnapshots.set(source, {
      source, items: Array.isArray(items) ? items : [], observedAt, metrics: { ...metrics }
    });
    pendingDetectionMetrics = metrics;
    pendingDetectionForce = pendingDetectionForce || force;
    const snapshots = [...latestDetectionSnapshots.values()];
    const sourcePairReady = hasFreshDetectionSourcePair(snapshots, observedAt);

    const flushMergedSnapshot = (initialTimeout = false, mergeWindowMs = 0) => {
      if (detectionMergeTimer !== null) {
        clearTimeout(detectionMergeTimer);
        detectionMergeTimer = null;
      }
      hasSentInitialDetectionSnapshot = true;
      const flushMetrics = pendingDetectionMetrics;
      const flushForce = pendingDetectionForce;
      pendingDetectionMetrics = {};
      pendingDetectionForce = false;
      const freshSnapshots = snapshotsForCurrentTime();
      const mergedItems = mergeDetectionSnapshots(freshSnapshots, Date.now());
      const sourcePages = freshSnapshots.map(snapshot => snapshot.source);
      const newestSnapshotAt = Math.max(0, ...freshSnapshots.map(snapshot => snapshot.observedAt));
      const pageStateSnapshot = freshSnapshots.find(snapshot => snapshot.source === "page-state");
      const domSnapshot = freshSnapshots.find(snapshot => snapshot.source === "homepage" && snapshot.metrics?.source === "dom");
      const domMetrics = domSnapshot?.metrics || latestDomMutationMetrics;
      const domMetricsFresh = Number(domMetrics?.domMutationObservedAt) > 0 &&
        Date.now() - Number(domMetrics.domMutationObservedAt) <= DETECTION_SNAPSHOT_TTL_MS;
      // 他ページのHTMLポーリング結果が最後に到着しても、DOMスキャン計測値を別名で保持する。
      const domScanMetrics = domSnapshot?.metrics || {};
      const domScanTelemetry = domSnapshot ? {
        domCollectMs: Number.isFinite(Number(domScanMetrics.collectMs)) ? Number(domScanMetrics.collectMs) : null,
        domCardLinkAnalysisCount: Number(domScanMetrics.cardLinkAnalysisCount) || 0,
        domCardLinkCacheHits: Number(domScanMetrics.cardLinkCacheHits) || 0,
        domCardMetadataBuildCount: Number(domScanMetrics.cardMetadataBuildCount) || 0,
        domCardMetadataCacheHits: Number(domScanMetrics.cardMetadataCacheHits) || 0,
        domDetectedItemCount: Array.isArray(domSnapshot.items) ? domSnapshot.items.length : 0
      } : {};
      sendDetectionItems(mergedItems, {
        ...flushMetrics,
        ...domScanTelemetry,
        source: "merged-detection",
        sourcePages,
        pageStateObservedAt: pageStateSnapshot?.observedAt || null,
        pageStateExtractMs: Number(pageStateSnapshot?.metrics?.pageStateExtractMs) || null,
        pageStateProductCount: Number(pageStateSnapshot?.metrics?.pageStateProductCount) || 0,
        domMutationObservedAt: domMetricsFresh ? Number(domMetrics.domMutationObservedAt) : null,
        domMutationToScanMs: domMetricsFresh && Number.isFinite(Number(domMetrics.domMutationToScanMs))
          ? Number(domMetrics.domMutationToScanMs) : null,
        mutationRecordCount: domMetricsFresh ? Number(domMetrics.mutationRecordCount) || 0 : 0,
        sourceSnapshotCount: freshSnapshots.length,
        sourceSnapshotAgeMs: newestSnapshotAt ? Date.now() - newestSnapshotAt : null,
        detectionObservedAt: newestSnapshotAt || null,
        mergeFlushedAt: Date.now(),
        mergeWindowMs,
        initialMergeFallback: initialTimeout
      }, flushForce);
    };
    const snapshotsForCurrentTime = () => [...latestDetectionSnapshots.values()]
      .filter(snapshot => Date.now() - snapshot.observedAt >= 0 &&
        Date.now() - snapshot.observedAt <= DETECTION_SNAPSHOT_TTL_MS);

    if (!hasSentInitialDetectionSnapshot) {
      if (sourcePairReady) {
        flushMergedSnapshot(false, 0);
      } else if (detectionMergeTimer === null) {
        detectionMergeTimer = setTimeout(
          () => flushMergedSnapshot(true, INITIAL_DETECTION_MERGE_WAIT_MS),
          INITIAL_DETECTION_MERGE_WAIT_MS
        );
      }
      return;
    }

    // 通常監視中もページ間の到着差を吸収する。最初の更新から650msで確定し、
    // その間に届いた両ページの最新スナップショットを1回の候補セットにまとめる。
    if (detectionMergeTimer === null) {
      detectionMergeTimer = setTimeout(
        () => flushMergedSnapshot(false, DETECTION_BATCH_SETTLE_MS),
        DETECTION_BATCH_SETTLE_MS
      );
    }
  }
  function scheduleScan(force = false) {
    if (force) forceNextDispatch = true;
    if (scanQueued) return;
    scanQueued = true;
    requestAnimationFrame(() => {
      try {
        const state = stateCache;
        const clock = japanClock();
        const session = state.purchaseSession || { status: "idle" };
        const withinWindow = state.enabled && clock >= (state.monitorStart || "11:55") && clock < "12:10:00";
        const purchaseInProgress = ["opening-product", "adding-to-cart", "checking-cart", "checkout-opening"].includes(session.status);
        if (!withinWindow && !purchaseInProgress) return;
        const allowedPage = location.pathname === "/" ||
          (/^\/products\//.test(location.pathname) && session.status === "opening-product");
        if (!isMonitorOwner || !allowedPage) return;
        const mutationObservedAt = pendingMutationObservedAt;
        const mutationRecordCount = pendingMutationRecordCount;
        pendingMutationObservedAt = 0;
        pendingMutationRecordCount = 0;
        const collectStartedAt = performance.now();
        const collectMetrics = {};
        const items = collect(document, location.href, collectMetrics);
        const collectMs = performance.now() - collectStartedAt;
        if (withinWindow && location.pathname === "/") recordPageComparison("homepage", items);
        const force = forceNextDispatch;
        forceNextDispatch = false;
        const domMutationMetrics = mutationObservedAt ? {
          domMutationObservedAt: mutationObservedAt,
          domMutationToScanMs: Math.max(0, Date.now() - mutationObservedAt),
          mutationRecordCount
        } : null;
        if (domMutationMetrics) latestDomMutationMetrics = domMutationMetrics;
        dispatchDetections(items, { collectMs, ...collectMetrics, source: "dom", ...(domMutationMetrics || {}) }, force);
      } finally {
        scanQueued = false;
      }
    });
  }
  // MAIN worldのページブリッジから届く情報は候補発見のヒントだけに使う。
  // 在庫・variant IDを信頼せず、購入直前は必ず公開Product JSONで再照合する。
  function requestPageStateSnapshot() {
    if (!isMonitorOwner || location.origin !== "https://www.mellojoyjapan.com" || location.pathname !== "/") return;
    window.postMessage({ source: "mellojoy-content-script", type: "request-page-state" }, location.origin);
  }
  function receivePageStateSnapshot(event) {
    if (event.source !== window || event.origin !== location.origin ||
        location.origin !== "https://www.mellojoyjapan.com" ||
        location.pathname !== "/" || !isMonitorOwner || !stateCache.enabled) return;
    const payload = event.data;
    if (!payload || payload.source !== "mellojoy-page-state-bridge" ||
        payload.type !== "snapshot" || !Array.isArray(payload.products)) return;
    const receivedAt = Date.now(), observedAt = Number(payload.observedAt);
    if (!Number.isFinite(observedAt) || observedAt <= 0 || observedAt > receivedAt + 1000) return;
    const normalizer = window.__mellojoyPageStateUtils?.normalizePageStateProducts;
    const items = typeof normalizer === "function" ? normalizer(payload.products, location.origin) : [];
    const metrics = {
      source: "page-state-snapshot", pageUrl: location.href,
      pageStateExtractMs: Number(payload.extractMs) || null, pageStateProductCount: items.length,
      pageStateReason: String(payload.reason || ""), pageStateObservedAt: observedAt,
      pageStateReceivedAt: receivedAt, pageStateMessageLatencyMs: Math.max(0, receivedAt - observedAt)
    };
    chrome.runtime.sendMessage({ type: "PERFORMANCE_METRICS", metrics }).catch(() => {});
    if (items.length) dispatchDetections(items, { ...metrics, source: "page-state", observedAt });
  }
  window.addEventListener("message", receivePageStateSnapshot, false);

  async function startPurchase(candidate, detected) {
    if (purchaseBusy) return;
    const purchaseStartedAt = performance.now();
    purchaseBusy = true;
    try {
      if (stateCache.detectionOnlyMode) throw new Error("検知のみモードでは購入処理を開始できません");
      if (!candidate?.code || candidate.status === "コード不一致") throw new Error("希望商品コードを特定できません");
      if (location.origin !== "https://www.mellojoyjapan.com" || !/\/products\//.test(location.pathname)) throw new Error("日本公式の商品ページではありません");
      const h1 = document.querySelector("h1"), heading = h1?.innerText || document.title;
      const form = document.querySelector('form[action*="/cart/add"]') || document.querySelector("[data-product-form]");
      if (!form) throw new Error("商品購入フォームを確認できません");
      const scope = form.closest("section") || form;
      const pageText = (heading + " " + (scope.innerText || "")).toUpperCase();
      const pageCodes = pageText.match(CODE_RE) || [];
      const exactCodeFound = pageCodes.some(code => code.toUpperCase() === candidate.code.toUpperCase()) ||
        detected?.code?.toUpperCase() === candidate.code.toUpperCase();
      const parentCodeFound = candidate.parentCode && (
        pageCodes.some(code => code.toUpperCase() === candidate.parentCode.toUpperCase()) ||
        detected?.code?.toUpperCase() === candidate.parentCode.toUpperCase()
      );
      if (!exactCodeFound && !parentCodeFound) throw new Error("商品コードが商品ページ内で完全一致しません");
      const wanted = String(candidate.variantName || detected?.variantName || "").trim().toLowerCase();
      const wantedCode = candidate.code.toLowerCase();
      let selected = false;
      for (const select of form.querySelectorAll("select")) {
        const options = [...select.options].filter(option => !option.disabled);
        const option = options.find(opt => opt.textContent.trim().toLowerCase().includes(wantedCode)) ||
          (wanted ? options.find(opt => opt.textContent.trim().toLowerCase().includes(wanted)) : null);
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
          if (labelText.includes(wantedCode) || (wanted && labelText.includes(wanted))) {
            input.click();
            selected = true;
            break;
          }
        }
      }
      const hasVariantControls =
        form.querySelectorAll("select option").length > 1 ||
        form.querySelectorAll('input[type="radio"]').length > 1;
      if (hasVariantControls && !selected) {
        throw new Error("希望バリエーションの選択肢を商品ページで特定できません");
      }
      if (selected) {
        await new Promise(resolve => setTimeout(resolve, 180));
        const chosenText = [
          ...[...form.querySelectorAll("select")].map(sel => sel.selectedOptions?.[0]?.textContent?.trim() || ""),
          ...[...form.querySelectorAll('input[type="radio"]:checked')].map(input => {
            const label = input.id ? form.querySelector('label[for="' + CSS.escape(input.id) + '"]') : null;
            return label?.textContent?.trim() || input.value;
          })
        ].join(" ").toLowerCase();
        if (!chosenText.includes(wantedCode) && !(wanted && chosenText.includes(wanted))) {
          throw new Error("選択されたバリエーションが希望商品と一致しません");
        }
      } else if (wanted && hasVariantControls) {
        throw new Error("指定バリエーションを商品ページで確認できません");
      } else if (wanted) {
        const normalizedPage = (heading + " " + (scope.innerText || "")).normalize("NFKC").toLocaleLowerCase("ja").replace(/[\s　·・‐‑–—]+/g, "");
        const normalizedWanted = wanted.normalize("NFKC").replace(/[\s　·・‐‑–—]+/g, "");
        const detectedVariant = String(detected?.variantName || "").normalize("NFKC").toLocaleLowerCase("ja").replace(/[\s　·・‐‑–—]+/g, "");
        if (!normalizedPage.includes(normalizedWanted) && !detectedVariant.includes(normalizedWanted)) {
          throw new Error("希望バリエーション名を商品ページで確認できません");
        }
      }
      // 在庫表示は購入可否の必須条件にしない。実際の追加可否はCart API応答と公式カートで確認する。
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
        const normalizedCart = confirmationText.normalize("NFKC").toLocaleLowerCase("ja").replace(/[\s　·・‐‑–—]+/g, "");
        const wantedName = String(candidate.name || "").normalize("NFKC").toLocaleLowerCase("ja").replace(/[\s　·・‐‑–—]+/g, "");
        const wantedVariant = String(candidate.variantName || "").normalize("NFKC").toLocaleLowerCase("ja").replace(/[\s　·・‐‑–—]+/g, "");
        const cartCodes = confirmationText.match(CODE_RE) || [];
        const hasWrongVariantCode = Boolean(candidate.parentCode && cartCodes.some(code =>
          code.startsWith(candidate.parentCode + "-") && code !== candidate.code
        ));
        const hasExpectedCartCode = cartCodes.includes(candidate.code) ||
          Boolean(candidate.parentCode && cartCodes.includes(candidate.parentCode));
        const cartCodeMatches = !cartCodes.length || hasExpectedCartCode;
        const cartIdentityMatches = Boolean(wantedName && normalizedCart.includes(wantedName)) &&
          (!wantedVariant || normalizedCart.includes(wantedVariant)) && !hasWrongVariantCode && cartCodeMatches;
        if ((CART_SUCCESS.test(confirmationText) || (count && Number(count.textContent) > 0)) && cartIdentityMatches) {
          confirmed = true;
          break;
        }
        await new Promise(resolve => setTimeout(resolve, 250));
      }
      if (!confirmed) throw new Error("カート追加の成功表示を確認できませんでした。二重追加を避けるため停止します");
      const selectedVariantId = Number(form.querySelector('[name="id"]')?.value) ||
        Number(candidate.variantId || detected?.variantId) || null;
      chrome.runtime.sendMessage({
        type: "PURCHASE_RESULT", status: "cart-added",
        batchCandidates: [{
          code: candidate.code,
          name: candidate.name,
          variantId: selectedVariantId,
          variantName: candidate.variantName || detected?.variantName || "",
          parentCode: candidate.parentCode || ""
        }],
        metrics: { cartProcessMs: performance.now() - purchaseStartedAt }
      });
    } catch (error) {
      chrome.runtime.sendMessage({ type: "PURCHASE_RESULT", status: "stopped", reason: error?.message || "安全確認で停止しました" });
    } finally { purchaseBusy = false; }
  }
  function shopifyAjaxPath(path) {
    const configuredRoot = window.Shopify?.routes?.root;
    const root = typeof configuredRoot === "string" &&
      configuredRoot.startsWith("/") && configuredRoot.endsWith("/") &&
      !configuredRoot.startsWith("//") ? configuredRoot : "/";
    return root + String(path || "").replace(/^\/+/, "");
  }
  async function startBatchPurchase(candidates, detectionTiming = {}) {
    if (purchaseBusy) return;
    const purchaseStartedAt = performance.now();
    purchaseBusy = true;
    let addAttempted = false;
    let preflightController = null;
    let preflightRootLink = null;
    let purchaseRequest = null;
    let purchaseGeneration = null;
    let verifiedCandidates = [];
    let rejectedCandidates = [];
    const phaseMetrics = {
      cartBaselineMs: null, productJsonWallMs: null, productJsonTotalMs: null,
      productJsonMaxMs: null, productJsonRetryCount: 0, variantValidationMs: null, cartAddRequestMs: null,
      preCartAddReadyMs: null, productJsonPrefetchHitCount: 0
    };
    try {
      if (stateCache.detectionOnlyMode) throw new Error("検知のみモードでは購入処理を開始できません");
      if (location.origin !== "https://www.mellojoyjapan.com" || location.pathname !== "/") {
        throw new Error("一括購入は日本公式トップページからのみ開始できます");
      }
      if (!Array.isArray(candidates) || !candidates.length || candidates.length > 3) {
        throw new Error("一括購入の商品数が不正です");
      }
      // 購入処理も監視世代に結び付け、所有権喪失・監視無効化後の再試行を中止する。
      purchaseGeneration = monitorRequestGate.getGeneration();
      purchaseRequest = monitorRequestGate.begin(purchaseGeneration);
      if (!purchaseRequest) throw new Error("監視世代を確認できないため購入前通信を停止しました");
      preflightRootLink = MellojoyPurchaseNetwork.linkAbortController(purchaseRequest.controller.signal);
      preflightController = preflightRootLink.controller;
      const assertPurchaseGeneration = () => {
        if (!purchaseRequest?.isCurrent() || purchaseRequest.generation !== purchaseGeneration ||
            preflightController?.signal.aborted) {
          const error = new Error("監視世代が変更されたため商品情報の取得・再試行を中止しました");
          error.name = "AbortError";
          error.code = "monitor-generation-changed";
          throw error;
        }
      };
      // 購入前の読み取り通信をまとめて管理する。カート事前確認に失敗したら
      // 並行中の商品JSON取得も中断し、不要な通信を残さない。
      // 読み取り専用のカート事前確認を開始し、商品JSON照合と並行させる。
      // 両方の完了前にカート追加POSTへ進まない。
      const baselinePromise = (async () => {
        const baselineStartedAt = performance.now();
        const baselineTimeout = setTimeout(() => preflightController.abort(), 5000);
        let baseline;
        try {
          const response = await fetch(shopifyAjaxPath("cart.js"), {
            method: "GET", credentials: "same-origin", cache: "no-store",
            headers: { Accept: "application/json" }, signal: preflightController.signal
          });
          if (!response.ok || new URL(response.url).origin !== location.origin) {
            throw new Error("購入前のカート状態を確認できません");
          }
          baseline = await response.json();
        } finally {
          clearTimeout(baselineTimeout);
          phaseMetrics.cartBaselineMs = performance.now() - baselineStartedAt;
        }
        if (!baseline || Number(baseline.item_count) !== 0 || !Array.isArray(baseline.items) || baseline.items.length !== 0) {
          throw new Error("既存カートに商品があります。誤購入防止のため一括購入を停止しました。カートを確認してください");
        }

        return baseline;
      })().catch(error => {
        preflightController.abort();
        throw error;
      });

      let productJsonStartedAt = null;
      const detectionObservedAt = Number(detectionTiming.detectionObservedAt) || 0;
      const detectionSentAt = Number(detectionTiming.sentAt) || 0;
      const backgroundReceivedAt = Number(detectionTiming.backgroundReceivedAt) || 0;
      const backgroundMatchedAt = Number(detectionTiming.candidateMatchedAt) || 0;
      const productRequests = new Map();
      const productRequestDurations = new Map();
      const productFetchedAtByHandle = new Map();
      const productFetchSourceByHandle = new Map();
      let productJsonWallStartedAt = null;
      let productJsonWallEndedAt = null;
      const loadProductJson = (handle, productCode) => {
        assertPurchaseGeneration();
        if (!productRequests.has(handle)) {
          const prefetched = recentProductJsonByHandle.get(handle);
          const now = Date.now();
          const currentGeneration = monitorRequestGate.getGeneration();
          if (prefetched && prefetched.generation === currentGeneration &&
              now >= prefetched.fetchedAt && now - prefetched.fetchedAt <= INVENTORY_FRESHNESS_WINDOW_MS) {
            const wallNow = performance.now();
            productRequests.set(handle, Promise.resolve(prefetched.product));
            productFetchedAtByHandle.set(handle, prefetched.fetchedAt);
            productFetchSourceByHandle.set(handle, "product-json-prefetch");
            productRequestDurations.set(handle, prefetched.durationMs);
            productJsonStartedAt = productJsonStartedAt === null
              ? prefetched.startedAt : Math.min(productJsonStartedAt, prefetched.startedAt);
            productJsonWallStartedAt = productJsonWallStartedAt === null
              ? wallNow - prefetched.durationMs : Math.min(productJsonWallStartedAt, wallNow - prefetched.durationMs);
            productJsonWallEndedAt = Math.max(productJsonWallEndedAt || 0, wallNow);
            phaseMetrics.productJsonPrefetchHitCount += 1;
          } else if (prefetched) {
            recentProductJsonByHandle.delete(handle);
          }
        }
        if (!productRequests.has(handle)) {
          productRequests.set(handle, (async () => {
            const requestStartedAt = performance.now();
            if (productJsonWallStartedAt === null) productJsonWallStartedAt = requestStartedAt;
            const linkedRequest = MellojoyPurchaseNetwork.linkAbortController(preflightController.signal);
            const controller = linkedRequest.controller;
            const requestPath = shopifyAjaxPath("products/" + encodeURIComponent(handle) + ".js");
            const requestUrl = new URL(requestPath, location.origin).href;
            let response = null;
            try {
              if (productJsonStartedAt === null) productJsonStartedAt = Date.now();
              assertPurchaseGeneration();
              const jsonFetch = await MellojoyPurchaseNetwork.fetchReadWithRetry(fetch, requestPath, {
                method: "GET", credentials: "same-origin", cache: "no-store",
                headers: { Accept: "application/json" }
              }, {
                signal: controller.signal, timeoutMs: 5000, maxAttempts: 2, retryDelayMs: 350,
                isCurrent: () => purchaseRequest?.isCurrent() === true &&
                  purchaseRequest.generation === purchaseGeneration
              });
              response = jsonFetch.response;
              phaseMetrics.productJsonRetryCount += jsonFetch.retryCount;
              assertPurchaseGeneration();
              if (!response.ok || new URL(response.url).origin !== location.origin) {
                const httpError = new Error("商品情報APIの取得に失敗しました（HTTP " + response.status + "）");
                httpError.httpStatus = response.status;
                httpError.permanentHttpFailure = response.status === 404 ||
                  (response.status >= 400 && response.status < 500 && ![408, 425].includes(response.status));
                throw httpError;
              }
              const product = await response.json();
              productFetchedAtByHandle.set(handle, Date.now());
              productFetchSourceByHandle.set(handle, "product-json");
              return product;
            } catch (error) {
              // .js失敗は診断に残すが、通常の商品ページHTMLを代替取得する。
              if (error?.name !== "AbortError" || error?.timedOut) {
                try {
                  const metrics = await MellojoyProductJsonDiagnostics.createFailureMetric({
                    productCode, handle, requestUrl, response, error,
                    elapsedMs: performance.now() - requestStartedAt
                  });
                  chrome.runtime.sendMessage({ type: "PERFORMANCE_METRICS", metrics }).catch(() => {});
                } catch (diagnosticError) {
                  console.warn("Mellojoy Product JSON diagnostic failed", diagnosticError);
                }
              }
              // 404だけは同じ商品ページHTMLを代替確認できる。認証拒否・レート制限・その他4xxは追加通信せず停止する。
              if (error?.permanentHttpFailure && error.httpStatus !== 404) throw error;
              if (preflightController.signal.aborted) throw error;
              const htmlStartedAt = performance.now();
              const htmlRequest = MellojoyPurchaseNetwork.linkAbortController(preflightController.signal);
              const htmlController = htmlRequest.controller;
              let htmlResponse = null;
              const htmlUrl = new URL("/products/" + encodeURIComponent(handle), location.origin).href;
              try {
                assertPurchaseGeneration();
                const htmlFetch = await MellojoyPurchaseNetwork.fetchReadWithRetry(fetch, htmlUrl, {
                  method: "GET", credentials: "same-origin", cache: "no-store",
                  headers: { Accept: "text/html" }
                }, {
                  signal: htmlController.signal, timeoutMs: 5000, maxAttempts: 2, retryDelayMs: 350,
                  isCurrent: () => purchaseRequest?.isCurrent() === true &&
                    purchaseRequest.generation === purchaseGeneration
                });
                htmlResponse = htmlFetch.response;
                phaseMetrics.productJsonRetryCount += htmlFetch.retryCount;
                assertPurchaseGeneration();
                const finalUrl = new URL(htmlResponse.url || htmlUrl);
                const finalHandle = parseOfficialProductHandle(finalUrl.href, location.origin);
                if (!htmlResponse.ok || finalUrl.origin !== location.origin || finalHandle !== handle) {
                  throw new Error("通常商品ページの取得元・Handleを確認できません（HTTP " + htmlResponse.status + "）");
                }
                const html = await htmlResponse.text();
                const product = MellojoyProductPageHtmlUtils.parseProductPageHtml(html, finalUrl.href, Date.now());
                productFetchedAtByHandle.set(handle, Date.now());
                productFetchSourceByHandle.set(handle, "product-html");
                // Variant IDが欠落していてもページ情報自体は比較用に保存する。
                // IDが確認できない場合は保存後に購入照合を停止し、推測で補完しない。
                chrome.runtime.sendMessage({ type: "PRODUCT_PAGE_HTML_SNAPSHOT", snapshot: product }).catch(() => {});
                const storedProductJson = await chrome.storage.local.get("productJsonSnapshots");
                const sourceComparison = MellojoyProductPageHtmlUtils.compareProductSources(
                  storedProductJson.productJsonSnapshots || [], [product]
                );
                const sourceResult = sourceComparison.results.find(item => item.handle === handle);
                if (sourceResult?.status === "内容不一致") {
                  throw new Error("通常商品ページHTMLと一括Product JSONの内容が一致しません");
                }
                if (!Array.isArray(product.variants) || !product.variants.length ||
                    !product.variants.some(variant => Number.isSafeInteger(Number(variant.id)) && Number(variant.id) > 0)) {
                  throw new Error("HTMLからVariant IDを含む商品情報を確認できません");
                }
                chrome.runtime.sendMessage({ type: "PERFORMANCE_METRICS", metrics: {
                  source: "product-page-html-fetch", productCode, productHandle: handle, status: htmlResponse.status,
                  elapsedMs: performance.now() - htmlStartedAt, responseBytes: new TextEncoder().encode(html).byteLength,
                  variantCount: product.variants.length, variantsWithId: product.identityEvidence.variantsWithId,
                  productIdAvailable: product.identityEvidence.productIdAvailable, fallbackFor: "product-json-js"
                }}).catch(() => {});
                return product;
              } catch (htmlError) {
                if (htmlError?.name !== "AbortError" || htmlError?.timedOut) {
                  chrome.runtime.sendMessage({ type: "PERFORMANCE_METRICS", metrics: {
                    source: "product-page-html-fetch", productCode, productHandle: handle,
                    status: Number(htmlResponse?.status) || null, elapsedMs: performance.now() - htmlStartedAt,
                    error: String(htmlError?.message || htmlError).slice(0, 200), fallbackFor: "product-json-js"
                  }}).catch(() => {});
                }
                throw new Error("商品情報API取得失敗（" + String(error?.message || error) +
                  "）／HTML代替取得失敗（" + String(htmlError?.message || htmlError) + "）");
              } finally {
                htmlRequest.cleanup();
              }
            } finally {
              linkedRequest.cleanup();
              const requestFinishedAt = performance.now();
              productRequestDurations.set(handle, requestFinishedAt - requestStartedAt);
              productJsonWallEndedAt = Math.max(productJsonWallEndedAt || 0, requestFinishedAt);
            }
          })());
        }
        return productRequests.get(handle);
      };
      let variantValidationTotalMs = 0;
      const checks = await Promise.all([baselinePromise, Promise.allSettled(candidates.map(async candidate => {
        const code = String(candidate?.code || "").trim().toUpperCase();
        if (!/^(?:A|D|Z)\d{3}(?:-\d{1,2})?$/.test(code) || candidate.status === "コード不一致") {
          throw new Error(code + ": 商品コードが不正です");
        }
        const handle = parseOfficialProductHandle(candidate.url, location.origin);
        if (!handle) throw new Error(code + ": 公式商品ページURLを確認できません");
        const urlVariantId = parseOfficialVariantId(candidate.url, location.origin);
        const configuredVariantId = Number(candidate.variantId) || null;
        if (urlVariantId && configuredVariantId && urlVariantId !== configuredVariantId) throw new Error(code + ": URLのvariant IDが登録IDと一致しません");
        const hardExpectedVariantId = configuredVariantId || urlVariantId;
        const learnedVariantId = Number(candidate.learnedVariantId) || null;
        let product;
        try { product = await loadProductJson(handle, code); }
        catch (error) { throw new Error(code + ": " + String(error?.message || error)); }
        const validationStartedAt = performance.now();
        const inventoryCheckedAt = Number(productFetchedAtByHandle.get(handle)) || 0;
        const inventorySource = productFetchSourceByHandle.get(handle) || "unknown";
        const resolution = resolvePurchasableProductVariantWithLearnedId(
          candidate, product, hardExpectedVariantId, learnedVariantId, handle, inventoryCheckedAt
        );
        if (resolution.status !== "matched") {
          const stateLabel = resolution.status === "ambiguous" ? "照合が曖昧" : "照合失敗";
          const error = new Error(code + ": " + stateLabel + "（" + resolution.reason + "）");
          error.variantDiagnostic = buildVariantFailureDiagnostic(candidate, product, resolution, hardExpectedVariantId);
          throw error;
        }
        const variant = resolution.variant;
        const variantId = resolution.variantId;
        variantValidationTotalMs += performance.now() - validationStartedAt;
        return {
          candidate: {
            ...candidate,
            name: product.title,
            variantId: Number(variant.id),
            variantName: candidate.variantName || (String(variant.title || "").trim().toLowerCase() === "default title" ? "" : variant.title),
            matchMode: resolution.matchMode,
            variantMatchStatus: "matched",
            variantMatchFields: resolution.matchedFields,
            variantMatchObservations: resolution.observations || null,
            learnedMappingStale: resolution.learnedMappingStale === true,
            inventoryGate: "available",
            inventoryCheckedAt: resolution.inventoryCheckedAt,
            inventorySource
          },
          variantId,
          inventoryVerified: resolution.inventoryVerified === true,
          available: variant.available === true,
          inventoryCheckedAt: resolution.inventoryCheckedAt,
          inventorySource,
          // 商品コードは登録カタログの識別子。実SKU・optionは必須条件にせず、取得できた値を診断ログに残す。
          sku: code,
          variantTitle: String(variant.title || "")
        };
      }))]).then(([, results]) => results);
      phaseMetrics.productJsonWallMs = productJsonWallStartedAt !== null && productJsonWallEndedAt !== null
        ? productJsonWallEndedAt - productJsonWallStartedAt : 0;
      phaseMetrics.productJsonTotalMs = [...productRequestDurations.values()].reduce((sum, value) => sum + value, 0);
      phaseMetrics.productJsonMaxMs = productRequestDurations.size ? Math.max(...productRequestDurations.values()) : 0;
      phaseMetrics.variantValidationMs = variantValidationTotalMs;
      rejectedCandidates = checks
        .map((result, index) => result.status === "rejected"
          ? buildRejectedCandidateRecord(candidates[index], result)
          : null)
        .filter(Boolean);
      verifiedCandidates = checks
        .filter(result => result.status === "fulfilled")
        .map(result => result.value);
      if (!verifiedCandidates.length) {
        throw new Error("在庫ありと確認できたVariantがありません。" + rejectedCandidates.map(item => item.reason).join(" / "));
      }
      const uniqueIds = new Set(verifiedCandidates.map(item => item.variantId));
      if (uniqueIds.size !== verifiedCandidates.length) {
        throw new Error("複数の商品が同じバリエーションIDに一致したため停止しました");
      }

      assertPurchaseGeneration();
      const cartPayloadPreparedAt = Date.now();
      phaseMetrics.inventorySnapshotMaxAgeMs = Math.max(...verifiedCandidates.map(item =>
        cartPayloadPreparedAt - Number(item.inventoryCheckedAt)
      ));
      phaseMetrics.inventoryFreshnessWindowMs = INVENTORY_FRESHNESS_WINDOW_MS;
      const addPayload = buildBatchCartPayload(verifiedCandidates, cartPayloadPreparedAt);
      phaseMetrics.preCartAddReadyMs = performance.now() - purchaseStartedAt;
      const addController = new AbortController();
      const addTimeout = setTimeout(() => addController.abort(), 5000);
      let addStatus = 0, addResponseItemCount = 0, addError = "";
      assertPurchaseGeneration();
      addAttempted = true;
      const cartAddStartedAt = performance.now();
      try {
        const response = await fetch(shopifyAjaxPath("cart/add.js"), {
          method: "POST", credentials: "same-origin", cache: "no-store",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify(addPayload), signal: addController.signal
        });
        addStatus = response.status;
        const result = await response.json().catch(() => null);
        addResponseItemCount = Array.isArray(result?.items) ? result.items.length : 0;
        if (!response.ok) addError = String(result?.description || result?.message || "HTTP " + response.status);
      } catch (error) {
        addError = String(error?.message || error);
      } finally {
        clearTimeout(addTimeout);
        phaseMetrics.cartAddRequestMs = performance.now() - cartAddStartedAt;
      }

      // POST応答が失われても再送しない。サーバー側で追加済みの可能性があるため、
      // 必ずカート画面へ進み、実際の/cart.jsを照合してから判断する。
      const candidateResults = candidates.map(candidate => {
        const code = String(candidate.code || "").trim().toUpperCase();
        const verified = verifiedCandidates.find(item => String(item.sku || "").trim().toUpperCase() === code);
        const rejected = rejectedCandidates.find(item => String(item.code || "").trim().toUpperCase() === code);
        if (verified) return {
          code, name: verified.candidate.name || candidate.name,
          variantName: verified.candidate.variantName || candidate.variantName || "",
          variantId: verified.variantId, matchMode: verified.candidate.matchMode || "",
          available: true, inventoryCheckedAt: verified.inventoryCheckedAt,
          inventorySource: verified.inventorySource || "",
          status: "cart-added", stage: "cart-add", reason: ""
        };
        return {
          code, name: candidate.name || code, variantName: candidate.variantName || "",
          status: "stopped", stage: "variant-check",
          reason: rejected?.reason || "在庫・Variant照合を完了できませんでした",
          reasonCode: rejected?.diagnostic?.reasonCode || ""
        };
      });
      chrome.runtime.sendMessage({
        type: "PURCHASE_RESULT",
        status: "cart-added",
        batchCandidates: verifiedCandidates.map(item => item.candidate),
        candidateResults,
        metrics: {
          cartProcessMs: performance.now() - purchaseStartedAt,
          ...phaseMetrics,
          productJsonRequestCount: productRequestDurations.size,
          detectionToJsonStartMs: detectionObservedAt && productJsonStartedAt ? productJsonStartedAt - detectionObservedAt : null,
          pageStateToJsonStartMs: Number(detectionTiming.pageStateObservedAt) && productJsonStartedAt
            ? productJsonStartedAt - Number(detectionTiming.pageStateObservedAt) : null,
          detectionSourcePages: Array.isArray(detectionTiming.detectionSourcePages) ? detectionTiming.detectionSourcePages : [],
          mergeDispatchToJsonStartMs: detectionSentAt && productJsonStartedAt ? productJsonStartedAt - detectionSentAt : null,
          backgroundQueueMs: backgroundReceivedAt && Number(detectionTiming.backgroundHandlingStartedAt) ? Number(detectionTiming.backgroundHandlingStartedAt) - backgroundReceivedAt : null,
          backgroundHandlingMs: Number(detectionTiming.backgroundHandlingStartedAt) && backgroundMatchedAt
            ? backgroundMatchedAt - Number(detectionTiming.backgroundHandlingStartedAt) : null,
          candidateMatchingMs: Number.isFinite(Number(detectionTiming.candidateMatchingMs))
            ? Number(detectionTiming.candidateMatchingMs) : null,
          batchCount: verifiedCandidates.length,
          batchSkus: verifiedCandidates.map(item => item.sku),
          batchVariantIds: verifiedCandidates.map(item => item.variantId),
          skippedCandidates: rejectedCandidates,
          variantMatches: verifiedCandidates.map(item => ({ code: item.sku, variantId: item.variantId, matchedFields: item.candidate.variantMatchFields || [], observations: item.candidate.variantMatchObservations || null })),
          cartAddStatus: addStatus,
          cartAddResponseItems: addResponseItemCount,
          cartAddError: addError
        }
      }).catch(() => {});
    } catch (error) {
      // POST開始前の失敗だけ残存する読み取り通信を中断する。POST開始後は再送せずカート照合へ進む。
      if (!addAttempted && preflightController) preflightController.abort();
      const reason = addAttempted
        ? "一括追加の応答を確認できません。重複投入防止のため再送しません。カートを手動で確認してください。"
        : (error?.message || "一括購入の安全確認で停止しました");
      const failureMetrics = {
        source: "purchase-flow",
        status: "stopped",
        reason,
        cartProcessMs: performance.now() - purchaseStartedAt,
        ...phaseMetrics,
        batchCount: verifiedCandidates.length,
        variantMatches: verifiedCandidates.map(item => ({
          code: item.sku, variantId: item.variantId, matchedFields: item.candidate.variantMatchFields || [],
          observations: item.candidate.variantMatchObservations || null
        })),
        variantRejectedCandidates: rejectedCandidates
      };
      chrome.runtime.sendMessage({ type: "PERFORMANCE_METRICS", metrics: failureMetrics }).catch(() => {});
      const candidateResults = (Array.isArray(candidates) ? candidates : []).map(candidate => {
        const code = String(candidate?.code || "").trim().toUpperCase();
        const verified = verifiedCandidates.find(item => String(item.sku || "").trim().toUpperCase() === code);
        const rejected = rejectedCandidates.find(item => String(item.code || "").trim().toUpperCase() === code);
        return {
          code, name: verified?.candidate?.name || candidate?.name || code,
          variantName: verified?.candidate?.variantName || candidate?.variantName || "",
          variantId: verified?.variantId || Number(candidate?.variantId) || null,
          matchMode: verified?.candidate?.matchMode || "",
          inventoryCheckedAt: verified?.inventoryCheckedAt || null,
          inventorySource: verified?.inventorySource || "",
          status: addAttempted && verified ? "cart-add-uncertain" : "stopped",
          stage: addAttempted && verified ? "cart-add" : (rejected ? "variant-check" : "preflight"),
          reason: rejected?.reason || reason,
          reasonCode: rejected?.diagnostic?.reasonCode || ""
        };
      });
      chrome.runtime.sendMessage({
        type: "PURCHASE_RESULT", status: "stopped", reason, candidateResults,
        metrics: { cartProcessMs: failureMetrics.cartProcessMs, ...phaseMetrics, batchCount: verifiedCandidates.length }
      }).catch(() => {});
    } finally {
      preflightRootLink?.cleanup();
      purchaseRequest?.finish();
      purchaseBusy = false;
    }
  }
  chrome.runtime.onMessage.addListener(message => {
    if (message?.type === "MONITOR_OWNER_CHANGED") {
      const nextOwner = message.isOwner === true;
      if (isMonitorOwner && !nextOwner) invalidateMonitorRequests();
      isMonitorOwner = nextOwner;
      if (isMonitorOwner) {
        requestPageStateSnapshot();
        scheduleScan(true);
      }
    }
    if (message?.type === "MONITOR_ACCESS_BLOCKED") {
      isMonitorOwner = false;
      invalidateMonitorRequests();
    }
    if (message?.type === "START_PURCHASE" && !stateCache.detectionOnlyMode) {
      invalidateMonitorRequests();
      startPurchase(message.candidate, message.detected);
    }
    if (message?.type === "START_BATCH_PURCHASE" && !stateCache.detectionOnlyMode) {
      invalidateMonitorRequests();
      startBatchPurchase(message.candidates, message.detectionTiming || {});
    }
    if (message?.type === "GO_TO_CHECKOUT" && !stateCache.detectionOnlyMode &&
        location.origin === "https://www.mellojoyjapan.com" && /^\/cart(?:\/|$)/.test(location.pathname)) {
      const requestedAt = Number(message.requestedAt);
      if (!Number.isFinite(requestedAt) || requestedAt <= 0 || requestedAt === checkoutNavigationRequestHandledAt) return;
      checkoutNavigationRequestHandledAt = requestedAt;
      chrome.storage.local.get("purchaseSession").then(({ purchaseSession }) => {
        if (purchaseSession?.status !== "checkout-opening" ||
            Number(purchaseSession.checkoutNavigationRequestedAt) !== requestedAt) return;
        const button = [...document.querySelectorAll('button, a, input[type="submit"]')]
          .find(el => visible(el) && CHECKOUT_LABEL.test(buttonText(el)) && !el.disabled && el.getAttribute("aria-disabled") !== "true");
        const method = button ? "checkout-button" : "direct-navigation";
        chrome.runtime.sendMessage({
          type: "CHECKOUT_PROGRESS", state: "navigation-dispatched",
          observedAt: Date.now(), method
        }).catch(() => {});
        try {
          if (button) button.click();
          else location.assign("https://www.mellojoyjapan.com/checkout");
        } catch {
          chrome.runtime.sendMessage({
            type: "CHECKOUT_PROGRESS", state: "checkout-error",
            errorCode: "navigation-dispatch-failed", observedAt: Date.now()
          }).catch(() => {});
        }
      }).catch(() => {
        chrome.runtime.sendMessage({
          type: "CHECKOUT_PROGRESS", state: "checkout-error",
          errorCode: "navigation-dispatch-failed", observedAt: Date.now()
        }).catch(() => {});
      });
    }
  });
  function hasProductLink(node) {
    return node?.nodeType === 1 && (
      node.matches?.('a[href*="/products/"]') ||
      node.querySelector?.('a[href*="/products/"]')
    );
  }
  function relevantMutation(record) {
    const target = record.target?.nodeType === 1 ? record.target : record.target?.parentElement;
    const productAncestor = target?.closest?.('a[href*="/products/"], [class*="card"], [class*="product"], li, article');
    if (productAncestor && (
      productAncestor.matches?.('a[href*="/products/"], [class*="card"], [class*="product"]') ||
      hasProductLink(productAncestor)
    )) return true;
    if (location.pathname.includes("/products/") &&
        target?.closest?.('form[action*="/cart/add"], [data-product-form], .product__info-container, media-gallery')) return true;
    if (record.type === "childList") {
      for (const node of record.addedNodes) if (hasProductLink(node)) return true;
    }
    return false;
  }
  const observer = new MutationObserver(records => {
    if (!records.some(relevantMutation)) return;
    const session = stateCache.purchaseSession || { status: "idle" }, clock = japanClock();
    const withinWindow = stateCache.enabled && clock >= (stateCache.monitorStart || "11:55") && clock < "12:10:00";
    const purchaseInProgress = ["opening-product", "adding-to-cart", "checking-cart", "checkout-opening"].includes(session.status);
    if (!isMonitorOwner || (!withinWindow && !purchaseInProgress)) return;
    if (!pendingMutationObservedAt) pendingMutationObservedAt = Date.now();
    pendingMutationRecordCount += records.length;
    scheduleScan();
  });
  observer.observe(document.documentElement, {
    childList: true, subtree: true, characterData: true, attributes: true,
    attributeFilter: ["disabled", "aria-disabled", "class", "data-available", "data-stock", "src", "href"]
  });
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local") return;
    let monitorConfigurationChanged = false;
    let purchaseSessionChanged = false;
    for (const key of ["enabled", "monitorStart", "purchaseSession", "detectionOnlyMode"]) {
      if (changes[key]) {
        stateCache[key] = changes[key].newValue;
        if (key === "purchaseSession") purchaseSessionChanged = true;
        else monitorConfigurationChanged = true;
      }
    }
    // 購入中のセッション進行更新は監視世代の変更ではない。
    // 監視設定の変更・監視所有権喪失は引き続き読み取り通信を無効化する。
    if (monitorConfigurationChanged || (purchaseSessionChanged && !purchaseBusy)) invalidateMonitorRequests();
    scheduleScan(true);
  });
  if (/\/cart(?:\/|$)/.test(location.pathname) && location.origin === "https://www.mellojoyjapan.com") {
    (async () => {
      const startedAt = performance.now();
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);
      try {
        const response = await fetch(shopifyAjaxPath("cart.js"), {
          method: "GET", credentials: "same-origin", cache: "no-store",
          headers: { Accept: "application/json" }, signal: controller.signal
        });
        if (!response.ok || new URL(response.url).origin !== "https://www.mellojoyjapan.com") {
          throw new Error("公式カート情報の取得に失敗しました");
        }
        const cart = await response.json();
        const cartData = {
          item_count: Number(cart.item_count) || 0,
          items: Array.isArray(cart.items) ? cart.items.map(item => ({
            sku: String(item.sku || ""),
            product_title: String(item.product_title || ""),
            title: String(item.title || ""),
            variant_title: String(item.variant_title || ""),
            variant_id: Number(item.variant_id) || null,
            quantity: Number(item.quantity) || 0
          })) : null
        };
        await chrome.runtime.sendMessage({
          type: "CART_PAGE_LOADED", cartData, cartFetchStatus: response.status,
          cartFetchMs: performance.now() - startedAt
        });
      } catch (error) {
        chrome.runtime.sendMessage({
          type: "CART_PAGE_LOADED", cartError: String(error?.message || error),
          cartFetchMs: performance.now() - startedAt
        }).catch(() => {});
      } finally { clearTimeout(timeoutId); }
    })();
  }
  function detectCheckoutQueueIndicator(value) {
    const text = String(value || "").normalize("NFKC").toLocaleLowerCase("ja");
    const patterns = [
      ["queue-ja", /順番待ち|順番が来るまで|順番におつなぎ|待機列/],
      ["queue-en", /waiting room|you are in line|you're in line|your place in line|queue position|queue is active/]
    ];
    const match = patterns.find(([, pattern]) => pattern.test(text));
    return match ? match[0] : "";
  }
  // 順番待ち・アクセス確認の表示だけを分類し、Checkout本文や個人情報は保存しない。
  function extractCheckoutQueueDiagnostics(value) {
    const raw = String(value || "").normalize("NFKC");
    const lower = raw.toLocaleLowerCase("ja");
    const estimatePatterns = [
      /(?:推定|予想|目安|待ち時間|およそ|約|estimated wait|wait time|approximately|about)\s*[:：]?\s*(\d{1,3}\s*(?:秒|分|時間|seconds?|minutes?|mins?|hours?))/i,
      /(\d{1,3}\s*(?:秒|分|時間|seconds?|minutes?|mins?|hours?))\s*(?:待ち|程度|remaining|left)/i
    ];
    const estimate = estimatePatterns.map(pattern => raw.match(pattern)?.[1] || "").find(Boolean) || "";
    const challengePatterns = [
      ["human-verification", /verify (?:that )?you are human|人間であることを確認|人間であることを証明/],
      ["captcha", /captcha|recaptcha|hcaptcha|ロボットではないことを確認/],
      ["unusual-traffic", /unusual traffic|suspicious traffic|automated requests|不審なアクセス|通常と異なるトラフィック|自動化されたアクセス/],
      ["security-check", /security check|セキュリティチェック|checking your browser|ブラウザを確認しています/]
    ];
    const challenge = challengePatterns.find(([, pattern]) => pattern.test(lower))?.[0] || "";
    return {
      queueEstimateText: estimate.slice(0, 60),
      accessChallengeIndicator: challenge,
      pageTitle: String(document.title || "").replace(/\s+/g, " ").trim().slice(0, 120)
    };
  }

  function detectCheckoutError(value) {
    const text = String(value || "").normalize("NFKC").toLocaleLowerCase("ja");
    const patterns = [
      ["explicit-error-ja", /エラーが発生しました|問題が発生しました|処理を完了できませんでした|もう一度お試しください|一時的に利用できません/],
      ["explicit-error-en", /something went wrong|an error occurred|unable to process your request|temporarily unavailable|please try again later/]
    ];
    return patterns.find(([, pattern]) => pattern.test(text))?.[0] || "";
  }
  function extractCheckoutNavigationTiming() {
    const entry = performance.getEntriesByType("navigation")[0];
    const finite = value => Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : null;
    const pathname = String(location.pathname || "").toLocaleLowerCase("en");
    return {
      checkoutPageRoute: /checkout/.test(pathname) ? "checkout" :
        /queue|waiting|line/.test(pathname) ? "waiting-room" : "other",
      navigationRedirectCount: finite(entry?.redirectCount),
      navigationRedirectDurationMs: finite(entry?.redirectEnd - entry?.redirectStart),
      navigationRequestStartMs: finite(entry?.requestStart),
      navigationResponseStartMs: finite(entry?.responseStart),
      navigationTtfbMs: finite(entry?.responseStart - entry?.requestStart),
      navigationResponseStatus: finite(entry?.responseStatus),
      navigationDomInteractiveMs: finite(entry?.domInteractive),
      navigationDomContentLoadedMs: finite(entry?.domContentLoadedEventEnd),
      navigationLoadEventEndMs: finite(entry?.loadEventEnd)
    };
  }
  function checkoutUiIsReady() {
    const fields = [...document.querySelectorAll(
      'form[action*="/checkouts"], input[type="email"], input[autocomplete="email"], input[name*="email"], input[name*="address"]'
    )];
    if (fields.some(element => visible(element))) return true;
    const text = String(document.body?.innerText || "").normalize("NFKC").slice(0, 12000);
    return /連絡先|配送先|お支払い|Contact information|Shipping address|Payment method/i.test(text);
  }
  function startCheckoutProgressObserver() {
    if (location.origin !== "https://www.mellojoyjapan.com" ||
        !/^\/checkouts?(?:\/|$)/.test(location.pathname)) return;
    let queueObserved = false;
    let checkoutArrivalSent = false;
    let checkoutReadySent = false;
    let lastProgressSignature = "";
    let timer = null;
    const isCheckoutRoute = () => /\/checkouts?(?:\/|$)/.test(location.pathname);
    const sendProgress = (state, indicator = "", errorCode = "", diagnostics = {}) => {
      const signature = [state, indicator, errorCode, diagnostics.queueEstimateText || "",
        diagnostics.accessChallengeIndicator || ""].join("|");
      if (lastProgressSignature === signature) return;
      lastProgressSignature = signature;
      chrome.runtime.sendMessage({
        type: "CHECKOUT_PROGRESS", state, indicator, errorCode,
        ...diagnostics, observedAt: Date.now(), pageUrl: location.href
      }).catch(() => {});
      if (state === "checkout-ready") {
        chrome.runtime.sendMessage({ type: "PURCHASE_RESULT", status: "checkout-ready" }).catch(() => {});
      }
    };
    const inspect = () => {
      const pageText = document.body?.innerText || "";
      const indicator = detectCheckoutQueueIndicator(pageText);
      const diagnostics = {
        ...extractCheckoutQueueDiagnostics(pageText),
        ...extractCheckoutNavigationTiming()
      };
      const errorCode = detectCheckoutError(pageText);
      if (errorCode) {
        sendProgress(queueObserved || indicator ? "queue-error" : "checkout-error", indicator, errorCode, diagnostics);
        return;
      }
      if (isCheckoutRoute() && !checkoutArrivalSent) {
        sendProgress("checkout-arrived", "", "", diagnostics);
        checkoutArrivalSent = true;
      }
      if (indicator) {
        if (checkoutReadySent) checkoutReadySent = false;
        queueObserved = true;
        sendProgress("queue-waiting", indicator, "", diagnostics);
        return;
      }
      if (queueObserved) {
        queueObserved = false;
        sendProgress("queue-passed", "", "", diagnostics);
      }
      if (isCheckoutRoute() && !checkoutReadySent && checkoutUiIsReady()) {
        sendProgress("checkout-ready", "", "", diagnostics);
        checkoutReadySent = true;
      }
    };
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(inspect, 300);
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", schedule, { once: true });
    else schedule();
    if (document.documentElement) {
      const observer = new MutationObserver(schedule);
      observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    }
  }
  startCheckoutProgressObserver();

  if (location.pathname === "/" || /^\/products\//.test(location.pathname)) {
    let pollInFlight = false;
    let nextPollAt = 0;
    let failureCount = 0;
    let ajaxProbeDone = false;
    let collectionPollInFlight = false;
    let nextCollectionPollAt = 0;
    let collectionFailureCount = 0;
    const comparisonRetryDelays = [1000, 2000, 4000, 8000, 15000, 30000];
    const retryDelays = [1000, 2000, 4000, 8000, 15000, 30000];
    async function probeAjaxProduct(items, generation) {
      if (ajaxProbeDone) return;
      const request = monitorRequestGate.begin(generation);
      if (!request || !isMonitorRequestCurrent(request)) { request?.finish(); return; }
      const sample = items.find(item => item.url);
      if (!sample) { request.finish(); return; }
      ajaxProbeDone = true;
      const productUrl = new URL(sample.url, location.href);
      const productPathParts = productUrl.pathname.split("/").filter(Boolean);
      const productHandle = productPathParts.length === 2 && productPathParts[0] === "products" ? productPathParts[1] : "";
      if (productUrl.origin !== "https://www.mellojoyjapan.com" || !/^[a-z0-9][a-z0-9-]*$/i.test(productHandle)) {
        request.finish();
        return;
      }
      const apiStartedAt = performance.now();
      const apiTimeout = setTimeout(() => request.controller.abort(), 5000);
      try {
        const apiPath = "/products/" + productHandle + ".js";
        const apiResponse = await fetch(apiPath, {
          method: "GET", credentials: "same-origin", cache: "no-cache",
          headers: { Accept: "application/json" }, signal: request.controller.signal
        });
        if (!isMonitorRequestCurrent(request)) return;
        if (!apiResponse.ok || new URL(apiResponse.url).origin !== "https://www.mellojoyjapan.com") {
          throw new Error("Ajax Product APIの応答を確認できません");
        }
        const apiText = await apiResponse.text();
        if (!isMonitorRequestCurrent(request)) return;
        const apiFetchMs = performance.now() - apiStartedAt;
        const apiParseStartedAt = performance.now();
        const productJson = JSON.parse(apiText);
        const apiParseMs = performance.now() - apiParseStartedAt;
        if (!isMonitorRequestCurrent(request)) return;
        chrome.runtime.sendMessage({
          type: "PERFORMANCE_METRICS",
          metrics: {
            source: "ajax-product-json", status: apiResponse.status,
            fetchMs: apiFetchMs, parseMs: apiParseMs,
            responseBytes: new TextEncoder().encode(apiText).byteLength,
            variantCount: Array.isArray(productJson.variants) ? productJson.variants.length : 0,
            hasSku: Array.isArray(productJson.variants) && productJson.variants.some(v => Boolean(v.sku)),
            hasAvailability: Array.isArray(productJson.variants) && productJson.variants.some(v => typeof v.available === "boolean")
          }
        }).catch(() => {});
      } catch (apiError) {
        if (request.isInvalidated()) return;
        chrome.runtime.sendMessage({
          type: "PERFORMANCE_METRICS",
          metrics: { source: "ajax-product-json", fetchMs: performance.now() - apiStartedAt,
            error: String(apiError?.message || apiError) }
        }).catch(() => {});
      } finally {
        clearTimeout(apiTimeout);
        if (request.isInvalidated()) ajaxProbeDone = false;
        request.finish();
      }
    }
    async function pollOfficialPage() {
      const state = stateCache;
      const clock = japanClock();
      const session = state.purchaseSession || { status: "idle" };
      const withinWindow = state.enabled &&
        clock >= (state.monitorStart || "11:55") && clock < "12:10:00";
      if (!isMonitorOwner || !withinWindow || !isMonitorablePage(location.pathname, session.status) ||
          ["adding-to-cart", "checking-cart", "checkout-opening"].includes(session.status) ||
          pollInFlight || Date.now() < nextPollAt) return;

      pollInFlight = true;
      const request = monitorRequestGate.begin();
      const controller = request.controller;
      const timeoutId = setTimeout(() => controller.abort(), 5000);
      const requestStartedAtEpoch = Date.now();
      const requestStartedAt = performance.now();
      let failureStage = "fetch";
      let responseStatus = 0;
      try {
        // 現在表示中の公式ページだけを条件付き再検証。専用APIや別URLは使用しない。
        const response = await fetch(location.href, {
          method: "GET",
          credentials: "same-origin",
          cache: "no-cache",
          headers: { Accept: "text/html" },
          signal: controller.signal
        });
        if (!isMonitorRequestCurrent(request)) return;
        responseStatus = response.status;
        failureStage = "response-body";
        const responsePolicy = pollingResponsePolicy(response.status, response.url);
        if (responsePolicy.stop) {
          const policyError = new Error(responsePolicy.reason);
          policyError.stopPolling = true;
          throw policyError;
        }
        if (!response.ok) throw new Error("公式ページの取得に失敗");
        const html = await response.text();
        if (!isMonitorRequestCurrent(request)) return;
        const fetchMs = performance.now() - requestStartedAt;
        failureStage = "parse";
        const parseStartedAt = performance.now();
        const parsed = new DOMParser().parseFromString(html, "text/html");
        const parseMs = performance.now() - parseStartedAt;
        failureStage = "collect";
        const collectStartedAt = performance.now();
        const collectMetrics = {};
        const items = collect(parsed, location.href, collectMetrics);
        const collectMs = performance.now() - collectStartedAt;
        if (!isMonitorRequestCurrent(request)) return;
        failureStage = "dispatch";
        if (location.pathname === "/") recordPageComparison("homepage", items);
        const metrics = {
          source: "poll-html", status: response.status, fetchMs, parseMs, collectMs,
          ...collectMetrics,
          responseBytes: new TextEncoder().encode(html).byteLength,
          totalCount: items.length
        };
        dispatchDetections(items, metrics);
        chrome.runtime.sendMessage({ type: "PERFORMANCE_METRICS", metrics }).catch(() => {});
        // JSON診断はHTML監視を待たせず、商品一覧から既知の商品1件だけ別処理で確認する。
        failureCount = 0;
        nextPollAt = requestStartedAtEpoch + 1000;
      } catch (error) {
        if (request.isInvalidated()) return;
        failureCount += 1;
        const decision = pollingFailureDecision(error, failureCount);
        chrome.runtime.sendMessage({
          type: "PERFORMANCE_METRICS",
          metrics: {
            source: "poll-html",
            fetchMs: performance.now() - requestStartedAt,
            elapsedMs: performance.now() - requestStartedAt,
            requestStartedAt: requestStartedAtEpoch,
            failedAt: Date.now(),
            responseStatus,
            failureStage,
            failureCount,
            retryDelayMs: decision.delayMs,
            stopped: decision.stop,
            online: typeof navigator !== "undefined" ? navigator.onLine : null,
            visibilityState: typeof document !== "undefined" ? document.visibilityState : "",
            errorName: String(error?.name || "Error"),
            error: String(error?.message || error)
          }
        }).catch(() => {});
        if (decision.stop) {
          isMonitorOwner = false;
          invalidateMonitorRequests();
          nextPollAt = Number.MAX_SAFE_INTEGER;
          nextCollectionPollAt = Number.MAX_SAFE_INTEGER;
          chrome.runtime.sendMessage({ type: "MONITOR_ACCESS_BLOCKED", reason: decision.reason, source: "poll-html" }).catch(() => {});
        } else nextPollAt = Date.now() + decision.delayMs;
      } finally {
        clearTimeout(timeoutId);
        request.finish();
        pollInFlight = false;
      }
    }
    async function pollComparisonCollection() {
      const state = stateCache;
      const clock = japanClock();
      const session = state.purchaseSession || { status: "idle" };
      const withinWindow = state.enabled &&
        clock >= (state.monitorStart || "11:55") && clock < "12:10:00";
      if (!isMonitorOwner || location.pathname !== "/" || !withinWindow ||
          ["adding-to-cart", "checking-cart", "checkout-opening"].includes(session.status) ||
          collectionPollInFlight || Date.now() < nextCollectionPollAt) return;

      collectionPollInFlight = true;
      const request = monitorRequestGate.begin();
      const controller = request.controller;
      const timeoutId = setTimeout(() => controller.abort(), 5000);
      const startedAtEpoch = Date.now();
      const startedAt = performance.now();
      let observedAt = Date.now();
      let failureStage = "fetch";
      let responseStatus = 0;
      try {
        const collectionUrl = "https://www.mellojoyjapan.com/collections/all";
        const response = await fetch(collectionUrl, {
          method: "GET", credentials: "same-origin", cache: "no-cache",
          headers: { Accept: "text/html" }, signal: controller.signal
        });
        if (!isMonitorRequestCurrent(request)) return;
        responseStatus = response.status;
        failureStage = "response-body";
        const responsePolicy = pollingResponsePolicy(response.status, response.url);
        if (responsePolicy.stop) {
          const policyError = new Error(responsePolicy.reason);
          policyError.stopPolling = true;
          throw policyError;
        }
        if (!response.ok) throw new Error("公式商品一覧ページの取得に失敗しました");
        const html = await response.text();
        if (!isMonitorRequestCurrent(request)) return;
        const fetchMs = performance.now() - startedAt;
        failureStage = "parse";
        const parseStartedAt = performance.now();
        const parsed = new DOMParser().parseFromString(html, "text/html");
        const parseMs = performance.now() - parseStartedAt;
        failureStage = "collect";
        const collectStartedAt = performance.now();
        const collectMetrics = {};
        const items = collect(parsed, collectionUrl, collectMetrics);
        const collectMs = performance.now() - collectStartedAt;
        if (!isMonitorRequestCurrent(request)) return;
        failureStage = "dispatch";
        observedAt = Date.now();
        dispatchCollectionDetections(items, {
          source: "collection-html", status: response.status, fetchMs, parseMs,
          collectMs, ...collectMetrics, responseBytes: new TextEncoder().encode(html).byteLength,
          totalCount: items.length, pageUrl: collectionUrl
        }, observedAt);
        if (!stateCache.detectionOnlyMode) void probeAjaxProduct(items, request.generation);
        chrome.runtime.sendMessage({
          type: "PERFORMANCE_METRICS",
          metrics: {
            source: "page-comparison-poll", pageType: "collection",
            pageUrl: collectionUrl, status: response.status, fetchMs, parseMs,
            collectMs, ...collectMetrics, responseBytes: new TextEncoder().encode(html).byteLength,
            totalCount: items.length, observedAt
          }
        }).catch(() => {});
        collectionFailureCount = 0;
        nextCollectionPollAt = startedAtEpoch + 1000;
      } catch (error) {
        if (request.isInvalidated()) return;
        collectionFailureCount += 1;
        const decision = pollingFailureDecision(error, collectionFailureCount);
        chrome.runtime.sendMessage({
          type: "PERFORMANCE_METRICS",
          metrics: {
            source: "page-comparison-poll", pageType: "collection",
            pageUrl: "https://www.mellojoyjapan.com/collections/all",
            fetchMs: performance.now() - startedAt,
            elapsedMs: performance.now() - startedAt,
            requestStartedAt: startedAtEpoch,
            failedAt: Date.now(),
            observedAt,
            responseStatus,
            failureStage,
            failureCount: collectionFailureCount,
            retryDelayMs: decision.delayMs,
            stopped: decision.stop,
            online: typeof navigator !== "undefined" ? navigator.onLine : null,
            visibilityState: typeof document !== "undefined" ? document.visibilityState : "",
            errorName: String(error?.name || "Error"),
            error: String(error?.message || error)
          }
        }).catch(() => {});
        if (decision.stop) {
          isMonitorOwner = false;
          invalidateMonitorRequests();
          nextPollAt = Number.MAX_SAFE_INTEGER;
          nextCollectionPollAt = Number.MAX_SAFE_INTEGER;
          chrome.runtime.sendMessage({ type: "MONITOR_ACCESS_BLOCKED", reason: decision.reason, source: "collection-html" }).catch(() => {});
        } else nextCollectionPollAt = Date.now() + decision.delayMs;
      } finally {
        clearTimeout(timeoutId);
        request.finish();
        collectionPollInFlight = false;
      }
    }
    chrome.storage.local.get(["enabled", "monitorStart", "purchaseSession", "detectionOnlyMode"]).then(state => {
      stateCache = { ...stateCache, ...state };
      chrome.runtime.sendMessage({ type: "CHECK_MONITOR_OWNER" }).then(result => {
        isMonitorOwner = result?.isOwner === true;
        if (isMonitorOwner) requestPageStateSnapshot();
        scheduleScan(true);
        if (isMonitorOwner && location.pathname === "/") {
          pollOfficialPage();
          pollComparisonCollection();
        }
      }).catch(() => {});
    }).catch(() => {});
    // 所有タブだけが約1秒間隔で監視する。他タブは通信・検知を行わない。
    setInterval(() => {
      if (!isMonitorOwner) return;
      pollOfficialPage();
      if (location.pathname === "/") pollComparisonCollection();
    }, 1000);
  }
})();