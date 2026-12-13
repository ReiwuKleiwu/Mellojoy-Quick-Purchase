import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const sandbox = { globalThis: {} };
vm.runInNewContext(fs.readFileSync("extension/purchase-flow-kpi-summary-utils.js", "utf8"), sandbox);
const summarize = sandbox.globalThis.MellojoyPurchaseFlowKpiSummaryUtils.summarizeCheckoutArrivalRows;
const rows = [
  { source: "checkout-progress", stage: "checkout-arrived", extensionVersion: "0.1.10", purchaseSessionStartedAt: "100", batchCount: "1", detectionToCheckoutMs: "1000" },
  { source: "checkout-progress", stage: "checkout-arrived", extensionVersion: "0.1.10", purchaseSessionStartedAt: "100", batchCount: "1", detectionToCheckoutMs: "1000" },
  { source: "checkout-progress", stage: "checkout-arrived", extensionVersion: "0.1.10", purchaseSessionStartedAt: "200", batchCount: "1", detectionToCheckoutMs: "1200" },
  { source: "checkout-progress", stage: "checkout-arrived", extensionVersion: "0.1.10", purchaseSessionStartedAt: "300", batchCount: "1", detectionToCheckoutMs: "1400" },
  { source: "checkout-progress", stage: "checkout-arrived", extensionVersion: "0.1.10", purchaseSessionStartedAt: "400", batchCount: "2", detectionToCheckoutMs: "2000" },
  { source: "checkout-progress", stage: "checkout-arrived", extensionVersion: "0.1.10", purchaseSessionStartedAt: "500", batchCount: "2", detectionToCheckoutMs: "3000" },
  { source: "checkout-progress", stage: "checkout-arrived", extensionVersion: "0.1.10", purchaseSessionStartedAt: "600", batchCount: "2", detectionToCheckoutMs: "4000" },
  { source: "checkout-progress", stage: "checkout-arrived", extensionVersion: "0.1.10", purchaseSessionStartedAt: "700", batchCount: "3", detectionToCheckoutMs: "5000" },
  { source: "checkout-progress", stage: "checkout-arrived", extensionVersion: "0.1.10", purchaseSessionStartedAt: "800", batchCount: "3", detectionToCheckoutMs: "6000" },
  { source: "checkout-progress", stage: "checkout-arrived", extensionVersion: "0.1.10", purchaseSessionStartedAt: "900", batchCount: "3", detectionToCheckoutMs: "7000" },
  { source: "checkout-progress", stage: "checkout-arrived", extensionVersion: "0.1.10", purchaseSessionStartedAt: "1000", batchCount: "1", detectionToCheckoutMs: "" },
  { source: "checkout-progress", stage: "checkout-arrived", extensionVersion: "0.1.10", purchaseSessionStartedAt: "1100", batchCount: "1", detectionToCheckoutMs: "1000" },
  { source: "checkout-progress", stage: "checkout-arrived", extensionVersion: "0.1.10", purchaseSessionStartedAt: "1100", batchCount: "2", detectionToCheckoutMs: "1000" },
  { source: "checkout-progress", stage: "queue-waiting", purchaseSessionStartedAt: "1200", batchCount: "1", detectionToCheckoutMs: "500" }
];
const result = summarize(rows);
assert.deepEqual(JSON.parse(JSON.stringify(result.groups["1"])), { sampleCount: 3, medianMs: 1200, maxMs: 1400, minMs: 1000 });
assert.deepEqual(JSON.parse(JSON.stringify(result.groups["2"])), { sampleCount: 3, medianMs: 3000, maxMs: 4000, minMs: 2000 });
assert.deepEqual(JSON.parse(JSON.stringify(result.groups["3"])), { sampleCount: 3, medianMs: 6000, maxMs: 7000, minMs: 5000 });
assert.equal(result.duplicateRows, 1);
assert.equal(result.incompleteRows, 1);
assert.equal(result.conflictingSessionsExcluded, 1);
assert.equal(result.sampleThresholdReached, true);
assert.deepEqual(JSON.parse(JSON.stringify(result.groups["1"].byVersion["0.1.10"])),
  { sampleCount: 3, medianMs: 1200, maxMs: 1400, minMs: 1000 });
assert.ok(result.comparabilityNote.includes("same sale date"));
console.log("Checkout KPI grouping and median/max summary tests: PASS");
