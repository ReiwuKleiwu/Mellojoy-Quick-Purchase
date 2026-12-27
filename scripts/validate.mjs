import fs from "node:fs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const packageManifest = JSON.parse(fs.readFileSync("package.json", "utf8"));
const packageLock = JSON.parse(fs.readFileSync("package-lock.json", "utf8"));
assert.equal(packageManifest.type, "module", "Node.jsのテストスクリプトはES Modulesとして実行すること");
assert.equal(packageManifest.engines?.node, ">=24 <25", "Node.js 24を開発・CIの基準にすること");
assert.match(packageManifest.devDependencies?.playwright || "", /^\d+\.\d+\.\d+$/, "Playwrightのバージョンをexact pinすること");
assert.equal(packageLock.lockfileVersion, 3, "npm lockfile v3を使用すること");
assert.equal(packageLock.packages?.["node_modules/playwright"]?.version, packageManifest.devDependencies.playwright,
  "package-lockのPlaywright版がpackage.jsonと一致すること");
assert.equal(packageLock.packages?.["node_modules/playwright-core"]?.version, packageManifest.devDependencies.playwright,
  "package-lockのPlaywright Core版がPlaywrightと一致すること");
const manifest = JSON.parse(fs.readFileSync("extension/manifest.json", "utf8"));
const catalog = JSON.parse(fs.readFileSync("extension/catalog.json", "utf8"));
const productCatalogDoc = fs.readFileSync("docs/product-catalog.md", "utf8");
const background = fs.readFileSync("extension/background.js", "utf8");
const backgroundMonitorOwnershipUtils = fs.readFileSync("extension/background-monitor-ownership-utils.js", "utf8");
const purchaseSessionQueueUtils = fs.readFileSync("extension/purchase-session-queue-utils.js", "utf8");
const cartAddUncertaintyUtils = fs.readFileSync("extension/cart-add-uncertainty-utils.js", "utf8");
const cartValidationUtils = fs.readFileSync("extension/cart-validation-utils.js", "utf8");
const contentScript = fs.readFileSync("extension/content.js", "utf8");
const preflightScript = fs.readFileSync("extension/batch-purchase-preflight-utils.js", "utf8");
const purchasePreflightHandoffUtils = fs.readFileSync("extension/purchase-preflight-handoff-utils.js", "utf8");
const detectionDispatchUtils = fs.readFileSync("extension/detection-dispatch-utils.js", "utf8");
const detectionAggregationUtils = fs.readFileSync("extension/detection-aggregation-utils.js", "utf8");
const domProductCollectorScript = fs.readFileSync("extension/dom-product-collector.js", "utf8");
const domProductIdentityTest = fs.readFileSync("scripts/test-dom-product-identity.mjs", "utf8");
const domProductCollectorAdapterScript = fs.readFileSync("extension/dom-product-collector-adapter.js", "utf8");
const monitorControlUtils = fs.readFileSync("extension/monitor-control-utils.js", "utf8");
const domMutationObserverScript = fs.readFileSync("extension/dom-mutation-observer.js", "utf8");
const domScanSchedulerScript = fs.readFileSync("extension/dom-scan-scheduler.js", "utf8");
const domScanExecutorScript = fs.readFileSync("extension/dom-scan-executor.js", "utf8");
const checkoutProgressScript = fs.readFileSync("extension/checkout-progress.js", "utf8");
const checkoutTimingUtils = fs.readFileSync("extension/checkout-timing-utils.js", "utf8");
const productIdentityUtils = fs.readFileSync("extension/product-identity-utils.js", "utf8");
const purchaseDecisionUtils = fs.readFileSync("extension/purchase-decision-utils.js", "utf8");
const backgroundDetectionDecisionUtils = fs.readFileSync("extension/background-detection-decision-utils.js", "utf8");
const productJsonDiagnostics = fs.readFileSync("extension/product-json-diagnostics.js", "utf8");
const productJsonSnapshotUtils = fs.readFileSync("extension/product-json-snapshot-utils.js", "utf8");
const productJsonCollectionUtils = fs.readFileSync("extension/product-json-collection-utils.js", "utf8");
const orderOutcomeUtils = fs.readFileSync("extension/order-outcome-utils.js", "utf8");
const pollingHttpCacheScript = fs.readFileSync("extension/polling-http-cache-utils.js", "utf8");
const productPageHtmlUtils = fs.readFileSync("extension/product-page-html-utils.js", "utf8");
const purchaseNetworkUtils = fs.readFileSync("extension/purchase-network-utils.js", "utf8");
const shopifyUrlUtilsScript = fs.readFileSync("extension/shopify-url-utils.js", "utf8");
assert.ok(purchaseDecisionUtils.includes("function selectPriorityCandidates") &&
  purchaseDecisionUtils.includes("variant-sold-out") &&
  purchaseDecisionUtils.includes("inventoryVerified !== true"), "売り切れだけを飛ばし、在庫不明・未検証候補は一括投入を止めること");
assert.ok(manifest.content_scripts.some(item => item.js?.includes("cart-add-uncertainty-utils.js") &&
  item.js.indexOf("cart-add-uncertainty-utils.js") < item.js.indexOf("content.js")) &&
  background.includes('"cart-add-uncertainty-utils.js"') &&
  cartAddUncertaintyUtils.includes("function canBegin") &&
  cartAddUncertaintyUtils.includes("function canResolveByCartVerification") &&
  contentScript.includes('type: "CART_ADD_ATTEMPT_BEGIN"') &&
  background.includes('message?.type === "CART_ADD_ATTEMPT_BEGIN"') &&
  background.includes("markCartAddAttemptUncertainForSession") &&
  background.includes("clearCartAddAttemptLockAfterVerifiedCart") &&
  background.includes("confirmCartAddUncertain === true"),
  "カート追加POST前に永続ロックを保存し、全カート照合または明示確認まで再POSTを禁止すること");
assert.ok(preflightScript.includes("selectPriorityCandidates") &&
  preflightScript.includes("productAvailability: product.available") &&
  preflightScript.includes("variantAvailability: variant.available"), "商品全体と選択Variantの在庫状態を優先候補判定へ渡すこと");
const pollingContentScripts = manifest.content_scripts.find(item => item.js?.includes("content.js"))?.js || [];
assert.ok(pollingContentScripts.indexOf("polling-http-cache-utils.js") >= 0 &&
  pollingContentScripts.indexOf("polling-http-cache-utils.js") < pollingContentScripts.indexOf("content.js") &&
  pollingHttpCacheScript.includes("function createValidatorCache") &&
  fs.readFileSync("scripts/test-polling-http-cache.mjs", "utf8").includes("response.status === 304"),
  "HTML poll validator cache utility is loaded before content.js and covered by offline tests");
execFileSync(process.execPath, ["scripts/test-polling-http-cache.mjs"], { stdio: "inherit" });
execFileSync(process.execPath, ["scripts/test-monitor-loop-diagnostics.mjs"], { stdio: "inherit" });
const purchaseContentScript = manifest.content_scripts.find(item => item.js?.includes("content.js"));
assert.ok(purchaseContentScript &&
  purchaseContentScript.js.indexOf("batch-purchase-preflight-utils.js") >= 0 &&
  purchaseContentScript.js.indexOf("batch-purchase-preflight-utils.js") < purchaseContentScript.js.indexOf("purchase-preflight-handoff-utils.js") &&
  purchaseContentScript.js.indexOf("purchase-preflight-handoff-utils.js") < purchaseContentScript.js.indexOf("content.js") &&
  contentScript.includes("globalThis.MellojoyBatchPurchasePreflight.prepare") &&
  preflightScript.includes("global.MellojoyBatchPurchasePreflight = Object.freeze({ prepare })") &&
  purchasePreflightHandoffUtils.includes("function canHandoff"),
  "購入前読み取り処理を独立モジュールとしてcontent.jsより先に読み込むこと");
assert.ok(
  contentScript.includes("startPostDetectionProductJsonPreflight(items, observedAt, dispatchMetrics)") &&
  contentScript.includes("preparePostDetectionProductJsonHandoff") &&
  contentScript.includes("invalidateMonitorRequests({ preservePostDetectionProductJsonByHandle: postDetectionHandoff })") &&
  preflightScript.includes("postDetectionProductJsonByHandle?.get(handle)") &&
  preflightScript.includes("requestStartedWallAt >= detectedAt") &&
  preflightScript.includes("fetchedAt >= detectedAt") &&
  backgroundDetectionDecisionUtils.includes("match.page.firstDetectedAt || match.page.detectedAt") &&
  detectionAggregationUtils.includes("firstDetectedAt"),
  "購入候補の最初のraw detection後に開始したProduct JSONだけをmerge後の購入preflightへhandoffすること");
execFileSync(process.execPath, ["scripts/test-purchase-preflight-handoff.mjs"], { stdio: "inherit" });
execFileSync(process.execPath, ["scripts/test-purchase-network.mjs"], { stdio: "inherit" });
execFileSync(process.execPath, ["scripts/test-product-json-overlap.mjs"], { stdio: "inherit" });

assert.ok(preflightScript.includes("^(?:A|B|D|Z)\\d{3}") &&
  !preflightScript.includes("A|D|Z") &&
  !preflightScript.includes("cart/add.js") &&
  !preflightScript.includes('method: "POST"') &&
  contentScript.includes('fetch(shopifyAjaxPath("cart/add.js")'),
  "PreflightはA/B/D/Zの商品を読み取り専用で照合し、カート追加POSTはContent Scriptに残すこと");
assert.ok(contentScript.includes("manualCancelRequested") &&
  contentScript.includes("preflightController.abort()") &&
  contentScript.includes("monitorRequestGate.begin(purchaseGeneration)") &&
  preflightScript.includes("assertPurchaseGeneration();"),
  "購入世代・手動キャンセルの制御を維持すること");
assert.ok(purchaseContentScript &&
  purchaseContentScript.js.indexOf("purchase-decision-utils.js") >= 0 &&
  purchaseContentScript.js.indexOf("purchase-decision-utils.js") < purchaseContentScript.js.indexOf("content.js"),
  "購入判定ユーティリティをcontent.jsより先に読み込むこと");
assert.ok(purchaseContentScript.js.indexOf("monitor-control-utils.js") >= 0 &&
  purchaseContentScript.js.indexOf("monitor-control-utils.js") < purchaseContentScript.js.indexOf("content.js") &&
  monitorControlUtils.includes("function createMonitorControl") &&
  contentScript.includes("monitorControl.startPolling") &&
  contentScript.includes("monitorControl.replaceState") &&
  contentScript.includes("monitorControl.updateState") &&
  contentScript.includes("MellojoyMonitorControlUtils.isMonitoringActive") &&
  !contentScript.includes("setInterval(() =>"),
  "監視状態・所有権・1秒タイマーを先行ロードする制御モジュールへ委譲すること");
const monitorNetworkUtils = fs.readFileSync("extension/monitor-network-utils.js", "utf8");
const monitorPollingStateUtils = fs.readFileSync("extension/monitor-polling-state-utils.js", "utf8");
const productJsonPrefetchCacheUtils = fs.readFileSync("extension/product-json-prefetch-cache-utils.js", "utf8");
assert.ok(purchaseNetworkUtils.includes("fetchReadWithRetry") &&
  purchaseNetworkUtils.includes("isRetryableStatus") &&
  purchaseNetworkUtils.includes("maxAttempts"), "購入前の読み取りGETに上限付き一時障害リトライを実装すること");
assert.ok(preflightScript.includes("MellojoyPurchaseNetwork.fetchReadWithRetry") &&
  preflightScript.includes("response.status === 404") &&
  preflightScript.includes("productJsonRetryCount"), "Product JSON/HTML GETの再試行・404区別・再試行回数記録を行うこと");
assert.ok(contentScript.includes("monitorRequestGate.begin(purchaseGeneration)") &&
  contentScript.includes("monitor-generation-changed") &&
  contentScript.includes("assertPurchaseGeneration();"), "監視世代変更時に購入前GETとカートPOST前処理を中止すること");
assert.ok(contentScript.includes("(purchaseSessionChanged && !purchaseBusy)"),
  "購入中のセッション進行更新で購入前通信を誤って中断しないこと");
const pageBridge = fs.readFileSync("extension/page-bridge.js", "utf8");
const pageStateUtils = fs.readFileSync("extension/page-state-utils.js", "utf8");
const popupScript = fs.readFileSync("extension/popup.js", "utf8");
const popupStateUtils = fs.readFileSync("extension/popup-state-utils.js", "utf8");
const popupExportUtils = fs.readFileSync("extension/popup-export-utils.js", "utf8");
const popupCommunicationUI = fs.readFileSync("extension/popup-communication-ui.js", "utf8");
const popupSeriesUI = fs.readFileSync("extension/popup-series-ui.js", "utf8");
const popupSeriesStorageUtils = fs.readFileSync("extension/popup-series-storage-utils.js", "utf8");
const popupImageLibraryUI = fs.readFileSync("extension/popup-image-library-ui.js", "utf8");
const popupImageLibraryStorageUtils = fs.readFileSync("extension/popup-image-library-storage-utils.js", "utf8");
const popupDiscoveryViewUtils = fs.readFileSync("extension/popup-discovery-view-utils.js", "utf8");
const popupDiscoveryUtils = fs.readFileSync("extension/popup-discovery-utils.js", "utf8");
const popupDiscoveryUI = fs.readFileSync("extension/popup-discovery-ui.js", "utf8");
const popupDiscoveryStorageUtils = fs.readFileSync("extension/popup-discovery-storage-utils.js", "utf8");
const catalogMigration = fs.readFileSync("extension/catalog-migration-utils.js", "utf8");
const catalogSync = fs.readFileSync("extension/catalog-sync-utils.js", "utf8");
const popupHtml = (fs.readFileSync("extension/popup.html", "utf8") + fs.readFileSync("extension/control.html", "utf8"));
const thumbnailUtils = fs.readFileSync("extension/thumbnail-utils.js", "utf8");
const thumbnailCollector = fs.readFileSync("extension/official-thumbnail-collector.js", "utf8");
const discoveryUtils = fs.readFileSync("extension/discovery-utils.js", "utf8");

const backupUtils = fs.readFileSync("extension/backup-utils.js", "utf8");
const performanceLogUtils = fs.readFileSync("extension/performance-log-utils.js", "utf8");
const dailyMetricResetUtils = fs.readFileSync("extension/daily-metric-reset-utils.js", "utf8");
assert.ok(popupStateUtils.includes("function buildProductSeriesEntries") &&
  popupScript.includes("sessionLabel, buildProductSeriesEntries") &&
  popupScript.includes("buildEntries: buildProductSeriesEntries"),
  "シリーズ一覧のViewModel生成をPopup状態ユーティリティへ分離すること");
assert.ok(popupScript.includes("MellojoyPopupImageLibraryUI.renderImageLibrary") &&
  popupHtml.includes('<script src="popup-image-library-ui.js"></script>') &&
  popupImageLibraryUI.includes("function renderImageLibrary"),
  "画像ライブラリのDOM描画を独立Popup UIモジュールへ委譲すること");
assert.ok(popupScript.includes("MellojoyPopupImageLibraryStorageUtils.assignImage") &&
  popupHtml.includes('<script src="popup-image-library-storage-utils.js"></script>') &&
  popupImageLibraryStorageUtils.includes("function assignImage(args)") && popupImageLibraryStorageUtils.includes("function enqueueMutation") &&
  !popupScript.slice(popupScript.indexOf("function renderImageLibrary("), popupScript.indexOf("function renderCommunication(")).includes("chrome.storage.local.set"),
  "画像ライブラリの描画時にStorageを書き換えず、割当処理は最新状態を読み込む専用Storage utilityへ委譲すること");
assert.ok(popupScript.includes("MellojoyPopupSeriesUI.renderProductSeries") &&
  popupHtml.includes('<script src="popup-series-ui.js"></script>') &&
  popupSeriesUI.includes("function renderProductSeries"),
  "シリーズ一覧のDOM描画を独立Popup UIモジュールへ委譲すること");
assert.ok(popupScript.includes("MellojoyPopupSeriesStorageUtils.renameSeries") &&
  popupScript.includes("MellojoyPopupSeriesStorageUtils.removeSeries") &&
  popupHtml.includes('<script src="popup-series-storage-utils.js"></script>') &&
  popupSeriesStorageUtils.includes("function renameSeries(args)") &&
  popupSeriesStorageUtils.includes("function removeSeries(args)") && popupSeriesStorageUtils.includes("function enqueueMutation"),
  "シリーズ名変更・削除のStorage mutationを最新状態読み込みの専用utilityへ委譲すること");
assert.ok(popupScript.includes("MellojoyPopupCommunicationUI.renderCommunication") &&
  popupHtml.includes('<script src="popup-communication-ui.js"></script>'),
  "通信ログUIをpopup.jsから独立モジュールとして読み込むこと");
assert.ok(popupCommunicationUI.includes("function renderCommunication") &&
  popupCommunicationUI.includes("slice(-30).reverse()"),
  "通信ログUIは最新30件を降順で描画すること");
assert.ok(popupHtml.includes('src="catalog-migration-utils.js"') && popupHtml.indexOf('src="catalog-migration-utils.js"') < popupHtml.indexOf('src="popup.js"'), "商品コード移行ユーティリティをポップアップより先に読み込むこと");
assert.ok(popupHtml.includes('src="official-thumbnail-collector.js"') && popupHtml.indexOf('src="official-thumbnail-collector.js"') < popupHtml.indexOf('src="popup.js"') && popupScript.includes("MellojoyOfficialThumbnailCollector.fetchOfficialThumbnails"), "公式画像収集モジュールをポップアップより先に読み込み、委譲すること");
assert.ok(catalogMigration.includes("migrateLegacyZ089") && popupScript.includes("MellojoyCatalogMigrationUtils.migrateLegacyZ089"), "旧A089からZ089への移行を共通ユーティリティで実行すること");
assert.ok(popupHtml.includes('id="exportFullBackup"') && popupHtml.includes('id="importFullBackup"'), "全データのバックアップ・復元UIがあること");
assert.ok(popupHtml.includes('id="exportCatalogJson"') && popupHtml.includes('id="exportCatalogMarkdown"'), "Gitカタログ反映用のJSON・Markdown出力UIがあること");
assert.ok(popupHtml.includes('src="performance-log-utils.js"') && popupHtml.indexOf('src="performance-log-utils.js"') < popupHtml.indexOf('src="backup-utils.js"'), "ログ保存ユーティリティをバックアップ処理より先に読み込むこと");
assert.ok(!/chrome\.storage\.local\.set\(\s*\{\s*purchaseSession/.test(background) &&
  !popupScript.includes("chrome.storage.local.set({ purchaseSession"),
  "backgroundとPopupからpurchaseSessionを直接Storage保存しないこと");
assert.ok(background.includes("sessionId: crypto.randomUUID()") &&
  background.includes("stale-session-message") && contentScript.includes("sessionId: activeSessionId") &&
  contentScript.includes('sessionStorage.setItem("mellojoyPurchaseSessionIdentity"') &&
  checkoutProgressScript.includes('sessionStorage.getItem("mellojoyPurchaseSessionIdentity"'),
  "Checkout遷移前にタブ単位でセッションIDを同期し、古いメッセージを識別すること");
assert.ok(purchaseSessionQueueUtils.includes("createSerialQueue") &&
  purchaseSessionQueueUtils.includes("createPurchaseSessionStore") &&
  background.includes("purchaseSessionStore.update") &&
  background.includes("purchaseQueue.enqueue"),
  "purchaseSessionの全更新経路で共通の直列キュー・更新ストアを使うこと");
assert.ok(!/chrome\.storage\.local\.set\(\s*\{\s*purchaseSession/.test(background),
  "background.jsからpurchaseSessionを直接Storage保存しないこと");
assert.ok(popupScript.includes('type: "RESET_PURCHASE_SESSION"') &&
  background.includes('message?.type === "RESET_PURCHASE_SESSION"'),
  "Popupの購入セッション解除をbackgroundの共通キュー経由で実行すること");
assert.ok(background.startsWith("importScripts(") && background.includes('"background-monitor-ownership-utils.js"') && background.includes("globalThis.MellojoyBackgroundMonitorOwnershipUtils") && background.includes("backgroundMonitorOwnershipUtils") && background.includes('"purchase-session-queue-utils.js"') && background.includes('"cart-validation-utils.js"') && background.includes('"discord-webhook-utils.js"') && background.includes("globalThis.MellojoyCartValidationUtils") && background.includes("globalThis.MellojoyDiscordWebhookUtils"), "Service Workerで購入セッション・カート検証・Discord通知ユーティリティを先に読み込むこと");
assert.ok(background.includes('"product-page-html-utils.js"') &&
  manifest.content_scripts.some(script => script.js.includes("product-page-html-utils.js") && script.js.indexOf("product-page-html-utils.js") < script.js.indexOf("content.js")),
  "商品ページHTML解析ユーティリティをService Worker・Content Scriptより先に読み込むこと");
assert.ok(preflightScript.includes("MellojoyProductPageHtmlUtils.parseProductPageHtml") &&
  preflightScript.includes('source: "product-page-html-fetch"') &&
  preflightScript.includes('Accept: "text/html"') &&
  preflightScript.includes("The product page and the collected product data do not match"),
  ".js API失敗時に日本公式の商品ページHTMLを代替取得し、取得結果を計測すること");
assert.ok(background.includes('message?.type === "PRODUCT_PAGE_HTML_SNAPSHOT"') &&
  background.includes("compareProductSources") && background.includes("productPageHtmlSnapshots"),
  "購入処理で取得したHTML代替データを保存し、一括JSONとの比較結果を記録すること");
const htmlSnapshotStart = background.indexOf('if (message?.type === "PRODUCT_PAGE_HTML_SNAPSHOT")');
const htmlSnapshotEnd = background.indexOf('if (message?.type === "MONITOR_ACCESS_BLOCKED")', htmlSnapshotStart);
assert.ok(htmlSnapshotStart >= 0 && htmlSnapshotEnd > htmlSnapshotStart, "HTMLスナップショット保存ゲートを特定できること");
const htmlSnapshotSource = background.slice(htmlSnapshotStart, htmlSnapshotEnd);
assert.ok(htmlSnapshotSource.includes("monitorOwnerTabId") &&
  htmlSnapshotSource.includes('senderUrl.origin !== "https://www.mellojoyjapan.com"') &&
  htmlSnapshotSource.includes('!/^\\/products\\/[^/]+\\/?$/.test(senderUrl.pathname)') &&
  !htmlSnapshotSource.includes("/cart/add.js") && !htmlSnapshotSource.includes("/checkout"),
  "HTMLスナップショットは監視所有タブの公式商品ページだけ保存し、カートを操作しないこと");
assert.ok(!background.includes("SCHEDULE_PRODUCT_PAGE_HTML_COLLECTION") &&
  !background.includes("runProductPageHtmlCollection"),
  "HTML代替取得のための追加ポーリング・定期収集を設けないこと");
assert.ok(productPageHtmlUtils.includes("parseProductPageHtml") &&
  productPageHtmlUtils.includes("compareProductSources") &&
  productPageHtmlUtils.includes("variantsWithId") &&
  background.includes("JSON.stringify(bounded).length * 2 > 1024 * 1024"),
  "HTML解析・取得元比較・Variant IDの確認状況を保持すること");
const productJsonAlarmUtils = fs.readFileSync("extension/product-json-collection-alarm-utils.js", "utf8");
const productJsonAlarmTest = fs.readFileSync("scripts/test-product-json-collection-alarm.mjs", "utf8");
assert.ok(background.includes('"product-json-collection-alarm-utils.js"') &&
  background.includes("reconcileProductJsonCollectionAlarm") &&
  background.includes('reconcileProductJsonCollectionAlarm("browser-startup")') &&
  background.includes('reconcileProductJsonCollectionAlarm("extension-installed")') &&
  background.includes('reconcileProductJsonCollectionAlarm("alarm-fired")'),
  "Product JSON収集AlarmをService Worker起動・更新・発火時に再照合すること");
assert.ok(productJsonAlarmUtils.includes("function decideRecovery") &&
  productJsonAlarmTest.includes('action, "run-now"') &&
  productJsonAlarmTest.includes("12:10:00") &&
  productJsonAlarmTest.includes("cancelled"),
  "Product JSON収集Alarmの欠落・期限切れ・キャンセル・重複起動をfixtureで検証すること");
execFileSync(process.execPath, ["scripts/test-product-json-collection-alarm.mjs"], { stdio: "inherit" });
execFileSync(process.execPath, ["scripts/test-full-catalog-checkout-simulation.mjs"], { stdio: "inherit" });
execFileSync(process.execPath, ["scripts/test-batch-purchase.mjs"], { stdio: "inherit" });

assert.ok(productJsonCollectionUtils.includes("function prepareAuditProducts") &&
  popupScript.includes("MellojoyProductJsonCollectionUtils.prepareAuditProducts") &&
  !popupScript.includes("currentHandles && !currentHandles.has(entry.handle)") &&
  popupScript.includes("Math.max(") &&
  popupScript.includes('productJsonCollectionScheduledDate === todayJst') &&
  popupScript.includes("maxAgeMs: 5 * 60 * 1000"),
  "監査はcollectedHandlesが空でも保存snapshotを含め、同日完了状態とsnapshot鮮度を分けて判定すること");
assert.ok(productJsonCollectionUtils.includes("function assessGlobalCollectionCompletion") &&
  background.includes("globalCompletion?.complete === true") && background.includes("failedProducts === 0") &&
  background.includes("stopReason, globalCandidateCount") &&
  background.includes('"STOP_PRODUCT_INFO_COLLECTION"') &&
  contentScript.includes("collectionPollState.stop()"),
  "全leafの公式情報・Variant・在庫が揃うまで収集完了とせず、完了時は一覧pollだけを停止して購入対象検知を維持すること");
assert.ok(background.includes("PRODUCT_JSON_COLLECTION_MAX_PAGES = 10") &&
  background.includes("/products.json?limit=") &&
  background.includes("SCHEDULE_PRODUCT_JSON_COLLECTION") &&
  background.includes("relevantHandles") &&
  background.includes("collectedHandles"), "全商品Product JSON収集はページ上限・候補照合・今回取得Handleを記録すること");
const collectionStart = background.indexOf("async function runProductJsonCollection()");
const collectionEnd = background.indexOf("chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {", collectionStart);
assert.ok(collectionStart >= 0 && collectionEnd > collectionStart, "独立したProduct JSON収集関数を特定できること");
const collectionSource = background.slice(collectionStart, collectionEnd);
assert.ok(collectionSource.includes('credentials: "omit"') &&
  !collectionSource.includes("/cart/add.js") &&
  !collectionSource.includes("/checkout"), "全商品JSON収集は認証情報を送らずカート・チェックアウトに触れないこと");
assert.ok(popupHtml.includes('id="scheduleProductJsonCollection"') &&
  popupHtml.includes('id="runProductJsonAudit"') &&
  popupHtml.includes('id="exportProductJsonAudit"') &&
  popupScript.includes("MellojoyProductJsonCollectionUtils.auditCatalog"), "ポップアップから収集予約・候補照合・結果出力ができること");
assert.ok(popupHtml.includes('src="discovery-utils.js"') && popupHtml.indexOf('src="discovery-utils.js"') < popupHtml.indexOf('src="popup-discovery-view-utils.js"') &&
  popupHtml.includes('src="popup-discovery-view-utils.js"') && popupHtml.indexOf('src="popup-discovery-view-utils.js"') < popupHtml.indexOf('src="popup-discovery-utils.js"') &&
  popupHtml.includes('src="popup-discovery-ui.js"') && popupHtml.indexOf('src="popup-discovery-utils.js"') < popupHtml.indexOf('src="popup-discovery-ui.js"') &&
  popupHtml.indexOf('src="popup-discovery-ui.js"') < popupHtml.indexOf('src="popup.js"'),
  "ポップアップで発見商品照合・ViewModelユーティリティを依存順に先に読み込むこと");
assert.ok(popupDiscoveryViewUtils.includes("buildDiscoveryCardViewModel") && popupDiscoveryUI.includes("viewUtils.buildDiscoveryCardViewModel"),
  "発見候補カードの表示文言・照合リスクを専用ViewModel utilityから取得すること");
assert.ok(popupScript.includes("MellojoyPopupDiscoveryStorageUtils.removeDiscovery") &&
  popupScript.includes("MellojoyPopupDiscoveryStorageUtils.updateResolution") &&
  popupHtml.includes('<script src="popup-discovery-storage-utils.js"></script>') &&
  popupDiscoveryStorageUtils.includes("function removeDiscovery(args)") &&
  popupDiscoveryStorageUtils.includes("function updateResolution(args)") && popupDiscoveryStorageUtils.includes("function enqueueMutation"),
  "発見候補の削除・登録済み処理・保留状態更新を最新Storage読み込みの専用utilityへ委譲すること");
assert.ok(popupDiscoveryUI.includes("renderDiscoveredProducts") && popupScript.includes("MellojoyPopupDiscoveryUI.renderDiscoveredProducts") &&
  popupDiscoveryUI.includes("preparationUtils.buildSeriesEntries") && popupDiscoveryUI.includes("preparationUtils.buildBranchOptions") &&
  popupDiscoveryUI.includes("preparationUtils.findCandidateMatches"),
  "発見候補DOM描画を専用UIへ委譲し、candidate preparation utilityを利用すること");
assert.ok(!popupDiscoveryUI.includes("chrome.storage") && !popupDiscoveryUI.includes("chrome.runtime"),
  "発見候補UI moduleがStorage / Runtimeへ直接アクセスしないこと");
assert.ok(background.includes("MellojoyDiscoveryUtils.findCatalogDuplicate") && background.includes("removeCatalogDuplicates"), "新規発見商品の登録前に既存商品との重複を除外すること");
assert.ok(popupDiscoveryUI.includes("Merge into existing product") && popupDiscoveryUI.includes("Or register as a new product"), "新規発見商品の操作を既存統合・新規登録に分けて表示すること");
assert.ok(discoveryUtils.includes("normalizeProductUrl") && discoveryUtils.includes("normalizeName"), "商品URLと商品名の正規化による重複判定を持つこと");
assert.ok(discoveryUtils.includes("assessCatalogCandidate") && discoveryUtils.includes("codeConflicts") && discoveryUtils.includes("nameMatches"), "カタログ未登録候補のURL・コード・名称一致を分類できること");
assert.ok(discoveryUtils.includes("Only an exact URL match counts as an existing product"), "名称一致だけで新商品候補を自動除外しないこと");
assert.ok(popupScript.includes("The official Japanese product page URL could not be verified, so registration was stopped") && popupScript.includes("The same product code is already registered for a different product or URL"), "公式URL未確認とコード衝突で新規登録を停止すること");
assert.ok(popupScript.includes("Confirm that you want to register it as a separate product?"), "同名・別URLの商品を新規登録する場合にユーザー確認を必須にすること");
assert.ok(dailyMetricResetUtils.includes('timeZone: "Asia/Tokyo"') && dailyMetricResetUtils.includes("performanceMetricsDate") && dailyMetricResetUtils.includes("criticalPerformanceMetrics: []") && background.includes("ensurePerformanceMetricDay()") && popupScript.includes("MellojoyDailyMetricResetUtils.ensureCurrentDay"), "JST日付変更時に通常・重要ログをリセットし、初回移行時は既存ログを保持すること");
assert.ok(performanceLogUtils.includes("NORMAL_LIMIT = 20000") && performanceLogUtils.includes("CRITICAL_LIMIT = 5000"), "通常20,000件・重要5,000件の別枠上限を持つこと");
assert.ok(performanceLogUtils.includes('"product-page-html-fetch"'), "HTML代替取得の診断ログを重要ログとして保持すること");
assert.ok(performanceLogUtils.includes("NORMAL_BYTE_LIMIT") && performanceLogUtils.includes("CRITICAL_BYTE_LIMIT"), "ログ保存にバイト上限も設けること");
assert.ok(performanceLogUtils.includes("product-json-fetch") && performanceLogUtils.includes("cart-validation") && performanceLogUtils.includes("purchase-flow"), "API失敗・variant照合・カート照合を重要ログに分類すること");
assert.ok(popupScript.includes("MellojoyPerformanceLogUtils.mergeForExport") && popupScript.includes("criticalPerformanceMetrics"), "JSON・CSV出力に重要ログも統合すること");
assert.ok(contentScript.includes("variantRejectedCandidates") && contentScript.includes("variantMatches"), "variant照合の成功・失敗をログに保持すること");
assert.ok(contentScript.includes("const candidateResults = candidates.map") && contentScript.includes("candidateResults,"),
  "一括購入の各商品について成功・停止理由を個別に通知すること");
assert.ok(background.includes("function mergePurchaseCandidateResults") && background.includes("candidateResults"),
  "商品別の処理結果を購入セッションに保存し、段階ごとに更新すること");
assert.ok(popupStateUtils.includes("session?.candidateResults") && popupScript.includes("inventoryCheckedAt") &&
  popupScript.includes("Variant ID "), "商品別の状態・Variant ID・在庫確認時刻を購入状況欄に表示すること");
assert.ok(popupScript.includes("MellojoyBackupUtils.createBackupEnvelope") && popupScript.includes("MellojoyBackupUtils.mergeBackupData"), "バックアップの検証・統合処理を専用ユーティリティへ分離すること");
assert.ok(popupScript.includes("ensureDataToolsIdle") && popupScript.includes("ensureDataToolsIdle({ restoring: true })") && popupScript.includes("MellojoyPurchaseSessionRecoveryUtils.dataToolsBlockReason"), "監視中・購入処理中のデータ操作を拒否すること");
assert.ok(backupUtils.includes('data.enabled = false') && backupUtils.includes('data.purchaseSession = { status: "idle" }'), "復元用データでは監視と購入セッションを待機状態にすること");
assert.ok(popupScript.includes("const { purchaseSession: ignoredPurchaseSession, ...restoredState } = merged") &&
  popupScript.includes("chrome.storage.local.set(restoredState)") &&
  !popupScript.includes("chrome.storage.local.set(merged)"),
  "バックアップ復元の一括保存からpurchaseSessionを除外し、単一更新経路を維持すること");
assert.ok(backupUtils.includes("function buildCatalogProposal") && backupUtils.includes("enabledForPurchase: false"), "Gitカタログ候補は既存データを保持し購入OFFで生成すること");

 
// Shopify URL utilityの純粋関数テスト（通信・購入処理は行わない）。
const shopifyUrlSandbox = {};
new Function("globalThis", shopifyUrlUtilsScript)(shopifyUrlSandbox);
const { parseOfficialProductHandle, shopifyAjaxPath } = shopifyUrlSandbox.MellojoyShopifyUrlUtils;
const a035Handle = "mellojoy-qqq-12歳以上対象";
const a035Url = "https://www.mellojoyjapan.com/products/mellojoy-qqq-12%E6%AD%B3%E4%BB%A5%E4%B8%8A%E5%AF%BE%E8%B1%A1?variant=50438587187440";
assert.equal(parseOfficialProductHandle(a035Url), a035Handle, "A035の日本語パーセントエンコードURLを正しくデコードすること");
assert.equal(encodeURIComponent(parseOfficialProductHandle(a035Url)), "mellojoy-qqq-12%E6%AD%B3%E4%BB%A5%E4%B8%8A%E5%AF%BE%E8%B1%A1", "商品JSON取得時にハンドルを一度だけURLエンコードできること");
assert.equal(parseOfficialProductHandle("https://www.mellojoyjapan.com/products/mellojoy-a035"), "mellojoy-a035", "通常の英数字ハンドルも引き続き受け付けること");
assert.equal(parseOfficialProductHandle("https://www.mellojoyjapan.com/products/%E0%A4%A"), null, "不正なパーセントエンコードを拒否すること");
assert.equal(parseOfficialProductHandle("https://www.mellojoyjapan.com/products/%2Fadmin"), null, "デコード後にスラッシュを含むハンドルを拒否すること");
assert.equal(parseOfficialProductHandle("https://www.mellojoyjapan.com/products/../cart"), null, "商品パス以外への正規化を拒否すること");
assert.equal(parseOfficialProductHandle("https://evil.example/products/mellojoy-a035"), null, "公式ストア以外のURLを拒否すること");
assert.equal(parseOfficialProductHandle("https://www.mellojoyjapan.com/products/mellojoy-a035/extra"), null, "複数パスセグメントの商品URLを拒否すること");
assert.equal(shopifyAjaxPath("products/" + encodeURIComponent(a035Handle) + ".js"), "/products/" + encodeURIComponent(a035Handle) + ".js", "従来のルートでProduct JSONパスを維持すること");
assert.equal(shopifyAjaxPath("/cart.js", "/ja/"), "/ja/cart.js", "Shopify locale rootを反映すること");
assert.equal(shopifyAjaxPath("//cart.js", "/ja/"), "/ja/cart.js", "先頭スラッシュを正規化すること");
assert.equal(shopifyAjaxPath("cart.js", "//evil/"), "/cart.js", "不正なrootを既定ルートへフォールバックすること");
assert.equal(shopifyAjaxPath("cart.js", "ja/"), "/cart.js", "先頭スラッシュのないrootを拒否すること");
assert.ok(manifest.content_scripts.some(script => script.js?.indexOf("shopify-url-utils.js") >= 0 &&
  script.js.indexOf("shopify-url-utils.js") < script.js.indexOf("batch-purchase-preflight-utils.js") &&
  script.js.indexOf("shopify-url-utils.js") < script.js.indexOf("content.js")),
  "Shopify URL utilityをPreflight / Content Scriptより先に読み込むこと");
assert.ok(contentScript.includes("MellojoyShopifyUrlUtils.parseOfficialProductHandle") &&
  contentScript.includes("MellojoyShopifyUrlUtils.shopifyAjaxPath"),
  "Content Scriptは独立URL utilityへ委譲すること");
assert.ok(preflightScript.includes("parseOfficialProductHandle, parseOfficialVariantId") &&
  preflightScript.includes("shopifyAjaxPath, resolvePurchasableProductVariantWithLearnedId"),
  "購入前照合へ既存のURL utility wrapperを注入すること");
assert.ok(preflightScript.includes('encodeURIComponent(handle) + ".js"'), "デコード済みハンドルを商品JSON取得時に再エンコードすること");
const parseOfficialVariantId = new Function(domProductCollectorScript.slice(
  domProductCollectorScript.indexOf("function parseOfficialVariantId("),
  domProductCollectorScript.indexOf("\n  function collect(", domProductCollectorScript.indexOf("function parseOfficialVariantId("))
) + "\nreturn parseOfficialVariantId;")();
assert.equal(parseOfficialVariantId("https://www.mellojoyjapan.com/?variant=49705257763056"), 49705257763056, "A035のトップページvariant URLからIDを取得すること");
assert.equal(parseOfficialVariantId("https://www.mellojoyjapan.com/?variant=47712223985904"), 47712223985904, "Z002のvariant URLからIDを取得すること");
assert.equal(parseOfficialVariantId("https://www.mellojoyjapan.com/?variant=49841091936496"), 49841091936496, "Z072-2のvariant URLからIDを取得すること");
assert.equal(parseOfficialVariantId("https://evil.example/?variant=49705257763056"), null, "公式ドメイン以外のvariant IDを拒否すること");
assert.equal(parseOfficialVariantId("https://www.mellojoyjapan.com/?variant=abc"), null, "数値以外のvariant IDを拒否すること");
assert.equal(parseOfficialVariantId("https://www.mellojoyjapan.com/?variant=49705257763056&variant=47712223985904"), null, "重複したvariant IDを拒否すること");
assert.ok(domProductCollectorScript.includes('a[href*="variant="]'), "variant IDのみのリンクも検知対象に含めること");
assert.ok(domProductCollectorScript.includes("identityTextWithoutActions") &&
  domProductCollectorScript.includes("stableProductName(productTitle, identityText)") &&
  detectionDispatchUtils.includes("getDetectionItemSignature") &&
  domProductIdentityTest.includes("商品カードのボタン/操作UI文言を商品identity textから除外する"),
  "DOM商品identityと操作UI文言を分離し、安定したproductTitleでsignatureを作ること");
execFileSync(process.execPath, ["scripts/test-dom-product-identity.mjs"], { stdio: "inherit" });
execFileSync(process.execPath, ["scripts/test-detection-dispatch-controller.mjs"], { stdio: "inherit" });

assert.ok(domProductCollectorScript.includes("productPaths.size === 1 ? [...productPaths.values()][0] : null"), "variantリンクを一意な公式商品URLに結び付けること");

for (const [code, id] of Object.entries({ A035: 49705257763056, Z002: 47712223985904, "Z048-10": 49494150086896, "Z072-2": 49841091936496, "Z072-15": 51213673431280, A042: 51203252846832, A028: 48632480399600, A032: 49015389946096, A036: 49831452737776, A038: 50041823101168, "Z048-8": 49487400534256, "Z072-13": 50358908748016, "Z001-1": 47712222806256, "Z001-2": 47712222839024, "Z001-3": 47712222871792, "Z001-4": 48086199894256, "Z001-5": 48086199927024, "Z001-6": 48086199959792, "Z078-1": 49968294854896, "Z078-2": 50368876839152, "Z078-3": 50647964614896, "Z079-3": 50408637661424, "Z079-4": 50408637694192 })) {
  assert.equal(catalog.find(item => item.code === code)?.variantId, id, code + "の保存済み公式Product JSON Variant IDをカタログに保持すること");
}
const preservedA041 = catalog.find(item => item.code === "A041");
assert.equal(preservedA041?.variantId, 50556280537328, "A041の現行main Variant IDを保持すること");
assert.ok(preservedA041?.productUrl && preservedA041?.officialTitle, "A041の現行main公式情報を保持すること");
const preservedZ050 = catalog.find(item => item.code === "Z050");
const preservedZ0501 = catalog.find(item => item.code === "Z050-1");
assert.ok(preservedZ050?.productUrl && preservedZ050?.officialTitle, "Z050の現行main公式情報を保持すること");
assert.equal(preservedZ0501?.variantId, 49780577403120, "Z050-1の現行main Variant IDを保持すること");
assert.ok(preservedZ0501?.productUrl, "Z050-1の現行main商品URLを保持すること");
for (const code of ["A028", "A032", "A036", "A037", "A038", "A039", "A040", "A042", "A043", "B002", "D002", "Z001", "Z001-1", "Z001-2", "Z001-3", "Z001-4", "Z001-5", "Z001-6", "Z002", "Z048-8", "Z072-2", "Z072-12", "Z078-1", "Z078-2", "Z078-3", "Z079", "Z079-3", "Z079-4", "Z087-1", "Z087-2", "Z094", "Z095-1", "Z095-2"]) {
  assert.ok(catalog.find(item => item.code === code)?.imageUrl?.startsWith("https://www.mellojoyjapan.com/cdn/shop/files/"), code + "の公式画像URLを正本へ保持すること");
}
for (const code of ["A032", "A042", "D002", "Z078-1"]) {
  const item = catalog.find(candidate => candidate.code === code);
  assert.equal(item?.manualImageUrl, item?.imageUrl, code + "の手動画像割当を保持すること");
  assert.equal(item?.thumbnailSource, "manual-library", code + "の手動画像保護情報を保持すること");
}
assert.ok(!catalog.find(item => item.code === "A041")?.imageUrl, "A041の画像は今回の回復で追加しないこと");
assert.ok(catalog.every(item => item.enabledForPurchase === false), "商品情報回復で購入ONへ変更しないこと");
assert.ok(cartValidationUtils.includes("expectedByVariantId.get(actualVariantId)") && cartValidationUtils.includes("SKU, variant title and options are recorded"), "カート照合はvariant IDを必須としSKU・オプションは必須条件にしないこと");
assert.ok(productIdentityUtils.includes('matchMode = "variant-id"') && productIdentityUtils.includes("skuMatchesCode") && productIdentityUtils.includes("optionValues"), "商品JSON照合はvariant IDを優先しSKU・optionを観測ログへ残すこと");
assert.ok(productIdentityUtils.includes("candidate.parentName") && backgroundDetectionDecisionUtils.includes("inferredParentCode"), "登録済み親商品名を子コードから補完し、商品JSONタイトル照合に含めること");
assert.ok(preflightScript.includes("variantMatchObservations: resolution.observations || null"), "SKU・optionの取得状況を購入ログへ残すこと");
assert.ok(contentScript.includes("batchCandidates: verifiedCandidates.map") && background.includes("message.batchCandidates"), "商品JSONで確定したvariant IDを背景側のカート照合へ渡すこと");
assert.ok(background.includes("variantMatches: Array.isArray(message.metrics?.variantMatches)") && background.includes("cartItemObservations") && background.includes("variantTitleObserved"), "SKU・optionのProduct JSON／カート取得状況を診断ログへ保存すること");
assert.ok(background.includes("catalogByCode.get(candidate.code)") && background.includes("variantId: catalogItem.variantId"), "既存ユーザーの候補データへカタログvariant IDを移行すること");
const productIdentityBundle = new Function(productIdentityUtils + "\nreturn globalThis.MellojoyProductIdentityUtils;")();
const { extractOfficialProductIdentity, resolveProductVariant, resolvePurchasableProductVariantWithLearnedId, INVENTORY_FRESHNESS_WINDOW_MS } = productIdentityBundle;
assert.ok(typeof resolveProductVariant === "function" && typeof extractOfficialProductIdentity === "function",
  "商品識別・Variant照合関数を独立ユーティリティからテストできること");
const d002Product = { handle: "mellojoy-melloya-star-wish-tree", title: "Mellojoy - Melloyaスターウィッシュツリー ぬいぐるみブリスターパック D002",
  variants: [{ id: 51281641570544, sku: "", title: "", options: [], available: true }] };
const d002Candidate = { code: "D002", name: "スターウィッシュツリー ぬいぐるみブリスターパック", variantName: "登録オプション", variantId: 51281641570544 };
const d002Resolved = resolveProductVariant(d002Candidate, d002Product, 51281641570544, d002Product.handle);
assert.equal(d002Resolved.status, "matched", "D002はSKU・optionが欠落していても登録variant IDで照合できること");
assert.equal(d002Resolved.variantId, 51281641570544);
assert.equal(d002Resolved.observations.skuAvailable, false, "SKU欠落をテスト観測値として保持すること");
assert.equal(d002Resolved.observations.optionValues.length, 1, "option欠落をテスト観測値として保持すること");
const mismatchedHintsProduct = { ...d002Product, variants: [{ id: 51281641570544, sku: "WRONG-SKU", title: "別オプション", options: ["別オプション"], available: true }] };
const mismatchedHints = resolveProductVariant(d002Candidate, mismatchedHintsProduct, 51281641570544, d002Product.handle);
assert.equal(mismatchedHints.status, "matched", "variant IDが一致すればSKU・optionの不一致だけでは停止しないこと");
assert.equal(mismatchedHints.observations.skuMatchesCode, false, "SKU不一致をログ用に保持すること");
assert.equal(mismatchedHints.observations.optionMatched, false, "option不一致をログ用に保持すること");
assert.equal(resolveProductVariant(d002Candidate, d002Product, 123, d002Product.handle).status, "failed", "variant ID不一致は引き続き停止すること");
assert.equal(resolveProductVariant(d002Candidate, { ...d002Product, title: "Mellojoy - Melloyaスターウィッシュツリー ぬいぐるみブリスターパック D003" }, 51281641570544, d002Product.handle).reasonCode, "product-code-mismatch", "公式商品名に明示された別商品CDはSKU判定を外しても拒否すること");

const cartValidationBundle = new Function(cartValidationUtils + "\nreturn globalThis.MellojoyCartValidationUtils;")();
const validateCartSnapshotForOptionalHints = cartValidationBundle.validateCartSnapshot;
const cartWithoutHints = validateCartSnapshotForOptionalHints({ item_count: 1, items: [{ variant_id: 51281641570544, sku: "", product_title: d002Product.title, variant_title: "", quantity: 1 }] },
  [{ code: "D002", name: d002Product.title, variantId: 51281641570544, variantName: "未取得でも可" }]);
assert.equal(cartWithoutHints.ok, true, "カートSKU・variant titleが欠落していてもvariant IDと商品名が一致すれば通過すること");
assert.equal(cartWithoutHints.items[0].skuMatched, false, "カートSKU不一致・欠落を観測値として返すこと");
const cartWrongId = validateCartSnapshotForOptionalHints({ item_count: 1, items: [{ variant_id: 999, sku: "D002", product_title: d002Product.title, quantity: 1 }] },
  [{ code: "D002", name: d002Product.title, variantId: 51281641570544 }]);
assert.equal(cartWrongId.ok, false, "カートvariant ID不一致は停止すること");

const buildBatchCartPayload = productIdentityBundle.buildBatchCartPayload;
const d002InventoryCheckedAt = Date.now();
const d002PurchaseReady = resolvePurchasableProductVariantWithLearnedId(d002Candidate, d002Product, 51281641570544, null, d002Product.handle, d002InventoryCheckedAt, d002InventoryCheckedAt - 1, d002InventoryCheckedAt);
assert.equal(d002PurchaseReady.status, "matched", "available=trueのVariantだけ購入可能判定を通過すること");
assert.equal(d002PurchaseReady.inventoryVerified, true, "購入可能判定で在庫確認済みフラグを付与すること");
const d002SoldOut = resolvePurchasableProductVariantWithLearnedId(d002Candidate, {
  ...d002Product, variants: [{ ...d002Product.variants[0], available: false }]
}, 51281641570544, null, d002Product.handle, d002InventoryCheckedAt, d002InventoryCheckedAt - 1, d002InventoryCheckedAt);
assert.equal(d002SoldOut.reasonCode, "variant-sold-out", "available=falseは購入不可とすること");
const d002Unknown = resolvePurchasableProductVariantWithLearnedId(d002Candidate, {
  ...d002Product, variants: [{ ...d002Product.variants[0], available: undefined }]
}, 51281641570544, null, d002Product.handle, d002InventoryCheckedAt, d002InventoryCheckedAt);
assert.equal(d002Unknown.reasonCode, "variant-availability-unknown", "available欠落は購入不可とすること");
assert.deepEqual(buildBatchCartPayload([{ variantId: 51281641570544, inventoryVerified: true, available: true, inventoryDetectedAt: d002InventoryCheckedAt - 1, inventoryCheckedAt: d002InventoryCheckedAt }], d002InventoryCheckedAt),
  { items: [{ id: 51281641570544, quantity: 1 }] }, "一括payloadは在庫確認済みVariantだけ生成できること");
assert.throws(() => buildBatchCartPayload([{ variantId: 51281641570544 }]), "在庫確認フラグのないVariantのpayload生成を拒否すること");
assert.equal(productIdentityBundle.isInventorySnapshotAfterDetection(d002InventoryCheckedAt, d002InventoryCheckedAt - 1, d002InventoryCheckedAt), true,
  "在庫検知後に取得したProduct JSONを有効と判定すること");
assert.equal(productIdentityBundle.isInventorySnapshotAfterDetection(d002InventoryCheckedAt - 1, d002InventoryCheckedAt, d002InventoryCheckedAt), false,
  "在庫検知前に取得したProduct JSONを無効と判定すること");
assert.equal(productIdentityBundle.isInventorySnapshotAfterDetection(d002InventoryCheckedAt + 1, d002InventoryCheckedAt, d002InventoryCheckedAt), false,
  "未来の取得時刻を有効と扱わないこと");
assert.ok(preflightScript.includes("productFetchedAtByHandle") &&
  preflightScript.includes("loadProductJson(handle, code, inventoryDetectedAt)") &&
  !preflightScript.includes("recentProductJsonByHandle.get(handle)"),
  "在庫検知後のProduct JSONを毎回取得し、先読みcacheを購入判断に使わないこと");






assert.equal(manifest.manifest_version, 3, "Manifest V3であること");
assert.equal(manifest.background.service_worker, "background.js");
assert.ok(manifest.host_permissions.includes("https://www.mellojoyjapan.com/*"));
assert.ok(fs.existsSync("extension/" + manifest.background.service_worker), "Manifestで指定したService Workerファイルが存在すること");
assert.ok(fs.existsSync("extension/" + manifest.action.default_popup), "Manifestで指定したポップアップHTMLが存在すること");
for (const script of manifest.content_scripts || []) {
  for (const filename of script.js || []) assert.ok(fs.existsSync("extension/" + filename), "Content Scriptファイルが存在すること: " + filename);
}
assert.ok(manifest.content_scripts.some(script => script.world === "MAIN" && script.run_at === "document_start" && script.js.includes("page-bridge.js")), "ページ内データブリッジをMAIN worldのdocument_startで実行すること");
assert.ok(manifest.content_scripts.some(script => script.js.includes("page-state-utils.js") && script.js.includes("content.js")), "ページ状態の正規化処理をContent Scriptより先に読み込むこと");
assert.ok(manifest.content_scripts.some(script => script.js.indexOf("purchase-network-utils.js") < script.js.indexOf("content.js")), "購入通信ユーティリティをContent Scriptより先に読み込むこと");
assert.ok(manifest.content_scripts.some(script => script.js.indexOf("monitor-network-utils.js") < script.js.indexOf("content.js")), "監視通信ユーティリティをContent Scriptより先に読み込むこと");
assert.ok(manifest.content_scripts.some(script => script.js.indexOf("monitor-polling-state-utils.js") < script.js.indexOf("content.js")) &&
  monitorPollingStateUtils.includes("function createPollingState") &&
  contentScript.includes("MellojoyPollingStateUtils.createPollingState"),
  "polling state machineをContent Scriptより先に読み込み、2つのpoll channelへ注入すること");
assert.ok(manifest.content_scripts.some(script => script.js.indexOf("product-json-diagnostics.js") < script.js.indexOf("content.js")), "Product JSON診断ユーティリティをContent Scriptより先に読み込むこと");
assert.ok(manifest.content_scripts.some(script => script.js.indexOf("dom-product-collector.js") < script.js.indexOf("thumbnail-utils.js") &&
  script.js.indexOf("thumbnail-utils.js") < script.js.indexOf("dom-product-collector-adapter.js") &&
  script.js.indexOf("dom-product-collector-adapter.js") < script.js.indexOf("content.js")) &&
  domProductCollectorAdapterScript.includes("MellojoyThumbnailUtils?.isOfficialImageUrl") &&
  domProductCollectorAdapterScript.includes("function createCollector") &&
  contentScript.includes("MellojoyDomProductCollectorAdapter.createCollector"),
  "共有画像URL validatorをcollector adapterの前に読み込むこと");

assert.ok(manifest.content_scripts.some(script => script.js.indexOf("product-json-snapshot-utils.js") < script.js.indexOf("content.js")), "Product JSON保存ユーティリティをContent Scriptより先に読み込むこと");
assert.ok(manifest.content_scripts.some(script => script.js.indexOf("product-json-prefetch-cache-utils.js") < script.js.indexOf("content.js")) &&
  productJsonPrefetchCacheUtils.includes("function retagFreshEntries") &&
  productJsonPrefetchCacheUtils.includes("function prioritizeSnapshotTasks") &&
  contentScript.includes("MellojoyProductJsonPrefetchCacheUtils.retagFreshEntries") &&
  contentScript.includes("prioritizeSnapshotTasks(events, prioritySlots)"),
  "Product JSON prefetch cache utilityを先行ロードし、希望枠順の先読みを行うこと");
assert.ok(manifest.content_scripts.some(script => script.js.indexOf("product-identity-utils.js") < script.js.indexOf("content.js")), "商品識別ユーティリティをContent Scriptより先に読み込むこと");
assert.ok(background.includes('"purchase-session-queue-utils.js"') && background.includes('"product-json-snapshot-utils.js"') && background.includes('"discord-webhook-utils.js"'), "Service Workerで購入セッション・Product JSON保存・Discord通知ユーティリティを読み込むこと");
assert.ok(contentScript.includes("queueProductJsonSnapshot(item, monitorRequestGate.getGeneration(), event.firstSeenAt, event.priorityRank)"), "初回検知した商品を希望順位・初回検知時刻付きでProduct JSON保存キューへ送ること");
assert.ok(contentScript.includes('japanClock() < String(windowState.replenishTime || "12:00")') && contentScript.includes("SNAPSHOT_CAPTURE_CONCURRENCY = 2") && contentScript.includes("SNAPSHOT_CAPTURE_LIMIT = 20"), "Product JSON capture starts at the configured restock time, runs at most 2 at a time and covers at most 20 products");
assert.ok(background.includes('message?.type === "PRODUCT_JSON_SNAPSHOT"') && background.includes("MellojoyProductJsonSnapshotUtils.mergeSnapshotRecords"), "Service Worker側で送信元を検証してProduct JSONを保存すること");
assert.ok(productJsonSnapshotUtils.includes("MAX_PRODUCTS = 250") && productJsonSnapshotUtils.includes("MAX_TOTAL_BYTES = 3 * 1024 * 1024") && productJsonSnapshotUtils.includes("MAX_SNAPSHOT_BYTES = 32 * 1024"), "商品JSON保存容量に上限を設けること");
assert.ok(popupHtml.includes('id="exportProductJsonSnapshots"') && popupScript.includes("MellojoyProductJsonSnapshotUtils.summarize"), "保存済みProduct JSONの件数表示とエクスポートUIを持つこと");

assert.ok(productJsonDiagnostics.includes("classifyResponseBody") && productJsonDiagnostics.includes("classifyProductJsonUrl") && productJsonDiagnostics.includes("responseBodyClass") && productJsonDiagnostics.includes("responseBodyTruncated") && !productJsonDiagnostics.includes("responseBodyPreview"), "Product JSON診断は本文を保存せず分類・長さ・切り詰め状態だけを保存すること");
assert.ok(preflightScript.includes("MellojoyProductJsonDiagnostics.createFailureMetric") && contentScript.includes('source: "product-json-fetch"') === false, "Product JSON失敗時に独立診断ユーティリティを呼び出すこと");
assert.ok(preflightScript.includes("requestUrl = new URL(requestPath, location.origin).href"), "Product JSONの実際の要求URLを記録すること");
assert.ok(preflightScript.includes("error?.name !== \"AbortError\" || error?.timedOut"), "親Abortによる正常キャンセルを診断エラーにせず、個別タイムアウトだけ記録すること");
assert.ok(popupExportUtils.includes('"requestHostClass"') && popupExportUtils.includes('"responseBodyClass"') && popupExportUtils.includes('"responseBodyLength"') && !popupExportUtils.includes('"requestUrl"') && !popupExportUtils.includes('"responseBodyPreview"'), "計測CSVにProduct JSON診断の安全な分類値だけを含めること");
assert.ok(performanceLogUtils.includes("sanitizeMetricEntries") && backupUtils.includes("sanitizePerformanceMetrics"), "JSON/CSV exportとbackupで既存Product JSON診断の生URL・本文・例外をredactすること");
assert.ok(performanceLogUtils.includes("sanitizeDiagnosticText") && performanceLogUtils.includes("sanitizeDiagnosticValue") && background.includes("MellojoyPerformanceLogUtils.sanitizeDiagnosticValue(entry)") && background.includes("MellojoyPerformanceLogUtils.sanitizeDiagnosticValue(metrics)") && backupUtils.includes("sanitizeDiagnosticRecords"), "通信ログ・性能ログの保存とbackup export/import/mergeで共通の秘密情報redactionを行うこと");
assert.ok(monitorNetworkUtils.includes("createRequestGate") && monitorNetworkUtils.includes("controller.abort()"), "監視通信ユーティリティが世代管理とAbortを提供すること");
assert.ok(contentScript.includes("monitorRequestGate.begin()") && contentScript.includes("invalidateMonitorRequests()"), "監視リクエストを世代単位で開始・中断すること");
assert.ok(contentScript.includes("if (request.isInvalidated()) return;"), "監視中断を通常の通信失敗として数えないこと");
assert.ok(contentScript.includes("isMonitorRequestCurrent(request)"), "監視応答の処理前に世代と監視状態を再確認すること");
assert.ok(contentScript.includes("probeAjaxProduct(items, request.generation)"), "商品JSON診断も検知元の監視世代に紐づけること");
assert.ok(preflightScript.includes("MellojoyPurchaseNetwork.linkAbortController(preflightController.signal)") && contentScript.includes("preflightController.abort()"), "購入前の通信を親AbortSignalで連携し、事前確認失敗時に中断すること");
assert.ok(purchaseNetworkUtils.includes("removeEventListener") && purchaseNetworkUtils.includes("addEventListener"), "購入通信ユーティリティが親AbortSignalのlistenerを解除できること");
assert.ok(pageBridge.includes("window.ShopifyAnalytics?.meta?.product") && pageBridge.includes("application/json"), "Shopifyの既知globalとJSON scriptだけを調査すること");
assert.ok(!pageBridge.includes("fetch(") && !pageBridge.includes("XMLHttpRequest"), "ページブリッジから追加通信を行わないこと");
assert.ok(pageBridge.includes("new WeakMap()") && pageBridge.includes("cached.raw === raw") &&
  pageBridge.includes("jsonScriptParseMs") && pageBridge.includes("encodeInto") &&
  pageBridge.includes("MAX_SCRIPT_BYTES + 4") && pageBridge.includes('type: "metrics"') &&
  contentScript.includes("isMetricsOnly") && contentScript.includes("isSnapshot && items.length") &&
  background.includes('metrics.source !== "page-state-bridge-metrics"'),
  "Page Bridgeは同一JSONのparse・商品抽出を再利用し、metrics-only通知で候補を再dispatch・通信ログへ過剰記録しないこと");
assert.ok(popupExportUtils.includes('"pageStateJsonScriptBytes"') &&
  popupExportUtils.includes('"pageStateJsonParseCacheHits"') &&
  popupExportUtils.includes('"pageStateJsonParseMs"'),
  "Page Bridgeのサイズ・cache hit・parse時間をPerformance CSVへ出力すること");
assert.ok(preflightScript.includes("pageStateToJsonStartMs") && preflightScript.includes("detectionToJsonStartMs") && detectionDispatchUtils.includes("domMutationToScanMs"), "DOM検知とページ状態からJSON開始までを計測すること");
assert.ok(pageStateUtils.includes('state: "unknown"') && pageStateUtils.includes("variantId: null"), "ページ状態データを在庫・variant IDの購入根拠にしないこと");
const popupIds = [...popupHtml.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
assert.equal(new Set(popupIds).size, popupIds.length, "ポップアップHTMLのIDが重複しないこと");
const popupSelectors = [...popupScript.matchAll(/\$\("#([^"]+)"\)/g)].map(match => match[1]);
assert.deepEqual([...new Set(popupSelectors)].filter(id => !popupIds.includes(id)), [], "popup.jsのID参照がHTMLにすべて存在すること");
for (const asset of [...popupHtml.matchAll(/(?:src|href)="([^"]+)"/g)].map(match => match[1])) {
  if (/^(?:https?:|data:|#)/i.test(asset)) continue;
  assert.ok(fs.existsSync("extension/" + asset), "ポップアップのローカル参照ファイルが存在すること: " + asset);
}
assert.ok(Array.isArray(catalog) && catalog.length > 0, "商品台帳が空でないこと");
const d002 = catalog.find(item => item.code === "D002");
assert.equal(d002?.name, "スターウィッシュツリー ぬいぐるみブリスターパック", "D002の登録名を保持すること");
assert.equal(d002?.variantId, 51281641570544, "D002の共有variant IDを保持すること");
assert.equal(d002?.enabledForPurchase, false, "D002は初期状態で購入OFFにすること");
assert.equal(d002?.imageUrl, "https://www.mellojoyjapan.com/cdn/shop/files/img_v3_02182_ebcb3c95-a4a5-4441-80b5-a7bbe4f4fdfg.png?v=1796433115&width=900", "D002の公式サムネイルURLを保持すること");
assert.equal(d002?.manualImageUrl, d002?.imageUrl, "D002の手動サムネイル割り当てを自動取得から保護すること");
assert.equal(d002?.thumbnailSource, "manual-library", "D002のサムネイル取得元を記録すること");
const b002 = catalog.find(item => item.code === "B002");
assert.equal(b002?.name, "誕生石ぬいぐるみマスコットシリーズ", "B002の登録名を保持すること");
assert.equal(b002?.variantId, 51331910271216, "B002のURL観測Variant IDを保持すること");
assert.equal(b002?.enabledForPurchase, false, "B002は初期状態で購入OFFにすること");
assert.equal(b002?.status, "未確認", "B002の公式JSON照合前ステータスを維持すること");

const documentedCodes = [...productCatalogDoc.matchAll(/^\|\s*((?:A|B|D|Z)\d{3}(?:-\d{1,2})?)\s*\|/gm)].map(match => match[1]);
assert.deepEqual([...documentedCodes].sort(), catalog.map(item => item.code).sort(), "商品カタログMarkdownとJSONのSKU一覧が完全一致すること");
const productMemoIndex = fs.readFileSync("products/README.md", "utf8");
const documentedUnregisteredParentCodes = new Set(
  [...productMemoIndex.matchAll(/^\|\s*(Z\d{3})\s*\|/gm)].map(match => match[1])
);
for (const directory of ["products/items", "products/series"]) {
  for (const filename of fs.readdirSync(directory)) {
    const match = filename.match(/^((?:A|B|D|Z)\d{3}(?:-\d{1,2})?)/i);
    if (!match) continue;
    const code = match[1].toUpperCase();
    const memo = fs.readFileSync(directory + "/" + filename, "utf8");
    const catalogItem = catalog.find(item => item.code === code);
    const isDocumentedUnregisteredParent = directory === "products/series" &&
      documentedUnregisteredParentCodes.has(code) && catalog.some(item => item.parentCode === code);
    assert.ok(catalogItem || isDocumentedUnregisteredParent,
      directory + "/" + filename + " のコードが現行商品台帳または明示済み親コード一覧に存在すること");
    assert.ok(memo.toUpperCase().includes(code), directory + "/" + filename + " の本文にファイル名と同じ商品コードがあること");
    const memoStatus = memo.match(/確認ステータス:\*\*\s*(未確認|要確認|確認済み|コード不一致)/)?.[1];
    if (memoStatus && catalogItem) assert.equal(memoStatus, catalogItem.status,
      directory + "/" + filename + " の確認ステータスが現行カタログと一致すること");
    assert.ok(!/\b(?:Z067-2|Z072-5|Z072-10|Z027(?:-5|-8)?)/i.test(memo),
      directory + "/" + filename + " に廃止済み候補コードが残っていないこと");
  }
}

const seen = new Set();
for (const item of catalog) {
  assert.match(item.code, /^(?:A|B|D|Z)\d{3}(?:-\d{1,2})?$/, `不正な商品コード: ${item.code}`);
  assert.ok(item.name, `商品名が空: ${item.code}`);
  assert.ok(item.status, `確認ステータスが空: ${item.code}`);
  assert.equal(item.enabledForPurchase, false, `初期状態で自動購入対象になっている: ${item.code}`);
  assert.ok(!seen.has(item.code), `商品コード重複: ${item.code}`);
  seen.add(item.code);
}

assert.ok(background.includes('mode: "batch"') && background.includes('type: "START_BATCH_PURCHASE"'), "商品一覧から複数候補を一括購入処理へ渡すこと");
assert.ok(backgroundDetectionDecisionUtils.includes("const selectedCodes = prioritySlots") && backgroundDetectionDecisionUtils.includes("const priorityCandidates = selectedCodes"), "購入優先枠に選んだ商品を購入判定の唯一の基準にすること");

const popupStateUtilsBundle = new Function(popupStateUtils + "\nreturn globalThis.MellojoyPopupStateUtils;")();
const { syncPurchaseFlags } = popupStateUtilsBundle;
const flagFixture = [
  { code: "A035", status: "未確認" },
  { code: "Z002", status: "未確認" },
  { code: "Z072", status: "未確認" },
  { code: "Z072-2", parentCode: "Z072", status: "未確認" },
  { code: "Z048-10", status: "コード不一致" },
  { code: "Z001", status: "未確認" }
];

const independentCodeFixture = [
  { code: "Z002", name: "バター", status: "未確認" },
  { code: "Z002-1", name: "バター", status: "未確認" }
];
assert.deepEqual(
  syncPurchaseFlags(independentCodeFixture, [{ groupCode: "Z002", variantCode: "Z002" }]).map(item => [item.code, item.enabledForPurchase]),
  [["Z002", true], ["Z002-1", false]],
  "parentCode未設定のZ002とZ002-1を独立商品として扱い、希望したZ002だけを購入ONにすること"
);
assert.deepEqual(
  syncPurchaseFlags(independentCodeFixture, [{ groupCode: "Z002-1", variantCode: "Z002-1" }]).map(item => [item.code, item.enabledForPurchase]),
  [["Z002", false], ["Z002-1", true]],
  "parentCode未設定の枝番付き商品Z002-1も独立して希望登録できること"
);
assert.ok(backgroundDetectionDecisionUtils.includes("const parentOf = item => item?.parentCode || \"\";"), "購入候補の親子判定は明示的なparentCodeだけを使うこと");
assert.ok(!background.includes('item.code.split("-")[0]'), "購入候補の親子判定で商品コードのハイフンから親を推測しないこと");

assert.deepEqual(
  syncPurchaseFlags(flagFixture, [{ groupCode: "Z072", variantCode: "Z072-2" }, "A035"]).map(item => [item.code, item.enabledForPurchase]),
  [["A035", true], ["Z002", false], ["Z072", false], ["Z072-2", true], ["Z048-10", false], ["Z001", false]],
  "希望枠に登録した有効な個別商品だけを購入ONにし、親シリーズ・不一致・未希望商品はOFFにすること"
);
assert.ok(popupScript.includes("candidates: syncedCandidates"), "起動時のカタログ同期で希望枠に基づく購入ON/OFFを反映すること");
assert.ok(popupScript.includes("candidates: syncPurchaseFlags(candidates, slots),\n    prioritySlots: slots, enabled: false, dailyConfirmedDate: \"\""), "希望枠変更時に購入ON/OFFを同時更新すること");
assert.ok(popupScript.includes('slotIndex >= 0 ? "Choice " + (slotIndex + 1)'), "The catalog shows which products are chosen for purchase");

assert.ok(!background.includes("enabledForPurchase === true"), "旧購入ONフラグで希望商品の検知を止めないこと");
assert.ok(background.includes('status: "adding-to-cart"'), "カート投入状態があること");
assert.ok(productIdentityUtils.includes("The product code in the official title does not match the registered code") && productIdentityUtils.includes("The registered code cannot be found"), "購入用Product JSON identity gateで登録商品コードを厳密照合すること");
assert.ok(!contentScript.includes("candidate.enabledForPurchase !== true"), "事前の購入ON・公式確認フラグを購入条件にしないこと");
assert.ok(productIdentityUtils.includes("variantCodeMatches") && productIdentityUtils.includes("skuMatches") && productIdentityUtils.includes("titleProductCodeMatches"), "購入用Product JSONで商品コード・SKU・Variant子コードを厳密照合すること");
assert.ok(contentScript.includes("chrome.storage.onChanged.addListener"), "監視状態を変更イベントでキャッシュへ反映すること");
const scanStart = contentScript.indexOf("function scheduleScan(force = false) {");
const scanEnd = contentScript.indexOf("function cancelActiveBatchPurchase", scanStart);
const scanFunction = scanStart >= 0 && scanEnd > scanStart ? contentScript.slice(scanStart, scanEnd) : "";
assert.ok(scanFunction, "スキャン関数を定義すること");
assert.ok(!scanFunction.includes("chrome.storage.local.get"), "DOMスキャンごとにstorageを読み込まないこと");
assert.ok(domMutationObserverScript.includes("function isRelevantMutation(record, locationRef") &&
  domMutationObserverScript.includes("records.some(record => isRelevantMutation(record, locationRef))") &&
  contentScript.includes("MellojoyDomMutationObserver.observe"),
  "商品カード・商品フォームに関係するDOM変化だけを独立Observerで検知すること");
assert.ok(contentScript.includes("monitorControl.startPolling") && contentScript.includes("pollOfficialPage();") &&
  monitorControlUtils.includes("if (owner) tick();") && monitorControlUtils.includes(": 1000;"),
  "所有タブ限定の1秒タイマーからトップページHTMLの定期確認を行うこと");
assert.ok(popupHtml.includes("11:55 to 12:10 JST") && fs.readFileSync("extension/board-state-utils.js", "utf8").includes('"Monitoring starts " + win.start + " JST'), "The popup describes the default window and the board shows the configured start time");
assert.ok(!popupScript.includes("5秒間隔で再確認"), "古い5秒間隔の説明が残っていないこと");
assert.ok(monitorControlUtils.includes("function isMonitorablePage(pathname, sessionStatus)") &&
  contentScript.includes("MellojoyMonitorControlUtils.isMonitorablePage"),
  "監視対象ページの判定を独立monitor-control utilityへ委譲すること");
assert.ok(monitorControlUtils.includes('pathname === "/"'), "公式トップページを監視対象に含めること");
assert.ok(monitorControlUtils.includes('sessionStatus === "opening-product"'), "購入対象の商品ページは購入可能状態になるまで再確認すること");
assert.ok(background.includes('url: "https://www.mellojoyjapan.com/"'), "監視開始時に公式トップページを開くこと");
assert.ok(contentScript.includes('status: "cart-added"'), "カート追加結果の確認があること");
assert.ok(contentScript.includes("www.mellojoyjapan.com/checkout"), "チェックアウト遷移先があること");
assert.ok(cartValidationUtils.includes("function validateCartSnapshot(cart, candidates)"), "Shopifyカート内容の構造化検証関数が独立ユーティリティにあること");
assert.ok(background.includes('const cartCheckStatuses = directBuyFallback ? ["checkout-opening"] : ["adding-to-cart", "checking-cart"];') &&
  background.includes("!cartCheckStatuses.includes(purchaseSession.status)") &&
  background.includes('purchaseSession?.directBuy === true && purchaseSession.status === "checkout-opening" &&') &&
  background.includes("!purchaseSession.checkoutPageArrivedAt && !purchaseSession.directBuyFallbackAt &&"),
  "The cart check only runs while a cart is being checked, or once when direct buy landed on the cart page");
assert.ok(background.includes("directBuyEnabled: false") && background.includes("if (directBuyEnabled !== true || detectionOnlyMode === true)"),
  "Direct buy is off by default and the background checks the switch itself");
assert.ok(background.includes('message.status === "cart-added" ? "checking-cart"'), "カート追加後に全体照合状態へ移行すること");
assert.ok(background.includes('url: "https://www.mellojoyjapan.com/cart"'), "旧経路の安全なカートページ照合fallbackを維持すること");
assert.ok(contentScript.includes('cartReadbackMode: "same-tab"') &&
  contentScript.includes("await readBackCartInCurrentTab(activeSessionStartedAt, activeSessionId, startedReadback)") &&
  contentScript.includes("const startedReadback = addError ? null : fetchCartForReadback();") &&
  background.includes('purchaseSession.cartReadbackMode === "same-tab"') &&
  background.includes('message.cartReadbackMode !== "same-tab"') &&
  background.includes("forceDirectNavigation: sameTabReadback"),
  "A batch purchase reads back the whole cart.js in the same tab and goes to checkout only after it matches, without opening /cart");
assert.ok(contentScript.includes("cartAddRequestStartedAt") &&
  contentScript.includes("cartAddRequestCompletedAt") &&
  contentScript.includes("cartReadbackFetchStartedAt") &&
  contentScript.includes("cartReadbackFetchCompletedAt") &&
  contentScript.includes("backgroundMessageSentAt") &&
  background.includes("purchaseQueueWaitMs") &&
  background.includes("cartValidationMs") &&
  background.includes("sessionStorageWriteMs") &&
  background.includes("checkoutNavigationDispatchStartedAt") &&
  background.includes('phase: "cart-readback-to-checkout-dispatch"') &&
  popupExportUtils.includes('"purchaseQueueWaitMs"') &&
  popupExportUtils.includes('"sessionStorageWriteMs"'),
  "P0-B must persist same-tab read-back, Background queue, validation, Storage, and Checkout dispatch timings");
assert.ok(preflightScript.includes('fetch(shopifyAjaxPath("cart.js")'), "公式ShopifyカートJSONを取得すること");
assert.ok(contentScript.includes("cartFetchStatus"), "カートAPIのHTTP状態を計測すること");
assert.ok(cartValidationUtils.includes("The cart contains a product with an unexpected Variant ID"), "variant ID不一致時にチェックアウトへ進まないこと");
assert.ok(cartValidationUtils.includes("Cart quantities do not match (1 of each expected)"), "各商品の数量不一致時にチェックアウトへ進まないこと");
assert.ok(cartValidationUtils.includes("cart.items.length !== expected.length"), "不足・余分な商品行があるカートを停止すること");
assert.ok(popupExportUtils.includes('"cartVerified"'), "CSVにカート照合結果を出力すること");

// カート照合ロジックの動作テスト（実際の購入・通信は行わない）。
const validateCartSnapshot = cartValidationBundle.validateCartSnapshot;
const buildVerifiedVariantMappings = cartValidationBundle.buildVerifiedVariantMappings;
const learnedCandidate = { code: "Z072-8", name: "メロジョイ贅沢スフレ いちご", url: "https://www.mellojoyjapan.com/products/mellojoy-souffle" };
const learnedCartItem = { sku: "Z072-8", variantId: 600000000001, title: "メロジョイ贅沢スフレ いちご", variantTitle: "いちご / ミディアムサイズ / クリーミークリーム", quantity: 1 };
const learnedMappings = buildVerifiedVariantMappings([learnedCandidate], [learnedCartItem], { A035: { variantId: 49705257763056 } }, 123456);
assert.equal(learnedMappings["Z072-8"].variantId, 600000000001, "カート照合済みvariant IDを保存すること");
assert.equal(learnedMappings["Z072-8"].source, "official-product-json+verified-cart", "公式JSONとカート両方を根拠として記録すること");
assert.equal(learnedMappings["Z072-8"].observedAt, 123456, "観測日時を保存すること");
assert.equal(learnedMappings.A035.variantId, 49705257763056, "他商品の既存マッピングを保持すること");
assert.equal(buildVerifiedVariantMappings([{ ...learnedCandidate, url: "https://evil.example/products/mellojoy-souffle" }], [learnedCartItem], {}, 123)["Z072-8"], undefined, "公式外URLから学習しないこと");
assert.equal(buildVerifiedVariantMappings([learnedCandidate], [{ ...learnedCartItem, sku: "Z072-15" }], {}, 123)["Z072-8"], undefined, "別SKUから学習しないこと");
assert.equal(buildVerifiedVariantMappings([learnedCandidate], [learnedCartItem, learnedCartItem], {}, 123)["Z072-8"], undefined, "重複カート行から学習しないこと");
assert.equal(buildVerifiedVariantMappings([{ ...learnedCandidate, variantId: 600000000099 }], [learnedCartItem], {}, 123)["Z072-8"], undefined, "候補IDとカートID不一致なら学習しないこと");
assert.ok(contentScript.includes("variant_id: Number(item.variant_id) || null"), "カートJSONからvariant_idを引き継ぐこと");
const cartCandidate = { code: "Z071-6", name: "桜シーズン", variantName: "桜", variantId: 710006 };
const validCart = { item_count: 1, items: [{ sku: "Z071-6", variant_id: 710006, product_title: "桜シーズン", title: "桜シーズン - 桜", variant_title: "桜", quantity: 1 }] };
assert.equal(validateCartSnapshot(validCart, cartCandidate).ok, true, "variant ID・商品名・数量が一致するカートを許可すること");
assert.equal(validateCartSnapshot({ item_count: 2, items: validCart.items }, cartCandidate).ok, false, "カート全体の合計数量が2個なら拒否すること");
assert.equal(validateCartSnapshot({ item_count: 1, items: [{ ...validCart.items[0], variant_title: "Default Title" }] }, cartCandidate).ok, true, "variant ID一致時はDefault Titleだけでは拒否しないこと");
assert.equal(validateCartSnapshot({ item_count: 1, items: [{ ...validCart.items[0], variant_title: "" }] }, cartCandidate).ok, true, "variant title欠落だけでは拒否しないこと");
assert.equal(validateCartSnapshot({ item_count: 1, items: [{ ...validCart.items[0], sku: "Z071-7" }] }, cartCandidate).ok, true, "variant ID一致時は別SKUだけでは拒否しないこと");
assert.equal(validateCartSnapshot({ item_count: 2, items: [{ ...validCart.items[0], quantity: 2 }] }, cartCandidate).ok, false, "数量2個を拒否すること");
assert.equal(validateCartSnapshot({ item_count: 2, items: [validCart.items[0], { ...validCart.items[0], sku: "A018" }] }, cartCandidate).ok, false, "他商品が同梱されたカートを拒否すること");
assert.equal(validateCartSnapshot({ item_count: 1, items: [{ ...validCart.items[0], sku: "" }] }, cartCandidate).ok, true, "SKU欠落だけでは拒否しないこと");
assert.equal(validateCartSnapshot({ item_count: 1, items: [{ ...validCart.items[0], variant_title: "浴衣" }] }, cartCandidate).ok, true, "variant ID一致時はvariant title不一致だけでは拒否しないこと");

const variantCartCandidate = { code: "A035", name: "ミニランド", variantName: "2 * ボックス", variantId: 49705257763056 };
const matchingCart = { item_count: 1, items: [{ sku: "A035", variant_id: 49705257763056, quantity: 1, product_title: "Mellojoy ミニランド A035", variant_title: "2 * ボックス" }] };
assert.equal(validateCartSnapshot(matchingCart, [variantCartCandidate]).ok, true, "variant ID・商品名・数量が一致するカートを許可すること");
const wrongVariantCart = { item_count: 1, items: [{ ...matchingCart.items[0], variant_id: 50438587187440 }] };
assert.equal(validateCartSnapshot(wrongVariantCart, [variantCartCandidate]).ok, false, "variant IDが異なるカートを拒否すること");

assert.ok(background.includes('current.status !== "checkout-ready"') && background.includes('expectedStatuses: ["checkout-ready"]'), "購入結果の記録が共通キュー内でCheckout確認後に限定されること");
assert.ok(background.includes('["completed", "failed"].includes(outcome)'), "注文完了・購入失敗の両方を記録できること");
assert.ok(popupScript.includes('outcome: "completed"'), "注文完了の手動記録をBackgroundへ送信すること");
assert.ok(popupScript.includes('outcome: "failed"'), "購入失敗の手動記録をBackgroundへ送信すること");
assert.ok(popupHtml.includes('id="markOrderFailed"'), "購入失敗の手動記録ボタンが存在すること");
assert.ok(popupStateUtils.includes("function buildProductGroups(candidates, productSeries = [])"),
  "シリーズを明示された親コード単位でグループ化すること");
assert.ok(popupStateUtils.includes("function productGroupSearchText(item)"),
  "シリーズ名・商品名・SKU・手触りを共通検索対象にすること");
const popupPrioritySlotsUI = fs.readFileSync("extension/popup-priority-slots-ui.js", "utf8");
assert.ok(popupPrioritySlotsUI.includes("groups.filter(item => productGroupSearchText(item).includes(query))"),
  "優先枠UIが検索結果を件数上限で切り捨てず全一致を表示すること");
const popupStateBundle = new Function(popupStateUtils + "\nreturn globalThis.MellojoyPopupStateUtils;")();
const uiGroups = new Map(popupStateBundle.buildProductGroups(catalog, []).map(group => [group.code, group]));
const visibleCodes = new Set();
const visibleVariantCodes = new Set();
for (const group of uiGroups.values()) {
  assert.ok(group.code && group.name, `選択グループのコード・名称があること: ${group.code}`);
  visibleCodes.add(group.code); // 親コードはシリーズ選択欄に表示される
  for (const variant of group.variants) {
    assert.ok(!visibleVariantCodes.has(variant.code), `選択UIで購入対象SKUが重複しないこと: ${variant.code}`);
    visibleVariantCodes.add(variant.code);
    visibleCodes.add(variant.code);
    const searchable = popupStateBundle.productGroupSearchText({ ...group, variants: [variant] });
    assert.ok(searchable.includes(variant.code.toLocaleLowerCase("ja")), `SKUで検索可能: ${variant.code}`);
    assert.ok(searchable.includes(variant.name.toLocaleLowerCase("ja")), `商品名で検索可能: ${variant.code}`);
  }
}
const missingFromPicker = catalog.filter(item => !visibleCodes.has(item.code)).map(item => item.code);
assert.deepEqual(missingFromPicker, [], "カタログ全商品がシリーズ選択欄またはバリエーション欄に漏れなく表示されること");
const sakuraGroup = [...uiGroups.values()].find(group => group.code === "Z071");
assert.ok(sakuraGroup, "桜シリーズが希望選択UIに存在すること");
assert.deepEqual(sakuraGroup.variants.map(item => item.code).sort(), ["Z071-6", "Z071-7", "Z071-8", "Z071-9"].sort(), "桜シリーズの全4商品が選択UIに存在すること");

const seedCatalogBlock = popupScript.slice(popupScript.indexOf("async function ensureSeedCatalog()"), popupScript.indexOf("function sessionLabel"));
assert.ok(!seedCatalogBlock.includes('item.code.includes("-")'), "初期カタログ取込時に枝番だけで親シリーズを自動推定しないこと");
assert.ok(catalogSync.includes('"parentCode"') && catalogSync.includes('merged[field] = canonical[field]') &&
  popupScript.includes("MellojoyCatalogSyncUtils.mergeCatalogCandidates(existing, seed)"),
  "商品台帳の明示的な親コードを共通マージ処理でローカル候補へ反映すること");
assert.ok(popupStateUtils.includes('const parentCode = candidate.parentCode || "";') &&
  popupScript.includes("buildEntries: buildProductSeriesEntries"),
  "シリーズ一覧でも枝番だけで親シリーズを推定しないこと");
assert.ok(popupPrioritySlotsUI.includes("priority-variant"), "希望枠UI module内でバリエーションを選択できること");
assert.ok(popupScript.includes("Products with the same SKU code cannot be set in multiple priority slots."), "希望枠の重複判定をシリーズではなく個別SKU単位にすること");
assert.ok(!popupScript.includes("同じシリーズを複数の希望枠に指定できません。"), "同一シリーズの別バリエーション選択を禁止しないこと");
assert.ok(popupPrioritySlotsUI.includes("priority-search") && popupPrioritySlotsUI.includes("priority-group"), "優先枠UI moduleにシリーズ検索とクリック式ドロップダウンがあること");
assert.ok(backgroundDetectionDecisionUtils.includes("priorityCandidates"), "選択した希望バリエーションだけを購入候補にすること");
assert.ok(backgroundDetectionDecisionUtils.includes("parentOf(other) === item.code"), "複数バリエーションの親シリーズ自体を購入候補にしないこと");
assert.ok(backgroundDetectionDecisionUtils.includes("normalizeMatchText"), "商品コードが未表示の場合も商品名から商品ページ候補を探すこと");
assert.ok(backgroundDetectionDecisionUtils.includes("const uniqueMatches = [...new Map(matches.map(match => [match.candidate.code, match])).values()]"), "同時に検知した希望商品をSKU単位で重複排除すること");
assert.ok(background.includes("type: \"START_BATCH_PURCHASE\""), "一括購入処理をcontent scriptへ渡すこと");
assert.ok(background.includes("batchCandidates"), "購入セッションに一括購入対象を保存すること");
assert.ok(productIdentityUtils.includes("function buildBatchCartPayload(verifiedCandidates, now = Date.now())"), "複数商品用の一括カートpayload生成関数が独立ユーティリティにあること");
assert.ok(contentScript.includes('fetch(shopifyAjaxPath("cart/add.js")'), "Shopify Cart APIの複数商品追加を使うこと");
assert.ok(preflightScript.includes('const requestPath = shopifyAjaxPath("products/" + encodeURIComponent(handle) + ".js")') &&
  preflightScript.includes("fetchReadWithRetry(fetch, requestPath") &&
  preflightScript.includes("response = jsonFetch.response"), "商品JSONを候補ごとに取得し、一時的な通信失敗だけ再試行すること");
assert.ok(preflightScript.includes("Promise.allSettled(candidates.map"), "商品データ照合を並列実行し、失敗候補を個別に扱うこと");
assert.ok(preflightScript.includes("resolvePurchasableProductVariantWithLearnedId"), "購入処理は商品識別の後に、在庫・鮮度を確認する専用ゲートを通すこと");
assert.ok(productIdentityUtils.includes("variant?.available !== true") && productIdentityUtils.includes("inventoryVerified: true"), "購入用Variant確定はavailable=trueの場合だけ在庫確認済みにすること");
assert.ok(productIdentityUtils.includes("item?.inventoryVerified !== true || item?.available !== true") && productIdentityUtils.includes("isInventorySnapshotAfterDetection"), "カートpayload生成でも在庫確認済み・available=true・鮮度を再検証すること");
assert.ok(backgroundDetectionDecisionUtils.includes('item.isProductPage !== true &&') && !background.includes('item.state !== "sold-out" &&'), "一覧の在庫表示は候補発見・商品識別の継続可否にのみ使い、購入可否とは分離すること");
assert.ok(backgroundDetectionDecisionUtils.includes('return { kind: "legacy-stop" }') && !backgroundDetectionDecisionUtils.includes('kind: "legacy-start"') && background.includes('decision.kind === "legacy-stop"'), "旧単品購入経路は新しい購入前照合へ引き継がず安全停止すること");

// 商品JSONの動的variant照合テスト（通信・カート追加なし）。
const resolverBundle = productIdentityBundle;
const dynamicCandidate = { code: "Z072-8", name: "メロジョイ贅沢スフレ いちご", variantName: "いちご / ミディアムサイズ / クリーミークリーム" };
const dynamicVariant = { id: 600000000001, sku: "Z072-8", title: "いちご / ミディアムサイズ / クリーミークリーム", options: ["いちご", "ミディアムサイズ", "クリーミークリーム"], available: true };
const dynamicProduct = { handle: "mellojoy-souffle", title: "メロジョイ贅沢スフレ いちご", variants: [dynamicVariant] };
const dynamicMatch = resolverBundle.resolveProductVariant(dynamicCandidate, dynamicProduct, null, "mellojoy-souffle");
assert.equal(dynamicMatch.status, "matched", "variant ID未登録でもSKUと商品情報から特定できること");
assert.equal(dynamicMatch.variantId, 600000000001, "JSON内のvariant IDを返すこと");
assert.ok(dynamicMatch.matchedFields.includes("skuObservedMatch") && dynamicMatch.matchedFields.includes("optionObservedMatch"), "SKU・option一致を補助情報として記録すること");
assert.equal(resolverBundle.resolveProductVariant(dynamicCandidate, { ...dynamicProduct, handle: "other" }, null, "mellojoy-souffle").status, "failed", "商品ハンドル不一致を拒否すること");
assert.equal(resolverBundle.resolveProductVariant(dynamicCandidate, { ...dynamicProduct, title: "別の商品" }, null, "mellojoy-souffle").reasonCode, "product-title-mismatch", "商品名不一致を拒否すること");
const differentSkuOnly = resolverBundle.resolveProductVariant(dynamicCandidate, { ...dynamicProduct, variants: [{ ...dynamicVariant, sku: "Z072-15" }] }, null, "mellojoy-souffle");
assert.equal(differentSkuOnly.reasonCode, "product-code-unconfirmed", "商品名にコードがなく登録SKUとも異なる場合は商品コードを確認できず停止すること");
assert.equal(resolverBundle.resolveProductVariant({ ...dynamicCandidate, code: "Z002" }, { ...dynamicProduct, title: "メロジョイ贅沢スフレ いちご Z002-1", variants: [{ ...dynamicVariant, sku: "" }] }, null, "mellojoy-souffle").reasonCode, "product-code-mismatch", "公式商品名に明示されたZ002-1をZ002と混同しないこと");
const noSkuMatch = resolverBundle.resolveProductVariant(dynamicCandidate, { ...dynamicProduct, variants: [{ ...dynamicVariant, sku: "" }] }, null, "mellojoy-souffle");
assert.equal(noSkuMatch.reasonCode, "product-code-unconfirmed", "商品名にもSKUにも登録コードがなければVariantが1件でも停止すること");
assert.equal(resolverBundle.resolveProductVariant(dynamicCandidate, { ...dynamicProduct, variants: [{ ...dynamicVariant, sku: "Z072-15" }] }, null, "mellojoy-souffle").reasonCode, "product-code-unconfirmed", "商品名にコードがなく別SKUだけの場合は停止すること");
const unavailableMatch = resolverBundle.resolveProductVariant(dynamicCandidate, { ...dynamicProduct, variants: [{ ...dynamicVariant, available: false }] }, null, "mellojoy-souffle");
assert.equal(unavailableMatch.status, "matched", "available=falseでも商品識別だけは成立し得る（購入許可を意味しない）こと");
assert.equal(unavailableMatch.observations.availabilityValues[0].available, false, "available=falseを診断情報として保持すること");
const unknownAvailabilityMatch = resolverBundle.resolveProductVariant(dynamicCandidate, { ...dynamicProduct, variants: [{ ...dynamicVariant, available: undefined }] }, null, "mellojoy-souffle");
assert.equal(unknownAvailabilityMatch.status, "matched", "在庫情報欠落時も識別結果と在庫可否を分離して保持すること");
const optionMismatch = resolverBundle.resolveProductVariant({ ...dynamicCandidate, variantName: "抹茶" }, dynamicProduct, null, "mellojoy-souffle");
assert.equal(optionMismatch.status, "matched", "variantが一意ならoption不一致だけでは停止しないこと");
assert.equal(optionMismatch.observations.optionMatched, false, "option不一致を診断情報に残すこと");
const ambiguousProduct = { ...dynamicProduct, title: dynamicProduct.title + " Z072-8", variants: [{ ...dynamicVariant, sku: "" }, { ...dynamicVariant, id: 600000000002, sku: "", title: "別オプション" }] };
assert.equal(resolverBundle.resolveProductVariant({ ...dynamicCandidate, variantName: "" }, ambiguousProduct, null, "mellojoy-souffle").status, "ambiguous", "複数候補は曖昧として停止すること");
assert.equal(resolverBundle.resolveProductVariant(dynamicCandidate, ambiguousProduct, null, "mellojoy-souffle").status, "ambiguous", "option名が一件に一致しても複数variantからは選ばず停止すること");
assert.equal(resolverBundle.resolveProductVariant({ ...dynamicCandidate, variantName: "" }, { ...ambiguousProduct, variants: ambiguousProduct.variants.map(v => ({ ...v, sku: "" })) }, null, "mellojoy-souffle").status, "ambiguous", "SKU・optionがなく複数variantがある場合は停止すること");
const staleMapping = resolverBundle.resolveProductVariantWithLearnedId(dynamicCandidate, dynamicProduct, null, 600000000099, "mellojoy-souffle");
assert.equal(staleMapping.status, "failed", "学習済みVariant IDが不一致ならSKU一致でも再照合せず停止すること");
assert.equal(staleMapping.reasonCode, "variant-id-mismatch", "学習済みIDの不一致理由を維持すること");
assert.equal(staleMapping.learnedMappingStale, true, "不一致の学習IDを診断対象として識別すること");
const staleSingleVariantNoSku = resolverBundle.resolveProductVariantWithLearnedId(
  dynamicCandidate,
  { ...dynamicProduct, title: dynamicProduct.title + " Z072-8", variants: [{ ...dynamicVariant, sku: "" }] },
  null, 600000000099, "mellojoy-souffle"
);
assert.equal(staleSingleVariantNoSku.status, "failed", "学習済みID不一致時はコード確認済みの単一Variantにもフォールバックしないこと");
assert.equal(staleSingleVariantNoSku.reasonCode, "variant-id-mismatch", "単一Variantでも不一致IDを停止理由として保持すること");
const stalePurchasable = resolverBundle.resolvePurchasableProductVariantWithLearnedId(
  dynamicCandidate, dynamicProduct, null, 600000000099, "mellojoy-souffle", Date.now(), Date.now()
);
assert.equal(stalePurchasable.status, "failed", "学習済みID不一致の商品は購入可能判定へ進めないこと");
assert.equal(stalePurchasable.reasonCode, "variant-id-mismatch", "購入ゲートでもVariant ID不一致を維持すること");
assert.equal(resolverBundle.resolveProductVariantWithLearnedId(dynamicCandidate, dynamicProduct, 600000000099, 600000000099, "mellojoy-souffle").status, "failed", "登録済みIDの不一致も引き続き停止すること");

assert.ok(contentScript.includes('message?.type === "START_BATCH_PURCHASE"'), "一括購入メッセージを受け取ること");
assert.ok(contentScript.includes("Not resent to avoid duplicates"), "一括追加の応答不明時に再送しないこと");

assert.ok(backgroundDetectionDecisionUtils.includes('if (page.code) return "";') &&
  backgroundDetectionDecisionUtils.includes('return detectedVariantId && registeredVariantId ? "" : "code";'),
  "a page that shows a code is never matched by name, and the same code with a different Variant ID never matches");
assert.ok(background.includes("let detectionQueue = Promise.resolve();"), "同時の商品検知を直列化して二重開始を防ぐこと");
assert.ok(background.includes("if (!result.ok || message.cartError)"), "カート内容が不一致ならチェックアウトへ進まないこと");
assert.ok(background.includes('message?.status === "cart-added" && purchaseSession.status !== "adding-to-cart"') && background.includes('message?.status === "stopped" && purchaseSession.status === "stopped"'), "重複したカート追加結果と停止後の遅延結果を無視すること");
assert.ok(background.includes("createSerialQueue()") && background.includes("purchaseQueue.enqueue"), "カートと購入結果の状態遷移を共通直列キューで処理すること");
assert.ok(background.includes('message?.status === "checkout-ready" &&') &&
  background.includes('"checkout-opening", "checkout-arrived", "queue-waiting", "checkout-ready"'),
  "Checkout画面到達後の状態通知だけを許可し、カート確認前のcheckout通知を拒否すること");
assert.ok(background.includes("/cart(?:[/?#]|$)/.test(senderPageUrl)") &&
  background.includes("sameTabReadback") &&
  background.includes("purchaseSession.cartReadbackMode === \"same-tab\""),
  "旧カートページと同一タブ公式トップページの両方で送信元URL・セッションを検証すること");
assert.ok(background.includes("senderUrl &&") && background.includes("/checkouts?(?:[/?#]|$)/.test(senderUrl)"), "checkout通知の送信元URLを確認すること");
assert.ok(background.includes("purchaseSession.batchCandidates") && background.includes("fallbackCandidate.variantName || purchaseSession.variantName"), "カート内で希望バリエーションをセッション情報からも照合すること");
assert.ok(cartValidationUtils.includes("expectedByVariantId.get(actualVariantId)") &&
  cartValidationUtils.includes("quantity !== 1") &&
  cartValidationUtils.includes("expectedNames.some"), "Cart全体read-backでVariant ID・数量・商品名を照合すること");
assert.ok(productIdentityUtils.includes("variantCodeMatches") && productIdentityUtils.includes("variant-evidence-conflict"),
  "購入前のProduct JSONでVariant子コードと登録商品コードの衝突を検出すること");
assert.ok(background.includes("nextJapanStartEpoch") && background.includes("mellojoy-daily-start"), "A daily start alarm fires at the configured start time (default 11:55 JST)");
assert.ok(background.includes("CONFIRM_DAILY_RUN") && background.includes("CANCEL_DAILY_RUN"), "日次起動の確定・キャンセル処理があること");
assert.ok(background.includes('state.dailyConfirmedDate !== japanDate()'), "前日の起動確定では当日の商品検知を許可しないこと");
assert.ok(background.includes('dailyConfirmedDate !== japanDate()'), "日付が変わったら起動確定を失効させること");
assert.ok(popupHtml.includes('id="toggleMonitor"') && fs.readFileSync("extension/board-state-utils.js", "utf8").includes('actionLabel: "Arm today"'), "本日のBot起動確定ボタンを表示すること");
assert.ok(popupScript.includes("Start unconfirmed because product settings changed"), "商品設定変更時に起動確定を解除すること");

assert.ok(detectionDispatchUtils.includes("lastItemSignatures"), "商品ごとに前回の検知情報を保持すること");
assert.ok(detectionDispatchUtils.includes("changedCount: changed.length"), "変化した商品だけをバックグラウンドへ送ること");
assert.ok(contentScript.includes("scheduleScan(true)"), "監視設定変更時は現在の商品情報を再同期すること");
assert.ok(contentScript.includes("performance.now()"), "DOM収集・JSON/HTML解析時間を計測すること");
assert.ok(contentScript.includes('type: "PERFORMANCE_METRICS"'), "処理時間をバックグラウンドへ記録すること");
assert.ok(contentScript.includes("fetchMs"), "公式HTML取得時間を計測すること");
assert.ok(contentScript.includes("responseBytes"), "取得したHTMLの応答サイズを計測すること");
assert.ok(contentScript.includes("cartProcessMs: performance.now() - purchaseStartedAt"), "商品ページからカート確認までの処理時間を計測すること");
assert.ok(background.includes("detectionToCartMs"), "商品検知からカート確認までの経過時間を計測すること");
assert.ok(background.includes("monitorWindowUtils.isAfterWindow(win, japanClock())") && background.includes('"monitor-window-utils.js"'),
  "Background work ends at the configured window end (default 12:10:00)");
assert.ok(monitorControlUtils.includes('clock < String(state.monitorEnd || "12:10")') && contentScript.includes("MellojoyMonitorControlUtils.isWithinMonitoringWindow"),
  "Page monitoring is limited to before the configured window end (default 12:10:00)");
assert.ok(background.includes('message?.type === "SET_MONITOR_WINDOW"') && background.includes("monitorWindowUtils.validateWindow(message.window || {})"),
  "The monitoring window is changed only through the validating background handler");
assert.ok(contentScript.includes('second: "2-digit"'), "監視時間判定に秒を含めること");
assert.ok(background.includes("message.metrics?.cartProcessMs"), "商品ページ内のカート処理時間を受け取ること");
assert.ok(preflightScript.includes("cartBaselineMs"), "購入前カート確認の時間を個別計測すること");
assert.ok(preflightScript.includes("productJsonWallMs"), "商品JSONの並列取得時間を計測すること");
assert.ok(preflightScript.includes("productJsonTotalMs"), "商品JSONリクエストの累積時間を計測すること");
assert.ok(preflightScript.includes("variantValidationMs"), "商品名・商品CD・variantの照合時間を計測すること");
assert.ok(contentScript.includes("cartAddRequestMs"), "一括カート追加POSTの時間を個別計測すること");
assert.ok(contentScript.includes("preCartAddReadyMs"), "カート追加可能状態までの時間を計測すること");
assert.ok(background.includes("candidateMatchingMs"), "バックグラウンド候補照合時間を計測すること");
assert.ok(preflightScript.includes("phaseMetrics.candidateMatchingMs") && preflightScript.includes("detectionTiming.candidateMatchingMs"), "候補照合時間を購入計測へ引き継ぐこと");
assert.ok(preflightScript.includes("productJsonWallEndedAt - productJsonWallStartedAt"), "商品JSONの並列時間をリクエスト期間だけで計測すること");
assert.ok(popupExportUtils.includes('"candidateMatchingMs"'), "詳細な購入計測値をCSVへ出力すること");
assert.ok(popupExportUtils.includes('"productJsonWallMs"') && popupExportUtils.includes('"cartAddRequestMs"'), "商品JSONとカート追加の計測値をCSVへ出力すること");
assert.ok(contentScript.includes('source: "poll-html"'), "HTML方式の計測を識別できること");
assert.ok(contentScript.includes('source: "page-comparison"'), "ページ別の初回検知時刻を記録すること");
assert.ok(contentScript.includes('source: "page-comparison-poll"'), "商品一覧ページを比較用に定期取得すること");
assert.ok(contentScript.includes("collectionPollState.onSuccess(startedAtEpoch)") &&
  monitorPollingStateUtils.includes("nextAt : Number(startedAt)) + interval()") &&
  monitorPollingStateUtils.includes("RESTOCK_BURST_MS = 60 * 1000, BURST_INTERVAL_MS = 500, BURST_PAGE_INTERVAL_MS = 1500, BURST_HOME_INTERVAL_MS = 5000, NORMAL_INTERVAL_MS = 1000"),
  "The product list is requested about once per second, and in the first minute after the restock time every 1.5 s beside the data list, or every 0.5 s without it");
assert.ok(contentScript.includes("collectionPollState.onFailure(error, Date.now(), pollingFailureDecision)") &&
  monitorNetworkUtils.includes("const delays = [1000, 2000, 4000, 8000, 15000, 30000]"),
  "商品一覧の取得失敗時は既存network policyで段階的にバックオフすること");
assert.ok(!contentScript.includes("nextCollectionPollAt = Date.now() + 5000"), "旧5秒間隔の比較取得を残さないこと");
assert.ok(contentScript.includes('recordPageComparison("homepage", items)'), "トップページの初回検知を記録すること");
assert.ok(contentScript.includes('recordPageComparison("collection", items, observedAt)'), "商品一覧の初回検知を記録すること");
assert.ok(contentScript.includes('source: "ajax-product-json"'), "Ajax JSON方式の計測を識別できること");
assert.ok(contentScript.includes('"/products/" + productHandle + ".js"'), "検証済みの商品ハンドルからAjax Product API URLを構築すること");
assert.ok(contentScript.includes("let ajaxProbeDone = false"), "Ajax API診断を1ページにつき1回に制限すること");
assert.ok(contentScript.includes("variantCount:"), "Ajax APIの商品バリエーション数を計測すること");
assert.ok(background.includes('"variants " + Number(metrics.variantCount'), "Ajax APIの応答項目をログ表示すること");
assert.ok(background.includes('"fetch " + Number(metrics.fetchMs'), "ネットワーク取得時間をログ表示すること");
assert.ok(background.includes('message?.type === "PERFORMANCE_METRICS"'), "処理時間を通信ログへ保存すること");
assert.ok(contentScript.includes("monitorControl.startPolling") && contentScript.includes("pollOfficialPage();") &&
  monitorControlUtils.includes("if (owner) tick();") && monitorControlUtils.includes(": 1000;"),
  "毎秒監視間隔を維持すること");
assert.ok(contentScript.includes("CHECK_MONITOR_OWNER") && contentScript.includes("monitorControl.isOwner() && location.pathname === \"/\"") && contentScript.includes("pollOfficialPage();") && contentScript.includes("pollComparisonCollection();"), "所有者確認後にトップページの初回HTML確認を開始すること");
assert.ok(contentScript.includes("pollState.onSuccess(requestStartedAtEpoch)") && monitorPollingStateUtils.includes("nextAt : Number(startedAt)) + interval()"), "トップページHTMLの取得間隔をリクエスト開始時刻基準にすること");
assert.ok(contentScript.includes("collectionPollState.onSuccess(startedAtEpoch)") && monitorPollingStateUtils.includes("nextAt : Number(startedAt)) + interval()"), "商品一覧HTMLの取得間隔をリクエスト開始時刻基準にすること");
assert.ok(contentScript.includes("async function probeAjaxProduct(items, generation)"), "Ajax診断を独立した非同期処理に分離すること");
assert.ok(contentScript.includes('else if (document.hidden) chrome.runtime.sendMessage({ type: "BURST_WAIT", waitMs })') &&
  background.includes('if (message?.type === "BURST_WAIT")'), "The restock burst keeps its pace in a hidden tab, where Chrome runs timers once per second");
assert.ok(!contentScript.includes("collectionPage"), "商品一覧タブ用の古い監視分岐を残さないこと");
assert.ok(contentScript.includes("void probeAjaxProduct(items, request.generation)"), "Ajax診断をHTML監視の完了待ちにしないこと");
assert.ok(!contentScript.includes("await probeAjaxProduct(items)"), "Ajax診断の応答待ちでHTML監視を止めないこと");
assert.ok(popupScript.includes('chrome.storage.local.get(["enabled", "dailyConfirmedDate", "status"'), "ポップアップが本日の起動確定日をstorageから読み込むこと");
assert.ok(popupStateUtils.includes("function canResetPurchase(status)") &&
  popupScript.includes("canResetPurchase, sessionLabel"), "購入セッションの解除可否と表示名を共通ユーティリティで判定すること");
assert.ok(popupScript.includes('$("#fetchThumbnails").disabled = confirmedToday'), "監視中は画像収集ボタンを無効にすること");
assert.ok(thumbnailCollector.includes("Image fetching is paused while today's run is armed."), "画像収集関数側でも監視中の通信を拒否すること");
assert.ok(popupScript.includes('if (!canResetPurchase(purchaseSession?.status) && !cartAddAttemptLock)'), "解除ボタンのクリック時にも進行中状態を再確認すること");

assert.ok(contentScript.includes("MellojoyDomMutationObserver.observe") &&
  domMutationObserverScript.includes("new MutationObserverCtor") &&
  domMutationObserverScript.includes("function isRelevantMutation(record, locationRef"),
  "MutationObserverの登録と商品関連DOM判定を独立モジュールへ分離すること");
assert.ok(contentScript.includes("MellojoyDomScanScheduler.createFrameScheduler") &&
  contentScript.includes("scanScheduler.schedule()") &&
  domScanSchedulerScript.includes("if (queued) return false") &&
  domScanSchedulerScript.includes("finally"),
  "requestAnimationFrameによるスキャン予約の重複抑制を独立モジュールへ分離すること");
assert.ok(contentScript.includes("MellojoyDomScanExecutor.createScanExecutor") &&
  domScanExecutorScript.includes("function createScanExecutor") &&
  domScanExecutorScript.includes("domMutationToScanMs") &&
  purchaseContentScript.js.indexOf("dom-scan-executor.js") < purchaseContentScript.js.indexOf("content.js"),
  "DOMスキャン実行条件・収集・計測を独立モジュールへ委譲すること");
assert.ok(purchaseContentScript.js.indexOf("dom-mutation-observer.js") < purchaseContentScript.js.indexOf("content.js") &&
  purchaseContentScript.js.indexOf("dom-scan-scheduler.js") < purchaseContentScript.js.indexOf("content.js"),
  "DOM監視・スキャン予約モジュールをContent Scriptより先に読み込むこと");
assert.ok(contentScript.includes("async function pollOfficialPage()"), "公式ページの商品情報を定期確認すること");
assert.ok(contentScript.includes('cache: "no-cache"'), "通常ページの条件付き再検証を利用すること");
assert.ok(contentScript.includes("new DOMParser().parseFromString"), "取得したHTMLをDOM解析して商品情報を照合すること");
assert.ok(domProductCollectorScript.includes("root !== documentRef") && contentScript.includes("documentRef: document"), "取得HTML側は画面レイアウトに依存せず商品情報を判定すること");
assert.ok(domProductCollectorScript.includes("card.textContent"), "取得HTMLからも商品カードのテキストを取得すること");
assert.ok(monitorNetworkUtils.includes("const delays = [1000, 2000, 4000, 8000, 15000, 30000]") && contentScript.includes("pollState.onFailure(error, Date.now(), pollingFailureDecision)"), "失敗時に通信間隔を段階的に延ばすこと");
assert.ok(monitorNetworkUtils.includes("function pollingResponsePolicy("), "HTTP応答を安全停止・再試行に分類すること");
assert.ok(monitorNetworkUtils.includes("function pollingFailureDecision("), "通信失敗回数に応じて段階的再試行・停止を判定すること");
assert.ok(contentScript.includes("response.status") && contentScript.includes("responsePolicy.stop"), "HTTP状態に応じて監視を制御すること");
assert.ok(contentScript.includes("if (!response.ok) {") &&
  contentScript.includes("httpError.retryableServerError = response.status >= 500 && response.status <= 599"),
  "HTTPエラー時に5xxを一時障害として段階再試行へ分類すること");
assert.ok(contentScript.includes('pollingResponsePolicy(response.status, response.url)'), "公式サイト外への転送を含む不正応答を検知すること");
assert.ok(background.includes('message?.type === "MONITOR_ACCESS_BLOCKED"'), "通信条件による監視停止をバックグラウンドへ反映すること");
assert.ok(!contentScript.includes("location.reload()"), "監視のための定期的な全面再読み込みを行わないこと");

assert.ok(domProductCollectorAdapterScript.includes("function officialImageUrl") &&
  domProductCollectorAdapterScript.includes("MellojoyThumbnailUtils?.isOfficialImageUrl?.(url.href)") &&
  thumbnailUtils.includes("url.protocol === \"https:\"") &&
  contentScript.includes("MellojoyDomProductCollectorAdapter.createCollector"),
  "共有thumbnail-utilsで公式ストア画像URLのみをDOM collector adapter経由で抽出すること");
assert.ok(thumbnailCollector.includes("codes.length !== 1"), "複数SKUを含む曖昧な商品カードに画像を割り当てないこと");
assert.ok(thumbnailUtils.includes("(?:A|B|D|Z)\\d{3}(?:-\\d{1,2})?"), "A系を含む枝番付きSKUを完全なコードとして抽出すること");
assert.ok(!thumbnailCollector.includes("item.parentCode ? imageByCode.get"), "親シリーズ画像を個別バリエーションへ流用しないこと");
assert.ok(thumbnailUtils.includes('thumbnailSource: "official-exact-sku"'), "公式画像のSKU完全一致取得元を記録すること");
assert.ok(domProductCollectorScript.includes("variantLabels"), "公式商品フォームからバリエーション名を取得すること");
assert.ok(catalog.filter(item => item.variantName).length >= 20, "既知シリーズの公式バリエーション名が登録されていること");
const retiredCandidateCodes = new Set(["Z072-5", "Z072-10", "Z067-2"]);
assert.ok(catalog.every(item => !retiredCandidateCodes.has(item.code)), "整理済みの旧候補コードを商品台帳に残さないこと");
const souffleMatcha = catalog.find(item => item.code === "Z001-3");
assert.ok(souffleMatcha && souffleMatcha.parentCode === "Z001" && souffleMatcha.name.includes("抹茶"), "贅沢スフレの抹茶をZ001シリーズに登録すること");
const sakuraCodes = new Set(catalog.filter(item => item.code === "Z071" || item.parentCode === "Z071").map(item => item.code));
assert.deepEqual([...sakuraCodes].sort(), ["Z071", "Z071-6", "Z071-7", "Z071-8", "Z071-9"].sort(), "桜シリーズの親商品と4バリエーションを保持すること");
assert.ok(popupScript.includes('new Set(["Z072-5", "Z072-10", "Z067-2", "Z027", "Z027-5", "Z027-8"])'), "正しいZ072旧候補と未発売Z027の既存データを移行削除すること");
assert.ok(popupScript.includes("const withSakura"), "桜シリーズを既存のローカルシリーズ一覧にも反映すること");



const z071Series = catalog.filter(item => item.code === "Z071" || item.parentCode === "Z071");
assert.deepEqual(z071Series.map(item => [item.code, item.name, item.texture]), [
  ["Z071", "桜シーズン", "ムースクリーム"],
  ["Z071-6", "桜", "ムースクリーム"],
  ["Z071-7", "浴衣羊", "ムースクリーム"],
  ["Z071-8", "浴衣", "ムースクリーム"],
  ["Z071-9", "うさぎ桜餅", "ムースクリーム"]
], "Z071シリーズの親コード・4商品・商品名・触感が正しいこと");
for (const item of z071Series) assert.equal(item.enabledForPurchase, false, `Z071追加商品は初期購入OFF: ${item.code}`);

assert.ok(catalog.every(item => !["Z027", "Z027-5", "Z027-8"].includes(item.code)), "未発売のZ027シリーズを商品台帳に含めないこと");
assert.ok(popupScript.includes('series.filter(item => !["Z027"].includes(item.code))'), "ローカルシリーズ一覧から未発売のZ027を除去すること");

const expectedParentSeriesNames = {
  "Z001": "贅沢スフレ",
  "Z072": "メロジョイ贅沢スフレ",
  "Z024": "クリームワッフル",
  "Z050": "フルーツマーケット",
  "Z058": "バレンタイン限定メロロマンス",
  "Z074": "クッキークラブ",
  "Z091": "ハッピー・メロウィーン",
  "Z079": "アイス",
  "A029": "カップケーキ（仮）",
  "A033": "ながーいシリーズ",
  "Z028": "チーズベアー",
  "Z060": "ダブルブレッド極厚仕立て",
  "Z062": "バタークリームチーズ"
};
for (const [code, name] of Object.entries(expectedParentSeriesNames)) {
  const parent = catalog.find(item => item.code === code);
  assert.ok(parent, `親シリーズが存在すること: ${code}`);
  assert.equal(parent.name, name, `親シリーズ名が一致すること: ${code}`);
}

const addedCatalogExpectations = {
  "A018": ["クラウドフロストドーナツ", "未分類"],
  "A042": ["ドーパミン王国シリーズ第二弾", "不明"],
  "A021": ["癒しの猫爪", "ぱんぱんパンケーキ"],
  "A029": ["カップケーキ（仮）", "複数"],
  "A033": ["ながーいシリーズ", "もちもちもち"],
  "Z001": ["贅沢スフレ", "複数"],
  "Z002": ["バター", "もちもちもち"],
  "Z002-1": ["バター", "ムースクリーム"],
  "Z072": ["メロジョイ贅沢スフレ", "複数"],
  "Z072-2": ["メロジョイ贅沢スフレ ノーマル", "ムースクリーム"],
  "Z072-8": ["メロジョイ贅沢スフレ いちご", "クリーミークリーム"],
  "Z072-15": ["メロジョイ贅沢スフレ いちご", "ムースクリーム"],
  "Z028": ["チーズベアー", "複数"],
  "Z038": ["ターキーパーティー", "もちもちもち"],
  "Z049": ["ソーセージ姫", "もちもちもち"],
  "Z060": ["ダブルブレッド極厚仕立て", "複数"],
  "Z062": ["バタークリームチーズ", "複数"],
  "Z065": ["ココナッツツイスト", "ぱんぱんパンケーキ"],
  "Z069": ["ひなあられスフレ", "もちもちもち"]
};
for (const [code, [name, texture]] of Object.entries(addedCatalogExpectations)) {
  const item = catalog.find(entry => entry.code === code);
  assert.ok(item, `追加商品・シリーズが台帳に存在すること: ${code}`);
  assert.equal(item.name, name, `商品名が一致すること: ${code}`);
  assert.equal(item.texture, texture, `触感が一致すること: ${code}`);
  assert.equal(item.enabledForPurchase, false, `追加登録は初期購入OFF: ${code}`);
}
const expectedTextureOptions = {
  "A029": ["もちもちもち", "ぱんぱんパンケーキ"],
  "Z001": ["クリーミークリーム", "ムースクリーム"],
  "Z072": ["クリーミークリーム", "ムースクリーム"],
  "Z028": ["もちもちもち", "ねっとりヨーグルト"],
  "Z060": ["もちもちもち", "ねっとりヨーグルト"],
  "Z062": ["もちもちもち", "ぱんぱんパンケーキ", "ムースクリーム"]
};
for (const [code, textures] of Object.entries(expectedTextureOptions)) {
  assert.deepEqual(catalog.find(item => item.code === code).textureOptions, textures, "複数触感の詳細を保持すること: " + code);
}
assert.equal(catalog.find(item => item.code === "Z028-4").parentCode, "Z028", "Z028-4をチーズベアーシリーズに紐付けること");
assert.equal(catalog.find(item => item.code === "Z060-1").parentCode, "Z060", "Z060-1をダブルブレッドシリーズに紐付けること");
assert.deepEqual(["Z072-2", "Z072-8", "Z072-15"].map(code => catalog.find(item => item.code === code)?.parentCode), ["Z072", "Z072", "Z072"], "Z072の3バリエーションを親シリーズへ紐付けること");
assert.ok(popupHtml.includes('src="catalog-sync-utils.js"') && popupHtml.indexOf('src="catalog-sync-utils.js"') < popupHtml.indexOf('src="popup.js"') &&
  catalogSync.includes("mergeCatalogCandidates") && popupScript.includes("MellojoyCatalogSyncUtils.mergeCatalogCandidates(existing, seed)"),
  "公式カタログを優先する共通マージ処理をポップアップ起動前に読み込んで使うこと");
assert.ok(popupScript.includes("const syncedCandidates = merged;") &&
  !popupScript.includes("syncPurchaseFlags(merged, cleanedSlots)"),
  "カタログ更新時に優先枠から購入ON/OFFを再計算しないこと");
assert.deepEqual(["Z072-2", "Z072-8", "Z072-15"].map(code => catalog.find(item => item.code === code)?.variantName), [
  "ノーマル / ミディアムサイズ / ムースクリーム",
  "いちご / ミディアムサイズ / クリーミークリーム",
  "いちご / ミディアムサイズ / ムースクリーム"
], "Z072の味・サイズ・手触りをそのまま保持すること");

assert.ok(popupScript.includes('["A029", "カップケーキ（仮）"]') && popupScript.includes('["A033", "ながーいシリーズ"]'), "A029・A033の親シリーズをローカル一覧へ移行すること");
assert.ok(popupScript.includes('["Z028", "チーズベアー"]') && popupScript.includes('["Z060", "ダブルブレッド極厚仕立て"]') && popupScript.includes('["Z062", "バタークリームチーズ"]'), "Z028・Z060・Z062の親シリーズをローカル一覧へ移行すること");

const iceProducts = catalog.filter(item => item.code === "Z079" || item.parentCode === "Z079");
assert.deepEqual(iceProducts.map(item => [item.code, item.name]).sort((a, b) => a[0].localeCompare(b[0])), [
  ["Z079-3", "アイス 特濃牛乳"],
  ["Z079-4", "アイス プレミアム抹茶"],
  ["Z079", "アイス"]
].sort((a, b) => a[0].localeCompare(b[0])), "Z079シリーズに特濃牛乳とプレミアム抹茶を登録すること");
assert.ok(iceProducts.every(item => item.enabledForPurchase === false), "Z079シリーズは初期購入OFFにすること");
assert.ok(popupScript.includes('["Z079", "アイス"]'), "Z079シリーズを既存ローカルシリーズ一覧にも移行すること");

const expectedNewProducts = {
  "A036": ["トーストスティック、集合！", "ムースクリーム"],
  "Z078-1": ["ふわふわ肉球ミルクパフ", "ねっとりヨーグルト"],
  "Z078-2": ["ふわふわ肉球ミルクパフ", "ムースクリーム"],
  "Z078-3": ["ふわふわ肉球ミルクパフ", "もちもちもち"],
  "Z092-1": ["ドカン！やきいも", "もちもちもち"],
  "Z053-1": ["大満足焼き餅", "ムースクリーム"],
  "Z024-4": ["クリームワッフル さんかく", "未分類"],
  "Z024-5": ["クリームワッフル まる", "未分類"],
  "Z024-6": ["クリームワッフル スクエア", "未分類"]
};
for (const [code, [name, texture]] of Object.entries(expectedNewProducts)) {
  const item = catalog.find(entry => entry.code === code);
  assert.ok(item, `追加商品が台帳に存在すること: ${code}`);
  assert.equal(item.name, name, `商品名が一致すること: ${code}`);
  assert.equal(item.texture, texture, `触感・形状ラベルが一致すること: ${code}`);
  assert.equal(item.enabledForPurchase, false, `追加商品は初期購入OFF: ${code}`);
}
for (const code of ["Z078-1", "Z078-2", "Z078-3"]) {
  assert.equal(catalog.find(item => item.code === code).parentCode, "Z078", `${code}の親シリーズコード`);
}
for (const code of ["Z024-4", "Z024-5", "Z024-6"]) {
  assert.equal(catalog.find(item => item.code === code).parentCode, "Z024", `${code}の親シリーズコード`);
}

console.log(`検証OK: Manifest V3 / 商品台帳 ${catalog.length}件 / シリーズ・バリエーション / 公式サムネイル / コード重複なし / 初期自動購入OFF / 購入フロー安全条件OK`);

assert.ok(popupScript.includes("imageLibrary"), "取得画像を画像ライブラリに保存すること");
assert.ok(popupScript.includes("renderImageLibrary"), "画像ライブラリをポップアップに表示すること");
assert.ok(popupScript.includes("MellojoyThumbnailUtils.applyManual"), "ライブラリ画像を手動割り当てできること");
assert.ok(popupScript.includes("MellojoyThumbnailUtils.clearManual"), "手動割り当てを解除できること");
assert.ok(thumbnailUtils.includes("if (!imageUrl || item.manualImageUrl) return item;"), "自動取得で手動割り当て画像を上書きしないこと");
assert.ok(popupHtml.includes('id="imageLibraryList"'), "画像ライブラリ表示領域があること");
assert.ok(popupHtml.includes('src="thumbnail-utils.js"'), "サムネイル共通処理をポップアップから読み込むこと");
assert.ok(thumbnailUtils.includes('thumbnailSource: "manual-library"'), "手動割り当て元を記録すること");
assert.ok(thumbnailUtils.includes("cdn.shopify.com"), "公式Shopify画像CDNのみを許可すること");
assert.ok(thumbnailCollector.includes("if (enabled && dailyConfirmedDate === today)") && thumbnailCollector.includes("productUrl.hostname !== \"www.mellojoyjapan.com\""), "公式画像収集は監視中を避け、日本公式URLだけを取得すること");
assert.ok(!thumbnailCollector.includes("isWithinOfficialWindow"), "手動の公式画像取得に時間帯制限を設けないこと");
assert.ok(thumbnailCollector.includes("if (item.imageUrl || current?.imageUrl || current?.manualImageUrl || current?.autoImageUrl) continue;"), "既存画像のある商品ページを再取得しないこと");
assert.ok(thumbnailCollector.includes("const codeAlreadyHasImage = Boolean(catalogItem?.imageUrl || currentCandidate?.imageUrl ||") && thumbnailCollector.includes("if (assignedImageUrls.has(imageUrl) || codeAlreadyHasImage) continue;"), "既存画像のある商品コードは一覧画像の再取得・上書きをスキップすること");
assert.ok(thumbnailCollector.includes("if (!imageUrl || item.imageUrl || item.manualImageUrl || item.autoImageUrl) return item;"), "既存の自動画像・手動画像を再取得結果で上書きしないこと");
assert.ok(thumbnailCollector.includes("; registered URLs checked "), "画像取得結果に登録済み商品ページの確認件数を表示すること");

assert.ok(checkoutProgressScript.includes('type: "CHECKOUT_PROGRESS"') &&
  checkoutProgressScript.includes("detectCheckoutQueueIndicator") &&
  checkoutProgressScript.includes("checkoutUiReadiness") &&
  checkoutProgressScript.includes("queue-waiting") &&
  checkoutProgressScript.includes("queue-passed") &&
  !checkoutProgressScript.includes("setTimeout(inspect, 300)") &&
  manifest.content_scripts.some(item => item.js?.includes("checkout-progress.js") && item.run_at === "document_start") &&
  !contentScript.includes("startCheckoutProgressObserver"),
  "Checkout専用の軽量検知をdocument_startで起動し、固定300ms待機と重複監視をなくすこと");
assert.ok(contentScript.includes("function preArmCheckoutButton()") &&
  contentScript.includes("checkoutButtonPreArmedAt") &&
  contentScript.includes("checkoutButtonIsUsable(cachedCheckoutButton)") &&
  background.includes("Promise.all([") &&
  background.includes("checkoutButtonPreArmAgeMs"),
  "カート画面でCheckoutボタンを事前検出し、遷移準備を並行処理して時間を記録すること");
assert.ok(background.includes("createSerialQueue()") &&
  background.includes("recordCheckoutNavigationEvent") && background.includes("purchaseSessionStore.update") &&
  background.includes("purchaseQueue.enqueue") && !background.includes("checkoutTraceWriteQueue"),
  "Checkout進捗とwebNavigation計測を含むpurchaseSession更新を同じ直列キューに統一すること");
const navigationTraceStart = background.indexOf("function recordCheckoutNavigationEvent(");
const navigationTraceEnd = background.indexOf("function registerCheckoutTraceListener", navigationTraceStart);
const navigationTraceSource = background.slice(navigationTraceStart, navigationTraceEnd);
assert.ok(navigationTraceSource.includes("purchaseSessionStartedAt: checkoutTimingUtils.toFiniteOrNull(purchaseSession.startedAt)"),
  "Navigation trace metrics must carry the same purchase-session correlation key as Checkout progress metrics");
assert.ok(background.includes("checkoutPreparationMs") &&
  background.includes("checkoutNavigationRequestedAt") &&
  background.includes("checkoutRequestToArrivalMs") &&
  background.includes("queueWaitMs") &&
  background.includes("checkoutReadyAfterQueueMs"),
  "Checkout前処理・画面到達・待機時間を別々に保存すること");
assert.ok(checkoutTimingUtils.includes("function toFiniteOrNull") &&
  checkoutTimingUtils.includes("function elapsedMs") &&
  checkoutTimingUtils.includes("function formatDuration") &&
  background.includes('importScripts("checkout-navigation-trace-utils.js", "checkout-timing-utils.js")') &&
  popupHtml.includes('<script src="checkout-timing-utils.js"></script>') &&
  manifest.content_scripts.some(item => item.js?.indexOf("checkout-timing-utils.js") >= 0 &&
    item.js.indexOf("checkout-timing-utils.js") < item.js.indexOf("checkout-progress.js")),
  "Checkout計測共通処理を各実行環境で利用前に読み込むこと");
assert.ok(!background.includes("Number(next.checkoutNavigationDispatchMs) || null") &&
  !background.includes("Number(next.queueWaitMs) || null") &&
  popupScript.includes("MellojoyCheckoutTimingUtils.formatDuration(value)"),
  "実測0msをnullに変換せず、Popupで0msを表示すること");
assert.ok(popupScript.includes("renderCheckoutTiming") &&
  popupHtml.includes('id="checkoutTiming"'),
  "Checkout遷移・待機時間を購入状況パネルに表示すること");
assert.ok(background.includes("for (const item of items) {") && background.includes("MellojoyDiscoveryUtils.matchKeywords(item, discoveryKeywords)"), "既存SKUに加え、コード未確認のキーワード一致商品も新商品照合リストへ記録すること");
assert.ok(background.includes("if (!item.code && (!matchedKeywords.length || !officialProductUrl)) continue;"), "コード未確認のキーワード候補は一致キーワードと日本公式商品URLを必須にすること");
assert.ok(popupHtml.includes('id="discoveryKeywords"') && popupHtml.includes('id="saveDiscoveryKeywords"'), "自由な新商品検知キーワードを設定・保存できること");
assert.ok(background.includes("catalogMatchCode: registered.has(item.code) ? item.code : \"\""), "既存カタログとのSKU一致を記録すること");
assert.ok(popupDiscoveryUI.includes("Merge into selected existing product"), "検出商品を選択した既存商品へ統合できること");
assert.ok(popupDiscoveryUI.includes('register.textContent = "Register as new"'), "未登録商品をカタログへ追加できること");
assert.ok(popupScript.includes("MellojoyThumbnailUtils.applyManual"), "検出画像を既存商品へ手動割り当てできること");
assert.ok(popupScript.includes("discoveredProducts: (latest.discoveredProducts || []).filter"), "既存商品への統合後に検出候補一覧から除外すること");
assert.ok(popupScript.includes("markDiscoveryRegistered(item)") &&
  popupScript.includes("MellojoyPopupDiscoveryStorageUtils.removeDiscovery"),
  "新規登録結果を最新Storageへ記録し、再検出を抑止すること");
assert.ok(popupScript.includes('onHold: item => updateDiscoveryResolution(item, "hold")'), "検出商品を保留できること");
assert.ok(popupScript.includes('onIgnore: item => updateDiscoveryResolution(item, "ignored")'), "検出商品を対象外にできること");
assert.ok(popupScript.includes("The same product code is already registered for a different product or URL") && popupScript.includes("current.some(candidate => candidate.code === code)"), "既存SKUの二重登録・別URLとのコード衝突を防ぐこと");
assert.ok(popupScript.includes("MellojoyPopupDiscoveryUtils.buildNewCandidate") && popupDiscoveryUtils.includes("enabledForPurchase: false"), "新規登録商品を自動購入対象にしないこと");

assert.ok(popupScript.includes('const CODE_PATTERN = /^(?:A|B|D|Z)\\d{3}(?:-\\d{1,2})?$/i;'), "A/B/D/Z系の枝番付き個別商品コードを受け付けること");
assert.ok(popupDiscoveryUI.includes('kind.value === "variant"'), "親シリーズから派生商品を登録できること");
assert.ok(popupDiscoveryUI.includes('kind.value === "series"'), "親シリーズ単体を管理コードとして登録できること");
assert.ok(popupScript.includes("productSeries: [...series.filter"), "親シリーズ情報を購入商品とは別に保存すること");
assert.ok(popupScript.includes('function renderProductSeries'), "親シリーズ管理欄を表示すること");
assert.ok(popupStateUtils.includes("function buildProductGroups(candidates, productSeries = [])"), "優先順位検索に親シリーズ一覧を含めること");
assert.ok(popupPrioritySlotsUI.includes("buildProductGroups(candidateList, productSeries)"), "登録済み親シリーズを優先枠UIの検索候補へ統合すること");
assert.ok(popupScript.includes("state.productSeries || []"), "ローカル親シリーズ一覧を検索UIへ渡すこと");
assert.ok(popupScript.includes('Change product name'), "登録済み商品の名前を変更できること");
assert.ok(popupScript.includes('Delete from product catalog'), "登録済み商品を確認付きで削除できること");
assert.ok(popupDiscoveryUI.includes('Delete from history'), "新商品検出履歴を削除できること");
assert.ok(popupScript.includes('refreshPopup();') && !popupScript.includes('load();'), "画面更新処理を明示的なrefreshPopupに統一すること");
assert.ok(background.includes('deletedDiscoveryKeys.has(discoveryKey)'), "削除した検出履歴を再検出時に復活させないこと");

assert.ok(popupScript.includes("discoveredProducts: (latest.discoveredProducts || []).filter"), "既存商品へ統合した検出候補を一覧から除去すること");
assert.ok(popupDiscoveryStorageUtils.includes("discoveries.filter(discovery => discoveryKey(discovery) !== key)"), "新規登録・親シリーズ登録済み候補を最新一覧から除去すること");
assert.ok(popupDiscoveryStorageUtils.includes("new Set([...deletedDiscoveries, key])") &&
  popupDiscoveryStorageUtils.includes(".slice(-500)"), "解決済み候補のtombstoneを上限500件で保持して再検出を抑止すること");

assert.ok(popupDiscoveryUI.includes("const refreshMatches = () =>"), "コード・商品名から既存商品候補を検索すること");
assert.ok(popupDiscoveryUI.includes("const makeChoice = (entry, imageUrl, meta, onChoose)"), "照合候補を画像付きで表示すること");
assert.ok(popupDiscoveryUI.includes("const seriesImage = code =>"), "親シリーズ候補に子商品のサムネイルを表示すること");
assert.ok(popupDiscoveryUI.includes("const manualBranch = document.createElement(\"input\")"), "枝番を手入力できること");
assert.ok(popupDiscoveryUI.includes("const branchSelect = document.createElement(\"select\")"), "枝番をプルダウンから選択できること");
assert.ok(popupDiscoveryUI.includes("const textureChoices ="), "種類・手触りを候補から選べること");
assert.ok(popupScript.includes("markDiscoveryRegistered(item)") &&
  popupScript.includes("MellojoyPopupDiscoveryStorageUtils.removeDiscovery"),
  "新規登録後に最新Storageから検出商品を除外し、再検出を抑止すること");
assert.ok(!popupHtml.includes('id="addForm"'), "商品登録導線を旧コードのみの簡易登録フォームに分散させないこと");
console.log("商品登録UI: PASS（既存候補のコード・名称検索、画像付き照合、親シリーズ画像選択、枝番プルダウン・手入力、種類選択、登録後の検出欄除外）");

const serviceWorkerRecoveryTest = fs.readFileSync("scripts/test-service-worker-recovery.mjs", "utf8");
assert.ok(manifest.background?.service_worker === "background.js" &&
  background.includes('importScripts("background-monitor-ownership-utils.js", "purchase-session-queue-utils.js"') &&
  serviceWorkerRecoveryTest.includes("workerAfterRestart") &&
  serviceWorkerRecoveryTest.includes("stale-session") &&
  serviceWorkerRecoveryTest.includes("duplicate cart-add transition"),
  "P1-2 Service Worker restart・Storage復旧・旧応答破棄・二重実行fixtureを維持すること");


// Keep Checkout progress and navigation-trace persistence on the shared purchase queue.

assert.ok(popupScript.includes("displayedPurchaseSessionIdentity") &&
  popupScript.includes("sessionStartedAt: expectedSession.startedAt") &&
  popupScript.includes("tabId: expectedSession.tabId"),
  "Popupの手動結果記録は表示時点のsessionId・startedAt・tabIdを送信すること");
assert.ok(background.includes("const expectedSessionKey = expectedSessionId") &&
  background.includes('expectedSessionKey, expectedTabId, expectedStatuses: ["checkout-ready"]') &&
  background.includes("Number(current.startedAt) !== expectedStartedAt"),
  "手動結果記録は期待したセッション世代・タブ・開始時刻が一致する場合だけ更新すること");

assert.ok(orderOutcomeUtils.includes("function detectOrderOutcome") &&
  manifest.content_scripts.some(item => item.js?.includes("order-outcome-utils.js") &&
    item.js.indexOf("order-outcome-utils.js") < item.js.indexOf("checkout-progress.js")) &&
  checkoutProgressScript.includes("AUTO_ORDER_OUTCOME_DETECTED") &&
  background.includes("official-page-observer") &&
  background.includes("setMonitorOwner(null)") &&
  background.includes('enabled: false, dailyConfirmedDate: ""'),
  "公式注文完了・明示的決済拒否だけを自動判定し、Discord通知後に監視を終了すること");
execFileSync(process.execPath, ["scripts/test-purchase-preflight-handoff.mjs"], { stdio: "inherit" });
execFileSync(process.execPath, ["scripts/test-product-json-collection.mjs"], { stdio: "inherit" });
execFileSync(process.execPath, ["scripts/test-order-outcome-utils.mjs"], { stdio: "inherit" });
execFileSync(process.execPath, ["scripts/test-daily-metric-reset.mjs"], { stdio: "inherit" });
execFileSync(process.execPath, ["scripts/test-cart-add-uncertainty-lock.mjs"], { stdio: "inherit" });

execFileSync(process.execPath, ["scripts/test-monitor-polling-state.mjs"], { stdio: "inherit" });
execFileSync(process.execPath, ["scripts/test-collection-json.mjs"], { stdio: "inherit" });
execFileSync(process.execPath, ["scripts/test-popup-export-utils.mjs"], { stdio: "inherit" });
execFileSync(process.execPath, ["scripts/test-monitor-recovery-catchup.mjs"], { stdio: "inherit" });
