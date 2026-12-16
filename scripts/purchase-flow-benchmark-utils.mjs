export const CHECKOUT_ARRIVAL_TARGET_MS = 1000;
export const MAX_PURCHASE_CANDIDATES = 3;

const NETWORK_FIELDS = [
  "cartBaselineMs", "productJsonMs", "cartAddPostMs",
  "cartReadbackFetchMs", "checkoutNavigationToArrivalMs"
];
const INTERNAL_FIELDS = [
  "detectionAggregationMs", "cartAddAttemptLockHandshakeMs", "cartReadbackStartDelayMs",
  "backgroundMessageLatencyMs", "purchaseQueueWaitMs",
  "sessionStorageReadMs", "cartValidationMs", "sessionStorageWriteMs",
  "checkoutNavigationDispatchMs"
];

function assertDuration(value, label) {
  if (!Number.isFinite(value) || value < 0) {
    throw new TypeError("Invalid non-negative duration: " + label);
  }
  return value;
}

function recordStage(stages, name, durationMs) {
  assertDuration(durationMs, name);
  const previous = stages.length ? stages[stages.length - 1].elapsedMs : 0;
  const stage = { name, durationMs, elapsedMs: previous + durationMs };
  stages.push(stage);
  return stage.elapsedMs;
}

function defaultVariantIds(count) {
  return Array.from({ length: count }, (_, index) => 710001 + index);
}

function defaultProductCodes(count) {
  return Array.from({ length: count }, (_, index) => "Z071-" + (index + 1));
}

function defaultProductNames(count) {
  return Array.from({ length: count }, (_, index) => "Fixture Product " + (index + 1));
}

function makeDefaultCart(count, variantIds, productCodes, productNames) {
  return {
    itemCount: count,
    variantIds: [...variantIds],
    productCodes: [...productCodes],
    productNames: [...productNames],
    quantities: Array.from({ length: count }, () => 1)
  };
}

export function simulateCurrentPurchaseFlow({
  productCount,
  timings,
  expectedVariantIds = defaultVariantIds(productCount),
  expectedProductCodes = defaultProductCodes(productCount),
  expectedProductNames = defaultProductNames(productCount),
  uniqueHandleCount = productCount,
  variantIdentityMatches = true,
  productIdentityMatches = true,
  allVariantsAvailable = true,
  cartBaselineEmpty = true,
  cartSnapshot = makeDefaultCart(productCount, expectedVariantIds, expectedProductCodes, expectedProductNames),
  cartReadbackMatches = true
}) {
  if (!Number.isInteger(productCount) || productCount < 1 || productCount > MAX_PURCHASE_CANDIDATES) {
    throw new RangeError("productCount must be between 1 and 3");
  }
  if (!Array.isArray(expectedVariantIds) || expectedVariantIds.length !== productCount ||
      expectedVariantIds.some(id => !Number.isSafeInteger(id) || id <= 0)) {
    throw new TypeError("Every candidate requires an exact registered Variant ID");
  }
  if (!Array.isArray(expectedProductCodes) || expectedProductCodes.length !== productCount ||
      expectedProductCodes.some(code => typeof code !== "string" || !code.trim()) ||
      !Array.isArray(expectedProductNames) || expectedProductNames.length !== productCount ||
      expectedProductNames.some(name => typeof name !== "string" || !name.trim())) {
    throw new TypeError("Every candidate requires an expected product code and name");
  }
  if (!Number.isInteger(uniqueHandleCount) || uniqueHandleCount < 1 || uniqueHandleCount > productCount) {
    throw new RangeError("uniqueHandleCount must be between 1 and productCount");
  }
  if (!timings || !Array.isArray(timings.productJsonMs) || timings.productJsonMs.length < uniqueHandleCount) {
    throw new TypeError("One Product JSON timing is required for each unique handle");
  }

  const stages = [];
  const parallelInputs = {
    cartBaselineMs: assertDuration(timings.cartBaselineMs, "cartBaselineMs"),
    productJsonMs: timings.productJsonMs.slice(0, uniqueHandleCount).map((value, index) =>
      assertDuration(value, "productJsonMs[" + index + "]"))
  };
  const detectionAggregationMs = assertDuration(timings.detectionAggregationMs, "detectionAggregationMs");
  const maxProductJsonMs = Math.max(...parallelInputs.productJsonMs);
  const productJsonPrefetchOverlapMs = Math.min(detectionAggregationMs, maxProductJsonMs);
  const productJsonPrefetchRemainingMs = Math.max(0, maxProductJsonMs - detectionAggregationMs);
  // Product JSON starts after the first raw detection and runs during merge.
  // Empty-Cart baseline starts after the merged decision; any remaining Product JSON
  // work continues in parallel with that baseline request.
  const preflightParallelMs = Math.max(parallelInputs.cartBaselineMs, productJsonPrefetchRemainingMs);
  const preflightSequentialEquivalentMs = parallelInputs.cartBaselineMs + maxProductJsonMs;
  const result = {
    ok: false,
    productCount,
    uniqueHandleCount,
    detectionMergeMode: String(timings.detectionMergeMode || "unspecified"),
    targetMs: CHECKOUT_ARRIVAL_TARGET_MS,
    stages,
    cartAddPostCount: 0,
    productJsonRequestCount: uniqueHandleCount,
    productJsonCandidateCount: productCount,
    productJsonParallel: true,
    productJsonPrefetchOverlapMs,
    productJsonPrefetchRemainingMs,
    preflightParallelMs,
    preflightSequentialEquivalentMs,
    preflightParallelSavingsMs: preflightSequentialEquivalentMs - preflightParallelMs
  };

  let elapsedMs = recordStage(stages, "detection-aggregation-with-post-detection-product-json-prefetch", detectionAggregationMs);
  elapsedMs = recordStage(stages, "post-merge-cart-baseline-and-remaining-product-json", preflightParallelMs);
  if (!productIdentityMatches || !variantIdentityMatches || !allVariantsAvailable) {
    return {
      ...result, elapsedMs, stoppedAt: "product-json-preflight",
      reason: !productIdentityMatches ? "product-identity-mismatch" :
        !variantIdentityMatches ? "registered-variant-id-mismatch" : "variant-unavailable-or-unknown"
    };
  }
  if (cartBaselineEmpty !== true) {
    return { ...result, elapsedMs, stoppedAt: "cart-baseline", reason: "cart-not-empty" };
  }
  elapsedMs = recordStage(stages, "cart-add-uncertainty-lock-handshake", timings.cartAddAttemptLockHandshakeMs);
  elapsedMs = recordStage(stages, "single-batch-cart-add-post", timings.cartAddPostMs);
  result.cartAddPostCount = 1;
  elapsedMs = recordStage(stages, "purchase-result-background-handshake-before-readback", timings.cartReadbackStartDelayMs);
  elapsedMs = recordStage(stages, "same-tab-cart-readback-fetch-and-json", timings.cartReadbackFetchMs);
  elapsedMs = recordStage(stages, "background-message-delivery", timings.backgroundMessageLatencyMs);
  elapsedMs = recordStage(stages, "background-purchase-queue-wait", timings.purchaseQueueWaitMs);
  elapsedMs = recordStage(stages, "session-storage-read", timings.sessionStorageReadMs);
  elapsedMs = recordStage(stages, "full-cart-snapshot-validation", timings.cartValidationMs);

  const expectedCart = makeDefaultCart(productCount, expectedVariantIds, expectedProductCodes, expectedProductNames);
  const cartValid = cartReadbackMatches === true &&
    cartSnapshot?.itemCount === productCount &&
    Array.isArray(cartSnapshot.variantIds) &&
    cartSnapshot.variantIds.length === productCount &&
    cartSnapshot.variantIds.every((id, index) => id === expectedCart.variantIds[index]) &&
    Array.isArray(cartSnapshot.productCodes) &&
    cartSnapshot.productCodes.length === productCount &&
    cartSnapshot.productCodes.every((code, index) => code === expectedCart.productCodes[index]) &&
    Array.isArray(cartSnapshot.productNames) &&
    cartSnapshot.productNames.length === productCount &&
    cartSnapshot.productNames.every((name, index) => name === expectedCart.productNames[index]) &&
    Array.isArray(cartSnapshot.quantities) &&
    cartSnapshot.quantities.length === productCount &&
    cartSnapshot.quantities.every(quantity => quantity === 1);
  if (!cartValid) {
    return {
      ...result, elapsedMs, stoppedAt: "full-cart-validation",
      reason: "cart-item-variant-quantity-or-count-mismatch"
    };
  }

  elapsedMs = recordStage(stages, "checkout-session-storage-write", timings.sessionStorageWriteMs);
  elapsedMs = recordStage(stages, "checkout-navigation-dispatch", timings.checkoutNavigationDispatchMs);
  elapsedMs = recordStage(stages, "checkout-document-arrival", timings.checkoutNavigationToArrivalMs);

  const checkoutQueueWaitMs = assertDuration(timings.checkoutQueueWaitMs, "checkoutQueueWaitMs");
  const checkoutHydrationMs = assertDuration(timings.checkoutHydrationMs, "checkoutHydrationMs");
  const checkoutArrivalToReadyMs = checkoutQueueWaitMs + checkoutHydrationMs;
  const networkWaitMs = preflightParallelMs +
    assertDuration(timings.cartAddPostMs, "cartAddPostMs") +
    assertDuration(timings.cartReadbackFetchMs, "cartReadbackFetchMs") +
    assertDuration(timings.checkoutNavigationToArrivalMs, "checkoutNavigationToArrivalMs");
  const extensionInternalMs = INTERNAL_FIELDS.reduce((sum, key) =>
    sum + assertDuration(timings[key], key), 0);

  return {
    ...result,
    ok: true,
    elapsedMs,
    detectionToCheckoutArrivalMs: elapsedMs,
    withinArrivalTarget: elapsedMs <= CHECKOUT_ARRIVAL_TARGET_MS,
    checkoutQueueWaitMs,
    checkoutHydrationMs,
    checkoutArrivalToReadyMs,
    detectionToCheckoutReadyMs: elapsedMs + checkoutArrivalToReadyMs,
    networkWaitMs,
    extensionInternalMs,
    cartAddPostCount: 1,
    completedAt: "checkout-document-arrival"
  };
}

export function percentile(values, p) {
  if (!Array.isArray(values) || values.length === 0 || !(p > 0 && p <= 1)) {
    throw new TypeError("percentile requires values and p in (0, 1]");
  }
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)];
}


export const PURCHASE_FLOW_TIMING_PROFILES = [
  {
    name: "fast",
    timings: {
      detectionAggregationMs: 0, detectionMergeMode: "source-pair-immediate",
    cartBaselineMs: 60, productJsonMs: [80, 90, 100],
      cartAddAttemptLockHandshakeMs: 2, cartAddPostMs: 80, cartReadbackStartDelayMs: 1, cartReadbackFetchMs: 70, backgroundMessageLatencyMs: 1,
      purchaseQueueWaitMs: 0, sessionStorageReadMs: 1, cartValidationMs: 2,
      sessionStorageWriteMs: 2, checkoutNavigationDispatchMs: 1,
      checkoutNavigationToArrivalMs: 60, checkoutQueueWaitMs: 0, checkoutHydrationMs: 100
    }
  },
  {
    name: "typical",
    timings: {
      detectionAggregationMs: 650, detectionMergeMode: "batch-settle",
    cartBaselineMs: 100, productJsonMs: [140, 150, 160],
      cartAddAttemptLockHandshakeMs: 3, cartAddPostMs: 120, cartReadbackStartDelayMs: 2, cartReadbackFetchMs: 110, backgroundMessageLatencyMs: 2,
      purchaseQueueWaitMs: 0, sessionStorageReadMs: 2, cartValidationMs: 4,
      sessionStorageWriteMs: 3, checkoutNavigationDispatchMs: 1,
      checkoutNavigationToArrivalMs: 80, checkoutQueueWaitMs: 1500, checkoutHydrationMs: 150
    }
  },
  {
    name: "congested",
    timings: {
      detectionAggregationMs: 650, detectionMergeMode: "batch-settle",
    cartBaselineMs: 160, productJsonMs: [250, 270, 260],
      cartAddAttemptLockHandshakeMs: 4, cartAddPostMs: 150, cartReadbackStartDelayMs: 3, cartReadbackFetchMs: 150, backgroundMessageLatencyMs: 3,
      purchaseQueueWaitMs: 10, sessionStorageReadMs: 2, cartValidationMs: 5,
      sessionStorageWriteMs: 3, checkoutNavigationDispatchMs: 2,
      checkoutNavigationToArrivalMs: 110, checkoutQueueWaitMs: 5000, checkoutHydrationMs: 200
    }
  },
  {
    name: "jitter",
    timings: {
      detectionAggregationMs: 650, detectionMergeMode: "batch-settle",
    cartBaselineMs: 280, productJsonMs: [360, 330, 350],
      cartAddAttemptLockHandshakeMs: 6, cartAddPostMs: 200, cartReadbackStartDelayMs: 5, cartReadbackFetchMs: 250, backgroundMessageLatencyMs: 5,
      purchaseQueueWaitMs: 25, sessionStorageReadMs: 3, cartValidationMs: 7,
      sessionStorageWriteMs: 5, checkoutNavigationDispatchMs: 2,
      checkoutNavigationToArrivalMs: 180, checkoutQueueWaitMs: 12000, checkoutHydrationMs: 350
    }
  },
  {
    name: "slow",
    timings: {
      detectionAggregationMs: 1500, detectionMergeMode: "initial-merge-fallback",
    cartBaselineMs: 520, productJsonMs: [680, 610, 650],
      cartAddAttemptLockHandshakeMs: 10, cartAddPostMs: 320, cartReadbackStartDelayMs: 8, cartReadbackFetchMs: 400, backgroundMessageLatencyMs: 10,
      purchaseQueueWaitMs: 50, sessionStorageReadMs: 5, cartValidationMs: 10,
      sessionStorageWriteMs: 8, checkoutNavigationDispatchMs: 4,
      checkoutNavigationToArrivalMs: 300, checkoutQueueWaitMs: 30000, checkoutHydrationMs: 700
    }
  }
];
