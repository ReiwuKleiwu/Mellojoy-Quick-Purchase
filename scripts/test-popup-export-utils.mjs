import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync("extension/popup-export-utils.js", "utf8");
const sandbox = {};
vm.runInNewContext(source, sandbox);
const utils = sandbox.MellojoyPopupExportUtils;
assert.ok(utils, "Popup export utility is exposed");
assert.equal(utils.quoteCsvCell('a,"b"'), '"a,""b"""');
assert.equal(utils.quoteCsvCell(null), '""');

const performanceCsv = utils.buildPerformanceCsv([{
  at: 0,
  metrics: { source: "page,comparison", status: "ready", reason: 'say "hello"', cartQuantity: 2,
    checkoutNavigationDispatchMs: 0, checkoutRequestToArrivalMs: null, stage: "queue-waiting",\n    queueMeasurementStatus: "complete", queueTimingClock: "performance.now", queueEnteredAt: 10, queueReleasedAt: 20,\n    checkoutPageArrivedAt: 5, checkoutReadyAt: 30, purchaseSessionStartedAt: 1,\n    queueWaitMonotonicMs: 10, checkoutReadyAfterQueueMonotonicMs: 10, queueWaitMs: 10,\n    checkoutReadyAfterQueueMs: 10, queueIndicator: "queue-ja", queueEstimateText: "約1分",\n    accessChallengeIndicator: "", checkoutPageTitle: "Checkout", checkoutPageRoute: "waiting-room",\n    type: "navigation-start", hostClass: "official", routeClass: "checkout", navigationTtfbMs: 0,
    domCollectMs: 3.25, domCardLinkAnalysisCount: 12, domCardLinkCacheHits: 8,
    domCardMetadataBuildCount: 4, domCardMetadataCacheHits: 6, domDetectedItemCount: 5,
    domMutationObservedAt: 4900, domScanStartedAt: 5010, domScanCompletedAt: 5020,
    domMutationToScanStartMs: 110, domMutationToScanCompleteMs: 120,
    domMutationToScanMs: 120, domMutationToDetectionDispatchMs: 1100,
    mutationRecordCount: 2, mutationTargetCount: 1, mutationAddedNodeCount: 3,
    duplicateSuppressedCount: 1, detectionDispatchAttemptCount: 3,
    productJsonRequestCount: 1, productJsonRetryCount: 0, productJsonHttpStatus: 200,
    productJsonFetchMs: 12, productJsonBodyReadParseMs: 4, productJsonSnapshotBuildMs: 2,
    productJsonImageAuditMs: 1, productJsonSnapshotSaveRoundTripMs: 6, productJsonTotalMs: 25,
    productJsonSnapshotQueueWaitMs: 1, productJsonSnapshotStorageReadMs: 1,
    productJsonSnapshotSanitizeMs: 0.5, productJsonSnapshotMergeMs: 0.5,
    productJsonSnapshotStorageWriteMs: 2, productJsonSnapshotBackgroundMs: 5,
    productJsonInFlightHandoffCount: 1,
    productJsonRawImagesFieldType: "array", productJsonRawImagesCount: 2,
    productJsonRawImageValueTypes: "string", productJsonRawImageHosts: "cdn.shopify.com",
    productJsonRawFeaturedImageType: "string", productJsonRawFeaturedImagePresent: true,
    productJsonRawFeaturedImageHost: "cdn.shopify.com", productJsonNormalizedImagesCount: 2,
    productJsonNormalizedFeaturedImagePresent: true, productJsonSnapshotSaveConfirmed: true,
    productJsonSanitizedImagesCount: 2, productJsonSanitizedFeaturedImagePresent: true,
    productJsonStoredImagesCount: 2, productJsonStoredFeaturedImagePresent: true }
}]);
assert.ok(performanceCsv.startsWith("\uFEFF"));
const performanceRows = performanceCsv.slice(1).split("\r\n");
assert.ok(performanceRows[0].startsWith("at,timestamp,source,status,"));
assert.ok(performanceRows[0].includes("requestHostClass") && performanceRows[0].includes("requestRouteClass") &&
  performanceRows[0].includes("responseHostClass") && performanceRows[0].includes("responseRouteClass") &&
  performanceRows[0].includes("responseBodyClass") && performanceRows[0].includes("responseBodyLength") &&
  performanceRows[0].includes("errorClass"), "秘密情報を含まないProduct JSON診断分類をCSVへ出力する");
assert.ok(!performanceRows[0].includes("requestUrl") && !performanceRows[0].includes("responseUrl") &&
  !performanceRows[0].includes("responseBodyPreview") && !performanceRows[0].includes("errorMessage"),
  "CSVヘッダーに生URL・レスポンス本文・例外メッセージを含めない");
assert.ok(performanceRows[0].includes("checkoutNavigationDispatchMs") && performanceRows[0].includes("checkoutRequestToArrivalMs") && performanceRows[0].includes("queueWaitMs") && performanceRows[0].includes("navigationTtfbMs"), "Checkout計測値をCSVへ出力する");
assert.ok(performanceRows[0].includes("stage") && performanceRows[0].includes("queueMeasurementStatus") &&
  performanceRows[0].includes("purchaseSessionStartedAt") && performanceRows[0].includes("queueEnteredAt") &&
  performanceRows[0].includes("queueReleasedAt") && performanceRows[0].includes("queueWaitMonotonicMs") &&
  performanceRows[0].includes("checkoutReadyAfterQueueMonotonicMs"),
  "P1-7のセッション識別・イベント段階・キュー計測完全性・単調時計の元データをCSVへ出力する");
assert.ok(performanceRows[0].includes("queueIndicator") && performanceRows[0].includes("queueEstimateText") &&
  performanceRows[0].includes("checkoutPageTitle") && performanceRows[0].includes("checkoutPageRoute") &&
  performanceRows[0].includes("type") && performanceRows[0].includes("hostClass") &&
  performanceRows[0].includes("routeClass"),
  "キュー診断とNavigation traceの分類をCSVへ出力する");
assert.ok(performanceRows[0].includes("productJsonRawImagesCount") &&
  performanceRows[0].includes("productJsonRawImageValueTypes") &&
  performanceRows[0].includes("productJsonRawImageHosts") &&
  performanceRows[0].includes("productJsonRawFeaturedImagePresent") &&
  performanceRows[0].includes("productJsonNormalizedImagesCount") &&
  performanceRows[0].includes("productJsonSnapshotSaveConfirmed") &&
  performanceRows[0].includes("productJsonSanitizedImagesCount") &&
  performanceRows[0].includes("productJsonStoredImagesCount"),
  "Product JSONの取得直後・正規化・保存後の画像件数とホストをCSVへ出力する");
assert.ok(performanceRows[0].includes("productJsonInFlightHandoffCount"),
  "Product JSONのin-flight handoff件数をCSVへ出力する");
assert.ok(performanceRows[0].includes("domCollectMs") && performanceRows[0].includes("domCardLinkAnalysisCount") &&
  performanceRows[0].includes("domCardLinkCacheHits") && performanceRows[0].includes("domCardMetadataBuildCount") &&
  performanceRows[0].includes("domCardMetadataCacheHits") && performanceRows[0].includes("domDetectedItemCount"),
  "DOM収集時間・キャッシュhit/missの根拠・検知件数をCSVへ出力する");
for (const field of [
  "domMutationObservedAt", "domScanStartedAt", "domScanCompletedAt",
  "domMutationToScanStartMs", "domMutationToScanCompleteMs", "domMutationToScanMs",
  "domMutationToDetectionDispatchMs", "mutationRecordCount", "mutationTargetCount", "mutationAddedNodeCount",
  "duplicateSuppressedCount", "detectionDispatchAttemptCount",
  "productJsonRequestCount", "productJsonRetryCount", "productJsonHttpStatus",
  "productJsonFetchMs", "productJsonBodyReadParseMs", "productJsonSnapshotBuildMs",
  "productJsonImageAuditMs", "productJsonSnapshotSaveRoundTripMs", "productJsonTotalMs",
  "productJsonSnapshotQueueWaitMs", "productJsonSnapshotStorageReadMs",
  "productJsonSnapshotSanitizeMs", "productJsonSnapshotMergeMs",
  "productJsonSnapshotStorageWriteMs", "productJsonSnapshotBackgroundMs"
]) {
  assert.ok(performanceRows[0].includes(field), field + "を性能CSVへ出力する");
}
function parseCsvRow(line) {
  const values = [];
  let value = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '"' && quoted && line[index + 1] === '"') {
      value += '"';
      index += 1;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (character === "," && !quoted) {
      values.push(value);
      value = "";
    } else {
      value += character;
    }
  }
  values.push(value);
  return values;
}
const checkoutColumns = parseCsvRow(performanceRows[0]);
const checkoutValues = parseCsvRow(performanceRows[1]);
assert.equal(checkoutValues[checkoutColumns.indexOf("checkoutNavigationDispatchMs")], "0", "実測0msをCSVに出力する");
assert.equal(checkoutValues[checkoutColumns.indexOf("checkoutRequestToArrivalMs")], "", "未計測nullをCSVの空欄にする");

assert.equal(checkoutValues[checkoutColumns.indexOf("stage")], "queue-waiting");
assert.equal(checkoutValues[checkoutColumns.indexOf("queueMeasurementStatus")], "complete");
assert.equal(checkoutValues[checkoutColumns.indexOf("purchaseSessionStartedAt")], "1");
assert.equal(checkoutValues[checkoutColumns.indexOf("queueEnteredAt")], "10");
assert.equal(checkoutValues[checkoutColumns.indexOf("queueReleasedAt")], "20");
assert.equal(checkoutValues[checkoutColumns.indexOf("queueWaitMonotonicMs")], "10");
assert.equal(checkoutValues[checkoutColumns.indexOf("checkoutReadyAfterQueueMonotonicMs")], "10");
assert.equal(checkoutValues[checkoutColumns.indexOf("type")], "navigation-start");
assert.equal(checkoutValues[checkoutColumns.indexOf("queueWaitMs")], "0", "実測待機0msをCSVに出力する");
assert.equal(checkoutValues[checkoutColumns.indexOf("navigationTtfbMs")], "0", "実測TTFB 0msをCSVに出力する");
assert.equal(checkoutValues[checkoutColumns.indexOf("productJsonInFlightHandoffCount")], "1",
  "Product JSONのin-flight handoff件数をCSVに出力する");
assert.equal(checkoutValues[checkoutColumns.indexOf("domCollectMs")], "3.25", "DOM収集時間をCSVに出力する");
assert.equal(checkoutValues[checkoutColumns.indexOf("domCardLinkAnalysisCount")], "12", "DOMカードリンク解析回数をCSVに出力する");
assert.equal(checkoutValues[checkoutColumns.indexOf("domCardLinkCacheHits")], "8", "DOMカードリンクcache hit数をCSVに出力する");
assert.equal(checkoutValues[checkoutColumns.indexOf("domCardMetadataBuildCount")], "4", "DOMカード情報生成回数をCSVに出力する");
assert.equal(checkoutValues[checkoutColumns.indexOf("domCardMetadataCacheHits")], "6", "DOMカード情報cache hit数をCSVに出力する");
assert.equal(checkoutValues[checkoutColumns.indexOf("domDetectedItemCount")], "5", "DOM検知件数をCSVに出力する");
for (const [field, expected] of Object.entries({
  domMutationObservedAt: "4900", domScanStartedAt: "5010", domScanCompletedAt: "5020",
  domMutationToScanStartMs: "110", domMutationToScanCompleteMs: "120",
  domMutationToScanMs: "120", domMutationToDetectionDispatchMs: "1100",
  mutationRecordCount: "2", mutationTargetCount: "1", mutationAddedNodeCount: "3",
  duplicateSuppressedCount: "1", detectionDispatchAttemptCount: "3",
  productJsonRequestCount: "1", productJsonHttpStatus: "200",
  productJsonFetchMs: "12", productJsonBodyReadParseMs: "4",
  productJsonSnapshotBuildMs: "2", productJsonImageAuditMs: "1",
  productJsonSnapshotSaveRoundTripMs: "6", productJsonTotalMs: "25",
  productJsonSnapshotQueueWaitMs: "1", productJsonSnapshotStorageReadMs: "1",
  productJsonSnapshotSanitizeMs: "0.5", productJsonSnapshotMergeMs: "0.5",
  productJsonSnapshotStorageWriteMs: "2", productJsonSnapshotBackgroundMs: "5"
})) {
  assert.equal(checkoutValues[checkoutColumns.indexOf(field)], expected, field + "をCSVへ出力する");
}
assert.equal(checkoutValues[checkoutColumns.indexOf("productJsonRawImagesFieldType")], "array");
assert.equal(checkoutValues[checkoutColumns.indexOf("productJsonRawImagesCount")], "2");
assert.equal(checkoutValues[checkoutColumns.indexOf("productJsonRawImageValueTypes")], "string");
assert.equal(checkoutValues[checkoutColumns.indexOf("productJsonRawImageHosts")], "cdn.shopify.com");
assert.equal(checkoutValues[checkoutColumns.indexOf("productJsonRawFeaturedImagePresent")], "true");
assert.equal(checkoutValues[checkoutColumns.indexOf("productJsonNormalizedImagesCount")], "2");
assert.equal(checkoutValues[checkoutColumns.indexOf("productJsonSnapshotSaveConfirmed")], "true");
assert.equal(checkoutValues[checkoutColumns.indexOf("productJsonStoredImagesCount")], "2");
assert.equal(checkoutValues[checkoutColumns.indexOf("productJsonStoredFeaturedImagePresent")], "true");
assert.ok(performanceRows[1].startsWith('"1970-01-01T00:00:00.000Z","0","page,comparison","ready",'));
assert.ok(performanceRows[1].includes('"say ""hello"""'));
assert.ok(performanceRows[1].includes(',"2",'));
assert.equal(utils.buildPerformanceCsv([]), "\uFEFF" + performanceRows[0]);

const auditCsv = utils.buildProductJsonAuditCsv([{
  code: "A001", name: "Name, with comma", classification: "proceedable",
  reason: 'reason "quoted"', availability: "available", matchMode: "variant-id",
  productTitle: "Product", handle: "product-handle", variantId: 123, sku: "A001", variantTitle: "Blue"
}, { code: "A002" }]);
assert.ok(auditCsv.startsWith("\uFEFF"));
const auditRows = auditCsv.slice(1).split("\r\n");
assert.equal(auditRows[0], "code,name,classification,reason,availability,matchMode,productTitle,handle,variantId,sku,variantTitle");
assert.equal(auditRows[1], '"A001","Name, with comma","proceedable","reason ""quoted""","available","variant-id","Product","product-handle","123","A001","Blue"');
assert.equal(auditRows[2], '"A002","","","","","","","","","",""');
assert.equal(utils.buildProductJsonAuditCsv([]), "\uFEFF" + auditRows[0]);
process.stdout.write("Popup CSV export utility tests passed\n");
