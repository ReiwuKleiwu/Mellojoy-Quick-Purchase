import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const sandbox = { globalThis: {} };
vm.runInNewContext(fs.readFileSync("extension/purchase-flow-timing-utils.js", "utf8"), sandbox);
const utils = sandbox.globalThis.MellojoyPurchaseFlowTimingUtils;
const session = {
  startedAt: 1000, extensionVersion: "0.1.11", batchSize: 2,
  detectionObservedAt: 900, candidateMatchedAt: 950, candidateMatchingMs: 12,
  cartAddCompletedAt: 1200, cartVerifiedAt: 1400,
  checkoutNavigationRequestedAt: 1450,
  checkoutNavigationDispatchedAt: 1460, checkoutNavigationMethod: "content-script",
  checkoutNavigationDispatchMs: 10, checkoutNavigationStartedAt: 1470,
  checkoutNavigationCommittedAt: 1510, checkoutNavigationCompletedAt: 1540,
  checkoutNavigationRedirectCount: 1, checkoutNavigationFirstResponseMs: 20,
  checkoutNavigationFirstResponseStatus: 302,
  purchasePhaseMetrics: {
    productJsonWallMs: 100, productJsonTotalMs: 170, productJsonMaxMs: 100,
    productJsonRequestCount: 2, productJsonRetryCount: 1,
    variantValidationMs: 30, cartBaselineMs: 20, preCartAddReadyMs: 250,
    cartAddRequestMs: 80, cartProcessMs: 300
  },
  cartFetchMs: 25, checkoutPreparationMs: 0
};
const result = utils.derivePurchaseFlowTiming(session, 1550);
assert.equal(result.batchCount, 2);
assert.equal(result.purchaseSessionStartedAt, 1000);
assert.equal(result.extensionVersion, "0.1.11");
assert.equal(result.candidateAggregationMs, 50);
assert.equal(result.candidateMatchingMs, 12);
assert.equal(result.detectionToCartAddCompletedMs, 300);
assert.equal(result.cartAddToCartVerifiedMs, 200);
assert.equal(result.detectionToCartMs, 500);
assert.equal(result.cartVerifiedToCheckoutRequestMs, 50);
assert.equal(result.checkoutRequestToArrivalMs, 100);
assert.equal(result.checkoutNavigationDispatchMs, 10);
assert.equal(result.checkoutNavigationMethod, "content-script");
assert.equal(result.checkoutNavigationStartedAt, 1470);
assert.equal(result.checkoutNavigationCommittedAt, 1510);
assert.equal(result.checkoutNavigationCompletedAt, 1540);
assert.equal(result.checkoutNavigationRedirectCount, 1);
assert.equal(result.checkoutNavigationFirstResponseStatus, 302);
assert.equal(result.detectionToCheckoutMs, 650);
assert.equal(result.productJsonWallMs, 100);
assert.equal(result.variantValidationMs, 30);
assert.equal(result.cartAddRequestMs, 80);
assert.equal(result.cartFetchMs, 25);
assert.equal(result.checkoutPreparationMs, 0);
assert.equal(utils.derivePurchaseFlowTiming(session, 899).detectionToCheckoutMs, null,
  "invalid reversed timestamps remain unavailable, never negative");
const missing = utils.derivePurchaseFlowTiming({ startedAt: 1, batchSize: 1 }, 10);
assert.equal(missing.detectionToCheckoutMs, null);
assert.equal(missing.candidateAggregationMs, null);
assert.equal(missing.batchCount, 1);
assert.equal(utils.derivePurchaseFlowTiming({ batchSize: 3 }, 100).batchCount, 3);
const background = fs.readFileSync("extension/background.js", "utf8");
const helperSource = fs.readFileSync("extension/purchase-flow-timing-utils.js", "utf8");
assert.ok(background.includes("purchaseFlowTimingUtils.derivePurchaseFlowTiming") && background.includes("importScripts(\"purchase-flow-timing-utils.js\")"));
assert.ok(background.includes("...purchaseFlowTiming"));
assert.ok(helperSource.includes("detectionToCheckoutMs"));
assert.ok(helperSource.includes("purchaseSessionStartedAt"));
console.log("Same-session detection-to-Checkout timing tests: PASS");
