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
    checkoutNavigationDispatchMs: 0, checkoutRequestToArrivalMs: null, queueWaitMs: 0, navigationTtfbMs: 0,
    gapMs: 20017, expectedIntervalMs: 1000, delayBeyondIntervalMs: 19017, lastTickAt: 1000,
    sinceLastTickMs: 20017, isOwner: true, previousOwner: false, visibilityState: "visible", online: true,
    hasFocus: true, persisted: false, longTaskDurationMs: 1250, longTaskStartTime: 20,
    outageStartedAt: 5000, recoveredAt: 10500, recoveryDurationMs: 5500, failedAttempts: 2, recoveredStatus: 200,
    purchaseSessionStartedAt: 1000, extensionVersion: "0.1.11", batchCount: 2, detectionObservedAt: 900, candidateMatchedAt: 950,
    phase: "cart-readback-to-checkout-dispatch", cartAddRequestStartedAt: 1300,
    cartAddRequestCompletedAt: 1350, cartAddRequestMs: 50, backgroundMessageReceivedAt: 1550,
    purchaseQueueEnteredAt: 1550, purchaseQueueStartedAt: 1551, purchaseQueueWaitMs: 1,
    cartReadbackStartedAt: 1400, cartReadbackFetchStartedAt: 1401, cartReadbackFetchCompletedAt: 1425,
    cartReadbackCompletedAt: 1430, backgroundMessageSentAt: 1431, backgroundMessageLatencyMs: 1,
    cartReadbackFetchMs: 25, cartReadbackStartDelayMs: 100,
    cartValidationStartedAt: 1552, cartValidationCompletedAt: 1553, cartValidationMs: 1,
    sessionStorageReadStartedAt: 1550, sessionStorageReadCompletedAt: 1551, sessionStorageReadMs: 1,
    sessionStorageWriteStartedAt: 1554, sessionStorageWriteCompletedAt: 1556, sessionStorageWriteMs: 2,
    checkoutNavigationDispatchStartedAt: 1557, checkoutNavigationDispatchCompletedAt: 1559,
    checkoutNavigationDispatchMethod: "content-script-message", cartReadbackMode: "same-tab",
    stage: "queue-waiting", queueMeasurementStatus: "complete", queueTimingClock: "performance.now",
    queueEnteredAt: 1600, queueReleasedAt: 1700, checkoutReadyAt: 1800,
    queueWaitMonotonicMs: 100, checkoutReadyAfterQueueMonotonicMs: 100,
    queueIndicator: "queue-ja", queueEstimateText: "約1分", accessChallengeIndicator: "",
    checkoutPageRoute: "waiting-room", type: "navigation-start", hostClass: "official", routeClass: "checkout",
    cartAddCompletedAt: 1200, cartVerifiedAt: 1400, checkoutNavigationRequestedAt: 1450,
    checkoutPageArrivedAt: 1550, candidateAggregationMs: 50, detectionToCartAddCompletedMs: 300,
    cartAddToCartVerifiedMs: 200, detectionToCartMs: 500, cartVerifiedToCheckoutRequestMs: 50,
    detectionToCheckoutMs: 650, cartFetchMs: 25, candidateMatchingMs: 12,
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
    productJsonSnapshotQueueWaitMs: 7, productJsonPrefetchQueueWaitMs: 1, productJsonPrefetchFirstSeenToStartMs: 25,
    productJsonPrefetchPriorityRank: 1, productJsonPrefetchPrioritySelected: true,
    productJsonSnapshotStorageReadMs: 1,
    productJsonSnapshotSanitizeMs: 0.5, productJsonSnapshotMergeMs: 0.5,
    productJsonSnapshotStorageWriteMs: 2, productJsonSnapshotBackgroundMs: 5,
    productJsonInFlightHandoffCount: 1,
    productJsonPrefetchOverlapMs: 420, productJsonPrefetchRemainingMs: 35,
    productJsonRawImagesFieldType: "array", productJsonRawImagesCount: 2,
    productJsonRawImageValueTypes: "string", productJsonRawImageUrlFormats: "absolute-https", productJsonRawImageHosts: "cdn.shopify.com",
    productJsonRawFeaturedImageType: "string", productJsonRawFeaturedImagePresent: true, productJsonRawFeaturedImageFormat: "absolute-https",
    productJsonRawFeaturedImageHost: "cdn.shopify.com", productJsonNormalizedImagesCount: 2,
    productJsonNormalizedFeaturedImagePresent: true, productJsonSnapshotSaveConfirmed: true,
    productJsonSanitizedImagesCount: 2, productJsonSanitizedFeaturedImagePresent: true,
    productJsonStoredImagesCount: 2, productJsonStoredFeaturedImagePresent: true,
    pageStateExtractMs: 1.5, pageStateProductCount: 3, pageStateJsonScriptCount: 4,
    pageStateJsonScriptBytes: 12345, pageStateJsonParsedScriptCount: 1,
    pageStateJsonParseCacheHits: 3, pageStateJsonOversizeScriptCount: 0, pageStateJsonParseMs: 0.25 }
}]);
assert.ok(performanceCsv.startsWith("\uFEFF"));
const performanceRows = performanceCsv.slice(1).split("\r\n");
assert.ok(performanceRows[0].startsWith("at,timestamp,source,status,"));
assert.ok(performanceRows[0].includes("gapMs") && performanceRows[0].includes("expectedIntervalMs") &&
  performanceRows[0].includes("delayBeyondIntervalMs") && performanceRows[0].includes("lastTickAt") &&
  performanceRows[0].includes("visibilityState") && performanceRows[0].includes("online") &&
  performanceRows[0].includes("hasFocus") && performanceRows[0].includes("longTaskDurationMs") &&
  performanceRows[0].includes("recoveryDurationMs") && performanceRows[0].includes("failedAttempts"),
  "監視ループの遅延・ページ状態・Long TaskをCSVへ出力する");
assert.ok(performanceRows[0].includes("productJsonPrefetchOverlapMs") &&
  performanceRows[0].includes("productJsonPrefetchRemainingMs"),
  "検知後Product JSONのmerge待ちoverlapとmerge後残時間をCSVへ出力する");
assert.ok(performanceRows[0].includes("requestHostClass") && performanceRows[0].includes("requestRouteClass") &&
  performanceRows[0].includes("responseHostClass") && performanceRows[0].includes("responseRouteClass") &&
  performanceRows[0].includes("responseBodyClass") && performanceRows[0].includes("responseBodyLength") &&
  performanceRows[0].includes("errorClass"), "秘密情報を含まないProduct JSON診断分類をCSVへ出力する");
assert.ok(!performanceRows[0].includes("requestUrl") && !performanceRows[0].includes("responseUrl") &&
  !performanceRows[0].includes("responseBodyPreview") && !performanceRows[0].includes("errorMessage"),
  "CSVヘッダーに生URL・レスポンス本文・例外メッセージを含めない");
assert.ok(performanceRows[0].includes("checkoutNavigationDispatchMs") && performanceRows[0].includes("checkoutRequestToArrivalMs") && performanceRows[0].includes("queueWaitMs") && performanceRows[0].includes("navigationTtfbMs"), "Checkout計測値をCSVへ出力する");
for (const field of [
  "phase", "cartAddRequestStartedAt", "cartAddRequestCompletedAt", "cartAddRequestMs",
  "backgroundMessageReceivedAt", "purchaseQueueEnteredAt", "purchaseQueueStartedAt",
  "purchaseQueueWaitMs", "cartReadbackStartedAt", "cartReadbackFetchStartedAt",
  "cartReadbackFetchCompletedAt", "cartReadbackCompletedAt", "backgroundMessageSentAt",
  "backgroundMessageLatencyMs", "cartReadbackFetchMs", "cartReadbackStartDelayMs",
  "cartValidationStartedAt", "cartValidationCompletedAt", "cartValidationMs",
  "sessionStorageReadStartedAt", "sessionStorageReadCompletedAt", "sessionStorageReadMs",
  "sessionStorageWriteStartedAt", "sessionStorageWriteCompletedAt", "sessionStorageWriteMs",
  "checkoutNavigationDispatchStartedAt", "checkoutNavigationDispatchCompletedAt",
  "checkoutNavigationDispatchMethod", "cartReadbackMode"
]) {
  assert.ok(performanceRows[0].includes(field), "P0-B工程計測 " + field + " をCSVへ出力する");
}
assert.ok(performanceRows[0].includes("purchaseSessionStartedAt") &&
  performanceRows[0].includes("candidateAggregationMs") &&
  performanceRows[0].includes("detectionToCheckoutMs") &&
  performanceRows[0].includes("cartAddToCartVerifiedMs") &&
  performanceRows[0].includes("cartVerifiedToCheckoutRequestMs"),
  "同一購入セッションの検知からCheckout到達までの工程と合計時間をCSVへ出力する");
assert.ok(performanceRows[0].includes("productJsonRawImagesCount") &&
  performanceRows[0].includes("productJsonRawImageValueTypes") &&
  performanceRows[0].includes("productJsonRawImageUrlFormats") &&
  performanceRows[0].includes("productJsonRawFeaturedImageFormat") &&
  performanceRows[0].includes("productJsonRawImageHosts") &&
  performanceRows[0].includes("productJsonRawFeaturedImagePresent") &&
  performanceRows[0].includes("productJsonNormalizedImagesCount") &&
  performanceRows[0].includes("productJsonSnapshotSaveConfirmed") &&
  performanceRows[0].includes("productJsonSanitizedImagesCount") &&
  performanceRows[0].includes("productJsonStoredImagesCount"),
  "Product JSONの取得直後・正規化・保存後の画像件数とホストをCSVへ出力する");
assert.ok(performanceRows[0].includes("productJsonPrefetchFirstSeenToStartMs") &&
  performanceRows[0].includes("productJsonPrefetchPriorityRank") &&
  performanceRows[0].includes("productJsonPrefetchPrioritySelected"),
  "選択商品Product JSON先読みの開始遅延・優先順位をCSVへ出力する");
assert.ok(performanceRows[0].includes("checkoutFormCount") &&
  performanceRows[0].includes("checkoutVisibleFormCount") &&
  performanceRows[0].includes("checkoutIframeCount") &&
  performanceRows[0].includes("checkoutStructureSignature"),
  "Checkoutフォーム・iframe・DOM構造変化の診断値をCSVへ出力する");
assert.ok(performanceRows[0].includes("checkoutNavigationMethod") &&
  performanceRows[0].includes("checkoutNavigationStartedAt") &&
  performanceRows[0].includes("checkoutNavigationCommittedAt") &&
  performanceRows[0].includes("checkoutNavigationCompletedAt") &&
  performanceRows[0].includes("checkoutNavigationRedirectCount"),
  "Checkout要求・redirect・document commit/completeの工程をCSVへ出力する");
assert.ok(performanceRows[0].includes("productJsonInFlightHandoffCount"),
  "Product JSONのin-flight handoff件数をCSVへ出力する");
assert.ok(performanceRows[0].includes("pageStateJsonScriptCount") &&
  performanceRows[0].includes("pageStateJsonScriptBytes") &&
  performanceRows[0].includes("pageStateJsonParsedScriptCount") &&
  performanceRows[0].includes("pageStateJsonParseCacheHits") &&
  performanceRows[0].includes("pageStateJsonOversizeScriptCount") &&
  performanceRows[0].includes("pageStateJsonParseMs"),
  "page bridgeのJSON対象サイズ・parse回数・cache hit・parse時間をCSVへ出力する");
assert.ok(performanceRows[1].includes('"12345"') && performanceRows[1].includes('"0.25"'),
  "Page BridgeのUTF-8 bytesとparse時間の実測値をCSV行へ出力する");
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
  "productJsonPrefetchQueueWaitMs", "productJsonSnapshotStorageReadMs",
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
assert.equal(new Set(checkoutColumns).size, checkoutColumns.length,
  "性能CSVヘッダーはすべて一意で、同名列による値の取り違えがない");
const checkoutValues = parseCsvRow(performanceRows[1]);
assert.equal(checkoutValues[checkoutColumns.indexOf("checkoutNavigationDispatchMs")], "0", "実測0msをCSVに出力する");
assert.equal(checkoutValues[checkoutColumns.indexOf("checkoutRequestToArrivalMs")], "", "未計測nullをCSVの空欄にする");
assert.equal(checkoutValues[checkoutColumns.indexOf("queueWaitMs")], "0", "実測待機0msをCSVに出力する");
assert.equal(checkoutValues[checkoutColumns.indexOf("navigationTtfbMs")], "0", "実測TTFB 0msをCSVに出力する");
assert.equal(checkoutValues[checkoutColumns.indexOf("purchaseSessionStartedAt")], "1000");
for (const [field, expected] of Object.entries({
  phase: "cart-readback-to-checkout-dispatch", cartAddRequestStartedAt: "1300",
  cartAddRequestCompletedAt: "1350", cartAddRequestMs: "50", purchaseQueueWaitMs: "1",
  cartReadbackFetchMs: "25", cartReadbackStartDelayMs: "100", cartValidationMs: "1",
  sessionStorageReadMs: "1", sessionStorageWriteMs: "2",
  checkoutNavigationDispatchMs: "0", checkoutNavigationDispatchMethod: "content-script-message",
  cartReadbackMode: "same-tab"
})) {
  assert.equal(checkoutValues[checkoutColumns.indexOf(field)], expected, field + "の値をCSVへ出力する");
}
assert.equal(checkoutValues[checkoutColumns.indexOf("stage")], "queue-waiting");
assert.equal(checkoutValues[checkoutColumns.indexOf("queueMeasurementStatus")], "complete");
assert.equal(checkoutValues[checkoutColumns.indexOf("queueTimingClock")], "performance.now");
assert.equal(checkoutValues[checkoutColumns.indexOf("queueEnteredAt")], "1600");
assert.equal(checkoutValues[checkoutColumns.indexOf("queueReleasedAt")], "1700");
assert.equal(checkoutValues[checkoutColumns.indexOf("checkoutReadyAt")], "1800");
assert.equal(checkoutValues[checkoutColumns.indexOf("queueWaitMonotonicMs")], "100");
assert.equal(checkoutValues[checkoutColumns.indexOf("checkoutReadyAfterQueueMonotonicMs")], "100");
assert.equal(checkoutValues[checkoutColumns.indexOf("queueIndicator")], "queue-ja");
assert.equal(checkoutValues[checkoutColumns.indexOf("queueEstimateText")], "約1分");
assert.equal(checkoutValues[checkoutColumns.indexOf("checkoutPageRoute")], "waiting-room");
assert.equal(checkoutValues[checkoutColumns.indexOf("type")], "navigation-start");
assert.equal(checkoutValues[checkoutColumns.indexOf("hostClass")], "official");
assert.equal(checkoutValues[checkoutColumns.indexOf("routeClass")], "checkout");
assert.equal(checkoutValues[checkoutColumns.indexOf("extensionVersion")], "0.1.11");
assert.equal(checkoutValues[checkoutColumns.indexOf("gapMs")], "20017");
assert.equal(checkoutValues[checkoutColumns.indexOf("delayBeyondIntervalMs")], "19017");
assert.equal(checkoutValues[checkoutColumns.indexOf("visibilityState")], "visible");
assert.equal(checkoutValues[checkoutColumns.indexOf("online")], "true");
assert.equal(checkoutValues[checkoutColumns.indexOf("longTaskDurationMs")], "1250");
assert.equal(checkoutValues[checkoutColumns.indexOf("recoveryDurationMs")], "5500");
assert.equal(checkoutValues[checkoutColumns.indexOf("failedAttempts")], "2");
assert.equal(checkoutValues[checkoutColumns.indexOf("recoveredStatus")], "200");
assert.equal(checkoutValues[checkoutColumns.indexOf("detectionToCheckoutMs")], "650");
assert.equal(checkoutValues[checkoutColumns.indexOf("candidateAggregationMs")], "50");
assert.equal(checkoutValues[checkoutColumns.indexOf("cartAddToCartVerifiedMs")], "200");
assert.equal(checkoutValues[checkoutColumns.indexOf("batchCount")], "2");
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
  productJsonPrefetchQueueWaitMs: "1", productJsonSnapshotStorageReadMs: "1",
  productJsonSnapshotSanitizeMs: "0.5", productJsonSnapshotMergeMs: "0.5",
  productJsonSnapshotStorageWriteMs: "2", productJsonSnapshotBackgroundMs: "5"
})) {
  assert.equal(checkoutValues[checkoutColumns.indexOf(field)], expected, field + "をCSVへ出力する");
}
assert.equal(checkoutValues[checkoutColumns.indexOf("productJsonRawImagesFieldType")], "array");
assert.equal(checkoutValues[checkoutColumns.indexOf("productJsonRawImagesCount")], "2");
assert.equal(checkoutValues[checkoutColumns.indexOf("productJsonRawImageValueTypes")], "string");
assert.equal(checkoutValues[checkoutColumns.indexOf("productJsonRawImageUrlFormats")], "absolute-https");
assert.equal(checkoutValues[checkoutColumns.indexOf("productJsonRawFeaturedImageFormat")], "absolute-https");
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
