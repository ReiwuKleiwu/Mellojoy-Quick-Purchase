(() => {
  if (window.__mellojoyQuickPurchaseLoaded) return;
  if (chrome.extension?.inIncognitoContext === true) return; // Private windows are only used for the sample checkout recording.
  window.__mellojoyQuickPurchaseLoaded = true;
  const CODE_RE = /\b(?:A|B|D|Z)\d{3}(?:-\d{1,2})?\b/g;
  const SOLD_OUT = /売り切れ|在庫切れ|sold\s*out|out\s*of\s*stock/i;
  const ADD_LABEL = /カートに追加|add\s*to\s*cart|購入する/i;
  const CHECKOUT_LABEL = /ご購入手続きへ|購入手続きへ|チェックアウト|checkout/i;
  let purchaseBusy = false;
  let activeBatchPurchase = null;
  const cartAddAttemptGuard = globalThis.MellojoyCartAddAttemptGuardUtils.createCartAddAttemptGuard();
  const monitorControl = globalThis.MellojoyMonitorControlUtils.createMonitorControl({
    initialState: { enabled: false, monitorStart: "11:55", monitorEnd: "12:10", replenishTime: "12:00", detectionOnlyMode: false, purchaseSession: { status: "idle" } }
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
  // After the first read, storage change events keep this current, so scans never wait.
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
  // Prefetching continues during normal monitoring, but a purchase decision always uses data fetched after the detection.
  const recentProductJsonByHandle = new Map();
  const inFlightProductJsonByHandle = new Map();
  // This map contains only fresh Product JSON requests started after a raw
  // selected-candidate detection. It is separate from first-seen monitor snapshots.
  const postDetectionProductJsonByHandle = new Map();
  const monitorRequestGate = MellojoyMonitorNetwork.createRequestGate();
  const { pollingResponsePolicy, pollingFailureDecision, parseRetryAfterMs } = MellojoyMonitorNetwork;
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
    // Product data is captured only between the restock time and the end of the window.
    const windowState = monitorControl.getState();
    if (windowState.detectionOnlyMode || japanClock() < String(windowState.replenishTime || "12:00") ||
        japanClock() >= String(windowState.monitorEnd || "12:10") ||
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
              ? MellojoyPurchaseNetwork.abortError("Ownership of the prefetched product data was lost")
              : Object.assign(new Error("Ownership of the prefetched product data was lost"), { name: "AbortError" });
          }
          if (!response.ok || new URL(response.url).origin !== "https://www.mellojoyjapan.com") {
            const httpError = new Error("Product data request failed (HTTP " + response.status + ")");
            httpError.httpStatus = response.status;
            throw httpError;
          }
          const bodyReadParseStartedAt = performance.now();
          const product = await response.json();
          productJsonBodyReadParseMs = performance.now() - bodyReadParseStartedAt;
          if (!isProductJsonSnapshotRequestCurrent(entry)) {
            throw Object.assign(new Error("Ownership of the prefetched product data was lost"), { name: "AbortError" });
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
          if (!saved?.ok) throw new Error("Could not confirm that the product data was saved");
          if (!isProductJsonSnapshotRequestCurrent(entry)) {
            throw Object.assign(new Error("Ownership of the prefetched product data was lost"), { name: "AbortError" });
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
    // Only failed products are fetched again, 30 seconds apart.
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

  // The read-only cart pre-check starts together with the first product data request after a detection.
  // The purchase uses the answer only when it is fresh and successful; otherwise it asks again.
  let earlyCartCheck = null;
  function startEarlyCartCheck() {
    if (earlyCartCheck && Date.now() - earlyCartCheck.startedAt < 1000) return;
    const check = { startedAt: Date.now() };
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    check.promise = fetch(shopifyAjaxPath("cart.js"), {
      method: "GET", credentials: "same-origin", cache: "no-store",
      headers: { Accept: "application/json" }, signal: controller.signal
    }).then(async response => {
      if (!response.ok || new URL(response.url).origin !== location.origin) return null;
      return { cart: await response.json(), fetchedAt: Date.now() };
    }).catch(() => null).finally(() => clearTimeout(timeoutId));
    earlyCartCheck = check;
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
      startEarlyCartCheck();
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
            const error = new Error("Product data after detection failed (HTTP " + response.status + ")");
            error.httpStatus = response.status;
            error.permanentHttpFailure = response.status === 404 ||
              (response.status >= 400 && response.status < 500 && ![408, 425].includes(response.status));
            throw error;
          }
          const product = await response.json();
          const fetchedAt = Date.now();
          if (fetchedAt < entry.detectedAt || !isPostDetectionPurchasePreflightCurrent(entry)) {
            const error = new Error("Cannot confirm the time or ownership of the product data fetched after detection");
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
  const STORAGE_KEYS_WITHOUT_RESCAN = new Set([
    "communicationLogs", "performanceMetrics", "criticalPerformanceMetrics", "performanceMetricsBytes",
    "criticalPerformanceMetricsBytes", "performanceMetricsSchemaVersion", "lastDetections",
    "discoveredProducts", "detectionTestRuns", "productJsonSnapshots", "productPageHtmlSnapshots",
    "productPageHtmlComparison", "status", "runHistory", "uiTheme", "uiLanguage"
  ]);
  let lastDomContentSignature = null;
  let lastDomContentChangedAt = 0;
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
      // The open page is not refreshed by the shop when stock changes; only the 1 s HTML polls
      // see restocks. A rescan whose products are unchanged therefore carries no new
      // information and must not look newer than a poll (it would mask the restock).
      const domSignature = scan.items.map(item =>
        globalThis.MellojoyDetectionDispatchUtils.getDetectionItemSignature(item)).sort().join("\n");
      if (domSignature !== lastDomContentSignature) {
        lastDomContentSignature = domSignature;
        lastDomContentChangedAt = Date.now();
      } else if (!scan.force) return;
      dispatchDetections(scan.items, {
        collectMs: scan.collectMs, ...scan.collectMetrics, source: "dom",
        ...(scan.domMutationMetrics || {}),
        observedAt: lastDomContentChangedAt
      }, scan.force);
    }
  });
  function scheduleScan(force = false) {
    if (force) forceNextDispatch = true;
    scanScheduler.schedule();
  }
  // Data from the MAIN-world page bridge is only a hint for finding candidates.
  // Its stock and Variant IDs are not trusted; the public product data is always checked again before buying.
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
  // Reads the shop's cart after a cart add. Never throws; the result carries the error text.
  async function fetchCartForReadback() {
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
        throw new Error("Reading the shop's cart failed (HTTP " + response.status + ")");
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
    return {
      cartData, cartFetchStatus, cartFetchMs: performance.now() - startedAt, cartError,
      readbackStartedAt, cartReadbackFetchStartedAt, cartReadbackFetchCompletedAt
    };
  }
  async function readBackCartInCurrentTab(sessionStartedAt, sessionId, startedReadback = null) {
    const {
      cartData, cartFetchStatus, cartFetchMs, cartError,
      readbackStartedAt, cartReadbackFetchStartedAt, cartReadbackFetchCompletedAt
    } = await (startedReadback || fetchCartForReadback());
    const cartReadbackCompletedAt = Date.now();
    const backgroundMessageSentAt = Date.now();
    const response = await chrome.runtime.sendMessage({
      type: "CART_PAGE_LOADED",
      readbackMode: "same-tab",
      sessionStartedAt: Number(sessionStartedAt) || null,
      sessionId: String(sessionId || ""),
      cartData,
      cartFetchStatus,
      cartFetchMs,
      cartReadbackStartedAt: readbackStartedAt,
      cartReadbackFetchStartedAt,
      cartReadbackFetchCompletedAt,
      cartReadbackCompletedAt,
      backgroundMessageSentAt,
      cartError
    });
    if (!response?.ok) throw new Error("The background did not accept the same-tab cart check");
    return { cartFetchStatus, cartFetchMs, cartError };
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
      if (monitorControl.getState().detectionOnlyMode) throw new Error("Purchases cannot start in detection-only mode");
      if (location.origin !== "https://www.mellojoyjapan.com" || location.pathname !== "/") {
        throw new Error("Batch purchases only start from the shop's top page");
      }
      if (!Array.isArray(candidates) || !candidates.length || candidates.length > 3) {
        throw new Error("Invalid number of products for the batch purchase");
      }
      // Purchases are tied to the monitor generation too, so retries stop after ownership is lost or monitoring ends.
      purchaseGeneration = monitorRequestGate.getGeneration();
      purchaseRequest = monitorRequestGate.begin(purchaseGeneration);
      if (!purchaseRequest) throw new Error("Stopped requests before buying: the monitor generation could not be confirmed");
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
          const error = new Error("Manual cancel: the batch purchase was stopped");
          error.name = "AbortError";
          error.code = "manual-purchase-cancelled";
          throw error;
        }
        if (!purchaseRequest?.isCurrent() || purchaseRequest.generation !== purchaseGeneration ||
            preflightController?.signal.aborted) {
          const error = new Error("Product data requests stopped: the monitor generation changed");
          error.name = "AbortError";
          error.code = "monitor-generation-changed";
          throw error;
        }
      };
      const preflight = await globalThis.MellojoyBatchPurchasePreflight.prepare({
        candidates, detectionTiming, preflightController, purchaseRequest, purchaseGeneration, monitorRequestGate,
        earlyCartCheck, assertPurchaseGeneration, phaseMetrics, recentProductJsonByHandle, inFlightProductJsonByHandle,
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
        const error = new Error("Not resent: this purchase already tried to add to the cart");
        error.name = "AbortError";
        error.code = "duplicate-cart-add-attempt";
        throw error;
      }
      // Direct buy (own switch, off by default): the checked variants go straight to checkout through the
      // shop's cart link. No cart add and no cart read-back. The background decides whether it may start.
      if (monitorControl.getState().directBuyEnabled === true) {
        const directBuyUrl = globalThis.MellojoyProductIdentityUtils.buildDirectBuyUrl(addPayload);
        const directBuy = await chrome.runtime.sendMessage({
          type: "DIRECT_BUY_BEGIN", sessionId: activeSessionId, sessionStartedAt: activeSessionStartedAt,
          batchCandidates: verifiedCandidates.map(item => item.candidate),
          candidateResults: candidates.map(candidate => {
            const code = String(candidate.code || "").trim().toUpperCase();
            const verified = verifiedCandidates.find(item => String(item.sku || "").trim().toUpperCase() === code);
            const rejected = rejectedCandidates.find(item => String(item.code || "").trim().toUpperCase() === code);
            return verified ? {
              code, name: verified.candidate.name || candidate.name,
              variantName: verified.candidate.variantName || candidate.variantName || "",
              variantId: verified.variantId, matchMode: verified.candidate.matchMode || "", available: true,
              inventoryCheckedAt: verified.inventoryCheckedAt, inventorySource: verified.inventorySource || "",
              status: "checkout-opening", stage: "checkout", reason: ""
            } : {
              code, name: candidate.name || code, variantName: candidate.variantName || "", status: "stopped", stage: "variant-check",
              reason: rejected?.reason || "Stock and variant checks could not be completed",
              reasonCode: rejected?.diagnostic?.reasonCode || ""
            };
          }),
          metrics: { ...phaseMetrics, cartProcessMs: performance.now() - purchaseStartedAt }
        });
        if (!directBuy?.ok) throw new Error(directBuy?.reason || "Direct buy could not start");
        assertPurchaseGeneration();
        try {
          sessionStorage.setItem("mellojoyPurchaseSessionIdentity", JSON.stringify({
            startedAt: activeSessionStartedAt, sessionId: activeSessionId
          }));
        } catch {}
        chrome.runtime.sendMessage({
          type: "CHECKOUT_PROGRESS", state: "navigation-dispatched", observedAt: Date.now(), method: "direct-buy"
        }).catch(() => {});
        location.assign(directBuyUrl);
        return;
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
        const error = new Error(lockResult?.reason || "No new cart add: the previous cart add result is unconfirmed");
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
          throw new Error("Could not verify the cart add response URL");
        }
        if (response.redirected || new URL(responseUrl).origin !== "https://www.mellojoyjapan.com") {
          throw new Error("Stopped: the cart add response did not come from the shop");
        }
        let result;
        try {
          result = await response.json();
        } catch {
          throw new Error("Could not read the cart add response");
        }
        globalThis.MellojoyCheckoutRecorder?.cartResponse(response.status, result);
        if (!result || typeof result !== "object" || Array.isArray(result)) {
          throw new Error("Unexpected cart add response format");
        }
        if (!response.ok) {
          const serverReason = String(result.description || result.message || "").trim();
          throw new Error(serverReason || ("The cart add was not successful (HTTP " + response.status + ")"));
        }
        if (!Array.isArray(result.items)) {
          throw new Error("Unexpected cart add response format");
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

      // After a confirmed cart add the cart is read right away, while the background saves the result.
      // After an unclear response it is read later, as the shop may still be processing the add.
      const startedReadback = addError ? null : fetchCartForReadback();
      // A lost POST response is never resent, because the server may have added the products already;
      // go to the cart and check the real /cart.js before deciding.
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
          reason: rejected?.reason || "Stock and variant checks could not be completed",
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
        throw new Error("Stopped: the background could not confirm the start of the cart check");
      }
      await readBackCartInCurrentTab(activeSessionStartedAt, activeSessionId, startedReadback);
    } catch (error) {
      // A duplicate start of the same session never overwrites the first one; no POST resend, no failure notice.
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
        "product-data-unavailable", "availability-unknown", "sold-out", "cart-check-unavailable"
      ]);
      // A failed cart pre-check aborts the parallel product requests itself; that is no cancellation.
      const cartCheckUnavailable = error?.cartCheckUnavailable === true && purchaseRequest?.isCurrent() === true;
      if (cartCheckUnavailable) {
        rejectedCandidates = candidates.map(candidate => ({
          code: String(candidate?.code || ""), reason: String(error.message), diagnostic: null, failureKind: "cart-check-unavailable"
        }));
      }
      const preflightRetryEligible = !addAttempted && !manualCancelRequested &&
        (cartCheckUnavailable || !preflightWasAlreadyAborted) && error?.name !== "AbortError" &&
        Array.isArray(candidates) && candidates.length > 0 &&
        rejectedCandidates.length === candidates.length &&
        rejectedCandidates.every(item => retryableFailureKinds.has(String(item.failureKind || "")));
      // Only a failure before the POST aborts remaining reads; after the POST it goes on to cart verification without resending.
      if (!addAttempted && preflightController) preflightController.abort();
      const reason = manualCancelRequested
        ? "Manual cancel: the batch purchase was stopped. If requests were already sent, check the cart."
        : addAttempted
          ? "The batch add response is unclear. Not resent to avoid duplicates. Check the cart yourself."
          : (error?.message || "The batch purchase stopped at a safety check");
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
    if (message?.type === "MONITOR_TICK") {
      if (document.hidden) monitorControl.tickNow();
      return;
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
  // Read-only stock check for the Discord "In stock" alert: one same-origin GET of the public
  // Product JSON per product, sequential with a short gap. Never runs during a purchase and
  // never touches the cart; purchase decisions keep using their own verified path.
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type !== "VERIFY_STOCK" || sender?.id !== chrome.runtime.id) return false;
    (async () => {
      if (purchaseBusy || location.origin !== "https://www.mellojoyjapan.com") return { ok: false, reason: "busy" };
      const results = [];
      const urls = Array.isArray(message.urls) ? message.urls.slice(0, 10) : [];
      for (const [index, url] of urls.entries()) {
        if (purchaseBusy) { results.push({ url, ok: false, reason: "purchase started" }); continue; }
        const handle = parseOfficialProductHandle(url, "https://www.mellojoyjapan.com");
        if (!handle) { results.push({ url, ok: false, reason: "no product handle" }); continue; }
        if (index > 0) await new Promise(resolve => setTimeout(resolve, 300));
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 5000);
        try {
          const response = await fetch(shopifyAjaxPath("products/" + encodeURIComponent(handle) + ".js"), {
            method: "GET", credentials: "same-origin", cache: "no-store",
            headers: { Accept: "application/json" }, signal: controller.signal
          });
          if (!response.ok) { results.push({ url, ok: false, reason: "HTTP " + response.status }); continue; }
          const product = await response.json();
          const variants = Array.isArray(product?.variants) ? product.variants : [];
          const inStockVariants = variants.filter(variant => variant?.available === true);
          const availableVariants = inStockVariants
            .map(variant => String(variant.title || variant.public_title || variant.id || "").slice(0, 60));
          results.push({
            url, ok: true, available: product?.available === true || availableVariants.length > 0,
            availableVariants: availableVariants.slice(0, 8), variantCount: variants.length,
            availableVariantIds: inStockVariants.map(variant => Number(variant?.id)).filter(id => id > 0).slice(0, 50)
          });
        } catch (error) {
          results.push({ url, ok: false, reason: error?.name === "AbortError" ? "timeout" : "request failed" });
        } finally {
          clearTimeout(timeoutId);
        }
      }
      return { ok: true, results };
    })().then(sendResponse).catch(() => sendResponse({ ok: false, reason: "error" }));
    return true;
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
    for (const key of ["enabled", "monitorStart", "monitorEnd", "replenishTime", "purchaseSession", "detectionOnlyMode", "directBuyEnabled", "prioritySlots"]) {
      if (changes[key]) {
        monitorControl.updateState({ [key]: changes[key].newValue });
        if (key === "purchaseSession") {
          purchaseSessionChanged = true;
          if (changes[key].newValue?.status === "checking-cart") preArmCheckoutButton();
        } else if (key === "prioritySlots") pumpProductJsonSnapshotQueue();
        else if (key === "directBuyEnabled") continue;
        else monitorConfigurationChanged = true;
      }
    }
    // Progress updates during a purchase are not a change of monitor generation.
    // Changed monitor settings or lost ownership still invalidate read requests.
    if (monitorConfigurationChanged || (purchaseSessionChanged && !purchaseBusy)) invalidateMonitorRequests();
    // Log, metric and detection-history writes happen several times per second while
    // monitoring. They change nothing the detection depends on, so they must not trigger
    // forced rescans of the (unchanging) open page. Any other change still rescans.
    if (Object.keys(changes).some(key => !STORAGE_KEYS_WITHOUT_RESCAN.has(key))) scheduleScan(true);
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
          throw new Error("Reading the shop's cart failed");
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
    let rateLimitSeen = false, pausedHeartbeatAt = 0, dataListStopped = false;
    const paceInput = () => ({
      clock: japanClock(), restockTime: monitorControl.getState().replenishTime || "12:00", rateLimited: rateLimitSeen, dataListWorks: !dataListStopped
    });
    const collectionIntervalMs = () => globalThis.MellojoyPollingStateUtils.collectionPollIntervalMs(paceInput());
    // A product page has no product list request beside it, so only the home page slows down.
    const pollState = globalThis.MellojoyPollingStateUtils.createPollingState({
      getIntervalMs: () => location.pathname === "/" ? globalThis.MellojoyPollingStateUtils.homePollIntervalMs(paceInput()) : 0
    });
    const collectionPollState = globalThis.MellojoyPollingStateUtils.createPollingState({ getIntervalMs: collectionIntervalMs });
    const dataListPollState = globalThis.MellojoyPollingStateUtils.createPollingState({ intervalMs: 500 });
    // HTTP 429 counts for the whole shop: all requests pause together and the restock burst ends.
    function pauseAfterRateLimit(error, decision) {
      if (error?.rateLimited !== true || decision.stop) return;
      rateLimitSeen = true;
      pollState.pauseUntil(Date.now() + decision.delayMs);
      collectionPollState.pauseUntil(Date.now() + decision.delayMs);
      dataListPollState.pauseUntil(Date.now() + decision.delayMs);
    }
    // A pause is no stall: tell the watchdog, so that it does not reload the page meanwhile.
    function reportPausedPolling() {
      if (!monitorControl.isOwner() || !pollState.isPaused() || Date.now() - pausedHeartbeatAt < 4000) return;
      pausedHeartbeatAt = Date.now();
      chrome.runtime.sendMessage({ type: "PERFORMANCE_METRICS", metrics: {
        source: "poll-paused", reason: "http-429", observedAt: pausedHeartbeatAt
      }}).catch(() => {});
    }
    // In the restock burst the next request follows the last answer instead of the 1 s timer.
    function continueBurst(pollState, poll) {
      if (!globalThis.MellojoyPollingStateUtils.isRestockBurst(paceInput()) ||
          purchaseBusy || collectionPollStopped || pollState.getFailureCount()) return;
      const waitMs = pollState.getNextAt() - Date.now();
      if (waitMs > 1500) return;
      if (waitMs <= 150) queueMicrotask(poll);
      // In a hidden or covered tab Chrome runs timers only once per second; the background worker's are not slowed down.
      else if (document.hidden) chrome.runtime.sendMessage({ type: "BURST_WAIT", waitMs }).then(poll).catch(() => {});
      else setTimeout(poll, waitMs);
    }
    // Which list showed a product as buyable first; the answer decides which one is worth asking more often.
    let stockRace = null, buyableInDataList = new Set();
    function recordStockRace(pageType, items, observedAt, requestStartedAt) {
      const utils = globalThis.MellojoyCollectionJsonUtils;
      if (!utils) return;
      stockRace ||= utils.createStockRace();
      for (const event of stockRace.record(pageType, items, observedAt, requestStartedAt)) {
        chrome.runtime.sendMessage({ type: "PERFORMANCE_METRICS", metrics: { source: "stock-race", ...event } }).catch(() => {});
      }
    }
    // The product data list, only in the restock burst. It reports what is buyable and never that something is sold
    // out, so an outdated answer cannot hide what the page shows.
    async function pollDataList() {
      const state = monitorControl.getState();
      const session = state.purchaseSession || { status: "idle" };
      const utils = globalThis.MellojoyCollectionJsonUtils;
      if (!utils || dataListStopped || collectionPollStopped || !monitorControl.isOwner() || location.pathname !== "/" ||
          !globalThis.MellojoyPollingStateUtils.isRestockBurst(paceInput()) ||
          !globalThis.MellojoyMonitorControlUtils.isWithinMonitoringWindow(state, japanClock()) ||
          ["adding-to-cart", "checking-cart", "checkout-opening"].includes(session.status) ||
          !dataListPollState.tryStart(Date.now())) return;
      const request = monitorRequestGate.begin();
      const timeoutId = setTimeout(() => request.controller.abort(), 3000);
      const startedAtEpoch = Date.now(), startedAt = performance.now();
      const pageUrl = "https://www.mellojoyjapan.com" + utils.PATH;
      let responseStatus = 0;
      try {
        const response = await fetch(pageUrl, {
          method: "GET", credentials: "same-origin", cache: "no-store",
          headers: { Accept: "application/json" }, signal: request.controller.signal
        });
        if (!isMonitorRequestCurrent(request)) return;
        responseStatus = response.status;
        const policy = pollingResponsePolicy(response.status, response.url);
        if (policy.rateLimited) {
          throw Object.assign(new Error(policy.reason), {
            rateLimited: true, retryAfterMs: parseRetryAfterMs(response.headers.get("Retry-After"))
          });
        }
        // Refused: the same as for the pages. Any other error only ends the use of this list.
        if ([401, 403, 430].includes(response.status)) throw Object.assign(new Error(policy.reason), { stopPolling: true });
        if (policy.stop || !response.ok) throw new Error(policy.reason || "HTTP " + response.status);
        const body = await response.text();
        if (!isMonitorRequestCurrent(request)) return;
        const items = utils.readProducts(JSON.parse(body), {
          codeRegex: CODE_RE, isOfficialImageUrl: url => globalThis.MellojoyThumbnailUtils?.isOfficialImageUrl?.(url) === true
        });
        const observedAt = Date.now(), fetchMs = performance.now() - startedAt;
        const buyable = items.filter(item => item.available);
        dataListPollState.onSuccess(startedAtEpoch);
        // Only news: the same products twice a second would keep the background worker busy for nothing.
        const news = buyable.some(item => !buyableInDataList.has(item.url));
        buyableInDataList = new Set(buyable.map(item => item.url));
        if (news) dispatchDetections(buyable, { source: "collection-json", status: response.status, fetchMs, pageUrl, totalCount: items.length, observedAt });
        recordStockRace("collection-json", buyable, observedAt, startedAtEpoch);
        chrome.runtime.sendMessage({ type: "PERFORMANCE_METRICS", metrics: {
          source: "data-list-poll", pageUrl, status: response.status, fetchMs, responseBytes: body.length,
          totalCount: items.length, availableCount: buyable.length, observedAt
        }}).catch(() => {});
      } catch (error) {
        if (request.isInvalidated()) return;
        const decision = dataListPollState.onFailure(error, Date.now(), pollingFailureDecision);
        pauseAfterRateLimit(error, decision);
        // One slow or broken answer may happen; after the second one in a row the page takes over the fast pace.
        if (error?.rateLimited !== true && dataListPollState.getFailureCount() >= 2) dataListStopped = true;
        chrome.runtime.sendMessage({ type: "PERFORMANCE_METRICS", metrics: {
          source: "data-list-poll", pageUrl, responseStatus, elapsedMs: performance.now() - startedAt, requestStartedAt: startedAtEpoch,
          failedAt: Date.now(), failureCount: dataListPollState.getFailureCount(), dataListStopped, stopped: decision.stop,
          errorName: String(error?.name || "Error"), error: String(error?.message || error)
        }}).catch(() => {});
        if (decision.stop && (error?.stopPolling === true || error?.rateLimited === true)) {
          pollState.stop();
          collectionPollState.stop();
          monitorControl.setOwner(false);
          invalidateMonitorRequests();
          chrome.runtime.sendMessage({ type: "MONITOR_ACCESS_BLOCKED", reason: decision.reason, source: "collection-json" }).catch(() => {});
        }
      } finally {
        clearTimeout(timeoutId);
        request.finish();
        dataListPollState.finish();
        continueBurst(dataListPollState, pollDataList);
      }
    }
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
          throw new Error("The product data response could not be read");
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
        // Re-validate only the shop page currently shown, conditionally; no special API or other URL.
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
        if (responsePolicy.rateLimited) {
          throw Object.assign(new Error(responsePolicy.reason), {
            rateLimited: true, retryAfterMs: parseRetryAfterMs(response.headers.get("Retry-After"))
          });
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
          globalThis.MellojoyPageStatusIndicator?.markScan?.();
          return;
        }
        if (!response.ok) {
          const httpError = new Error("Fetching the shop page failed");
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
        if (location.pathname === "/") recordStockRace("homepage", items, Date.now(), requestStartedAtEpoch);
        chrome.runtime.sendMessage({ type: "PERFORMANCE_METRICS", metrics }).catch(() => {});
        // JSON diagnostics never delay HTML monitoring; one known product from the list is checked separately.
        pollingRecoveryTracker.onSuccess("homepage", response.status);
        pollState.onSuccess(requestStartedAtEpoch);
        globalThis.MellojoyPageStatusIndicator?.markScan?.();
      } catch (error) {
        if (request.isInvalidated()) return;
        pollingRecoveryTracker.onFailure("homepage", error, Date.now());
        const decision = pollState.onFailure(error, Date.now(), pollingFailureDecision);
        pauseAfterRateLimit(error, decision);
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
        if (responsePolicy.rateLimited) {
          throw Object.assign(new Error(responsePolicy.reason), {
            rateLimited: true, retryAfterMs: parseRetryAfterMs(response.headers.get("Retry-After"))
          });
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
          const httpError = new Error("Fetching the shop's product list failed");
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
        recordStockRace("collection", items, observedAt, startedAtEpoch);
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
        pauseAfterRateLimit(error, decision);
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
        continueBurst(collectionPollState, pollComparisonCollection);
      }
    }
    chrome.storage.local.get(["enabled", "monitorStart", "monitorEnd", "replenishTime", "purchaseSession", "detectionOnlyMode", "directBuyEnabled", "prioritySlots"]).then(state => {
      monitorControl.replaceState(state);
      chrome.runtime.sendMessage({ type: "CHECK_MONITOR_OWNER" }).then(result => {
        monitorLoopDiagnostics.setOwner(result?.isOwner === true, monitorDiagnosticContext());
        monitorControl.setOwner(result?.isOwner === true);
        if (monitorControl.isOwner()) requestPageStateSnapshot();
        scheduleScan(true);
        if (monitorControl.isOwner() && location.pathname === "/") {
          pollOfficialPage();
          pollComparisonCollection();
          pollDataList();
        }
      }).catch(() => {});
    }).catch(() => {});
    // Only the owner tab polls, about once per second; other tabs neither request nor detect.
    monitorControl.startPolling(() => {
      monitorLoopDiagnostics.tick(monitorDiagnosticContext());
      reportPausedPolling();
      pollOfficialPage();
      if (location.pathname === "/") {
        pollComparisonCollection();
        pollDataList();
      }
    });
  }
})();