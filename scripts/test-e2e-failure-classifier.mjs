import assert from "node:assert/strict";
import { classifyE2EFailure } from "./e2e-failure-classifier.mjs";

const cases = [
  ["Manifest V3 service worker must start", "service-worker-startup", "E2E_SERVICE_WORKER_STARTUP"],
  ["Popup must show #toggleMonitor", "popup-initialization", "E2E_POPUP_INITIALIZATION"],
  ["A035 registered Variant ID must match", "variant-identity", "E2E_VARIANT_IDENTITY"],
  ["Product JSON request must return a valid product", "product-json-network", "E2E_PRODUCT_JSON_NETWORK"],
  ["cart/add.js must be called exactly once", "cart-verification", "E2E_CART_VERIFICATION"],
  ["Checkout navigation must reach /checkout", "checkout-navigation", "E2E_CHECKOUT_NAVIGATION"],
  ["MutationObserver page bridge must detect product", "product-detection", "E2E_PRODUCT_DETECTION"],
  ["net::ERR_CONNECTION_RESET", "communication", "E2E_COMMUNICATION"]
];
for (const [message, category, code] of cases) {
  const result = classifyE2EFailure(new Error(message));
  assert.equal(result.category, category, message);
  assert.equal(result.code, code, message);
}
assert.equal(classifyE2EFailure(new Error("unrelated assertion")).category, "unknown");
assert.equal(classifyE2EFailure("fetch failed").confidence, "medium");
console.log("Playwright E2E failure classification: PASS");
