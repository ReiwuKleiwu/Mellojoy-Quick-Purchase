import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

function parseCsv(source) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') { field += '"'; index += 1; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") { row.push(field); field = ""; }
    else if (char === "\n") { row.push(field); if (row.some(value => value !== "")) rows.push(row); row = []; field = ""; }
    else if (char !== "\r") field += char;
  }
  if (quoted) throw new Error("CSV contains an unterminated quoted field");
  if (field !== "" || row.length) { row.push(field); if (row.some(value => value !== "")) rows.push(row); }
  const headers = rows.shift()?.map((value, index) => index === 0 ? value.replace(/^\uFEFF/, "") : value) || [];
  assert.ok(headers.includes("source") && headers.includes("at"), "CSV must include source and at columns");
  return rows.map(values => Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ""])));
}

const exports = [
  { path: "review-upload/mellojoy-performance-2026-12-11T03-03-12-041Z.csv", days: ["2026-12-09", "2026-12-10", "2026-12-11"] },
  { path: "review-upload/mellojoy-performance-2026-12-12T03-03-55-487Z.csv", days: ["2026-12-12"] },
  { path: "review-upload/mellojoy-performance-2026-12-13T03-58-26-253Z.csv", days: ["2026-12-13"] }
];

const privateInputDir = path.resolve(process.env.PRIVATE_REVIEW_UPLOAD_DIR || "review-upload");
const missingInputs = exports.filter(file => !fs.existsSync(path.join(privateInputDir, path.basename(file.path))));
if (missingInputs.length) {
  console.log("SKIP: historical performance baseline requires private CSV exports. Set PRIVATE_REVIEW_UPLOAD_DIR to an owner-controlled private directory to run it; raw exports are intentionally absent from this public repository.");
  process.exit(0);
}
const recordsByDay = new Map();
for (const file of exports) {
  const rows = parseCsv(fs.readFileSync(path.join(privateInputDir, path.basename(file.path)), "utf8"));
  for (const day of file.days) recordsByDay.set(day, rows.filter(row => row.at.startsWith(day)));
}
const days = ["2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"];
const summarize = values => {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return { n: sorted.length, medianMs: sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2, maxMs: sorted.at(-1), minMs: sorted[0] };
};

const successfulPurchaseSamples = [];
const checkoutArrivalSamples = [];
const perDay = [];
for (const day of days) {
  const rows = recordsByDay.get(day);
  const purchases = rows.filter(row => row.source === "purchase-flow" && Number(row.cartAddStatus) === 200 && Number(row.detectionToCartMs) > 0);
  for (const row of purchases) successfulPurchaseSamples.push({
    day, detectionToCartMs: Number(row.detectionToCartMs),
    batchCount: Number(row.batchCount || row.expectedBatchCount || 0), batchSkus: row.batchSkus || null
  });
  const arrivals = [...new Set(rows.filter(row => row.source === "checkout-progress" && Number(row.checkoutRequestToArrivalMs) > 0).map(row => Number(row.checkoutRequestToArrivalMs)))];
  for (const value of arrivals) checkoutArrivalSamples.push({ day, checkoutRequestToArrivalMs: value });
  perDay.push({ day, purchaseFlowRecords: rows.filter(row => row.source === "purchase-flow").length, successfulCartAddSamples: purchases.length, checkoutArrivalSamples: arrivals.length });
}

assert.deepEqual(successfulPurchaseSamples.map(row => [row.day, row.detectionToCartMs, row.batchCount]), [
  ["2026-12-09", 1487, 2], ["2026-12-10", 1452, 3], ["2026-12-13", 2052, 1]
], "historical successful cart-add samples must remain traceable to committed CSV evidence");
assert.deepEqual(checkoutArrivalSamples, [
  { day: "2026-12-09", checkoutRequestToArrivalMs: 17982 },
  { day: "2026-12-10", checkoutRequestToArrivalMs: 12542 },
  { day: "2026-12-13", checkoutRequestToArrivalMs: 6897 }
], "Checkout arrival samples must be deduplicated within each rolling export");

const ready = recordsByDay.get("2026-12-13").find(row => row.source === "checkout-progress" && Number(row.cartVerifiedToCheckoutReadyMs) === 891175);
assert.ok(ready, "12/13 post-arrival readiness interval must remain available");
assert.equal(Number(ready.checkoutRequestToArrivalMs), 6897);
assert.equal(ready.queueWaitMs, "", "unobserved queue time must not be inferred");
const endToEndSamples = [];
assert.equal(endToEndSamples.length, 0, "do not synthesize detection-to-Checkout arrival from independently scoped intervals");

const report = {
  perDay,
  historicalDetectionToCart: { samples: successfulPurchaseSamples, allRuns: summarize(successfulPurchaseSamples.map(row => row.detectionToCartMs)), comparability: "not-comparable: batch counts differ (2, 3, 1); one successful sample per condition" },
  checkoutRequestToArrival: { samples: checkoutArrivalSamples, allRuns: summarize(checkoutArrivalSamples.map(row => row.checkoutRequestToArrivalMs)), comparability: "not-comparable: different sale sessions/network conditions; one sample per date" },
  detectionToCheckoutEndToEnd: { samples: endToEndSamples, status: "not-measured", reason: "historical records do not provide a single same-session start/end pair with a directly comparable measurement boundary" },
  postArrivalReadiness: { cartVerifiedToCheckoutReadyMs: 891175, checkoutRequestToArrivalMs: 6897, queueWaitMs: null, treatment: "separate from detection-to-Checkout arrival KPI" }
};
console.log("Historical performance baseline audit: PASS");
console.log(JSON.stringify(report, null, 2));
