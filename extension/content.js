(() => {
  if (window.__mellojoyQuickPurchaseLoaded) return;
  window.__mellojoyQuickPurchaseLoaded = true;
  const CODE_RE = /\b(?:A|B|D|Z)\d{3}(?:-\d{1,2})?\b/g;
  const SOLD_OUT = /売り切れ|在庫切れ|sold\s*out|out\s*of\s*stock/i;
  const ADD_LABEL = /カートに追加|add\s*to\s*cart|購入する/i;
  const CART_SUCCESS = /カートに追加されました|カートに追加しました|追加されました|added to your cart|view cart|カートを見る/i;
  const CHECKOUT_LABEL = /ご購入手続きへ|購入手続きへ|チェックアウト|checkout/i;
  let purchaseBusy = false;
  let activeBatchPurchase = null;
  const cartAddAttemptGuard = globalThis.MellojoyCartAddAttemptGuardUtils.createCartAddAttemptGuard();
  const monitorControl = globalThis.MellojoyMonitorControlUtils.createMonitorControl({
    initialState: { enabled: false, monitorStart: "11:55", detectionOnlyMode: false, purchaseSession: { status: "idle" } }
  });
  const monitorLoopDiagnostics = globalThis.MellojoyMonitorLoopDiagnosticsUtils.createMonitorLoopDiagnostics({
    sendMetric: metrics => chrome.runtime.sendMessage({ type: "PERFORMANCE_METRICS", metrics }).catch(() => {})
  });
  const monitorDiagnosticContext = () => ({
    visibilityState: document.visibilityState,
    online: typeof navigator !== "undefined" ? navigator.onLine : null,
    hasFocus: typeof document.hasFocus === "function" ? document.hasFocus() : null,
    extensionVersion: chrome.runtime?.getManifest?.()?.version || ""
  });
  const monitorLifecycleContext = monitorDiagnosticContext;
  const recordMonitorLifecycle = event => monitorLoopDiagnostics.recordEvent(
    event.type, monitorLifecycleContext(),
    typeof event.persisted === "boolean" ? { persisted: event.persisted } : {}
  );
  document.addEventListener("visibilitychange", recordMonitorLifecycle, false);
  for (const eventName of ["pagehide", "pageshow", "online", "offline"]) {
    window.addEventListener(eventName, recordMonitorLifecycle, false);
  }
  for (const eventName of ["freeze", "resume"]) {
    document.addEventListener(eventName, recordMonitorLifecycle, false);
  }
  // Long Task API is observational only; it never delays polling or changes ownership.
  let monitorLongTaskObserver = null;
  try {
    if (typeof PerformanceObserver === "function" &&
        Array.isArray(PerformanceObserver.supportedEntryTypes) &&
        PerformanceObserver.supportedEntryTypes.includes("longtask")) {
      monitorLongTaskObserver = new PerformanceObserver(list => {
        for (const entry of list.getEntries()) {
          monitorLoopDiagnostics.recordLongTask(entry.duration, entry.startTime, monitorLifecycleContext());
        }
      });
      monitorLongTaskObserver.observe({ type: "longtask", buffered: true });
    }
  } catch {}
  let checkoutNavigationRequestHandledAt = 0;
  let cachedCheckoutButton = null;
  let checkoutButtonPreArmedAt = 0;
  let forceNextDispatch = true;
  let pendingMutationObservedAt = 0;
  let pendingMutationRecordCount = 0;
  let pendingMutationTargetCount = 0;
  let pendingMutationAddedNodeCount = 0;
  let latestDomMutationMetrics = null;
  // 初回読み込み後はstorage変更イベントで更新し、スキャン時の待ち時間をなくす。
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
  const { selectPriorityCandidates } = globalThis.MellojoyPurchaseDecisionUtils;
  // 通常監視中の先読みは継続するが、購入判断では必ず検知後の再取得を行う。
  const recentProductJsonByHandle = new Map();
  const inFlightProductJsonByHandle = new Map();
  // This map contains only fresh Product JSON requests started after a raw
  // selected-candidate detection. It is separate from first-seen monitor snapshots.
  const postDetectionProductJsonByHandle = new Map();
  const monitorRequestGate = MellojoyMonitorNetwork.createRequestGate();
  const { pollingResponsePolicy, pollingFailureDecision } = MellojoyMonitorNetwork;
  const pollingRecoveryTracker = globalThis.MellojoyPollingStateUtils.createRecoveryTracker({
    sendMetric: metrics => chrome.runtime.sendMessage({ type: "PERFORMANCE_METRICS", metrics }).catch(() => {})
  });
  function isMonitorRequestCurrent(request) {
    if (!request?.isCurrent() || !monitorControl.isOwner()) return false;
    const state = monitorControl.getState();
    const session = state.purchaseSession || { status: "idle" };
    const clock = japanClock();
    const withinWindow = globalThis.MellojoyMonitorControlUtils.isWithinMonitoringWindow(state, clock);
    return withinWindow && globalThis.MellojoyMonitorControlUtils.isMonitorablePage(location.pathname, session.status) &&
      !["adding-to-cart", "checking-cart", "checkout-opening"].includes(session.status);
  }
  function invalidateMonitorRequests(options = {}) {
    const preservedPostDetection = options.preservePostDetectionProductJsonByHandle instanceof Map
      ? options.preservePostDetectionProductJsonByHandle : null;
    for (const [handle, entry] of postDetectionProductJsonByHandle) {
      if (preservedPostDetection?.get(handle) === entry) continue;
      entry.controller?.abort();
      postDetectionProductJsonByHandle.delete(handle);
    }
    const previousGeneration = monitorRequestGate.getGeneration();
    const preserveRequests = [];
    if (options.preserveInFlightProductJsonHandles instanceof Set && options.purchaseSession) {
      for (const handle of options.preserveInFlightProductJsonHandles) {
        const entry = inFlightProductJsonByHandle.get(handle);
        if (!entry || entry.state !== "pending" || !entry.request?.isCurrent() ||
            entry.request.controller.signal.aborted) continue;
        entry.handoffRequested = true;
        entry.handoffSessionId = String(options.purchaseSession.sessionId || "");
        entry.handoffSessionStartedAt = Number(options.purchaseSession.startedAt) || 0;
        if (entry.handoffSessionId && entry.handoffSessionStartedAt > 0) preserveRequests.push(entry.request);
        else {
          entry.handoffRequested = false;
          entry.handoffSessionId = "";
          entry.handoffSessionStartedAt = 0;
        }
      }
    }
    const nextGeneration = monitorRequestGate.invalidate({ preserveRequests });
    if (options.preserveFreshProductJson === true) {
      globalThis.MellojoyProductJsonPrefetchCacheUtils.retagFreshEntries(
        recentProductJsonByHandle, previousGeneration, nextGeneration,
        Date.now(), INVENTORY_FRESHNESS_WINDOW_MS
      );
    } else {
      recentProductJsonByHandle.clear();
    }
    detectionDispatchController.reset();
    forceNextDispatch = true;
  }
  function isProductJsonSnapshotRequestCurrent(entry) {
    if (!entry?.request?.isCurrent() || entry.request.controller.signal.aborted) return false;
    if (!entry.handoffRequested) return isMonitorRequestCurrent(entry.request);
    const active = activeBatchPurchase;
    return purchaseBusy && Boolean(active) &&
      active.sessionId === entry.handoffSessionId &&
      active.sessionStartedAt === entry.handoffSessionStartedAt &&
      !monitorControl.getState().detectionOnlyMode &&
      location.origin === "https://www.mellojoyjapan.com" && location.pathname === "/";
  }
  function cancelProductJsonHandoffs(sessionId, sessionStartedAt) {
    for (const entry of inFlightProductJsonByHandle.values()) {
      if (!entry.handoffRequested || entry.handoffSessionId !== String(sessionId || "") ||
          entry.handoffSessionStartedAt !== Number(sessionStartedAt)) continue;
      entry.request?.controller.abort();
    }
  }
  function visible(element) {
    if (!element) return false;
    const rect = element.getBoundingClientRect(), style = getComputedStyle(element);
    return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
  }
  function buttonText(element) { return (element.innerText || element.value || element.getAttribute("aria-label") || "").trim(); }
  function checkoutButtonIsUsable(button) {
    return Boolean(button && button.isConnected && visible(button) &&
      CHECKOUT_LABEL.test(buttonText(button)) && !button.disabled &&
      button.getAttribute("aria-disabled") !== "true");
  }
  function findCheckoutButton() {
    return [...document.querySelectorAll('button, a, input[type="submit"]')]
      .find(checkoutButtonIsUsable) || null;
  }
  function preArmCheckoutButton() {
    if (location.origin !== "https://www.mellojoyjapan.com" ||
        !/^\/cart(?:\/|$)/.test(location.pathname)) return;
    const button = findCheckoutButton();
    if (button) {
      cachedCheckoutButton = button;
      if (!checkoutButtonPreArmedAt) checkoutButtonPreArmedAt = Date.now();
    }
  }
  preArmCheckoutButton();
  const parseOfficialProductHandle = (rawUrl, expectedOrigin = location.origin) =>
    globalThis.MellojoyShopifyUrlUtils.parseOfficialProductHandle(rawUrl, expectedOrigin);
  const domProductCollector = globalThis.MellojoyDomProductCollector;
  const domProductCollectorAdapter = globalThis.MellojoyDomProductCollectorAdapter.createCollector({
    collector: domProductCollector,
    codeRegex: CODE_RE,
    soldOutRegex: SOLD_OUT,
    addLabelRegex: ADD_LABEL,
    visible,
    buttonText,
    expectedOrigin: location.origin,
    documentRef: document,
    locationRef: location,
    cssEscape: value => CSS.escape(value)
  });
  function parseOfficialVariantId(rawUrl, expectedOrigin = location.origin) {
    return domProductCollector.parseOfficialVariantId(rawUrl, expectedOrigin);
  }
  function collect(root = document, pageUrl = location.href, metrics = null) {
    return domProductCollectorAdapter.collect(root, pageUrl, metrics);
  }
  const { buildPageComparisonEvents } = globalThis.MellojoyPageComparisonUtils;
  const comparisonSeen = new Map();
  const snapshotCaptureQueued = new Set();
  const snapshotCaptureFailedAt = new Map();
  const snapshotCaptureSaved = new Set();
  const snapshotCaptureQueue = [];
  let snapshotCaptureActive = 0, snapshotCaptureCount = 0;
  const SNAPSHOT_CAPTURE_CONCURRENCY = 2, SNAPSHOT_CAPTURE_LIMIT = 20;
  function queueProductJsonSnapshot(item, generation, firstSeenAt = null, priorityRank = null) {
    if (monitorControl.getState().detectionOnlyMode || japanClock() < "12:00:00" || japanClock() >= "12:10:00" ||
        !monitorControl.isOwner() || snapshotCaptureCount >= SNAPSHOT_CAPTURE_LIMIT) return;
    const handle = parseOfficialProductHandle(item?.url, "https://www.mellojoyjapan.com");
    if (!handle || snapshotCaptureSaved.has(handle) || snapshotCaptureQueued.has(handle) || Date.now() - (snapshotCaptureFailedAt.get(handle) || 0) < 30000) return;
    snapshotCaptureQueued.add(handle);
    snapshotCaptureQueue.push({
      item, handle, generation, productCode: String(item?.code || ""),
      firstSeenAt: Number(firstSeenAt) || Number(item?.observedAt) || Date.now(),
      priorityRank: Number.isInteger(priorityRank) && priorityRank >= 1 && priorityRank <= 3 ? priorityRank : null,
      queuedAtPerf: performance.now()
    });
    pumpProductJsonSnapshotQueue();
  }
  function pumpProductJsonSnapshotQueue() {
    const prioritizedQueue = globalThis.MellojoyProductJsonPrefetchCacheUtils
      .prioritizeSnapshotTasks(snapshotCaptureQueue, monitorControl.getState().prioritySlots || []);
    snapshotCaptureQueue.splice(0, snapshotCaptureQueue.length, ...prioritizedQueue);
    while (snapshotCaptureActive < SNAPSHOT_CAPTURE_CONCURRENCY && snapshotCaptureQueue.length && snapshotCaptureCount < SNAPSHOT_CAPTURE_LIMIT) {
      const task = snapshotCaptureQueue.shift();
      snapshotCaptureActive += 1;
      snapshotCaptureCount += 1;
      const request = monitorRequestGate.begin(task.generation);
      if (!request || !isMonitorRequestCurrent(request)) {
        request?.finish(); snapshotCaptureQueued.delete(task.handle); snapshotCaptureActive -= 1; continue;
      }
      const entry = {
        handle: task.handle, request, state: "pending", handoffRequested: false,
        handoffSessionId: "", handoffSessionStartedAt: 0, promise: null
      };
      inFlightProductJsonByHandle.set(task.handle, entry);
      entry.promise = (async () => {
        const requestStartedAt = Date.now();
        const requestStartedPerfAt = performance.now();
        let response = null;
        let retryCount = 0;
        let imageAudit = null;
        let productJsonFetchMs = null;
        let productJsonBodyReadParseMs = null;
        let productJsonSnapshotBuildMs = null;
        let productJsonImageAuditMs = 0;
        let productJsonSnapshotSaveRoundTripMs = null;
        try {
          const requestPath = shopifyAjaxPath("products/" + encodeURIComponent(task.handle) + ".js");
          const fetched = await MellojoyPurchaseNetwork.fetchReadWithRetry(fetch, requestPath, {
            method: "GET", credentials: "same-origin", cache: "no-cache",
            headers: { Accept: "application/json" }
          }, {
            signal: request.controller.signal, timeoutMs: 5000, maxAttempts: 2, retryDelayMs: 350,
            retryableStatuses: [404],
            isCurrent: () => isProductJsonSnapshotRequestCurrent(entry)
          });
          response = fetched.response;
          retryCount = fetched.retryCount;
          productJsonFetchMs = performance.now() - requestStartedPerfAt;
          if (!isProductJsonSnapshotRequestCurrent(entry)) {
            throw MellojoyPurchaseNetwork.abortError
              ? MellojoyPurchaseNetwork.abortError("Product JSON先読みの所有権が失われました")
              : Object.assign(new Error("Product JSON先読みの所有権が失われました"), { name: "AbortError" });
          }
          if (!response.ok || new URL(response.url).origin !== "https://www.mellojoyjapan.com") {
            const httpError = new Error("Product JSON取得失敗（HTTP " + response.status + "）");
            httpError.httpStatus = response.status;
            throw httpError;
          }
          const bodyReadParseStartedAt = performance.now();
          const product = await response.json();
          productJsonBodyReadParseMs = performance.now() - bodyReadParseStartedAt;
          if (!isProductJsonSnapshotRequestCurrent(entry)) {
            throw Object.assign(new Error("Product JSON先読みの所有権が失われました"), { name: "AbortError" });
          }
          const firstImageAuditStartedAt = performance.now();
          imageAudit = MellojoyProductJsonSnapshotUtils.inspectImageFields(product);
          productJsonImageAuditMs += performance.now() - firstImageAuditStartedAt;
          const fetchedAt = Date.now();
          const snapshotBuildStartedAt = performance.now();
          const snapshot = MellojoyProductJsonSnapshotUtils.buildSnapshot(product, {
            handle: task.handle, sourceUrl: new URL(task.item.url, location.href).href, fetchedAt
          });
          productJsonSnapshotBuildMs = performance.now() - snapshotBuildStartedAt;
          const finalImageAuditStartedAt = performance.now();
          imageAudit = MellojoyProductJsonSnapshotUtils.inspectImageFields(product, snapshot);
          productJsonImageAuditMs += performance.now() - finalImageAuditStartedAt;
          const snapshotSaveStartedAt = performance.now();
          const saved = await chrome.runtime.sendMessage({ type: "PRODUCT_JSON_SNAPSHOT", snapshot });
          productJsonSnapshotSaveRoundTripMs = performance.now() - snapshotSaveStartedAt;
          if (!saved?.ok) throw new Error("Product JSON保存を確認できませんでした");
          if (!isProductJsonSnapshotRequestCurrent(entry)) {
            throw Object.assign(new Error("Product JSON先読みの所有権が失われました"), { name: "AbortError" });
          }
          const completedAt = Date.now();
          const durationMs = performance.now() - requestStartedPerfAt;
          recentProductJsonByHandle.set(task.handle, {
            product, generation: request.generation, startedAt: requestStartedAt, fetchedAt,
            durationMs
          });
          while (recentProductJsonByHandle.size > 20) {
            recentProductJsonByHandle.delete(recentProductJsonByHandle.keys().next().value);
          }
          chrome.runtime.sendMessage({ type: "PERFORMANCE_METRICS", metrics: {
            source: "product-json-image-audit", productHandle: task.handle,
            productJsonRequestCount: 1, productJsonRetryCount: retryCount,
            productJsonHttpStatus: Number(response?.status) || null,
            productJsonFetchMs, productJsonBodyReadParseMs, productJsonSnapshotBuildMs,
            productJsonImageAuditMs, productJsonSnapshotSaveRoundTripMs,
            productJsonPrefetchQueueWaitMs: Math.max(0, requestStartedPerfAt - task.queuedAtPerf),
            productJsonPrefetchFirstSeenToStartMs: task.firstSeenAt > 0 ? Math.max(0, requestStartedAt - task.firstSeenAt) : null,
            productJsonPrefetchPriorityRank: task.priorityRank,
            productJsonPrefetchPrioritySelected: task.priorityRank !== null,
            productJsonTotalMs: durationMs,
            ...imageAudit, ...(saved.imageAudit || {}), productJsonSnapshotSaveConfirmed: true
          } }).catch(() => {});
          if (retryCount > 0) chrome.runtime.sendMessage({ type: "PERFORMANCE_METRICS",
            metrics: { source: "product-json-snapshot", productHandle: task.handle,
              httpStatus: Number(response?.status) || null, retryCount, recovered: true }
          }).catch(() => {});
          snapshotCaptureFailedAt.delete(task.handle);
          snapshotCaptureSaved.add(task.handle);
          entry.state = "completed";
          return { product, fetchedAt, startedAt: requestStartedAt, durationMs, completedAt };
        } catch (error) {
          recentProductJsonByHandle.delete(task.handle);
          if (!request.isInvalidated() && !request.controller.signal.aborted) {
            snapshotCaptureFailedAt.set(task.handle, Date.now());
            if (imageAudit) chrome.runtime.sendMessage({ type: "PERFORMANCE_METRICS", metrics: {
              source: "product-json-image-audit", productHandle: task.handle,
              ...imageAudit, productJsonSnapshotSaveConfirmed: false,
              productJsonSnapshotSaveErrorName: String(error?.name || "Error").slice(0, 40)
            } }).catch(() => {});
            chrome.runtime.sendMessage({ type: "PERFORMANCE_METRICS",
              metrics: {
                source: "product-json-snapshot", productHandle: task.handle,
                httpStatus: Number(response?.status) || null, retryCount,
                productJsonRequestCount: 1, productJsonFetchMs, productJsonBodyReadParseMs,
                productJsonSnapshotBuildMs, productJsonImageAuditMs, productJsonSnapshotSaveRoundTripMs,
                productJsonPrefetchQueueWaitMs: Math.max(0, requestStartedPerfAt - task.queuedAtPerf),
                productJsonPrefetchFirstSeenToStartMs: task.firstSeenAt > 0 ? Math.max(0, requestStartedAt - task.firstSeenAt) : null,
                productJsonPrefetchPriorityRank: task.priorityRank,
                productJsonPrefetchPrioritySelected: task.priorityRank !== null,
                productJsonTotalMs: performance.now() - requestStartedPerfAt,
                error: String(error?.message || error).slice(0, 180)
              }
            }).catch(() => {});
          }
          entry.state = "failed";
          throw error;
        } finally {
          request.finish();
          snapshotCaptureQueued.delete(task.handle);
          if (inFlightProductJsonByHandle.get(task.handle) === entry) inFlightProductJsonByHandle.delete(task.handle);
          snapshotCaptureActive -= 1;
          pumpProductJsonSnapshotQueue();
        }
      })();
      entry.promise.catch(() => {});
    }
  }
  function recordPageComparison(pageType, items, observedAt = Date.now()) {
    const prioritySlots = monitorControl.getState().prioritySlots || [];
    const events = buildPageComparisonEvents(pageType, items, comparisonSeen, observedAt);
    const prioritizedEvents = globalThis.MellojoyProductJsonPrefetchCacheUtils
      .prioritizeSnapshotTasks(events, prioritySlots);
    for (const event of prioritizedEvents) {
      if (event.event === "first-seen" && event.productUrl) {
        const item = (items || []).find(candidate => String(candidate.url || "") === event.productUrl);
        if (item) queueProductJsonSnapshot(item, monitorRequestGate.getGeneration(), event.firstSeenAt, event.priorityRank);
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
    for (const item of globalThis.MellojoyProductJsonPrefetchCacheUtils
      .prioritizeSnapshotTasks(items, prioritySlots)) {
      const handle = parseOfficialProductHandle(item?.url, "https://www.mellojoyjapan.com");
      if (handle && snapshotCaptureFailedAt.has(handle)) {
        queueProductJsonSnapshot(item, monitorRequestGate.getGeneration(), observedAt, item.priorityRank);
      }
    }
  }
  function dispatchCollectionDetections(items, metrics = {}, observedAt = Date.now()) {
    recordPageComparison("collection", items, observedAt);
    dispatchDetections(items, { ...metrics, source: "collection-html", observedAt });
  }



  function japanClock() {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
    }).format(new Date());
  }
  const { hasFreshDetectionSourcePair, mergeDetectionSnapshots } =
    globalThis.MellojoyDetectionAggregationUtils;
  const detectionDispatchController = globalThis.MellojoyDetectionDispatchUtils.createDetectionDispatchController({
    sendMessage: message => chrome.runtime.sendMessage(message),
    hasFreshDetectionSourcePair,
    mergeDetectionSnapshots,
    getLatestDomMutationMetrics: () => latestDomMutationMetrics
  });
  function isPostDetectionPurchasePreflightCurrent(entry) {
    if (!entry?.controller || entry.controller.signal.aborted) return false;
    const state = monitorControl.getState();
    const officialHomepage = location.origin === "https://www.mellojoyjapan.com" && location.pathname === "/";
    if (entry.handoffRequested) {
      const active = activeBatchPurchase;
      return officialHomepage && monitorControl.isOwner() && state.enabled === true &&
        !state.detectionOnlyMode && purchaseBusy && Boolean(active) &&
        active.sessionId === entry.handoffSessionId &&
        active.sessionStartedAt === entry.handoffSessionStartedAt;
    }
    if (!monitorControl.isOwner() || state.enabled !== true || state.detectionOnlyMode || !officialHomepage) return false;
    const session = state.purchaseSession || { status: "idle" };
    const withinWindow = globalThis.MellojoyMonitorControlUtils.isWithinMonitoringWindow(state, japanClock());
    if (!withinWindow) return false;
    if (session.status === "idle") return true;
    // Background persists the batch session as adding-to-cart before it sends
    // START_BATCH_PURCHASE. Permit only the exact selected code + official Handle
    // during this short transition; unrelated sessions/requests remain invalid.
    if (globalThis.MellojoyPurchasePreflightHandoffUtils.matchesBatchPurchaseSession(
      session, entry,
      rawUrl => parseOfficialProductHandle(rawUrl, "https://www.mellojoyjapan.com"),
      "https://www.mellojoyjapan.com"
    )) return true;
    // After a retry-safe preflight stop, start prefetch only for a new priority
    // code. Once Background creates the next batch session, the exact-session
    // handoff guard above takes over.
    return globalThis.MellojoyPurchasePreflightHandoffUtils.canPrefetchForRetryableStoppedSession(
      session, entry, 2, "https://www.mellojoyjapan.com"
    );
  }

  function abortPostDetectionPurchasePreflight(entry) {
    try { entry?.controller?.abort(); } catch {}
  }

  function startPostDetectionProductJsonPreflight(items, observedAt, metrics = {}) {
    const state = monitorControl.getState();
    const session = state.purchaseSession || { status: "idle" };
    if (metrics.notModified === true || Number(metrics.status) === 304 ||
        !monitorControl.isOwner() || state.enabled !== true || state.detectionOnlyMode ||
        session.status !== "idle" || purchaseBusy ||
        location.origin !== "https://www.mellojoyjapan.com" || location.pathname !== "/" ||
        !globalThis.MellojoyMonitorControlUtils.isWithinMonitoringWindow(state, japanClock())) return;

    const targets = globalThis.MellojoyPurchasePreflightHandoffUtils.selectPriorityDetectionTargets(
      items, state.prioritySlots || [],
      rawUrl => parseOfficialProductHandle(rawUrl, "https://www.mellojoyjapan.com"),
      observedAt
    );
    for (const target of targets) {
      const existing = postDetectionProductJsonByHandle.get(target.handle);
      if (!globalThis.MellojoyPurchasePreflightHandoffUtils.shouldStartPostDetectionPreflight(existing)) continue;

      // A first-seen snapshot is not a purchase gate. Cancel any older monitor
      // request for this Handle and start a distinct no-store GET after detection.
      const monitorEntry = inFlightProductJsonByHandle.get(target.handle);
      if (monitorEntry?.state === "pending") {
        monitorEntry.request?.controller?.abort();
        if (inFlightProductJsonByHandle.get(target.handle) === monitorEntry) {
          inFlightProductJsonByHandle.delete(target.handle);
        }
      }
      recentProductJsonByHandle.delete(target.handle);
      for (let index = snapshotCaptureQueue.length - 1; index >= 0; index--) {
        if (snapshotCaptureQueue[index]?.handle === target.handle) snapshotCaptureQueue.splice(index, 1);
      }
      snapshotCaptureQueued.delete(target.handle);

      if (existing) abortPostDetectionPurchasePreflight(existing);
      const controller = new AbortController();
      const entry = {
        purchasePreflight: true,
        handle: target.handle,
        productCode: target.code,
        detectedAt: Number(target.observedAt) || Number(observedAt),
        requestStartedAt: Date.now(),
        requestStartedPerfAt: performance.now(),
        controller,
        state: "pending",
        handoffRequested: false,
        handoffSessionId: "",
        handoffSessionStartedAt: 0,
        result: null
      };
      entry.promise = (async () => {
        try {
          const requestPath = shopifyAjaxPath("products/" + encodeURIComponent(entry.handle) + ".js");
          const fetched = await MellojoyPurchaseNetwork.fetchReadWithRetry(fetch, requestPath, {
            method: "GET", credentials: "same-origin", cache: "no-store",
            headers: { Accept: "application/json" }
          }, {
            signal: controller.signal, timeoutMs: 5000, maxAttempts: 4, retryDelayMs: 350,
            retryableStatuses: [404],
            isCurrent: () => isPostDetectionPurchasePreflightCurrent(entry)
          });
          const response = fetched.response;
          if (!response.ok || new URL(response.url).origin !== "https://www.mellojoyjapan.com") {
            const error = new Error("検知後Product JSON取得失敗（HTTP " + response.status + "）");
            error.httpStatus = response.status;
            error.permanentHttpFailure = response.status === 404 ||
              (response.status >= 400 && response.status < 500 && ![408, 425].includes(response.status));
            throw error;
          }
          const product = await response.json();
          const fetchedAt = Date.now();
          if (fetchedAt < entry.detectedAt || !isPostDetectionPurchasePreflightCurrent(entry)) {
            const error = new Error("検知後Product JSONの時刻または所有権を確認できません");
            error.name = "AbortError";
            throw error;
          }
          const completedAtPerf = performance.now();
          entry.state = "completed";
          entry.result = {
            ok: true, product, requestStartedAt: entry.requestStartedAt,
            requestStartedPerfAt: entry.requestStartedPerfAt, fetchedAt,
            completedAtPerf, durationMs: completedAtPerf - entry.requestStartedPerfAt,
            retryCount: Number(fetched.retryCount) || 0
          };
          chrome.runtime.sendMessage({ type: "PERFORMANCE_METRICS", metrics: {
            source: "post-detection-product-json-prefetch", event: "completed",
            productCode: entry.productCode, productHandle: entry.handle,
            detectedAt: entry.detectedAt, requestStartedAt: entry.requestStartedAt,
            fetchedAt, elapsedMs: entry.result.durationMs, retryCount: entry.result.retryCount
          }}).catch(() => {});
          return entry.result;
        } catch (error) {
          const failedAt = Date.now();
          entry.state = "failed";
          entry.result = {
            ok: false, error, failedAt, requestStartedAt: entry.requestStartedAt,
            requestStartedPerfAt: entry.requestStartedPerfAt,
            completedAtPerf: performance.now(),
            durationMs: performance.now() - entry.requestStartedPerfAt
          };
          chrome.runtime.sendMessage({ type: "PERFORMANCE_METRICS", metrics: {
            source: "post-detection-product-json-prefetch", event: "failed",
            productCode: entry.productCode, productHandle: entry.handle,
            detectedAt: entry.detectedAt, requestStartedAt: entry.requestStartedAt,
            failedAt, elapsedMs: entry.result.durationMs,
            httpStatus: Number(error?.httpStatus) || null,
            errorName: String(error?.name || "Error"),
            error: String(error?.message || error).slice(0, 180)
          }}).catch(() => {});
          return entry.result;
        }
      })();
      entry.promise.catch(() => {});
      postDetectionProductJsonByHandle.set(target.handle, entry);
    }
  }

  function preparePostDetectionProductJsonHandoff(candidates, sessionStartedAt, sessionId, sessionSnapshot = null) {
    const detectedAtByHandle = new Map();
    for (const candidate of Array.isArray(candidates) ? candidates : []) {
      const handle = parseOfficialProductHandle(candidate?.url || candidate?.productUrl || candidate?.registeredProductUrl,
        "https://www.mellojoyjapan.com");
      const detectedAt = Number(candidate?.inventoryDetectedAt);
      if (!handle || !Number.isFinite(detectedAt) || detectedAt <= 0) continue;
      detectedAtByHandle.set(handle, Math.max(detectedAtByHandle.get(handle) || 0, detectedAt));
    }
    const handoff = new Map();
    const expectedSessionId = String(sessionId || "");
    const expectedSessionStartedAt = Number(sessionStartedAt) || 0;
    const stateSession = monitorControl.getState().purchaseSession || null;
    const handoffSession = sessionSnapshot || stateSession;
    const sessionSource = (() => {
      try { return new URL(String(handoffSession?.sourceUrl || "")); } catch { return null; }
    })();
    const sessionMatches = Boolean(expectedSessionId && expectedSessionStartedAt > 0 &&
      String(handoffSession?.sessionId || "") === expectedSessionId &&
      Number(handoffSession?.startedAt) === expectedSessionStartedAt &&
      handoffSession?.status === "adding-to-cart" && handoffSession?.mode === "batch" &&
      handoffSession?.tabId !== null && handoffSession?.tabId !== undefined &&
      Number.isInteger(Number(handoffSession?.tabId)) &&
      sessionSource?.origin === "https://www.mellojoyjapan.com" && sessionSource?.pathname === "/");
    for (const [handle, entry] of postDetectionProductJsonByHandle) {
      const detectedAt = detectedAtByHandle.get(handle);
      const candidateSessionMatches = sessionMatches &&
        globalThis.MellojoyPurchasePreflightHandoffUtils.matchesBatchPurchaseSession(
          handoffSession, entry,
          rawUrl => parseOfficialProductHandle(rawUrl, "https://www.mellojoyjapan.com"),
          "https://www.mellojoyjapan.com"
        );
      if (detectedAt && candidateSessionMatches && globalThis.MellojoyPurchasePreflightHandoffUtils.canHandoff(
        entry, detectedAt, Date.now(), INVENTORY_FRESHNESS_WINDOW_MS
      )) {
        const handoffSessionId = expectedSessionId;
        const handoffSessionStartedAt = expectedSessionStartedAt;
        entry.handoffRequested = true;
        entry.handoffSessionId = handoffSessionId;
        entry.handoffSessionStartedAt = handoffSessionStartedAt;
        entry.wasPendingAtHandoff = entry.state === "pending";
        entry.handoffAt = Date.now();
        entry.handoffAtPerf = performance.now();
        handoff.set(handle, entry);
      } else {
        abortPostDetectionPurchasePreflight(entry);
      }
    }
    for (const handle of postDetectionProductJsonByHandle.keys()) {
      if (!handoff.has(handle)) postDetectionProductJsonByHandle.delete(handle);
    }
    return handoff;
  }

  function dispatchDetections(items, metrics = {}, force = false) {
    const observedAt = Number(metrics.observedAt) || Date.now();
    const dispatchMetrics = { ...metrics, observedAt };
    startPostDetectionProductJsonPreflight(items, observedAt, dispatchMetrics);
    detectionDispatchController.dispatch(items, dispatchMetrics, force);
  }
  const scanExecutor = globalThis.MellojoyDomScanExecutor.createScanExecutor({
    isMonitoringActive: (state, clock) =>
      globalThis.MellojoyMonitorControlUtils.isMonitoringActive(state, clock),
    isWithinMonitoringWindow: (state, clock) =>
      globalThis.MellojoyMonitorControlUtils.isWithinMonitoringWindow(state, clock),
    isOwner: () => monitorControl.isOwner(),
    isMonitorablePage: (pathname, sessionStatus) =>
      globalThis.MellojoyMonitorControlUtils.isMonitorablePage(pathname, sessionStatus),
    collect: (root, pageUrl, metrics) => collect(root, pageUrl, metrics),
    documentRef: document,
    locationRef: location,
    performanceRef: performance,
    now: () => Date.now()
  });
  const scanScheduler = globalThis.MellojoyDomScanScheduler.createFrameScheduler({
    requestFrameFn: callback => requestAnimationFrame(callback),
    onFrame() {
      const state = monitorControl.getState();
      const clock = japanClock();
      const session = state.purchaseSession || { status: "idle" };
      const scan = scanExecutor.execute({
        state, clock, session,
        pendingMutationObservedAt,
        pendingMutationRecordCount,
        pendingMutationTargetCount,
        pendingMutationAddedNodeCount,
        resetMutationState() {
          pendingMutationObservedAt = 0;
          pendingMutationRecordCount = 0;
          pendingMutationTargetCount = 0;
          pendingMutationAddedNodeCount = 0;
        },
        consumeForce() {
          const force = forceNextDispatch;
          forceNextDispatch = false;
          return force;
        }
      });
      if (!scan) return;
      const observedAt = Date.now();
      if (scan.withinWindow && scan.pathname === "/") recordPageComparison("homepage", scan.items, observedAt);
      if (scan.domMutationMetrics) latestDomMutationMetrics = scan.domMutationMetrics;
      dispatchDetections(scan.items, {
        collectMs: scan.collectMs, ...scan.collectMetrics, source: "dom", observedAt,
        ...(scan.domMutationMetrics || {})
      }, scan.force);
    }
  });
  function scheduleScan(force = false) {
    if (force) forceNextDispatch = true;
    scanScheduler.schedule();
  }
  // MAIN worldのページブリッジから届く情報は候補発見のヒントだけに使う。
  // 在庫・variant IDを信頼せず、購入直前は必ず公開Product JSONで再照合する。
  function requestPageStateSnapshot() {
    if (!monitorControl.isOwner() || location.origin !== "https://www.mellojoyjapan.com" || location.pathname !== "/") return;
    window.postMessage({ source: "mellojoy-content-script", type: "request-page-state" }, location.origin);
  }
  function receivePageStateSnapshot(event) {
    if (event.source !== window || event.origin !== location.origin ||
        location.origin !== "https://www.mellojoyjapan.com" ||
        location.pathname !== "/" || !monitorControl.isOwner() || !monitorControl.getState().enabled) return;
    const payload = event.data;
    const isSnapshot = payload?.type === "snapshot";
    const isMetricsOnly = payload?.type === "metrics";
    if (!payload || payload.source !== "mellojoy-page-state-bridge" ||
        (!isSnapshot && !isMetricsOnly) || (isSnapshot && !Array.isArray(payload.products))) return;
    const receivedAt = Date.now(), observedAt = Number(payload.observedAt);
    if (!Number.isFinite(observedAt) || observedAt <= 0 || observedAt > receivedAt + 1000) return;
    const bridgeMetrics = payload.metrics && typeof payload.metrics === "object" ? payload.metrics : {};
    const finiteMetric = value => Number.isFinite(Number(value)) && value !== null && value !== "" ? Number(value) : null;
    const normalizer = window.__mellojoyPageStateUtils?.normalizePageStateProducts;
    const items = isSnapshot && typeof normalizer === "function"
      ? normalizer(payload.products, location.origin) : [];
    const metrics = {
      source: isMetricsOnly ? "page-state-bridge-metrics" : "page-state-snapshot", pageUrl: location.href,
      pageStateExtractMs: finiteMetric(bridgeMetrics.extractMs ?? payload.extractMs),
      pageStateProductCount: isSnapshot ? items.length : finiteMetric(bridgeMetrics.productCount),
      pageStateJsonScriptCount: finiteMetric(bridgeMetrics.jsonScriptCount),
      pageStateJsonScriptBytes: finiteMetric(bridgeMetrics.jsonScriptBytes),
      pageStateJsonParsedScriptCount: finiteMetric(bridgeMetrics.jsonScriptParsedCount),
      pageStateJsonParseCacheHits: finiteMetric(bridgeMetrics.jsonScriptCacheHits),
      pageStateJsonOversizeScriptCount: finiteMetric(bridgeMetrics.jsonScriptOversizeCount),
      pageStateJsonParseMs: finiteMetric(bridgeMetrics.jsonScriptParseMs),
      pageStateReason: String(payload.reason || ""), pageStateObservedAt: observedAt,
      pageStateReceivedAt: receivedAt, pageStateMessageLatencyMs: Math.max(0, receivedAt - observedAt)
    };
    chrome.runtime.sendMessage({ type: "PERFORMANCE_METRICS", metrics }).catch(() => {});
    if (isSnapshot && items.length) dispatchDetections(items, { ...metrics, source: "page-state", observedAt });
  }
  window.addEventListener("message", receivePageStateSnapshot, false);

  async function startPurchase(candidate, detected, sessionStartedAt = null, sessionId = null) {
    if (purchaseBusy) return;
    const activeSessionStartedAt = Number(sessionStartedAt || monitorControl.getState().purchaseSession?.startedAt) || null;
    const activeSessionId = String(sessionId || monitorControl.getState().purchaseSession?.sessionId || "");
    const purchaseStartedAt = performance.now();
    purchaseBusy = true;
    try {
      if (monitorControl.getState().detectionOnlyMode) throw new Error("検知のみモードでは購入処理を開始できません");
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
        type: "PURCHASE_RESULT", status: "cart-added", sessionStartedAt: activeSessionStartedAt, sessionId: activeSessionId,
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
      chrome.runtime.sendMessage({ type: "PURCHASE_RESULT", status: "stopped", sessionStartedAt: activeSessionStartedAt, sessionId: activeSessionId, reason: error?.message || "安全確認で停止しました" });
    } finally { purchaseBusy = false; }
  }
  function cancelActiveBatchPurchase(message) {
    const active = activeBatchPurchase;
    if (!active ||
        String(message?.sessionId || "") !== active.sessionId ||
        Number(message?.sessionStartedAt) !== active.sessionStartedAt) return false;
    active.cancel();
    return true;
  }
  const shopifyAjaxPath = path =>
    globalThis.MellojoyShopifyUrlUtils.shopifyAjaxPath(path, window.Shopify?.routes?.root);
  async function readBackCartInCurrentTab(sessionStartedAt, sessionId) {
    const startedAt = performance.now();
    const readbackStartedAt = Date.now();
    const controller = new AbortController();
    let cartReadbackFetchStartedAt = null;
    let cartReadbackFetchCompletedAt = null;
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    let cartData = null;
    let cartFetchStatus = 0;
    let cartError = "";
    try {
      cartReadbackFetchStartedAt = Date.now();
      const response = await fetch(shopifyAjaxPath("cart.js"), {
        method: "GET", credentials: "same-origin", cache: "no-store",
        headers: { Accept: "application/json" }, signal: controller.signal
      });
      cartFetchStatus = response.status;
      if (!response.ok || new URL(response.url).origin !== "https://www.mellojoyjapan.com") {
        throw new Error("公式カート情報の取得に失敗しました（HTTP " + response.status + "）");
      }
      const cart = await response.json();
      cartData = {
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
      cartReadbackFetchCompletedAt = Date.now();
    } catch (error) {
      cartReadbackFetchCompletedAt = Date.now();
      cartError = String(error?.message || error);
    } finally {
      clearTimeout(timeoutId);
    }
    const cartReadbackCompletedAt = Date.now();
    const backgroundMessageSentAt = Date.now();
    const response = await chrome.runtime.sendMessage({
      type: "CART_PAGE_LOADED",
      readbackMode: "same-tab",
      sessionStartedAt: Number(sessionStartedAt) || null,
      sessionId: String(sessionId || ""),
      cartData,
      cartFetchStatus,
      cartFetchMs: performance.now() - startedAt,
      cartReadbackStartedAt: readbackStartedAt,
      cartReadbackFetchStartedAt,
      cartReadbackFetchCompletedAt,
      cartReadbackCompletedAt,
      backgroundMessageSentAt,
      cartError
    });
    if (!response?.ok) throw new Error("同一タブのカート照合要求をBackgroundが受理しませんでした");
    return { cartFetchStatus, cartFetchMs: performance.now() - startedAt, cartError };
  }
  async function startBatchPurchase(candidates, detectionTiming = {}, sessionStartedAt = null, sessionId = null, postDetectionProductJsonHandoff = new Map()) {
    if (purchaseBusy) return;
    const activeSessionStartedAt = Number(sessionStartedAt || monitorControl.getState().purchaseSession?.startedAt) || null;
    const activeSessionId = String(sessionId || monitorControl.getState().purchaseSession?.sessionId || "");
    const purchaseStartedAt = performance.now();
    purchaseBusy = true;
    let addAttempted = false;
    let cartAddAttemptId = "";
    let addStatus = 0, addResponseItemCount = 0, addError = "";
    let manualCancelRequested = false;
    let activeBatchRegistration = null;
    let preflightController = null;
    let addController = null;
    let preflightRootLink = null;
    let purchaseRequest = null;
    let purchaseGeneration = null;
    let verifiedCandidates = [];
    let rejectedCandidates = [];
    const phaseMetrics = {
      cartBaselineMs: null, productJsonWallMs: null, productJsonTotalMs: null,
      productJsonMaxMs: null, productJsonRetryCount: 0, variantValidationMs: null, cartAddRequestMs: null,
      preCartAddReadyMs: null, productJsonPrefetchHitCount: 0, productJsonInFlightHandoffCount: 0,
      productJsonPrefetchOverlapMs: 0, productJsonPrefetchRemainingMs: 0,
      productJsonPrefetchFallbackCount: 0
    };
    try {
      if (monitorControl.getState().detectionOnlyMode) throw new Error("検知のみモードでは購入処理を開始できません");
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
      activeBatchRegistration = {
        sessionStartedAt: Number(activeSessionStartedAt) || 0,
        sessionId: activeSessionId,
        cancel: () => {
          manualCancelRequested = true;
          preflightController.abort();
          addController?.abort();
          cancelProductJsonHandoffs(activeSessionId, activeSessionStartedAt);
          for (const entry of postDetectionProductJsonHandoff.values()) abortPostDetectionPurchasePreflight(entry);
        }
      };
      activeBatchPurchase = activeBatchRegistration;
      const assertPurchaseGeneration = () => {
        if (manualCancelRequested) {
          const error = new Error("手動キャンセル：バッチ購入を中止しました");
          error.name = "AbortError";
          error.code = "manual-purchase-cancelled";
          throw error;
        }
        if (!purchaseRequest?.isCurrent() || purchaseRequest.generation !== purchaseGeneration ||
            preflightController?.signal.aborted) {
          const error = new Error("監視世代が変更されたため商品情報の取得・再試行を中止しました");
          error.name = "AbortError";
          error.code = "monitor-generation-changed";
          throw error;
        }
      };
      const preflight = await globalThis.MellojoyBatchPurchasePreflight.prepare({
        candidates, detectionTiming, preflightController, purchaseRequest, purchaseGeneration, monitorRequestGate,
        assertPurchaseGeneration, phaseMetrics, recentProductJsonByHandle, inFlightProductJsonByHandle,
        postDetectionProductJsonByHandle: postDetectionProductJsonHandoff,
        INVENTORY_FRESHNESS_WINDOW_MS,
        purchaseSessionId: activeSessionId, purchaseSessionStartedAt: activeSessionStartedAt,
        MellojoyPurchaseNetwork, MellojoyProductJsonDiagnostics,
        MellojoyProductPageHtmlUtils, parseOfficialProductHandle, parseOfficialVariantId,
        shopifyAjaxPath, resolvePurchasableProductVariantWithLearnedId,
        buildVariantFailureDiagnostic, buildRejectedCandidateRecord, selectPriorityCandidates
      });
      verifiedCandidates = preflight.verifiedCandidates;
      rejectedCandidates = preflight.rejectedCandidates;

      assertPurchaseGeneration();
      const cartPayloadPreparedAt = Date.now();
      phaseMetrics.inventoryPrefetchCacheWindowMs = INVENTORY_FRESHNESS_WINDOW_MS;
      const addPayload = buildBatchCartPayload(verifiedCandidates, cartPayloadPreparedAt);
      phaseMetrics.preCartAddReadyMs = performance.now() - purchaseStartedAt;
      // Claim this session generation before the first POST. Never retry the same
      // cart-add attempt, including after an ambiguous network response.
      assertPurchaseGeneration();
      if (!cartAddAttemptGuard.claim(activeSessionId, activeSessionStartedAt)) {
        const error = new Error("この購入セッションではカート追加POSTを既に試行したため再送を停止しました");
        error.name = "AbortError";
        error.code = "duplicate-cart-add-attempt";
        throw error;
      }
      // Background serializes this claim and persists it before any cart POST.
      // A missing response fails closed: no request is sent without the durable lock.
      cartAddAttemptId = crypto.randomUUID();
      const lockResult = await chrome.runtime.sendMessage({
        type: "CART_ADD_ATTEMPT_BEGIN",
        attemptId: cartAddAttemptId,
        sessionId: activeSessionId,
        sessionStartedAt: activeSessionStartedAt,
        candidates: verifiedCandidates.map(item => ({
          code: item.candidate?.code || item.sku || "",
          variantId: Number(item.variantId) || 0,
          quantity: 1
        }))
      });
      if (!lockResult?.ok) {
        const error = new Error(lockResult?.reason || "前回のカート追加結果が未確定のため、新しいPOSTを停止しました");
        error.name = "AbortError";
        error.code = "cart-add-uncertainty-lock";
        throw error;
      }
      // Re-check cancellation after the asynchronous durable-lock handshake.
      // Otherwise a reset racing the lock response could still dispatch the POST.
      assertPurchaseGeneration();
      addController = new AbortController();
      const addTimeout = setTimeout(() => addController.abort(), 5000);
      addAttempted = true;
      const cartAddStartedAt = performance.now();
      const cartAddRequestStartedAt = Date.now();
      try {
        const response = await fetch(shopifyAjaxPath("cart/add.js"), {
          method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify(addPayload), signal: addController.signal
        });
        addStatus = response.status;
        let responseUrl = "";
        try {
          responseUrl = new URL(response.url).href;
        } catch {
          throw new Error("カート追加応答URLを検証できませんでした");
        }
        if (response.redirected || new URL(responseUrl).origin !== "https://www.mellojoyjapan.com") {
          throw new Error("カート追加応答が公式ストアoriginと一致しないため停止しました");
        }
        let result;
        try {
          result = await response.json();
        } catch {
          throw new Error("カート追加応答JSONを解析できませんでした");
        }
        if (!result || typeof result !== "object" || Array.isArray(result)) {
          throw new Error("カート追加応答の形式が不正です");
        }
        if (!response.ok) {
          const serverReason = String(result.description || result.message || "").trim();
          throw new Error(serverReason || ("カート追加応答が成功ではありません（HTTP " + response.status + "）"));
        }
        if (!Array.isArray(result.items)) {
          throw new Error("カート追加応答の形式が不正です");
        }
        addResponseItemCount = result.items.length;
      } catch (error) {
        addError = String(error?.message || error);
        await chrome.runtime.sendMessage({
          type: "CART_ADD_ATTEMPT_UNCERTAIN",
          attemptId: cartAddAttemptId,
          sessionId: activeSessionId,
          sessionStartedAt: activeSessionStartedAt,
          reason: addError
        }).catch(() => {});
      } finally {
        clearTimeout(addTimeout);
        phaseMetrics.cartAddRequestMs = performance.now() - cartAddStartedAt;
        phaseMetrics.cartAddRequestStartedAt = cartAddRequestStartedAt;
        phaseMetrics.cartAddRequestCompletedAt = Date.now();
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
      const purchaseResultResponse = await chrome.runtime.sendMessage({
        type: "PURCHASE_RESULT",
        status: "cart-added",
        cartReadbackMode: "same-tab",
        sessionStartedAt: activeSessionStartedAt,
        sessionId: activeSessionId,
        batchCandidates: verifiedCandidates.map(item => item.candidate),
        candidateResults,
        metrics: {
          cartProcessMs: performance.now() - purchaseStartedAt,
          ...phaseMetrics,
          batchCount: verifiedCandidates.length,
          batchSkus: verifiedCandidates.map(item => item.sku),
          batchVariantIds: verifiedCandidates.map(item => item.variantId),
          skippedCandidates: rejectedCandidates,
          variantMatches: verifiedCandidates.map(item => ({ code: item.sku, variantId: item.variantId, matchedFields: item.candidate.variantMatchFields || [], observations: item.candidate.variantMatchObservations || null })),
          cartAddStatus: addStatus,
          cartAddResponseItems: addResponseItemCount,
          cartAddError: addError
        }
      });
      if (!purchaseResultResponse?.cartReadbackAllowed) {
        throw new Error("カート照合の開始をBackgroundで確認できなかったため停止しました");
      }
      await readBackCartInCurrentTab(activeSessionStartedAt, activeSessionId);
    } catch (error) {
      // 同一セッションの重複起動は先行処理の結果を上書きしない。POST再送も失敗通知も行わない。
      if (error?.code === "duplicate-cart-add-attempt") return;
      // Preflight attaches per-candidate failures when no candidate can proceed. Restore
      // them here so Background can independently validate retry eligibility.
      if (!rejectedCandidates.length && Array.isArray(error?.preflightRejectedCandidates)) {
        rejectedCandidates = error.preflightRejectedCandidates;
      }
      // Retry is permitted only when every selected candidate failed in a retry-safe
      // preflight category before any Cart Add attempt. Capture abort state before cleanup.
      const preflightWasAlreadyAborted = preflightController?.signal.aborted === true;
      const retryableFailureKinds = new Set([
        "product-data-unavailable", "availability-unknown", "sold-out"
      ]);
      const preflightRetryEligible = !addAttempted && !manualCancelRequested &&
        !preflightWasAlreadyAborted && error?.name !== "AbortError" &&
        Array.isArray(candidates) && candidates.length > 0 &&
        rejectedCandidates.length === candidates.length &&
        rejectedCandidates.every(item => retryableFailureKinds.has(String(item.failureKind || "")));
      // POST開始前の失敗だけ残存する読み取り通信を中断する。POST開始後は再送せずカート照合へ進む。
      if (!addAttempted && preflightController) preflightController.abort();
      const reason = manualCancelRequested
        ? "手動キャンセル：バッチ購入を中止しました。既に送信開始したリクエストがある場合はカートを確認してください。"
        : addAttempted
          ? "一括追加の応答を確認できません。重複投入防止のため再送しません。カートを手動で確認してください。"
          : (error?.message || "一括購入の安全確認で停止しました");
      const failureMetrics = {
        source: "purchase-flow",
        status: "stopped",
        reason,
        failureError: String(error?.message || error).slice(0, 240),
        cartAddStatus: addStatus,
        cartAddResponseItems: addResponseItemCount,
        cartAddError: addError,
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
        type: "PURCHASE_RESULT", status: "stopped", sessionStartedAt: activeSessionStartedAt, sessionId: activeSessionId, reason, candidateResults,
        cartAddAttempted: addAttempted,
        preflightRetryEligible,
        preflightFailureKinds: rejectedCandidates.map(item => ({ code: item.code, failureKind: item.failureKind || "preflight-failure" })),
        metrics: { cartProcessMs: failureMetrics.cartProcessMs, ...phaseMetrics, batchCount: verifiedCandidates.length,
          preflightRetryEligible, preflightFailureKinds: rejectedCandidates.map(item => ({ code: item.code, failureKind: item.failureKind || "preflight-failure" })) }
      }).catch(() => {});
    } finally {
      if (activeBatchPurchase === activeBatchRegistration) activeBatchPurchase = null;
      for (const [handle, entry] of postDetectionProductJsonHandoff) {
        if (entry.state === "pending") abortPostDetectionPurchasePreflight(entry);
        if (postDetectionProductJsonByHandle.get(handle) === entry) postDetectionProductJsonByHandle.delete(handle);
      }
      preflightRootLink?.cleanup();
      purchaseRequest?.finish();
      purchaseBusy = false;
    }
  }
  let stopProductInfoCollectionPolling = () => {};
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type === "CANCEL_PURCHASE") {
      sendResponse?.({ ok: cancelActiveBatchPurchase(message) });
      return true;
    }
    if (message?.type === "MONITOR_OWNER_CHANGED") {
      const nextOwner = message.isOwner === true;
      monitorLoopDiagnostics.setOwner(nextOwner, monitorDiagnosticContext());
      if (monitorControl.isOwner() && !nextOwner) invalidateMonitorRequests();
      monitorControl.setOwner(nextOwner);
      if (monitorControl.isOwner()) {
        requestPageStateSnapshot();
        scheduleScan(true);
      }
    }
    if (message?.type === "STOP_PRODUCT_INFO_COLLECTION" && message.reason === "collection-complete") {
      // Stop only the public collection-list polling. Keep the low-cost target-product
      // observer alive so an explicitly selected purchase candidate can still be detected.
      stopProductInfoCollectionPolling();
      chrome.runtime.sendMessage({ type: "PERFORMANCE_METRICS", metrics: {
        source: "product-info-collection", event: "stopped", stopReason: "collection-complete", observedAt: Date.now()
      }}).catch(() => {});
    }
    if (message?.type === "MONITOR_ACCESS_BLOCKED") {
      monitorControl.setOwner(false);
      invalidateMonitorRequests();
    }
    if (message?.type === "START_PURCHASE" && !monitorControl.getState().detectionOnlyMode) {
      invalidateMonitorRequests();
      startPurchase(message.candidate, message.detected, message.sessionStartedAt, message.sessionId);
    }
    if (message?.type === "START_BATCH_PURCHASE" && sender?.id === chrome.runtime.id &&
        !monitorControl.getState().detectionOnlyMode) {
      const candidates = Array.isArray(message.candidates) ? message.candidates : [];
      if (purchaseBusy) {
        for (const entry of postDetectionProductJsonByHandle.values()) abortPostDetectionPurchasePreflight(entry);
        postDetectionProductJsonByHandle.clear();
        return;
      }
      // Keep only requests that began after this candidate's first raw detection.
      // All first-seen monitor snapshots and unselected early requests are invalidated.
      const postDetectionHandoff = preparePostDetectionProductJsonHandoff(
        candidates, message.sessionStartedAt, message.sessionId, message.purchaseSession
      );
      invalidateMonitorRequests({ preservePostDetectionProductJsonByHandle: postDetectionHandoff });
      startBatchPurchase(candidates, message.detectionTiming || {}, message.sessionStartedAt, message.sessionId,
        postDetectionHandoff);
    }
    if (message?.type === "GO_TO_CHECKOUT" && !monitorControl.getState().detectionOnlyMode &&
        location.origin === "https://www.mellojoyjapan.com" &&
        (/^\/cart(?:\/|$)/.test(location.pathname) ||
          (message.forceDirectNavigation === true && location.pathname === "/"))) {
      const requestedAt = Number(message.requestedAt);
      if (!Number.isFinite(requestedAt) || requestedAt <= 0 || requestedAt === checkoutNavigationRequestHandledAt) return;
      checkoutNavigationRequestHandledAt = requestedAt;
      chrome.storage.local.get("purchaseSession").then(({ purchaseSession }) => {
        if (purchaseSession?.status !== "checkout-opening" ||
            Number(purchaseSession.checkoutNavigationRequestedAt) !== requestedAt ||
            (message.forceDirectNavigation === true && purchaseSession.cartReadbackMode !== "same-tab")) return;
        try {
          sessionStorage.setItem("mellojoyPurchaseSessionIdentity", JSON.stringify({
            startedAt: Number(purchaseSession.startedAt) || null,
            sessionId: String(purchaseSession.sessionId || "")
          }));
        } catch {}
        const button = message.forceDirectNavigation ? null :
          (checkoutButtonIsUsable(cachedCheckoutButton) ? cachedCheckoutButton : findCheckoutButton());
        if (button) cachedCheckoutButton = button;
        const method = button ? "checkout-button" : "direct-navigation";
        chrome.runtime.sendMessage({
          type: "CHECKOUT_PROGRESS", state: "navigation-dispatched",
          observedAt: Date.now(), method,
          checkoutButtonPreArmedAt: checkoutButtonPreArmedAt || null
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
  const mutationObserver = globalThis.MellojoyDomMutationObserver.observe({
    target: document.documentElement,
    locationRef: location,
    onRelevantMutations(records, mutationBatch = {}) {
      const clock = japanClock();
      if (!monitorControl.isOwner() ||
          !globalThis.MellojoyMonitorControlUtils.isMonitoringActive(monitorControl.getState(), clock)) return;
      const observedAt = Number(mutationBatch.observedAt) || Date.now();
      if (!pendingMutationObservedAt) pendingMutationObservedAt = observedAt;
      pendingMutationRecordCount += Number(mutationBatch.recordCount) || records.length;
      pendingMutationTargetCount += Number(mutationBatch.targetCount) || 0;
      pendingMutationAddedNodeCount += Number(mutationBatch.addedNodeCount) || 0;
      scheduleScan();
    }
  });
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local") return;
    let monitorConfigurationChanged = false;
    let purchaseSessionChanged = false;
    for (const key of ["enabled", "monitorStart", "purchaseSession", "detectionOnlyMode", "prioritySlots"]) {
      if (changes[key]) {
        monitorControl.updateState({ [key]: changes[key].newValue });
        if (key === "purchaseSession") {
          purchaseSessionChanged = true;
          if (changes[key].newValue?.status === "checking-cart") preArmCheckoutButton();
        } else if (key === "prioritySlots") pumpProductJsonSnapshotQueue();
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
      const sessionSnapshotPromise = chrome.storage.local.get("purchaseSession").catch(() => ({}));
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
        const sessionSnapshot = await sessionSnapshotPromise;
        await chrome.runtime.sendMessage({
          type: "CART_PAGE_LOADED", sessionStartedAt: Number(sessionSnapshot.purchaseSession?.startedAt) || null,
          sessionId: sessionSnapshot.purchaseSession?.sessionId || null, cartData, cartFetchStatus: response.status,
          cartFetchMs: performance.now() - startedAt
        });
      } catch (error) {
        const sessionSnapshot = await sessionSnapshotPromise;
        chrome.runtime.sendMessage({
          type: "CART_PAGE_LOADED", sessionStartedAt: Number(sessionSnapshot.purchaseSession?.startedAt) || null,
          sessionId: sessionSnapshot.purchaseSession?.sessionId || null, cartError: String(error?.message || error),
          cartFetchMs: performance.now() - startedAt
        }).catch(() => {});
      } finally { clearTimeout(timeoutId); }
    })();
  }


  if (location.pathname === "/" || /^\/products\//.test(location.pathname)) {
    const pollState = globalThis.MellojoyPollingStateUtils.createPollingState();
    const collectionPollState = globalThis.MellojoyPollingStateUtils.createPollingState();
    let collectionPollStopped = false;
    let collectionPollRequestController = null;
    stopProductInfoCollectionPolling = () => {
      collectionPollStopped = true;
      collectionPollState.stop();
      collectionPollRequestController?.abort();
    };
    const pollingHttpCache = globalThis.MellojoyPollingHttpCacheUtils.createValidatorCache();
    const pollItemsByUrl = new Map();
    let ajaxProbeDone = false;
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
      const state = monitorControl.getState();
      const clock = japanClock();
      const session = state.purchaseSession || { status: "idle" };
      const withinWindow = globalThis.MellojoyMonitorControlUtils.isWithinMonitoringWindow(state, clock);
      if (!monitorControl.isOwner() || !withinWindow || !globalThis.MellojoyMonitorControlUtils.isMonitorablePage(location.pathname, session.status) ||
          ["adding-to-cart", "checking-cart", "checkout-opening"].includes(session.status) ||
          !pollState.tryStart(Date.now())) return;
      const request = monitorRequestGate.begin();
      const controller = request.controller;
      const timeoutId = setTimeout(() => controller.abort(), 5000);
      const requestStartedAtEpoch = Date.now();
      const requestStartedAt = performance.now();
      let failureStage = "fetch";
      let responseStatus = 0;
      let responseRedirected = false;
      let responseUrlOrigin = "";
      let responseUrlPath = "";
      try {
        // 現在表示中の公式ページだけを条件付き再検証。専用APIや別URLは使用しない。
        const pollUrl = location.href;
        const conditionalRequest = pollingHttpCache.buildRequest(pollUrl, "text/html");
        const response = await fetch(pollUrl, {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          headers: conditionalRequest.headers,
          signal: controller.signal
        });
        if (!isMonitorRequestCurrent(request)) return;
        responseStatus = response.status;
        responseRedirected = response.redirected === true;
        try {
          const finalResponseUrl = new URL(response.url);
          responseUrlOrigin = finalResponseUrl.origin;
          responseUrlPath = finalResponseUrl.pathname;
        } catch {}
        failureStage = "response-body";
        const responsePolicy = pollingResponsePolicy(response.status, response.url);
        if (responsePolicy.stop) {
          const policyError = new Error(responsePolicy.reason);
          policyError.stopPolling = true;
          throw policyError;
        }
        if (response.status === 304) {
          const cachedItems = pollItemsByUrl.get(pollUrl);
          if (Array.isArray(cachedItems)) {
            const observedAt = Date.now();
            recordPageComparison("homepage", cachedItems, observedAt);
            dispatchDetections(cachedItems, { source: "poll-html", status: 304, notModified: true, observedAt }, false);
          }
          const cacheMetrics = pollingHttpCache.responseMetrics(response, conditionalRequest.validatorHeaderSent, 0);
          chrome.runtime.sendMessage({ type: "PERFORMANCE_METRICS", metrics: {
            source: "poll-html", status: 304, fetchMs: performance.now() - requestStartedAt,
            parseMs: 0, collectMs: 0, responseBytes: 0, totalCount: Array.isArray(cachedItems) ? cachedItems.length : null,
            notModified: true, ...cacheMetrics
          }}).catch(() => {});
          pollingRecoveryTracker.onSuccess("homepage", response.status);
          pollState.onSuccess(requestStartedAtEpoch);
          return;
        }
        if (!response.ok) {
          const httpError = new Error("公式ページの取得に失敗");
          httpError.httpStatus = response.status;
          httpError.retryableServerError = response.status >= 500 && response.status <= 599;
          throw httpError;
        }
        const html = await response.text();
        if (!isMonitorRequestCurrent(request)) return;
        const fetchMs = performance.now() - requestStartedAt;
        const decodedResponseBytes = new TextEncoder().encode(html).byteLength;
        const cachedItems = pollItemsByUrl.get(pollUrl);
        const unchangedRepresentation = pollingHttpCache.isSameStrongEtag(pollUrl, response) &&
          Array.isArray(cachedItems);
        let parseMs = 0;
        let collectMs = 0;
        const collectMetrics = {};
        let items;
        if (unchangedRepresentation) {
          items = cachedItems;
        } else {
          failureStage = "parse";
          const parseStartedAt = performance.now();
          const parsed = new DOMParser().parseFromString(html, "text/html");
          parseMs = performance.now() - parseStartedAt;
          failureStage = "collect";
          const collectStartedAt = performance.now();
          items = collect(parsed, location.href, collectMetrics);
          collectMs = performance.now() - collectStartedAt;
        }
        if (!isMonitorRequestCurrent(request)) return;
        pollItemsByUrl.set(pollUrl, items);
        pollingHttpCache.rememberResponse(pollUrl, response);
        failureStage = "dispatch";
        if (location.pathname === "/") recordPageComparison("homepage", items);
        const metrics = {
          source: "poll-html", status: response.status, fetchMs, parseMs, collectMs,
          responseRedirected, responseUrlOrigin, responseUrlPath,
          unchangedRepresentation, ...collectMetrics,
          responseBytes: decodedResponseBytes,
          totalCount: items.length,
          ...pollingHttpCache.responseMetrics(
            response, conditionalRequest.validatorHeaderSent, decodedResponseBytes
          )
        };
        dispatchDetections(items, metrics);
        chrome.runtime.sendMessage({ type: "PERFORMANCE_METRICS", metrics }).catch(() => {});
        // JSON診断はHTML監視を待たせず、商品一覧から既知の商品1件だけ別処理で確認する。
        pollingRecoveryTracker.onSuccess("homepage", response.status);
        pollState.onSuccess(requestStartedAtEpoch);
      } catch (error) {
        if (request.isInvalidated()) return;
        pollingRecoveryTracker.onFailure("homepage", error, Date.now());
        const decision = pollState.onFailure(error, Date.now(), pollingFailureDecision);
        chrome.runtime.sendMessage({
          type: "PERFORMANCE_METRICS",
          metrics: {
            source: "poll-html",
            fetchMs: performance.now() - requestStartedAt,
            elapsedMs: performance.now() - requestStartedAt,
            requestStartedAt: requestStartedAtEpoch,
            failedAt: Date.now(),
            responseStatus, responseRedirected, responseUrlOrigin, responseUrlPath,
            retryableServerError: error?.retryableServerError === true,
            failureStage,
            failureCount: pollState.getFailureCount(),
            retryDelayMs: decision.delayMs,
            stopped: decision.stop,
            online: typeof navigator !== "undefined" ? navigator.onLine : null,
            visibilityState: typeof document !== "undefined" ? document.visibilityState : "",
            errorName: String(error?.name || "Error"),
            error: String(error?.message || error)
          }
        }).catch(() => {});
        if (decision.stop) {
          collectionPollState.stop();
          monitorControl.setOwner(false);
          invalidateMonitorRequests();
          chrome.runtime.sendMessage({ type: "MONITOR_ACCESS_BLOCKED", reason: decision.reason, source: "poll-html" }).catch(() => {});
        }
      } finally {
        clearTimeout(timeoutId);
        request.finish();
        pollState.finish();
      }
    }
    async function pollComparisonCollection() {
      const state = monitorControl.getState();
      const clock = japanClock();
      const session = state.purchaseSession || { status: "idle" };
      const withinWindow = globalThis.MellojoyMonitorControlUtils.isWithinMonitoringWindow(state, clock);
      if (collectionPollStopped || !monitorControl.isOwner() || location.pathname !== "/" || !withinWindow ||
          ["adding-to-cart", "checking-cart", "checkout-opening"].includes(session.status) ||
          !collectionPollState.tryStart(Date.now())) return;
      const request = monitorRequestGate.begin();
      const controller = request.controller;
      collectionPollRequestController = controller;
      const timeoutId = setTimeout(() => controller.abort(), 5000);
      const startedAtEpoch = Date.now();
      const startedAt = performance.now();
      let observedAt = Date.now();
      let failureStage = "fetch";
      let responseStatus = 0;
      let responseRedirected = false;
      let responseUrlOrigin = "";
      let responseUrlPath = "";
      try {
        const collectionUrl = "https://www.mellojoyjapan.com/collections/all";
        const conditionalRequest = pollingHttpCache.buildRequest(collectionUrl, "text/html");
        const response = await fetch(collectionUrl, {
          method: "GET", credentials: "same-origin", cache: "no-store",
          headers: conditionalRequest.headers, signal: controller.signal
        });
        if (collectionPollStopped || !isMonitorRequestCurrent(request)) return;
        responseStatus = response.status;
        responseRedirected = response.redirected === true;
        try {
          const finalResponseUrl = new URL(response.url);
          responseUrlOrigin = finalResponseUrl.origin;
          responseUrlPath = finalResponseUrl.pathname;
        } catch {}
        failureStage = "response-body";
        const responsePolicy = pollingResponsePolicy(response.status, response.url);
        if (responsePolicy.stop) {
          const policyError = new Error(responsePolicy.reason);
          policyError.stopPolling = true;
          throw policyError;
        }
        if (response.status === 304) {
          const cachedItems = pollItemsByUrl.get(collectionUrl);
          const observedAt = Date.now();
          if (Array.isArray(cachedItems)) {
            dispatchCollectionDetections(cachedItems, { source: "collection-html", status: 304, notModified: true }, observedAt);
          }
          const cacheMetrics = pollingHttpCache.responseMetrics(response, conditionalRequest.validatorHeaderSent, 0);
          chrome.runtime.sendMessage({ type: "PERFORMANCE_METRICS", metrics: {
            source: "page-comparison-poll", pageType: "collection", pageUrl: collectionUrl,
            status: 304, fetchMs: performance.now() - startedAt, parseMs: 0, collectMs: 0,
            responseBytes: 0, totalCount: Array.isArray(cachedItems) ? cachedItems.length : null, observedAt,
            notModified: true, ...cacheMetrics
          }}).catch(() => {});
          pollingRecoveryTracker.onSuccess("collection", response.status);
          collectionPollState.onSuccess(startedAtEpoch);
          return;
        }
        if (!response.ok) {
          const httpError = new Error("公式商品一覧ページの取得に失敗しました");
          httpError.httpStatus = response.status;
          httpError.retryableServerError = response.status >= 500 && response.status <= 599;
          throw httpError;
        }
        const html = await response.text();
        if (!isMonitorRequestCurrent(request)) return;
        const fetchMs = performance.now() - startedAt;
        const decodedResponseBytes = new TextEncoder().encode(html).byteLength;
        const cacheMetrics = pollingHttpCache.responseMetrics(
          response, conditionalRequest.validatorHeaderSent, decodedResponseBytes
        );
        const cachedItems = pollItemsByUrl.get(collectionUrl);
        const unchangedRepresentation = pollingHttpCache.isSameStrongEtag(collectionUrl, response) &&
          Array.isArray(cachedItems);
        let parseMs = 0;
        let collectMs = 0;
        const collectMetrics = {};
        let items;
        if (unchangedRepresentation) {
          items = cachedItems;
        } else {
          failureStage = "parse";
          const parseStartedAt = performance.now();
          const parsed = new DOMParser().parseFromString(html, "text/html");
          parseMs = performance.now() - parseStartedAt;
          failureStage = "collect";
          const collectStartedAt = performance.now();
          items = collect(parsed, collectionUrl, collectMetrics);
          collectMs = performance.now() - collectStartedAt;
        }
        if (!isMonitorRequestCurrent(request)) return;
        pollItemsByUrl.set(collectionUrl, items);
        pollingHttpCache.rememberResponse(collectionUrl, response);
        failureStage = "dispatch";
        observedAt = Date.now();
        dispatchCollectionDetections(items, {
          source: "collection-html", status: response.status, fetchMs, parseMs,
          collectMs, unchangedRepresentation, ...collectMetrics, responseBytes: decodedResponseBytes,
          totalCount: items.length, pageUrl: collectionUrl,
          ...cacheMetrics
        }, observedAt);
        if (!monitorControl.getState().detectionOnlyMode) void probeAjaxProduct(items, request.generation);
        chrome.runtime.sendMessage({
          type: "PERFORMANCE_METRICS",
          metrics: {
            source: "page-comparison-poll", pageType: "collection",
            pageUrl: collectionUrl, status: response.status, fetchMs, parseMs,
            collectMs, responseRedirected, responseUrlOrigin, responseUrlPath,
            unchangedRepresentation, ...collectMetrics, responseBytes: decodedResponseBytes,
            totalCount: items.length, observedAt,
            ...cacheMetrics
          }
        }).catch(() => {});
        pollingRecoveryTracker.onSuccess("collection", response.status);
        collectionPollState.onSuccess(startedAtEpoch);
      } catch (error) {
        if (collectionPollStopped || request.isInvalidated()) return;
        pollingRecoveryTracker.onFailure("collection", error, Date.now());
        const decision = collectionPollState.onFailure(error, Date.now(), pollingFailureDecision);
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
            responseStatus, responseRedirected, responseUrlOrigin, responseUrlPath,
            retryableServerError: error?.retryableServerError === true,
            failureStage,
            failureCount: collectionPollState.getFailureCount(),
            retryDelayMs: decision.delayMs,
            stopped: decision.stop,
            online: typeof navigator !== "undefined" ? navigator.onLine : null,
            visibilityState: typeof document !== "undefined" ? document.visibilityState : "",
            errorName: String(error?.name || "Error"),
            error: String(error?.message || error)
          }
        }).catch(() => {});
        if (decision.stop) {
          pollState.stop();
          monitorControl.setOwner(false);
          invalidateMonitorRequests();
          chrome.runtime.sendMessage({ type: "MONITOR_ACCESS_BLOCKED", reason: decision.reason, source: "collection-html" }).catch(() => {});
        }
      } finally {
        clearTimeout(timeoutId);
        if (collectionPollRequestController === controller) collectionPollRequestController = null;
        request.finish();
        collectionPollState.finish();
      }
    }
    chrome.storage.local.get(["enabled", "monitorStart", "purchaseSession", "detectionOnlyMode", "prioritySlots"]).then(state => {
      monitorControl.replaceState(state);
      chrome.runtime.sendMessage({ type: "CHECK_MONITOR_OWNER" }).then(result => {
        monitorLoopDiagnostics.setOwner(result?.isOwner === true, monitorDiagnosticContext());
        monitorControl.setOwner(result?.isOwner === true);
        if (monitorControl.isOwner()) requestPageStateSnapshot();
        scheduleScan(true);
        if (monitorControl.isOwner() && location.pathname === "/") {
          pollOfficialPage();
          pollComparisonCollection();
        }
      }).catch(() => {});
    }).catch(() => {});
    // 所有タブだけが約1秒間隔で監視する。他タブは通信・検知を行わない。
    monitorControl.startPolling(() => {
      monitorLoopDiagnostics.tick(monitorDiagnosticContext());
      pollOfficialPage();
      if (location.pathname === "/") pollComparisonCollection();
    });
  }
})();