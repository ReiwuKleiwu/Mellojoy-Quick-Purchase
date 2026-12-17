import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const privateInputDir = path.resolve(process.env.PRIVATE_REVIEW_UPLOAD_DIR || "review-upload");
const readText = file => fs.readFileSync(path.join(privateInputDir, path.basename(file)), "utf8");

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      if (row.some(value => value !== "")) rows.push(row);
      row = [];
      field = "";
    } else if (char !== "\r") {
      field += char;
    }
  }
  if (quoted) throw new Error("CSV contains an unterminated quoted field");
  if (field !== "" || row.length) {
    row.push(field);
    if (row.some(value => value !== "")) rows.push(row);
  }
  const headers = rows.shift()?.map((value, index) => index === 0 ? value.replace(/^\uFEFF/, "") : value) || [];
  assert.ok(headers.length > 0, "performance CSV must have a header");
  return rows.map(values => Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ""])));
}

const jsonPath = "review-upload/mellojoy-performance-2026-12-13T03-09-24-387Z.json";
const firstCsvPath = "review-upload/mellojoy-performance-2026-12-13T03-09-27-763Z.csv";
const latestCsvPath = "review-upload/mellojoy-performance-2026-12-13T03-58-26-253Z.csv";
const requiredInputs = [jsonPath, firstCsvPath, latestCsvPath];
const missingInputs = requiredInputs.filter(file => !fs.existsSync(path.join(privateInputDir, path.basename(file))));
if (missingInputs.length) {
  console.log("SKIP: historical 2026-12-13 runtime-log audit requires private exports. Set PRIVATE_REVIEW_UPLOAD_DIR to an owner-controlled private directory to run it; raw exports are intentionally absent from this public repository.");
  process.exit(0);
}
const performanceJson = JSON.parse(readText(jsonPath));
const firstCsv = parseCsv(readText(firstCsvPath));
const latestCsv = parseCsv(readText(latestCsvPath));

assert.equal(performanceJson.recordCount, 1978);
assert.equal(performanceJson.records.length, 1978);
assert.equal(firstCsv.length, 1978);
assert.equal(latestCsv.length, 1976);
assert.ok(performanceJson.exportedAt < "2026-12-13T03:10:00.000Z");
assert.ok(latestCsvPath.includes("03-58-26"), "later CSV must be treated as the final rolling-log snapshot, not appended to the earlier export");

const pollSources = ["poll-html", "page-comparison-poll", "page-comparison", "merged-detection"];
const expectedLastAt = {
  "poll-html": "2026-12-13T03:00:19.189Z",
  "page-comparison-poll": "2026-12-13T03:00:18.825Z",
  "page-comparison": "2026-12-13T03:00:19.775Z",
  "merged-detection": "2026-12-13T03:00:20.651Z"
};
for (const source of pollSources) {
  const records = latestCsv.filter(row => row.source === source);
  assert.ok(records.length > 0, source + " records must exist");
  const lastAt = records.reduce((latest, row) => row.at > latest ? row.at : latest, "");
  assert.equal(lastAt, expectedLastAt[source], source + " final observed record must match the runtime analysis");
  assert.ok(lastAt < "2026-12-13T03:10:00.000Z", source + " must have no polling record after 12:10 JST");
}

const purchase = latestCsv.find(row => row.source === "purchase-flow" && String(row.batchSkus || "").split(";").includes("A032"));
assert.ok(purchase, "A032 purchase-flow record must exist");
assert.equal(Number(purchase.detectionToCartMs), 2052);
assert.equal(Number(purchase.cartAddStatus), 200);
assert.equal(Number(purchase.cartAddResponseItems), 1);

const cartReadback = latestCsv.find(row => row.source === "cart-validation" && row.cartVerified === "true");
assert.ok(cartReadback, "verified cart read-back record must exist");
assert.equal(Number(cartReadback.cartItemCount), 1);

const ready = latestCsv.find(row =>
  row.source === "checkout-progress" &&
  Number(row.cartVerifiedToCheckoutReadyMs) === 891175
);
assert.ok(ready, "the 891.175-second checkout readiness record must exist");
assert.equal(Number(ready.checkoutPreparationMs), 0);
assert.equal(Number(ready.checkoutRequestToArrivalMs), 6897);
assert.equal(ready.queueWaitMs, "", "unobserved queue wait must remain blank/null, not be inferred");
assert.equal(ready.checkoutReadyAfterQueueMs, "", "no queue-release event means no queue-to-ready duration");
assert.equal(Number(ready.navigationLoadEventEndMs), 1065.5);
assert.equal(Number(ready.checkoutObserverCallbackCount), 91);
assert.equal(Number(ready.checkoutObserverRecordCount), 704);
assert.equal(Number(ready.checkoutObserverInspectCount), 89);
assert.equal(Number(ready.checkoutObserverTextReadMs), 80.50000023841858);
assert.equal(Number(ready.checkoutObserverInspectElapsedMs), 8);

const pageArrivalToReadyMs = Number(ready.cartVerifiedToCheckoutReadyMs) - Number(ready.checkoutRequestToArrivalMs);
assert.equal(pageArrivalToReadyMs, 884278);
assert.equal(Number(ready.observedAt), 1797131713623);

const summary = {
  jsonRecords: performanceJson.records.length,
  firstCsvRows: firstCsv.length,
  latestRollingCsvRows: latestCsv.length,
  finalPollAt: expectedLastAt,
  a032DetectionToCartMs: Number(purchase.detectionToCartMs),
  checkoutRequestToArrivalMs: Number(ready.checkoutRequestToArrivalMs),
  cartVerifiedToCheckoutReadyMs: Number(ready.cartVerifiedToCheckoutReadyMs),
  pageArrivalToReadyMs,
  checkoutPreparationMs: Number(ready.checkoutPreparationMs),
  queueWaitMs: ready.queueWaitMs || null,
  checkoutReadyAfterQueueMs: ready.checkoutReadyAfterQueueMs || null,
  navigationLoadEventEndMs: Number(ready.navigationLoadEventEndMs),
  orderSubmissionAndPaymentIncluded: false
};
console.log("2026-12-13 runtime performance log audit: PASS");
console.log(JSON.stringify(summary, null, 2));
