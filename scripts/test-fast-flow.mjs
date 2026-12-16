import assert from "node:assert/strict";
import {
  CHECKOUT_ARRIVAL_TARGET_MS,
  percentile,
  simulateCurrentPurchaseFlow
} from "./purchase-flow-benchmark-utils.mjs";

// Deterministic offline fixtures only. The stage order mirrors the current
// implementation: parallel preflight -> one batch POST -> same-tab read-back
// -> Background queue/validation/storage -> Checkout dispatch -> document arrival.
const profiles = [
  {
    name: "fast",
    timings: {
      detectionAggregationMs: 650, cartBaselineMs: 60, productJsonMs: [80, 90, 100],
      cartAddPostMs: 80, cartReadbackFetchMs: 70, backgroundMessageLatencyMs: 1,
      purchaseQueueWaitMs: 0, sessionStorageReadMs: 1, cartValidationMs: 2,
      sessionStorageWriteMs: 2, checkoutNavigationDispatchMs: 1,
      checkoutNavigationToArrivalMs: 60, checkoutQueueWaitMs: 0, checkoutHydrationMs: 100
    }
  },
  {
    name: "typical",
    timings: {
      detectionAggregationMs: 650, cartBaselineMs: 100, productJsonMs: [140, 150, 160],
      cartAddPostMs: 120, cartReadbackFetchMs: 110, backgroundMessageLatencyMs: 2,
      purchaseQueueWaitMs: 0, sessionStorageReadMs: 2, cartValidationMs: 4,
      sessionStorageWriteMs: 3, checkoutNavigationDispatchMs: 1,
      checkoutNavigationToArrivalMs: 80, checkoutQueueWaitMs: 1500, checkoutHydrationMs: 150
    }
  },
  {
    name: "congested",
    timings: {
      detectionAggregationMs: 650, cartBaselineMs: 160, productJsonMs: [250, 270, 260],
      cartAddPostMs: 150, cartReadbackFetchMs: 150, backgroundMessageLatencyMs: 3,
      purchaseQueueWaitMs: 10, sessionStorageReadMs: 2, cartValidationMs: 5,
      sessionStorageWriteMs: 3, checkoutNavigationDispatchMs: 2,
      checkoutNavigationToArrivalMs: 110, checkoutQueueWaitMs: 5000, checkoutHydrationMs: 200
    }
  },
  {
    name: "jitter",
    timings: {
      detectionAggregationMs: 650, cartBaselineMs: 280, productJsonMs: [360, 330, 350],
      cartAddPostMs: 200, cartReadbackFetchMs: 250, backgroundMessageLatencyMs: 5,
      purchaseQueueWaitMs: 25, sessionStorageReadMs: 3, cartValidationMs: 7,
      sessionStorageWriteMs: 5, checkoutNavigationDispatchMs: 2,
      checkoutNavigationToArrivalMs: 180, checkoutQueueWaitMs: 12000, checkoutHydrationMs: 350
    }
  },
  {
    name: "slow",
    timings: {
      detectionAggregationMs: 650, cartBaselineMs: 520, productJsonMs: [680, 610, 650],
      cartAddPostMs: 320, cartReadbackFetchMs: 400, backgroundMessageLatencyMs: 10,
      purchaseQueueWaitMs: 50, sessionStorageReadMs: 5, cartValidationMs: 10,
      sessionStorageWriteMs: 8, checkoutNavigationDispatchMs: 4,
      checkoutNavigationToArrivalMs: 300, checkoutQueueWaitMs: 30000, checkoutHydrationMs: 700
    }
  }
];

const expectedStageOrder = [
  "detection-aggregation",
  "parallel-cart-baseline-and-product-json",
  "single-batch-cart-add-post",
  "same-tab-cart-readback-fetch-and-json",
  "background-message-delivery",
  "background-purchase-queue-wait",
  "session-storage-read",
  "full-cart-snapshot-validation",
  "checkout-session-storage-write",
  "checkout-navigation-dispatch",
  "checkout-document-arrival"
];

const report = [];
for (const productCount of [1, 2, 3]) {
  const runs = profiles.map(profile => {
    const result = simulateCurrentPurchaseFlow({ productCount, timings: profile.timings });
    assert.equal(result.ok, true, profile.name + " / " + productCount + "商品は安全条件を満たす");
    assert.equal(result.productJsonRequestCount, productCount);
    assert.equal(result.productJsonParallel, true, "Product JSONは候補数分を並列取得する");
    assert.equal(result.cartAddPostCount, 1, "複数商品でもCart Add POSTは1回");
    assert.deepEqual(result.stages.map(stage => stage.name), expectedStageOrder);
    assert.equal(result.preflightParallelMs,
      Math.max(profile.timings.cartBaselineMs, ...profile.timings.productJsonMs.slice(0, productCount)),
      "空Cart baselineとProduct JSONの並列区間は最長の応答時間で決まる");
    assert.ok(result.preflightParallelSavingsMs >= 0);
    assert.equal(result.detectionToCheckoutArrivalMs, result.elapsedMs);
    assert.equal(result.withinArrivalTarget, result.elapsedMs <= CHECKOUT_ARRIVAL_TARGET_MS);
    assert.ok(result.detectionToCheckoutReadyMs >= result.detectionToCheckoutArrivalMs);
    assert.ok(result.networkWaitMs >= 0 && result.extensionInternalMs >= 0);
    assert.equal(result.completedAt, "checkout-document-arrival",
      "自動化の終点はCheckout document arrivalで、注文・決済を含まない");
    return { profile: profile.name, result };
  });
  report.push({ productCount, runs });
}

for (const { productCount, runs } of report) {
  const arrivals = runs.map(run => run.result.detectionToCheckoutArrivalMs);
  const readyAfterArrival = runs.map(run => run.result.checkoutArrivalToReadyMs);
  const targetHits = runs.filter(run => run.result.withinArrivalTarget).length;
  console.log(
    productCount + "商品 | arrival p50/p95/max " +
    percentile(arrivals, 0.5).toFixed(1) + "/" +
    percentile(arrivals, 0.95).toFixed(1) + "/" +
    Math.max(...arrivals).toFixed(1) + "ms | " +
    "arrival→ready p50/p95/max " +
    percentile(readyAfterArrival, 0.5).toFixed(1) + "/" +
    percentile(readyAfterArrival, 0.95).toFixed(1) + "/" +
    Math.max(...readyAfterArrival).toFixed(1) + "ms | " +
    "1,000ms target " + targetHits + "/" + runs.length
  );
}

// The 1,000ms target applies only to document arrival. A Shopify queue wait
// after arrival must not inflate or alter the detection-to-arrival KPI.
const noQueue = simulateCurrentPurchaseFlow({
  productCount: 1,
  timings: { ...profiles[0].timings, checkoutQueueWaitMs: 0 }
});
const queued = simulateCurrentPurchaseFlow({
  productCount: 1,
  timings: { ...profiles[0].timings, checkoutQueueWaitMs: 12000 }
});
assert.equal(queued.detectionToCheckoutArrivalMs, noQueue.detectionToCheckoutArrivalMs);
assert.equal(queued.checkoutArrivalToReadyMs - noQueue.checkoutArrivalToReadyMs, 12000);

// Safety gates: no Cart Add before exact product/Variant/inventory/baseline checks.
for (const scenario of [
  { label: "product identity mismatch", productIdentityMatches: false },
  { label: "registered Variant ID mismatch", variantIdentityMatches: false },
  { label: "unavailable Variant", allVariantsAvailable: false },
  { label: "non-empty cart baseline", cartBaselineEmpty: false }
]) {
  const stopped = simulateCurrentPurchaseFlow({
    productCount: 1, timings: profiles[0].timings, ...scenario
  });
  assert.equal(stopped.ok, false, scenario.label);
  assert.equal(stopped.cartAddPostCount, 0, scenario.label + " must stop before POST");
}

const wrongCart = simulateCurrentPurchaseFlow({
  productCount: 2,
  timings: profiles[0].timings,
  cartSnapshot: { itemCount: 2, variantIds: [710001, 710099], quantities: [1, 1] }
});
assert.equal(wrongCart.ok, false, "wrong Variant ID in Cart read-back must stop");
assert.equal(wrongCart.cartAddPostCount, 1, "read-back mismatch is discovered after one POST");
assert.equal(wrongCart.stages.some(stage => stage.name === "checkout-document-arrival"), false,
  "Cart mismatch must never reach Checkout");

const wrongQuantity = simulateCurrentPurchaseFlow({
  productCount: 1,
  timings: profiles[0].timings,
  cartSnapshot: { itemCount: 1, variantIds: [710001], quantities: [2] }
});
assert.equal(wrongQuantity.ok, false, "quantity mismatch must stop before Checkout");

console.log("P0-C 1/2/3商品・実処理境界ベンチマーク: PASS");
console.log("並列preflight / 単一batch POST / 同一タブread-back / Background queue / Storage / Checkout arrivalを検証");
console.log("1,000msはCheckout document arrivalの挑戦目標。Checkout arrival→queue / hydration / readyは別KPI。");
console.log("すべて固定遅延によるオフラインfixture。実サイト通信・注文送信・決済要求は0。");
