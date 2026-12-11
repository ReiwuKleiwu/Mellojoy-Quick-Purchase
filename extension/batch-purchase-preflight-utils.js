(function (global) {
  "use strict";
  async function prepare({
    candidates, detectionTiming, preflightController, purchaseRequest, purchaseGeneration, monitorRequestGate,
    assertPurchaseGeneration, phaseMetrics, recentProductJsonByHandle, inFlightProductJsonByHandle = new Map(),
    INVENTORY_FRESHNESS_WINDOW_MS, MellojoyPurchaseNetwork, MellojoyProductJsonDiagnostics,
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
function waitForSharedProductJson(entry) {
  const signal = preflightController.signal;
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const error = new Error("購入前照合がキャンセルされました");
      error.name = "AbortError";
      reject(error);
      return;
    }
    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", onAbort);
      callback(value);
    };
    const onAbort = () => {
      const error = new Error("購入前照合がキャンセルされました");
      error.name = "AbortError";
      finish(reject, error);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    Promise.resolve(entry.promise).then(
      value => finish(resolve, value),
      error => finish(reject, error)
    );
  });
}
const loadProductJson = (handle, productCode) => {
  assertPurchaseGeneration();
  if (!productRequests.has(handle)) {
    const currentGeneration = monitorRequestGate.getGeneration();
    const inFlight = inFlightProductJsonByHandle?.get(handle);
    if (inFlight?.request?.isCurrent() && inFlight.request.generation === currentGeneration) {
      let sharedPromise;
      sharedPromise = (async () => {
        try {
          const shared = await waitForSharedProductJson(inFlight);
          assertPurchaseGeneration();
          const fetchedAt = Number(shared?.fetchedAt);
          if (!shared?.product || !Number.isFinite(fetchedAt) || Date.now() < fetchedAt ||
              Date.now() - fetchedAt > INVENTORY_FRESHNESS_WINDOW_MS ||
              !inFlight.request.isCurrent() ||
              inFlight.request.generation !== monitorRequestGate.getGeneration()) {
            throw new Error("共有Product JSONが在庫鮮度または監視世代の条件を満たしません");
          }
          const wallNow = performance.now();
          productFetchedAtByHandle.set(handle, fetchedAt);
          productFetchSourceByHandle.set(handle, "product-json-inflight-handoff");
          productRequestDurations.set(handle, Number(shared.durationMs) || 0);
          productJsonStartedAt = productJsonStartedAt === null
            ? shared.startedAt : Math.min(productJsonStartedAt, shared.startedAt);
          productJsonWallStartedAt = productJsonWallStartedAt === null
            ? wallNow - (Number(shared.durationMs) || 0)
            : Math.min(productJsonWallStartedAt, wallNow - (Number(shared.durationMs) || 0));
          productJsonWallEndedAt = Math.max(productJsonWallEndedAt || 0, wallNow);
          phaseMetrics.productJsonPrefetchHitCount += 1;
          return shared.product;
        } catch (error) {
          if (preflightController.signal.aborted || error?.name === "AbortError" && !error?.timedOut ||
              purchaseRequest?.isCurrent() !== true) throw error;
          if (inFlightProductJsonByHandle?.get(handle) === inFlight) inFlightProductJsonByHandle.delete(handle);
          if (productRequests.get(handle) === sharedPromise) productRequests.delete(handle);
          return loadProductJson(handle, productCode);
        }
      })();
      productRequests.set(handle, sharedPromise);
    }
  }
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
    error.purchaseGate = {
      reasonCode: resolution.reasonCode,
      productAvailability: product?.available,
      variantAvailability: resolution.variant?.available,
      inventoryCheckedAt: resolution.inventoryCheckedAt || inventoryCheckedAt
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
      inventoryCheckedAt: resolution.inventoryCheckedAt || inventoryCheckedAt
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
      inventoryCheckedAt: resolution.inventoryCheckedAt,
      inventorySource
    },
    variantId,
    productAvailability: product.available,
    variantAvailability: variant.available,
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
  throw new Error("優先候補の在庫・商品情報を確認できないため一括投入を停止しました: " +
    String(purchaseDecision.blockedCandidate?.code || "") + " " + purchaseDecision.reason);
}
const verifiedCandidates = purchaseDecision.selected;
if (!verifiedCandidates.length) {
  throw new Error(purchaseDecision.reason || "在庫ありと確認できたVariantがありません。");
}
const uniqueIds = new Set(verifiedCandidates.map(item => item.variantId));
if (uniqueIds.size !== verifiedCandidates.length) {
  throw new Error("複数の商品が同じバリエーションIDに一致したため停止しました");
}


    return { verifiedCandidates, rejectedCandidates, phaseMetrics };
  }
  global.MellojoyBatchPurchasePreflight = Object.freeze({ prepare });
})(globalThis);
