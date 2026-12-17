(function (global) {
  "use strict";
  async function prepare({
    candidates, detectionTiming, preflightController, purchaseRequest, purchaseGeneration, monitorRequestGate,
    assertPurchaseGeneration, phaseMetrics, postDetectionProductJsonByHandle = new Map(),
    INVENTORY_FRESHNESS_WINDOW_MS = 5000,
    purchaseSessionId, purchaseSessionStartedAt, MellojoyPurchaseNetwork, MellojoyProductJsonDiagnostics,
    MellojoyProductPageHtmlUtils, parseOfficialProductHandle, parseOfficialVariantId,
    shopifyAjaxPath, resolvePurchasableProductVariantWithLearnedId,
    buildVariantFailureDiagnostic, buildRejectedCandidateRecord, selectPriorityCandidates
  }) {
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
        throw new Error("在庫検知時刻を確認できないため最新取得を開始できません");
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
          const httpError = new Error("商品情報APIの取得に失敗しました（HTTP " + response.status + "）");
          httpError.httpStatus = response.status;
          httpError.permanentHttpFailure = response.status === 404 ||
            (response.status >= 400 && response.status < 500 && ![408, 425].includes(response.status));
          throw httpError;
        }
        const product = await response.json();
        const fetchedAt = Date.now();
        if (fetchedAt < Number(inventoryDetectedAt)) throw new Error("在庫検知後のProduct JSON取得を確認できません");
        // 購入判断に使った同じレスポンスを監査Snapshotへ渡す。追加GETや保存完了待ちは行わない。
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
        // .js失敗は診断に残すが、通常の商品ページHTMLを代替取得する。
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
          const fetchedAt = Date.now();
          if (fetchedAt < Number(inventoryDetectedAt)) throw new Error("在庫検知後のHTML取得を確認できません");
          productFetchedAtByHandle.set(handle, fetchedAt);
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
          if (htmlError?.name === "AbortError" && !htmlError?.timedOut) throw htmlError;
          if (htmlError?.name !== "AbortError" || htmlError?.timedOut) {
            chrome.runtime.sendMessage({ type: "PERFORMANCE_METRICS", metrics: {
              source: "product-page-html-fetch", productCode, productHandle: handle,
              status: Number(htmlResponse?.status) || null, elapsedMs: performance.now() - htmlStartedAt,
              error: String(htmlError?.message || htmlError).slice(0, 200), fallbackFor: "product-json-js"
            }}).catch(() => {});
          }
          const finalError = new Error("商品情報API取得失敗（" + String(error?.message || error) +
            "）／HTML代替取得失敗（" + String(htmlError?.message || htmlError) + "）");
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
    throw new Error(code + ": 商品コードが不正です");
  }
  const handle = parseOfficialProductHandle(candidate.url, location.origin);
  if (!handle) throw new Error(code + ": 公式商品ページURLを確認できません");
  const urlVariantId = parseOfficialVariantId(candidate.url, location.origin);
  const configuredVariantId = Number(candidate.variantId) || null;
  if (urlVariantId && configuredVariantId && urlVariantId !== configuredVariantId) throw new Error(code + ": URLのvariant IDが登録IDと一致しません");
  const hardExpectedVariantId = configuredVariantId || urlVariantId;
  const learnedVariantId = Number(candidate.learnedVariantId) || null;
  const inventoryDetectedAt = Number(candidate.inventoryDetectedAt) || Number(detectionTiming.detectionObservedAt) || 0;
  if (!inventoryDetectedAt) throw new Error(code + ": 在庫検知時刻がありません");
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
    const stateLabel = resolution.status === "ambiguous" ? "照合が曖昧" : "照合失敗";
    const error = new Error(code + ": " + stateLabel + "（" + resolution.reason + "）");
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
    const error = new Error(code + ": 商品全体の在庫状態がavailable=trueではありません");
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
    // 商品コードは登録カタログの識別子。実SKU・optionは必須条件にせず、取得できた値を診断ログに残す。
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
  const error = new Error("優先候補の在庫・商品情報を確認できないため一括投入を停止しました: " +
    String(purchaseDecision.blockedCandidate?.code || "") + " " + purchaseDecision.reason);
  error.preflightRejectedCandidates = rejectedCandidates;
  throw error;
}
const verifiedCandidates = purchaseDecision.selected;
if (!verifiedCandidates.length) {
  const error = new Error(purchaseDecision.reason || "在庫ありと確認できたVariantがありません。");
  error.preflightRejectedCandidates = rejectedCandidates;
  throw error;
}
const uniqueIds = new Set(verifiedCandidates.map(item => item.variantId));
if (uniqueIds.size !== verifiedCandidates.length) {
  throw new Error("複数の商品が同じバリエーションIDに一致したため停止しました");
}


    return { verifiedCandidates, rejectedCandidates, phaseMetrics };
  }
  global.MellojoyBatchPurchasePreflight = Object.freeze({ prepare });
})(globalThis);
