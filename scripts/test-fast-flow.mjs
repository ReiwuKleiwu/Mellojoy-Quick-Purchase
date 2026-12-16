import assert from "node:assert/strict";
import fs from "node:fs";
import {
  CHECKOUT_ARRIVAL_TARGET_MS,
  percentile,
  PURCHASE_FLOW_TIMING_PROFILES as profiles,
  simulateCurrentPurchaseFlow
} from "./purchase-flow-benchmark-utils.mjs";

// Deterministic offline fixtures only. The stage order mirrors the current
// implementation: parallel preflight -> one batch POST -> same-tab read-back
// -> Background queue/validation/storage -> Checkout dispatch -> document arrival.
// Static guards keep the deterministic model aligned with the real execution boundaries.
const preflightSource = fs.readFileSync(new URL("../extension/batch-purchase-preflight-utils.js", import.meta.url), "utf8");
const contentSource = fs.readFileSync(new URL("../extension/content.js", import.meta.url), "utf8");
const backgroundSource = fs.readFileSync(new URL("../extension/background.js", import.meta.url), "utf8");
const backgroundDecisionSource = fs.readFileSync(new URL("../extension/background-detection-decision-utils.js", import.meta.url), "utf8");
const detectionDispatchSource = fs.readFileSync(new URL("../extension/detection-dispatch-utils.js", import.meta.url), "utf8");
assert.ok(preflightSource.includes("const baselinePromise") &&
  preflightSource.includes("Promise.all([baselinePromise, Promise.allSettled(candidates.map"),
  "Cart baseline and candidate Product JSON must remain parallel");
assert.ok(preflightSource.includes("productRequests.has(handle)"),
  "same Handle Product JSON requests must remain deduplicated");
assert.ok(contentSource.includes("candidates.length > 3") &&
  contentSource.includes('shopifyAjaxPath("cart/add.js")') &&
  contentSource.includes("readBackCartInCurrentTab"),
  "the runtime must keep the 3-candidate cap, one batch Cart Add, and same-tab read-back");
assert.ok(contentSource.includes("startPostDetectionProductJsonPreflight(items, observedAt, dispatchMetrics)") &&
  contentSource.includes("preparePostDetectionProductJsonHandoff") &&
  preflightSource.includes("postDetectionProductJsonByHandle?.get(handle)") &&
  backgroundDecisionSource.includes("match.page.firstDetectedAt || match.page.detectedAt"),
  "post-detection Product JSON must overlap merge without reusing first-seen cache");
assert.ok(backgroundSource.includes("purchaseQueue.enqueue") &&
  backgroundSource.includes("validateCartSnapshot(message.cartData"),
  "Background queue and full Cart snapshot validation must remain in the purchase path");
assert.ok(detectionDispatchSource.includes("initialMergeWaitMs = 1500") &&
  detectionDispatchSource.includes("batchSettleMs = 650") &&
  detectionDispatchSource.includes("if (sourcePairReady)") &&
  detectionDispatchSource.includes("flushMergedSnapshot(false, 0)"),
  "detection timing profiles must reflect immediate fresh source-pair flush, 650ms batch settle, and 1500ms initial fallback");
assert.deepEqual(
  [...new Set(profiles.map(profile => profile.timings.detectionMergeMode))].sort(),
  ["batch-settle", "initial-merge-fallback", "source-pair-immediate"].sort()
);

const expectedStageOrder = [
  "detection-aggregation-with-post-detection-product-json-prefetch",
  "post-merge-cart-baseline-and-remaining-product-json",
  "cart-add-uncertainty-lock-handshake",
  "single-batch-cart-add-post",
  "purchase-result-background-handshake-before-readback",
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
    assert.equal(result.productJsonCandidateCount, productCount);
    assert.equal(result.productJsonParallel, true, "Product JSONは候補Handleごとに並列取得する");
    assert.equal(result.detectionMergeMode, profile.timings.detectionMergeMode);
    assert.equal(result.stages[0].durationMs, profile.timings.detectionAggregationMs);
    assert.equal(result.productJsonPrefetchOverlapMs,
      Math.min(profile.timings.detectionAggregationMs, Math.max(...profile.timings.productJsonMs.slice(0, productCount))));
    assert.equal(result.productJsonPrefetchRemainingMs,
      Math.max(0, Math.max(...profile.timings.productJsonMs.slice(0, productCount)) - profile.timings.detectionAggregationMs));
    assert.equal(result.cartAddPostCount, 1, "複数商品でもCart Add POSTは1回");
    assert.deepEqual(result.stages.map(stage => stage.name), expectedStageOrder);
    assert.equal(result.preflightParallelMs,
      Math.max(profile.timings.cartBaselineMs,
        Math.max(0, Math.max(...profile.timings.productJsonMs.slice(0, productCount)) - profile.timings.detectionAggregationMs)),
      "空Cart baselineと検知集約後に残るProduct JSON時間の並列区間は最長の応答時間で決まる");
    assert.ok(result.preflightParallelSavingsMs >= 0);
    assert.equal(result.networkWaitMs + result.extensionInternalMs, result.detectionToCheckoutArrivalMs,
      "network wait and extension-internal phases must sum to Checkout document arrival");
    assert.ok(result.stages.find(stage => stage.name === "purchase-result-background-handshake-before-readback").durationMs >= 0);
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
  cartSnapshot: {
    itemCount: 1, variantIds: [710001], productCodes: ["Z071-1"],
    productNames: ["Fixture Product 1"], quantities: [2]
  }
});
assert.equal(wrongQuantity.ok, false, "quantity mismatch must stop before Checkout");

const wrongProductName = simulateCurrentPurchaseFlow({
  productCount: 1,
  timings: profiles[0].timings,
  cartSnapshot: {
    itemCount: 1, variantIds: [710001], productCodes: ["Z071-1"],
    productNames: ["Different Product"], quantities: [1]
  }
});
assert.equal(wrongProductName.ok, false, "product name mismatch must stop before Checkout");

const wrongItemCount = simulateCurrentPurchaseFlow({
  productCount: 2,
  timings: profiles[0].timings,
  cartSnapshot: {
    itemCount: 3, variantIds: [710001, 710002], productCodes: ["Z071-1", "Z071-2"],
    productNames: ["Fixture Product 1", "Fixture Product 2"], quantities: [1, 1]
  }
});
assert.equal(wrongItemCount.ok, false, "extra Cart row must stop before Checkout");

const duplicateHandleCandidates = simulateCurrentPurchaseFlow({
  productCount: 3,
  uniqueHandleCount: 1,
  timings: profiles[0].timings
});
assert.equal(duplicateHandleCandidates.ok, true);
assert.equal(duplicateHandleCandidates.productJsonCandidateCount, 3);
assert.equal(duplicateHandleCandidates.productJsonRequestCount, 1,
  "same Handle candidates share one Product JSON request");
assert.equal(duplicateHandleCandidates.cartAddPostCount, 1,
  "three selected candidates still use one batch Cart Add POST");

console.log("P0-C 1/2/3商品・実処理境界ベンチマーク: PASS");
console.log("並列preflight / 単一batch POST / 同一タブread-back / Background queue / Storage / Checkout arrivalを検証");
console.log("1,000msはCheckout document arrivalの挑戦目標。Checkout arrival→queue / hydration / readyは別KPI。");
console.log("すべて固定遅延によるオフラインfixture。実サイト通信・注文送信・決済要求は0。");
