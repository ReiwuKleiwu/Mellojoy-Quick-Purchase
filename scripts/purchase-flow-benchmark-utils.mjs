export const CHECKOUT_ARRIVAL_TARGET_MS = 1000;
export const MAX_PURCHASE_CANDIDATES = 3;

const NETWORK_FIELDS = [
  "cartBaselineMs", "productJsonMs", "cartAddPostMs",
  "cartReadbackFetchMs", "checkoutNavigationToArrivalMs"
];
const INTERNAL_FIELDS = [
  "detectionAggregationMs", "backgroundMessageLatencyMs", "purchaseQueueWaitMs",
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

function makeDefaultCart(count, variantIds) {
  return {
    itemCount: count,
    variantIds: [...variantIds],
    quantities: Array.from({ length: count }, () => 1)
  };
}

export function simulateCurrentPurchaseFlow({
  productCount,
  timings,
  expectedVariantIds = defaultVariantIds(productCount),
  variantIdentityMatches = true,
  productIdentityMatches = true,
  allVariantsAvailable = true,
  cartBaselineEmpty = true,
  cartSnapshot = makeDefaultCart(productCount, expectedVariantIds),
  cartReadbackMatches = true
}) {
  if (!Number.isInteger(productCount) || productCount < 1 || productCount > MAX_PURCHASE_CANDIDATES) {
    throw new RangeError("productCount must be between 1 and 3");
  }
  if (!Array.isArray(expectedVariantIds) || expectedVariantIds.length !== productCount ||
      expectedVariantIds.some(id => !Number.isSafeInteger(id) || id <= 0)) {
    throw new TypeError("Every candidate requires an exact registered Variant ID");
  }
  if (!timings || !Array.isArray(timings.productJsonMs) || timings.productJsonMs.length < productCount) {
    throw new TypeError("One Product JSON timing is required for each candidate");
  }

  const stages = [];
  const parallelInputs = {
    cartBaselineMs: assertDuration(timings.cartBaselineMs, "cartBaselineMs"),
    productJsonMs: timings.productJsonMs.slice(0, productCount).map((value, index) =>
      assertDuration(value, "productJsonMs[" + index + "]"))
  };
  const maxProductJsonMs = Math.max(...parallelInputs.productJsonMs);
  const preflightParallelMs = Math.max(parallelInputs.cartBaselineMs, maxProductJsonMs);
  const preflightSequentialEquivalentMs = parallelInputs.cartBaselineMs + maxProductJsonMs;
  const result = {
    ok: false,
    productCount,
    targetMs: CHECKOUT_ARRIVAL_TARGET_MS,
    stages,
    cartAddPostCount: 0,
    productJsonRequestCount: productCount,
    productJsonParallel: true,
    preflightParallelMs,
    preflightSequentialEquivalentMs,
    preflightParallelSavingsMs: preflightSequentialEquivalentMs - preflightParallelMs
  };

  let elapsedMs = recordStage(stages, "detection-aggregation", timings.detectionAggregationMs);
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

  elapsedMs = recordStage(stages, "parallel-cart-baseline-and-product-json", preflightParallelMs);
  elapsedMs = recordStage(stages, "single-batch-cart-add-post", timings.cartAddPostMs);
  result.cartAddPostCount = 1;
  elapsedMs = recordStage(stages, "same-tab-cart-readback-fetch-and-json", timings.cartReadbackFetchMs);
  elapsedMs = recordStage(stages, "background-message-delivery", timings.backgroundMessageLatencyMs);
  elapsedMs = recordStage(stages, "background-purchase-queue-wait", timings.purchaseQueueWaitMs);
  elapsedMs = recordStage(stages, "session-storage-read", timings.sessionStorageReadMs);
  elapsedMs = recordStage(stages, "full-cart-snapshot-validation", timings.cartValidationMs);

  const expectedCart = makeDefaultCart(productCount, expectedVariantIds);
  const cartValid = cartReadbackMatches === true &&
    cartSnapshot?.itemCount === productCount &&
    Array.isArray(cartSnapshot.variantIds) &&
    cartSnapshot.variantIds.length === productCount &&
    cartSnapshot.variantIds.every((id, index) => id === expectedCart.variantIds[index]) &&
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
  const networkWaitMs = NETWORK_FIELDS.reduce((sum, key) => {
    if (key === "productJsonMs") return sum + preflightParallelMs;
    if (key === "cartBaselineMs") return sum;
    return sum + assertDuration(timings[key], key);
  }, 0);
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
