import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const context = { globalThis: null, JSON, Math, Number, String, Array, Object, Map, Set, RegExp, Error };
context.globalThis = context;
vm.runInNewContext(fs.readFileSync("extension/performance-log-utils.js", "utf8"), context);
const api = context.MellojoyPerformanceLogUtils;
const metric = (at, metrics) => ({ at, metrics });

assert.equal(api.NORMAL_LIMIT, 20000);
assert.equal(api.CRITICAL_LIMIT, 5000);
assert.equal(api.isCriticalMetric({ source: "product-json-fetch" }), true);
assert.equal(api.isCriticalMetric({ source: "cart-validation", cartVerified: true }), true);
assert.equal(api.isCriticalMetric({ source: "purchase-flow", batchSkus: ["A035"] }), true);
assert.equal(api.isCriticalMetric({ source: "ajax-product-json", error: "HTTP 404" }), true);
assert.equal(api.isCriticalMetric({ source: "poll-html", error: "Failed to fetch" }), true);
assert.equal(api.isCriticalMetric({ source: "page-comparison", event: "stock-state-change" }), true);
assert.equal(api.isCriticalMetric({ source: "page-comparison", event: "first-seen" }), false);
assert.equal(api.isCriticalMetric({ source: "poll-html", status: 200 }), false);

const legacy = [
  metric(1, { source: "poll-html", status: 200 }),
  metric(2, { source: "product-json-fetch", status: 404, error: "HTTP 404" }),
  metric(3, { source: "purchase-flow", batchSkus: ["A035"] })
];
const partitioned = api.partitionLegacyMetrics(legacy);
assert.equal(partitioned.performanceMetrics.length, 1, "通常ログは通常枠へ移行する");
assert.equal(partitioned.criticalPerformanceMetrics.length, 2, "重要ログは専用枠へ移行する");
assert.equal(partitioned.performanceMetricsSchemaVersion, 2);

const nextNormal = api.appendMetric(partitioned, metric(4, { source: "poll-html", status: 200 }));
assert.equal(nextNormal.performanceMetrics.length, 2);
assert.equal(nextNormal.criticalPerformanceMetrics.length, 2, "通常ログ追加で重要ログを押し出さない");
const nextCritical = api.appendMetric(nextNormal, metric(5, { source: "cart-validation", cartVerified: false }));
assert.equal(nextCritical.criticalPerformanceMetrics.length, 3);
assert.equal(nextCritical.performanceMetrics.length, 2);

const combined = api.mergeForExport(nextCritical);
assert.deepEqual(Array.from(combined, item => item.at), [1, 2, 3, 4, 5], "JSON/CSV出力用に両枠を時系列統合する");

const countFixture = Array.from({ length: api.NORMAL_LIMIT + 1 }, (_, i) => metric(i, { source: "poll-html" }));
const trimmedCount = api.trimBucket(countFixture, api.NORMAL_LIMIT, api.NORMAL_BYTE_LIMIT);
assert.equal(trimmedCount.records.length, api.NORMAL_LIMIT, "通常ログは最大20,000件");
assert.equal(trimmedCount.records[0].at, 1, "上限超過時は古い通常ログから削除する");

const large = metric(10, { source: "poll-html", payload: "x".repeat(1000) });
const trimmedBytes = api.trimBucket([large, large, large], 100, 2500);
assert.ok(trimmedBytes.bytes <= 2500, "件数だけでなく保存バイト数も制限する");
assert.ok(trimmedBytes.records.length < 3, "バイト上限超過時に古いレコードを整理する");

console.log("Performance log retention tests passed.");
