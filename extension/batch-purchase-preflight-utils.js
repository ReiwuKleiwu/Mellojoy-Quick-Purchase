(function (global) {
  "use strict";
  async function prepare({
    candidates, detectionTiming, preflightController, purchaseRequest, purchaseGeneration, monitorRequestGate,
    assertPurchaseGeneration, phaseMetrics, earlyCartCheck = null, postDetectionProductJsonByHandle = new Map(),
    INVENTORY_FRESHNESS_WINDOW_MS = 5000,
    purchaseSessionId, purchaseSessionStartedAt, MellojoyPurchaseNetwork, MellojoyProductJsonDiagnostics,
    MellojoyProductPageHtmlUtils, parseOfficialProductHandle, parseOfficialVariantId,
    shopifyAjaxPath, resolvePurchasableProductVariantWithLearnedId,
    buildVariantFailureDiagnostic, buildRejectedCandidateRecord, selectPriorityCandidates
  }) {
// Manages all read requests before a purchase. If the cart pre-check fails,
// the parallel product data requests are aborted too, leaving no stray requests.
// Starts the read-only cart pre-check in parallel with product data matching.
// The cart add POST never starts before both have finished.
const baselinePromise = (async () => {
  const baselineStartedAt = performance.now();
  let timedOut = false, status = 0;
  const baselineTimeout = setTimeout(() => { timedOut = true; preflightController.abort(); }, 5000);
  let baseline;
  try {
    // Started at the detection, before the background answered. Must be newer than the detection.
    const early = earlyCartCheck && Number(detectionTiming.detectionObservedAt) > 0 &&
      earlyCartCheck.startedAt >= Number(detectionTiming.detectionObservedAt) &&
      Date.now() - earlyCartCheck.startedAt <= INVENTORY_FRESHNESS_WINDOW_MS ? await earlyCartCheck.promise : null;
    if (preflightController.signal.aborted) throw Object.assign(new Error("Cart pre-check cancelled"), { name: "AbortError" });
    phaseMetrics.cartBaselinePrefetched = Boolean(early?.cart);
    if (early?.cart) baseline = early.cart;
    else {
      const response = await fetch(shopifyAjaxPath("cart.js"), {
        method: "GET", credentials: "same-origin", cache: "no-store",
        headers: { Accept: "application/json" }, signal: preflightController.signal
      });
      status = Number(response.status) || 0;
      if (!response.ok || new URL(response.url).origin !== location.origin) {
        throw new Error("Cannot check the cart before buying");
      }
      baseline = await response.json();
    }
  } catch (error) {
    // A timeout, network error or 5xx passes by itself; nothing was sent to the cart yet.
    if (!timedOut && error?.name !== "TypeError" && status < 500) throw error;
    const unavailable = new Error("The shop's cart could not be read before buying" + (status >= 500 ? " (HTTP " + status + ")" : ""));
    unavailable.cartCheckUnavailable = true;
    unavailable.cause = error;
    throw unavailable;
  } finally {
    clearTimeout(baselineTimeout);
    phaseMetrics.cartBaselineMs = performance.now() - baselineStartedAt;
  }
  if (!baseline || Number(baseline.item_count) !== 0 || !Array.isArray(baseline.items) || baseline.items.length !== 0) {
    throw new Error("The cart already contains products. The batch purchase stopped to avoid a wrong purchase. Check the cart");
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
const loadProductJson = (handle, productCode, inventoryDetectedAt) => {
  assertPurchaseGeneration();
  if (!productRequests.has(handle)) {
    productRequests.set(handle, (async () => {
      const earlyEntry = postDetectionProductJsonByHandle?.get(handle);
      let earlyError = null;
      if (earlyEntry?.purchasePreflight === true && earlyEntry.handoffRequested === true &&
          earlyEntry.handoffSessionId === String(purchaseSessionId || "") &&
          earlyEntry.handoffSessionStartedAt === Number(purchaseSessionStartedAt)) {
        const earlyResult = earlyEntry.state === "pending"
          ? await earlyEntry.promise : earlyEntry.result;
        assertPurchaseGeneration();
        const detectedAt = Number(inventoryDetectedAt);
        const now = Date.now();
        const requestStartedWallAt = Number(earlyResult?.requestStartedAt);
        const fetchedAt = Number(earlyResult?.fetchedAt);
        const failedAt = Number(earlyResult?.failedAt);
        const requestStartedPerfAt = Number(earlyResult?.requestStartedPerfAt);
        const completedAtPerf = Number(earlyResult?.completedAtPerf);
        const resultFresh = earlyResult?.ok === true &&
          Number.isFinite(requestStartedWallAt) && requestStartedWallAt >= detectedAt &&
          Number.isFinite(fetchedAt) && fetchedAt >= detectedAt &&
          now >= fetchedAt && now - fetchedAt <= INVENTORY_FRESHNESS_WINDOW_MS;
        const failureFresh = earlyResult?.ok === false &&
          Number.isFinite(requestStartedWallAt) && requestStartedWallAt >= detectedAt &&
          Number.isFinite(failedAt) && failedAt >= detectedAt &&
          now >= failedAt && now - failedAt <= INVENTORY_FRESHNESS_WINDOW_MS &&
          earlyResult.error?.name !== "AbortError";
        if (resultFresh || failureFresh) {
          if (productJsonWallStartedAt === null || requestStartedPerfAt < productJsonWallStartedAt) {
            productJsonWallStartedAt = requestStartedPerfAt;
          }
          productJsonWallEndedAt = Math.max(productJsonWallEndedAt || 0, completedAtPerf);
          if (productJsonStartedAt === null) productJsonStartedAt = requestStartedWallAt;
          phaseMetrics.productJsonRetryCount += Number(earlyResult.retryCount) || 0;
          if (earlyEntry.wasPendingAtHandoff) phaseMetrics.productJsonInFlightHandoffCount += 1;
          else phaseMetrics.productJsonPrefetchHitCount += 1;
          const overlapMs = Math.max(0, Math.min(completedAtPerf, earlyEntry.handoffAtPerf) - requestStartedPerfAt);
          const remainingMs = Math.max(0, completedAtPerf - earlyEntry.handoffAtPerf);
          phaseMetrics.productJsonPrefetchOverlapMs = Math.max(
            Number(phaseMetrics.productJsonPrefetchOverlapMs) || 0, overlapMs
          );
          phaseMetrics.productJsonPrefetchRemainingMs = Math.max(
            Number(phaseMetrics.productJsonPrefetchRemainingMs) || 0, remainingMs
          );
        }
        if (resultFresh) {
          productRequestDurations.set(handle, Number(earlyResult.durationMs) || 0);
          productFetchedAtByHandle.set(handle, fetchedAt);
          productFetchSourceByHandle.set(handle, "post-detection-prefetch");
          try {
            const snapshot = MellojoyProductJsonSnapshotUtils.buildSnapshot(earlyResult.product, {
              handle,
              sourceUrl: new URL("/products/" + encodeURIComponent(handle), location.origin).href,
              fetchedAt
            });
            chrome.runtime.sendMessage({ type: "PRODUCT_JSON_SNAPSHOT", snapshot }).catch(() => {});
          } catch (snapshotError) {
            console.warn("Mellojoy purchase Product JSON snapshot capture skipped",
              String(snapshotError?.message || snapshotError).slice(0, 120));
          }
          return earlyResult.product;
        }
        if (failureFresh) {
          earlyError = earlyResult.error;
          phaseMetrics.productJsonPrefetchFallbackCount =
            (Number(phaseMetrics.productJsonPrefetchFallbackCount) || 0) + 1;
        }
      }

      const requestStartedAt = earlyError
        ? Number(earlyEntry.requestStartedPerfAt) : performance.now();
      const requestStartedWallAt = earlyError
        ? Number(earlyEntry.requestStartedAt) : Date.now();
      if (!Number.isFinite(Number(inventoryDetectedAt)) || Number(inventoryDetectedAt) <= 0 || requestStartedWallAt < Number(inventoryDetectedAt)) {
        throw new Error("Cannot start a fresh fetch: the time of the in-stock detection is unknown");
      }
      if (productJsonWallStartedAt === null) productJsonWallStartedAt = requestStartedAt;
      const linkedRequest = MellojoyPurchaseNetwork.linkAbortController(preflightController.signal);
      const controller = linkedRequest.controller;
      const requestPath = shopifyAjaxPath("products/" + encodeURIComponent(handle) + ".js");
      const requestUrl = new URL(requestPath, location.origin).href;
      let response = null;
      try {
        if (earlyError?.name === "AbortError") throw earlyError;
        if (earlyError) throw earlyError;
        if (productJsonStartedAt === null) productJsonStartedAt = Date.now();
        assertPurchaseGeneration();
        const jsonFetch = await MellojoyPurchaseNetwork.fetchReadWithRetry(fetch, requestPath, {
          method: "GET", credentials: "same-origin", cache: "no-store",
          headers: { Accept: "application/json" }
        }, {
          signal: controller.signal, timeoutMs: 5000, maxAttempts: 4, retryDelayMs: 350,
          retryableStatuses: [404],
          isCurrent: () => purchaseRequest?.isCurrent() === true &&
            purchaseRequest.generation === purchaseGeneration
        });
        response = jsonFetch.response;
        phaseMetrics.productJsonRetryCount += jsonFetch.retryCount;
        assertPurchaseGeneration();
        if (!response.ok || new URL(response.url).origin !== location.origin) {
          const httpError = new Error("Fetching the product data failed (HTTP " + response.status + ")");
          httpError.httpStatus = response.status;
          httpError.permanentHttpFailure = response.status === 404 ||
            (response.status >= 400 && response.status < 500 && ![408, 425].includes(response.status));
          throw httpError;
        }
        const product = await response.json();
        const fetchedAt = Date.now();
        if (fetchedAt < Number(inventoryDetectedAt)) throw new Error("Cannot confirm product data fetched after the in-stock detection");
        // Pass the same response used for the decision to the audit snapshot; no extra GET and no waiting for the save.
        try {
          const snapshot = MellojoyProductJsonSnapshotUtils.buildSnapshot(product, {
            handle,
            sourceUrl: new URL("/products/" + encodeURIComponent(handle), location.origin).href,
            fetchedAt
          });
          chrome.runtime.sendMessage({ type: "PRODUCT_JSON_SNAPSHOT", snapshot }).catch(() => {});
        } catch (snapshotError) {
          console.warn("Mellojoy purchase Product JSON snapshot capture skipped",
            String(snapshotError?.message || snapshotError).slice(0, 120));
        }
        productFetchedAtByHandle.set(handle, fetchedAt);
        productFetchSourceByHandle.set(handle, "product-json");
        return product;
      } catch (error) {
        // A failed .js request is kept for diagnostics; the normal product page is read instead.
        if (error?.name === "AbortError" && !error?.timedOut) throw error;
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
        // Only a 404 falls back to the product page. Auth errors, rate limits and other 4xx stop without further requests.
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
            throw new Error("Cannot verify the product page origin or handle (HTTP " + htmlResponse.status + ")");
          }
          const html = await htmlResponse.text();
          const product = MellojoyProductPageHtmlUtils.parseProductPageHtml(html, finalUrl.href, Date.now());
          const fetchedAt = Date.now();
          if (fetchedAt < Number(inventoryDetectedAt)) throw new Error("Cannot confirm a product page fetched after the in-stock detection");
          productFetchedAtByHandle.set(handle, fetchedAt);
          productFetchSourceByHandle.set(handle, "product-html");
          // The page data is saved for comparison even without a Variant ID,
          // but without a confirmed ID the purchase check stops after saving; nothing is guessed.
          chrome.runtime.sendMessage({ type: "PRODUCT_PAGE_HTML_SNAPSHOT", snapshot: product }).catch(() => {});
          const storedProductJson = await chrome.storage.local.get("productJsonSnapshots");
          const sourceComparison = MellojoyProductPageHtmlUtils.compareProductSources(
            storedProductJson.productJsonSnapshots || [], [product]
          );
          const sourceResult = sourceComparison.results.find(item => item.handle === handle);
          if (sourceResult?.status === "mismatch") {
            throw new Error("The product page and the collected product data do not match");
          }
          if (!Array.isArray(product.variants) || !product.variants.length ||
              !product.variants.some(variant => Number.isSafeInteger(Number(variant.id)) && Number(variant.id) > 0)) {
            throw new Error("No product data with a Variant ID found in the page");
          }
          chrome.runtime.sendMessage({ type: "PERFORMANCE_METRICS", metrics: {
            source: "product-page-html-fetch", productCode, productHandle: handle, status: htmlResponse.status,
            elapsedMs: performance.now() - htmlStartedAt, responseBytes: new TextEncoder().encode(html).byteLength,
            variantCount: product.variants.length, variantsWithId: product.identityEvidence.variantsWithId,
            productIdAvailable: product.identityEvidence.productIdAvailable, fallbackFor: "product-json-js"
          }}).catch(() => {});
          return product;
        } catch (htmlError) {
          if (htmlError?.name === "AbortError" && !htmlError?.timedOut) throw htmlError;
          if (htmlError?.name !== "AbortError" || htmlError?.timedOut) {
            chrome.runtime.sendMessage({ type: "PERFORMANCE_METRICS", metrics: {
              source: "product-page-html-fetch", productCode, productHandle: handle,
              status: Number(htmlResponse?.status) || null, elapsedMs: performance.now() - htmlStartedAt,
              error: String(htmlError?.message || htmlError).slice(0, 200), fallbackFor: "product-json-js"
            }}).catch(() => {});
          }
          const finalError = new Error("Product data failed (" + String(error?.message || error) +
            ") / page fallback failed (" + String(htmlError?.message || htmlError) + ")");
          finalError.httpStatus = Number(htmlResponse?.status) || Number(error?.httpStatus) || null;
          const htmlStatus = Number(htmlResponse?.status) || 0;
          const transientHtmlStatus = [404, 408, 425, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 527, 529]
            .includes(htmlStatus);
          finalError.productDataUnavailable = transientHtmlStatus || (!htmlResponse && (
            Number(error?.httpStatus) === 404 || htmlError?.name === "TypeError" || htmlError?.timedOut === true
          ));
          finalError.cause = htmlError;
          throw finalError;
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
  if (!/^(?:A|B|D|Z)\d{3}(?:-\d{1,2})?$/.test(code) || candidate.status === "コード不一致") {
    throw new Error(code + ": invalid product code");
  }
  const handle = parseOfficialProductHandle(candidate.url, location.origin);
  if (!handle) throw new Error(code + ": cannot verify the official product URL");
  const urlVariantId = parseOfficialVariantId(candidate.url, location.origin);
  const configuredVariantId = Number(candidate.variantId) || null;
  if (urlVariantId && configuredVariantId && urlVariantId !== configuredVariantId) throw new Error(code + ": the URL's Variant ID does not match the registered ID");
  const hardExpectedVariantId = configuredVariantId || urlVariantId;
  const learnedVariantId = Number(candidate.learnedVariantId) || null;
  const inventoryDetectedAt = Number(candidate.inventoryDetectedAt) || Number(detectionTiming.detectionObservedAt) || 0;
  if (!inventoryDetectedAt) throw new Error(code + ": no in-stock detection time");
  let product;
  try { product = await loadProductJson(handle, code, inventoryDetectedAt); }
  catch (error) {
    if (error?.name === "AbortError") throw error;
    const candidateError = new Error(code + ": " + String(error?.message || error));
    candidateError.productDataUnavailable = error?.productDataUnavailable === true;
    candidateError.httpStatus = Number(error?.httpStatus) || null;
    candidateError.purchaseGate = error?.purchaseGate || null;
    candidateError.variantDiagnostic = error?.variantDiagnostic || null;
    candidateError.cause = error;
    throw candidateError;
  }
  const validationStartedAt = performance.now();
  const inventoryCheckedAt = Number(productFetchedAtByHandle.get(handle)) || 0;
  const inventorySource = productFetchSourceByHandle.get(handle) || "unknown";
  const resolution = resolvePurchasableProductVariantWithLearnedId(
    candidate, product, hardExpectedVariantId, learnedVariantId, handle, inventoryCheckedAt, inventoryDetectedAt
  );
  if (resolution.status !== "matched") {
    const stateLabel = resolution.status === "ambiguous" ? "ambiguous match" : "no match";
    const error = new Error(code + ": " + stateLabel + " (" + resolution.reason + ")");
    error.variantDiagnostic = buildVariantFailureDiagnostic(candidate, product, resolution, hardExpectedVariantId);
    error.purchaseGate = {
      reasonCode: resolution.reasonCode,
      productAvailability: product?.available,
      variantAvailability: resolution.variant?.available,
      inventoryCheckedAt: resolution.inventoryCheckedAt || inventoryCheckedAt,
      inventoryDetectedAt
    };
    throw error;
  }
  const variant = resolution.variant;
  const variantId = resolution.variantId;
  if (product?.available !== true) {
    const error = new Error(code + ": the product as a whole is not available=true");
    error.variantDiagnostic = buildVariantFailureDiagnostic(candidate, product, resolution, hardExpectedVariantId);
    error.purchaseGate = {
      reasonCode: product?.available === false ? "product-availability-conflict" : "product-availability-unknown",
      productAvailability: product?.available,
      variantAvailability: variant?.available,
      inventoryCheckedAt: resolution.inventoryCheckedAt || inventoryCheckedAt,
      inventoryDetectedAt
    };
    throw error;
  }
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
      inventoryDetectedAt,
      inventoryCheckedAt: resolution.inventoryCheckedAt,
      inventorySource
    },
    variantId,
    productAvailability: product.available,
    variantAvailability: variant.available,
    inventoryVerified: resolution.inventoryVerified === true,
    available: variant.available === true,
    inventoryDetectedAt,
    inventoryCheckedAt: resolution.inventoryCheckedAt,
    inventorySource,
    // The product code is the catalog identifier. Real SKU and options are not required; whatever was read is logged for diagnostics.
    sku: code,
    variantTitle: String(variant.title || "")
  };
}))]).then(([, results]) => results);
phaseMetrics.productJsonWallMs = productJsonWallStartedAt !== null && productJsonWallEndedAt !== null
  ? productJsonWallEndedAt - productJsonWallStartedAt : 0;
phaseMetrics.productJsonTotalMs = [...productRequestDurations.values()].reduce((sum, value) => sum + value, 0);
phaseMetrics.productJsonMaxMs = productRequestDurations.size ? Math.max(...productRequestDurations.values()) : 0;
phaseMetrics.productJsonRequestCount = productRequestDurations.size;
phaseMetrics.variantValidationMs = variantValidationTotalMs;
phaseMetrics.candidateMatchingMs = Number.isFinite(Number(detectionTiming.candidateMatchingMs))
  ? Number(detectionTiming.candidateMatchingMs) : null;
phaseMetrics.detectionToJsonStartMs = detectionObservedAt && productJsonStartedAt
  ? productJsonStartedAt - detectionObservedAt : null;
phaseMetrics.pageStateToJsonStartMs = Number(detectionTiming.pageStateObservedAt) && productJsonStartedAt
  ? productJsonStartedAt - Number(detectionTiming.pageStateObservedAt) : null;
phaseMetrics.mergeDispatchToJsonStartMs = detectionSentAt && productJsonStartedAt
  ? productJsonStartedAt - detectionSentAt : null;
phaseMetrics.backgroundQueueMs = backgroundReceivedAt && Number(detectionTiming.backgroundHandlingStartedAt)
  ? Number(detectionTiming.backgroundHandlingStartedAt) - backgroundReceivedAt : null;
phaseMetrics.backgroundHandlingMs = Number(detectionTiming.backgroundHandlingStartedAt) && backgroundMatchedAt
  ? backgroundMatchedAt - Number(detectionTiming.backgroundHandlingStartedAt) : null;
const rejectedCandidates = checks
  .map((result, index) => result.status === "rejected"
    ? buildRejectedCandidateRecord(candidates[index], result)
    : null)
  .filter(Boolean);
const purchaseDecision = selectPriorityCandidates(checks.map((result, index) => ({
  candidate: candidates[index], result
})));
if (purchaseDecision.status === "hold") {
  const error = new Error("Batch add stopped because stock or product data of a priority product could not be confirmed: " +
    String(purchaseDecision.blockedCandidate?.code || "") + " " + purchaseDecision.reason);
  error.preflightRejectedCandidates = rejectedCandidates;
  throw error;
}
const verifiedCandidates = purchaseDecision.selected;
if (!verifiedCandidates.length) {
  const error = new Error(purchaseDecision.reason || "No variant was confirmed in stock.");
  error.preflightRejectedCandidates = rejectedCandidates;
  throw error;
}
const uniqueIds = new Set(verifiedCandidates.map(item => item.variantId));
if (uniqueIds.size !== verifiedCandidates.length) {
  throw new Error("Stopped: several products matched the same Variant ID");
}


    return { verifiedCandidates, rejectedCandidates, phaseMetrics };
  }
  global.MellojoyBatchPurchasePreflight = Object.freeze({ prepare });
})(globalThis);
