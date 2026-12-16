import {
  CHECKOUT_ARRIVAL_TARGET_MS,
  percentile,
  PURCHASE_FLOW_TIMING_PROFILES,
  simulateCurrentPurchaseFlow
} from "./purchase-flow-benchmark-utils.mjs";

const summary = values => ({
  p50: percentile(values, 0.5),
  p95: percentile(values, 0.95),
  max: Math.max(...values)
});
const format = values => {
  const stats = summary(values);
  return stats.p50.toFixed(1) + "/" + stats.p95.toFixed(1) + "/" + stats.max.toFixed(1);
};

console.log("現行購入経路 1/2/3商品別ベンチマーク（固定遅延・オフライン決定論モデル）");
console.log("1,000ms target = detection → Checkout document arrival only");
console.log("Checkout arrival → Shopify queue / hydration / UI ready is reported separately.");
console.log("Profile sample count per product count: " + PURCHASE_FLOW_TIMING_PROFILES.length);
console.log("Detection merge fixtures: immediate fresh source-pair=0ms; subsequent batch settle=650ms; initial source-pair fallback=1500ms.");
console.log("商品数 | n | arrival p50/p95/max(ms) | network wait p50/p95/max(ms) | extension internal p50/p95/max(ms) | JSON overlap p50/p95/max(ms) | JSON remaining-after-merge p50/p95/max(ms) | arrival→ready p50/p95/max(ms) | target hits");
for (const productCount of [1, 2, 3]) {
  const results = PURCHASE_FLOW_TIMING_PROFILES.map(profile =>
    simulateCurrentPurchaseFlow({ productCount, timings: profile.timings })
  );
  const arrivals = results.map(result => result.detectionToCheckoutArrivalMs);
  const network = results.map(result => result.networkWaitMs);
  const internal = results.map(result => result.extensionInternalMs);
  const overlaps = results.map(result => result.productJsonPrefetchOverlapMs);
  const remaining = results.map(result => result.productJsonPrefetchRemainingMs);
  const ready = results.map(result => result.checkoutArrivalToReadyMs);
  const hits = results.filter(result => result.withinArrivalTarget).length;
  console.log(
    productCount + " | " + results.length + " | " + format(arrivals) + " | " + format(network) + " | " +
    format(internal) + " | " + format(overlaps) + " | " + format(remaining) + " | " +
    format(ready) + " | " + hits + "/" + results.length
  );

  const stageNames = results[0].stages.map(stage => stage.name);
  console.log("  工程別 p50/p95/max(ms):");
  for (const stageName of stageNames) {
    const values = results.map(result =>
      result.stages.find(stage => stage.name === stageName).durationMs
    );
    console.log("  - " + stageName + ": " + format(values));
  }
  const preflightSavings = results.map(result => result.preflightParallelSavingsMs);
  console.log("  - preflight saving vs serial baseline + JSON after merge: " + format(preflightSavings));
}
console.log("Target: " + CHECKOUT_ARRIVAL_TARGET_MS + "ms (challenge target, not guaranteed SLA).");
console.log("Post-detection Product JSON GETs start during detection merge; empty-Cart baseline starts after the merged decision and overlaps any remaining JSON wait.");
console.log("One batched Cart Add POST; same-tab cart.js read-back and full Cart validation are mandatory.");
console.log("No order submission or payment stage is modeled or executed.");
console.log("All values are deterministic fixture assumptions, not live store/network measurements.");
