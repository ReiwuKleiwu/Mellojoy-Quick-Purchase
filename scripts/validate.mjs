import fs from "node:fs";
import assert from "node:assert/strict";
import vm from "node:vm";

const manifest = JSON.parse(fs.readFileSync("extension/manifest.json", "utf8"));
const catalog = JSON.parse(fs.readFileSync("extension/catalog.json", "utf8"));
const productCatalogDoc = fs.readFileSync("docs/product-catalog.md", "utf8");
const background = fs.readFileSync("extension/background.js", "utf8");
const cartValidationUtils = fs.readFileSync("extension/cart-validation-utils.js", "utf8");
const contentScript = fs.readFileSync("extension/content.js", "utf8");
const checkoutProgressScript = fs.readFileSync("extension/checkout-progress.js", "utf8");
const productIdentityUtils = fs.readFileSync("extension/product-identity-utils.js", "utf8");
const productJsonDiagnostics = fs.readFileSync("extension/product-json-diagnostics.js", "utf8");
const productJsonSnapshotUtils = fs.readFileSync("extension/product-json-snapshot-utils.js", "utf8");
const productPageHtmlUtils = fs.readFileSync("extension/product-page-html-utils.js", "utf8");
const purchaseNetworkUtils = fs.readFileSync("extension/purchase-network-utils.js", "utf8");
const monitorNetworkUtils = fs.readFileSync("extension/monitor-network-utils.js", "utf8");
assert.ok(purchaseNetworkUtils.includes("fetchReadWithRetry") &&
  purchaseNetworkUtils.includes("isRetryableStatus") &&
  purchaseNetworkUtils.includes("maxAttempts"), "購入前の読み取りGETに上限付き一時障害リトライを実装すること");
assert.ok(contentScript.includes("MellojoyPurchaseNetwork.fetchReadWithRetry") &&
  contentScript.includes("response.status === 404") &&
  contentScript.includes("productJsonRetryCount"), "Product JSON/HTML GETの再試行・404区別・再試行回数記録を行うこと");
assert.ok(contentScript.includes("monitorRequestGate.begin(purchaseGeneration)") &&
  contentScript.includes("monitor-generation-changed") &&
  contentScript.includes("assertPurchaseGeneration();"), "監視世代変更時に購入前GETとカートPOST前処理を中止すること");
assert.ok(contentScript.includes("(purchaseSessionChanged && !purchaseBusy)"),
  "購入中のセッション進行更新で購入前通信を誤って中断しないこと");
const pageBridge = fs.readFileSync("extension/page-bridge.js", "utf8");
const pageStateUtils = fs.readFileSync("extension/page-state-utils.js", "utf8");
const popupScript = fs.readFileSync("extension/popup.js", "utf8");
const catalogMigration = fs.readFileSync("extension/catalog-migration-utils.js", "utf8");
const catalogSync = fs.readFileSync("extension/catalog-sync-utils.js", "utf8");
const popupHtml = fs.readFileSync("extension/popup.html", "utf8");
const thumbnailUtils = fs.readFileSync("extension/thumbnail-utils.js", "utf8");
const thumbnailCollector = fs.readFileSync("extension/official-thumbnail-collector.js", "utf8");
const discoveryUtils = fs.readFileSync("extension/discovery-utils.js", "utf8");

const backupUtils = fs.readFileSync("extension/backup-utils.js", "utf8");
const performanceLogUtils = fs.readFileSync("extension/performance-log-utils.js", "utf8");
assert.ok(popupHtml.includes('src="catalog-migration-utils.js"') && popupHtml.indexOf('src="catalog-migration-utils.js"') < popupHtml.indexOf('src="popup.js"'), "商品コード移行ユーティリティをポップアップより先に読み込むこと");
assert.ok(popupHtml.includes('src="official-thumbnail-collector.js"') && popupHtml.indexOf('src="official-thumbnail-collector.js"') < popupHtml.indexOf('src="popup.js"') && popupScript.includes("MellojoyOfficialThumbnailCollector.fetchOfficialThumbnails"), "公式画像収集モジュールをポップアップより先に読み込み、委譲すること");
assert.ok(catalogMigration.includes("migrateLegacyZ089") && popupScript.includes("MellojoyCatalogMigrationUtils.migrateLegacyZ089"), "旧A089からZ089への移行を共通ユーティリティで実行すること");
assert.ok(popupHtml.includes('id="exportFullBackup"') && popupHtml.includes('id="importFullBackup"'), "全データのバックアップ・復元UIがあること");
assert.ok(popupHtml.includes('id="exportCatalogJson"') && popupHtml.includes('id="exportCatalogMarkdown"'), "Gitカタログ反映用のJSON・Markdown出力UIがあること");
assert.ok(popupHtml.includes('src="performance-log-utils.js"') && popupHtml.indexOf('src="performance-log-utils.js"') < popupHtml.indexOf('src="backup-utils.js"'), "ログ保存ユーティリティをバックアップ処理より先に読み込むこと");
assert.ok(background.startsWith('importScripts("performance-log-utils.js", "product-json-snapshot-utils.js", "discovery-utils.js", "product-json-collection-utils.js", "product-page-html-utils.js", "cart-validation-utils.js", "purchase-session-utils.js")') && background.includes("globalThis.MellojoyCartValidationUtils"), "Service Workerでカート検証ユーティリティを先に読み込むこと");
assert.ok(background.includes('"product-page-html-utils.js"') &&
  manifest.content_scripts.some(script => script.js.includes("product-page-html-utils.js") && script.js.indexOf("product-page-html-utils.js") < script.js.indexOf("content.js")),
  "商品ページHTML解析ユーティリティをService Worker・Content Scriptより先に読み込むこと");
assert.ok(contentScript.includes("MellojoyProductPageHtmlUtils.parseProductPageHtml") &&
  contentScript.includes('source: "product-page-html-fetch"') &&
  contentScript.includes('Accept: "text/html"') &&
  contentScript.includes("通常商品ページHTMLと一括Product JSONの内容が一致しません"),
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
assert.ok(popupHtml.includes('src="discovery-utils.js"') && popupHtml.indexOf('src="discovery-utils.js"') < popupHtml.indexOf('src="popup.js"'), "ポップアップで発見商品重複判定ユーティリティを先に読み込むこと");
assert.ok(background.includes("MellojoyDiscoveryUtils.findCatalogDuplicate") && background.includes("removeCatalogDuplicates"), "新規発見商品の登録前に既存商品との重複を除外すること");
assert.ok(popupScript.includes("① 既存商品に統合") && popupScript.includes("② 新しい商品として登録"), "新規発見商品の操作を既存統合・新規登録に分けて表示すること");
assert.ok(discoveryUtils.includes("normalizeProductUrl") && discoveryUtils.includes("normalizeName"), "商品URLと商品名の正規化による重複判定を持つこと");
assert.ok(discoveryUtils.includes("assessCatalogCandidate") && discoveryUtils.includes("codeConflicts") && discoveryUtils.includes("nameMatches"), "カタログ未登録候補のURL・コード・名称一致を分類できること");
assert.ok(discoveryUtils.includes("URL完全一致だけを既存商品として除外する"), "名称一致だけで新商品候補を自動除外しないこと");
assert.ok(popupScript.includes("日本公式の商品ページURLを確認できないため、新規登録を停止しました") && popupScript.includes("同じ商品コードが別商品または別URLで登録済みです"), "公式URL未確認とコード衝突で新規登録を停止すること");
assert.ok(popupScript.includes("別商品として登録することを確認しますか？"), "同名・別URLの商品を新規登録する場合にユーザー確認を必須にすること");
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
assert.ok(popupScript.includes("session?.candidateResults") && popupScript.includes("inventoryCheckedAt") &&
  popupScript.includes("Variant ID "), "商品別の状態・Variant ID・在庫確認時刻を購入状況欄に表示すること");
assert.ok(popupScript.includes("MellojoyBackupUtils.createBackupEnvelope") && popupScript.includes("MellojoyBackupUtils.mergeBackupData"), "バックアップの検証・統合処理を専用ユーティリティへ分離すること");
assert.ok(popupScript.includes("ensureDataToolsIdle") && popupScript.includes("purchaseSession.status !== \"idle\""), "監視中・購入処理中のデータ操作を拒否すること");
assert.ok(backupUtils.includes('data.enabled = false') && backupUtils.includes('data.purchaseSession = { status: "idle" }'), "復元後に監視と購入セッションを必ず停止すること");
assert.ok(backupUtils.includes("function buildCatalogProposal") && backupUtils.includes("enabledForPurchase: false"), "Gitカタログ候補は既存データを保持し購入OFFで生成すること");

 
// Shopify商品ハンドルのURL解析テスト（通信・購入処理は行わない）。
const handleParserStart = contentScript.indexOf("function parseOfficialProductHandle(");
const handleParserEnd = contentScript.indexOf("\n  function parseOfficialVariantId", handleParserStart);
assert.ok(handleParserStart >= 0 && handleParserEnd > handleParserStart, "商品ハンドル解析関数を独立してテストできること");
const parseOfficialProductHandle = new Function("location", contentScript.slice(handleParserStart, handleParserEnd) + "\nreturn parseOfficialProductHandle;")({ origin: "https://www.mellojoyjapan.com" });
const a035Handle = "mellojoy-qqq-12歳以上対象";
const a035Url = "https://www.mellojoyjapan.com/products/mellojoy-qqq-12%E6%AD%B3%E4%BB%A5%E4%B8%8A%E5%AF%BE%E8%B1%A1?variant=50438587187440";
assert.equal(parseOfficialProductHandle(a035Url, "https://www.mellojoyjapan.com"), a035Handle, "A035の日本語パーセントエンコードURLを正しくデコードすること");
assert.equal(encodeURIComponent(parseOfficialProductHandle(a035Url, "https://www.mellojoyjapan.com")), "mellojoy-qqq-12%E6%AD%B3%E4%BB%A5%E4%B8%8A%E5%AF%BE%E8%B1%A1", "商品JSON取得時にハンドルを一度だけURLエンコードできること");
assert.equal(parseOfficialProductHandle("https://www.mellojoyjapan.com/products/mellojoy-a035"), "mellojoy-a035", "通常の英数字ハンドルも引き続き受け付けること");
assert.equal(parseOfficialProductHandle("https://www.mellojoyjapan.com/products/%E0%A4%A"), null, "不正なパーセントエンコードを拒否すること");
assert.equal(parseOfficialProductHandle("https://www.mellojoyjapan.com/products/%2Fadmin"), null, "デコード後にスラッシュを含むハンドルを拒否すること");
assert.equal(parseOfficialProductHandle("https://www.mellojoyjapan.com/products/../cart"), null, "商品パス以外への正規化を拒否すること");
assert.equal(parseOfficialProductHandle("https://evil.example/products/mellojoy-a035"), null, "公式ストア以外のURLを拒否すること");
assert.equal(parseOfficialProductHandle("https://www.mellojoyjapan.com/products/mellojoy-a035/extra"), null, "複数パスセグメントの商品URLを拒否すること");
assert.ok(contentScript.includes('encodeURIComponent(handle) + ".js"'), "デコード済みハンドルを商品JSON取得時に再エンコードすること");
const parseOfficialVariantId = new Function("location", contentScript.slice(
  contentScript.indexOf("function parseOfficialVariantId("),
  contentScript.indexOf("\n  function stockState", contentScript.indexOf("function parseOfficialVariantId("))
) + "\nreturn parseOfficialVariantId;")({ origin: "https://www.mellojoyjapan.com" });
assert.equal(parseOfficialVariantId("https://www.mellojoyjapan.com/?variant=49705257763056"), 49705257763056, "A035のトップページvariant URLからIDを取得すること");
assert.equal(parseOfficialVariantId("https://www.mellojoyjapan.com/?variant=47712223985904"), 47712223985904, "Z002のvariant URLからIDを取得すること");
assert.equal(parseOfficialVariantId("https://www.mellojoyjapan.com/?variant=49841091936496"), 49841091936496, "Z072-2のvariant URLからIDを取得すること");
assert.equal(parseOfficialVariantId("https://evil.example/?variant=49705257763056"), null, "公式ドメイン以外のvariant IDを拒否すること");
assert.equal(parseOfficialVariantId("https://www.mellojoyjapan.com/?variant=abc"), null, "数値以外のvariant IDを拒否すること");
assert.equal(parseOfficialVariantId("https://www.mellojoyjapan.com/?variant=49705257763056&variant=47712223985904"), null, "重複したvariant IDを拒否すること");
assert.ok(contentScript.includes('a[href*="variant="]'), "variant IDのみのリンクも検知対象に含めること");
assert.ok(contentScript.includes("productPaths.size === 1 ? [...productPaths.values()][0] : null"), "variantリンクを一意な公式商品URLに結び付けること");

for (const [code, id] of Object.entries({ A035: 49705257763056, Z002: 47712223985904, "Z048-10": 49494150086896, "Z072-2": 49841091936496, "Z072-15": 51213673431280, A042: 51203252846832 })) {
  assert.equal(catalog.find(item => item.code === code)?.variantId, id, code + "の観測variant IDをカタログに保持すること");
}
assert.ok(cartValidationUtils.includes("expectedByVariantId.get(actualVariantId)") && cartValidationUtils.includes("SKU・variant title/optionsは取得状況を記録する"), "カート照合はvariant IDを必須としSKU・オプションは必須条件にしないこと");
assert.ok(productIdentityUtils.includes('matchMode = "variant-id"') && productIdentityUtils.includes("skuMatchesCode") && productIdentityUtils.includes("optionValues"), "商品JSON照合はvariant IDを優先しSKU・optionを観測ログへ残すこと");
assert.ok(productIdentityUtils.includes("candidate.parentName") && background.includes("inferredParentCode"), "登録済み親商品名を子コードから補完し、商品JSONタイトル照合に含めること");
assert.ok(contentScript.includes("variantMatchObservations: resolution.observations || null"), "SKU・optionの取得状況を購入ログへ残すこと");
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
const d002PurchaseReady = resolvePurchasableProductVariantWithLearnedId(d002Candidate, d002Product, 51281641570544, null, d002Product.handle, d002InventoryCheckedAt, d002InventoryCheckedAt);
assert.equal(d002PurchaseReady.status, "matched", "available=trueのVariantだけ購入可能判定を通過すること");
assert.equal(d002PurchaseReady.inventoryVerified, true, "購入可能判定で在庫確認済みフラグを付与すること");
const d002SoldOut = resolvePurchasableProductVariantWithLearnedId(d002Candidate, {
  ...d002Product, variants: [{ ...d002Product.variants[0], available: false }]
}, 51281641570544, null, d002Product.handle, d002InventoryCheckedAt, d002InventoryCheckedAt);
assert.equal(d002SoldOut.reasonCode, "variant-sold-out", "available=falseは購入不可とすること");
const d002Unknown = resolvePurchasableProductVariantWithLearnedId(d002Candidate, {
  ...d002Product, variants: [{ ...d002Product.variants[0], available: undefined }]
}, 51281641570544, null, d002Product.handle, d002InventoryCheckedAt, d002InventoryCheckedAt);
assert.equal(d002Unknown.reasonCode, "variant-availability-unknown", "available欠落は購入不可とすること");
assert.deepEqual(buildBatchCartPayload([{ variantId: 51281641570544, inventoryVerified: true, available: true, inventoryCheckedAt: d002InventoryCheckedAt }], d002InventoryCheckedAt),
  { items: [{ id: 51281641570544, quantity: 1 }] }, "一括payloadは在庫確認済みVariantだけ生成できること");
assert.throws(() => buildBatchCartPayload([{ variantId: 51281641570544 }]), "在庫確認フラグのないVariantのpayload生成を拒否すること");
assert.equal(productIdentityBundle.isInventorySnapshotFresh(d002InventoryCheckedAt - INVENTORY_FRESHNESS_WINDOW_MS - 1, d002InventoryCheckedAt), false,
  "5秒を超えた在庫情報は古いと判定すること");
assert.equal(productIdentityBundle.isInventorySnapshotFresh(d002InventoryCheckedAt + 1, d002InventoryCheckedAt), false,
  "未来の取得時刻を有効と扱わないこと");
assert.ok(contentScript.includes("productFetchedAtByHandle") && contentScript.includes("inventorySnapshotMaxAgeMs") &&
  contentScript.includes("INVENTORY_FRESHNESS_WINDOW_MS"), "Product JSON取得完了時刻を記録し、カート直前に鮮度を検証すること");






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
assert.ok(manifest.content_scripts.some(script => script.js.indexOf("product-json-diagnostics.js") < script.js.indexOf("content.js")), "Product JSON診断ユーティリティをContent Scriptより先に読み込むこと");

assert.ok(manifest.content_scripts.some(script => script.js.indexOf("product-json-snapshot-utils.js") < script.js.indexOf("content.js")), "Product JSON保存ユーティリティをContent Scriptより先に読み込むこと");
assert.ok(manifest.content_scripts.some(script => script.js.indexOf("product-identity-utils.js") < script.js.indexOf("content.js")), "商品識別ユーティリティをContent Scriptより先に読み込むこと");
assert.ok(background.startsWith('importScripts("performance-log-utils.js", "product-json-snapshot-utils.js", "discovery-utils.js", "product-json-collection-utils.js", "product-page-html-utils.js", "cart-validation-utils.js", "purchase-session-utils.js")'), "Service WorkerでProduct JSON保存ユーティリティを先に読み込むこと");
assert.ok(contentScript.includes("queueProductJsonSnapshot(item, monitorRequestGate.getGeneration())"), "初回検知した商品をProduct JSON保存キューへ送ること");
assert.ok(contentScript.includes('japanClock() < "12:00:00"') && contentScript.includes("SNAPSHOT_CAPTURE_CONCURRENCY = 2") && contentScript.includes("SNAPSHOT_CAPTURE_LIMIT = 20"), "Product JSON収集を正午以降・同時2件・最大20商品に制限すること");
assert.ok(background.includes('message?.type === "PRODUCT_JSON_SNAPSHOT"') && background.includes("MellojoyProductJsonSnapshotUtils.mergeSnapshotRecords"), "Service Worker側で送信元を検証してProduct JSONを保存すること");
assert.ok(productJsonSnapshotUtils.includes("MAX_PRODUCTS = 250") && productJsonSnapshotUtils.includes("MAX_TOTAL_BYTES = 3 * 1024 * 1024") && productJsonSnapshotUtils.includes("MAX_SNAPSHOT_BYTES = 32 * 1024"), "商品JSON保存容量に上限を設けること");
assert.ok(popupHtml.includes('id="exportProductJsonSnapshots"') && popupScript.includes("MellojoyProductJsonSnapshotUtils.summarize"), "保存済みProduct JSONの件数表示とエクスポートUIを持つこと");

assert.ok(productJsonDiagnostics.includes("MAX_BODY_PREVIEW_CHARS") && productJsonDiagnostics.includes("responseBodyTruncated"), "Product JSON診断のレスポンス本文を上限付きで保存すること");
assert.ok(contentScript.includes("MellojoyProductJsonDiagnostics.createFailureMetric") && contentScript.includes('source: "product-json-fetch"') === false, "Product JSON失敗時に独立診断ユーティリティを呼び出すこと");
assert.ok(contentScript.includes("requestUrl = new URL(requestPath, location.origin).href"), "Product JSONの実際の要求URLを記録すること");
assert.ok(contentScript.includes("error?.name !== \"AbortError\" || error?.timedOut"), "親Abortによる正常キャンセルを診断エラーにせず、個別タイムアウトだけ記録すること");
assert.ok(popupScript.includes('"requestUrl"') && popupScript.includes('"responseBodyPreview"'), "計測CSVにProduct JSONの要求URLと本文プレビューを含めること");
assert.ok(monitorNetworkUtils.includes("createRequestGate") && monitorNetworkUtils.includes("controller.abort()"), "監視通信ユーティリティが世代管理とAbortを提供すること");
assert.ok(contentScript.includes("monitorRequestGate.begin()") && contentScript.includes("invalidateMonitorRequests()"), "監視リクエストを世代単位で開始・中断すること");
assert.ok(contentScript.includes("if (request.isInvalidated()) return;"), "監視中断を通常の通信失敗として数えないこと");
assert.ok(contentScript.includes("isMonitorRequestCurrent(request)"), "監視応答の処理前に世代と監視状態を再確認すること");
assert.ok(contentScript.includes("probeAjaxProduct(items, request.generation)"), "商品JSON診断も検知元の監視世代に紐づけること");
assert.ok(contentScript.includes("MellojoyPurchaseNetwork.linkAbortController(preflightController.signal)") && contentScript.includes("preflightController.abort()"), "購入前の通信を親AbortSignalで連携し、事前確認失敗時に中断すること");
assert.ok(purchaseNetworkUtils.includes("removeEventListener") && purchaseNetworkUtils.includes("addEventListener"), "購入通信ユーティリティが親AbortSignalのlistenerを解除できること");
assert.ok(pageBridge.includes("window.ShopifyAnalytics?.meta?.product") && pageBridge.includes("application/json"), "Shopifyの既知globalとJSON scriptだけを調査すること");
assert.ok(!pageBridge.includes("fetch(") && !pageBridge.includes("XMLHttpRequest"), "ページブリッジから追加通信を行わないこと");
assert.ok(contentScript.includes("pageStateToJsonStartMs") && contentScript.includes("domMutationToScanMs"), "DOM検知とページ状態からJSON開始までを計測すること");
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

const documentedCodes = [...productCatalogDoc.matchAll(/^\|\s*((?:A|D|Z)\d{3}(?:-\d{1,2})?)\s*\|/gm)].map(match => match[1]);
assert.deepEqual([...documentedCodes].sort(), catalog.map(item => item.code).sort(), "商品カタログMarkdownとJSONのSKU一覧が完全一致すること");
const productMemoIndex = fs.readFileSync("products/README.md", "utf8");
const documentedUnregisteredParentCodes = new Set(
  [...productMemoIndex.matchAll(/^\|\s*(Z\d{3})\s*\|/gm)].map(match => match[1])
);
for (const directory of ["products/items", "products/series"]) {
  for (const filename of fs.readdirSync(directory)) {
    const match = filename.match(/^((?:A|D|Z)\d{3}(?:-\d{1,2})?)/i);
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
  assert.match(item.code, /^(?:A|D|Z)\d{3}(?:-\d{1,2})?$/, `不正な商品コード: ${item.code}`);
  assert.ok(item.name, `商品名が空: ${item.code}`);
  assert.ok(item.status, `確認ステータスが空: ${item.code}`);
  assert.equal(item.enabledForPurchase, false, `初期状態で自動購入対象になっている: ${item.code}`);
  assert.ok(!seen.has(item.code), `商品コード重複: ${item.code}`);
  seen.add(item.code);
}

assert.ok(background.includes('mode: "batch"') && background.includes('type: "START_BATCH_PURCHASE"'), "商品一覧から複数候補を一括購入処理へ渡すこと");
assert.ok(background.includes("const priorityCandidates = selectedCodes"), "購入優先枠に選んだ商品を購入判定の唯一の基準にすること");

const syncPurchaseFlags = new Function(popupScript.slice(
  popupScript.indexOf("function syncPurchaseFlags("),
  popupScript.indexOf("\nasync function ensureSeedCatalog", popupScript.indexOf("function syncPurchaseFlags("))
) + "\nreturn syncPurchaseFlags;")();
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
assert.ok(background.includes('const parentOf = item => item.parentCode || "";'), "購入候補の親子判定は明示的なparentCodeだけを使うこと");
assert.ok(!background.includes('item.code.split("-")[0]'), "購入候補の親子判定で商品コードのハイフンから親を推測しないこと");

assert.deepEqual(
  syncPurchaseFlags(flagFixture, [{ groupCode: "Z072", variantCode: "Z072-2" }, "A035"]).map(item => [item.code, item.enabledForPurchase]),
  [["A035", true], ["Z002", false], ["Z072", false], ["Z072-2", true], ["Z048-10", false], ["Z001", false]],
  "希望枠に登録した有効な個別商品だけを購入ONにし、親シリーズ・不一致・未希望商品はOFFにすること"
);
assert.ok(popupScript.includes("candidates: syncedCandidates"), "起動時のカタログ同期で希望枠に基づく購入ON/OFFを反映すること");
assert.ok(popupScript.includes("syncPurchaseFlags(latest.candidates || candidates, next)"), "希望枠変更時に購入ON/OFFを同時更新すること");
assert.ok(popupScript.includes("購入OFF（希望未登録）"), "商品一覧に希望登録に基づく購入状態を表示すること");

assert.ok(!background.includes("enabledForPurchase === true"), "旧購入ONフラグで希望商品の検知を止めないこと");
assert.ok(background.includes('status: "adding-to-cart"'), "カート投入状態があること");
assert.ok(contentScript.includes("商品コードが商品ページ内で完全一致しません"), "商品コード完全一致チェックがあること");
assert.ok(!contentScript.includes("candidate.enabledForPurchase !== true"), "事前の購入ON・公式確認フラグを購入条件にしないこと");
assert.ok(contentScript.includes("includes(wantedCode)"), "商品ページ上で希望バリエーションのコードを照合すること");
assert.ok(contentScript.includes("chrome.storage.onChanged.addListener"), "監視状態を変更イベントでキャッシュへ反映すること");
const scanStart = contentScript.indexOf("function scheduleScan(force = false) {");
const scanEnd = contentScript.indexOf("async function startPurchase", scanStart);
const scanFunction = scanStart >= 0 && scanEnd > scanStart ? contentScript.slice(scanStart, scanEnd) : "";
assert.ok(scanFunction, "スキャン関数を定義すること");
assert.ok(!scanFunction.includes("chrome.storage.local.get"), "DOMスキャンごとにstorageを読み込まないこと");
assert.ok(contentScript.includes("function relevantMutation(record)"), "商品カード・商品フォームに関係するDOM変化だけをスキャン対象にすること");
assert.ok(contentScript.includes("records.some(relevantMutation)"), "MutationObserverで関連DOMの変化を検知すること");
assert.ok(contentScript.includes("pollOfficialPage();") && contentScript.includes("}, 1000);"), "トップページHTMLの定期確認を毎秒行うこと");
assert.ok(popupScript.includes("HTMLを毎秒確認") && popupScript.includes("商品一覧HTMLも約1秒間隔で取得し、トップページの検知・購入判定に使います"), "ポップアップの監視・検知説明が実装と一致すること");
assert.ok(!popupScript.includes("5秒間隔で再確認"), "古い5秒間隔の説明が残っていないこと");
assert.ok(contentScript.includes("function isMonitorablePage(pathname, sessionStatus)"), "トップページ・商品一覧・購入対象の商品ページを監視対象として判定すること");
assert.ok(contentScript.includes('pathname === "/"'), "公式トップページを監視対象に含めること");
assert.ok(contentScript.includes('sessionStatus === "opening-product"'), "購入対象の商品ページは購入可能状態になるまで再確認すること");
assert.ok(background.includes('url: "https://www.mellojoyjapan.com/"'), "監視開始時に公式トップページを開くこと");
assert.ok(contentScript.includes('status: "cart-added"'), "カート追加結果の確認があること");
assert.ok(contentScript.includes("www.mellojoyjapan.com/checkout"), "チェックアウト遷移先があること");
assert.ok(cartValidationUtils.includes("function validateCartSnapshot(cart, candidates)"), "Shopifyカート内容の構造化検証関数が独立ユーティリティにあること");
assert.ok(background.includes('["adding-to-cart", "checking-cart"].includes(purchaseSession.status)'), "カート照合中の状態以外から検証を進めないこと");
assert.ok(background.includes('message.status === "cart-added" ? "checking-cart"'), "カート追加後に全体照合状態へ移行すること");
assert.ok(background.includes('url: "https://www.mellojoyjapan.com/cart"'), "カート追加後は公式カートページで照合すること");
assert.ok(contentScript.includes('fetch(shopifyAjaxPath("cart.js")'), "公式ShopifyカートJSONを取得すること");
assert.ok(contentScript.includes("cartFetchStatus"), "カートAPIのHTTP状態を計測すること");
assert.ok(cartValidationUtils.includes("カート内に希望variant IDと一致しない商品"), "variant ID不一致時にチェックアウトへ進まないこと");
assert.ok(cartValidationUtils.includes("カート内の数量が希望数量（各1個）と一致しません"), "各商品の数量不一致時にチェックアウトへ進まないこと");
assert.ok(cartValidationUtils.includes("cart.items.length !== expected.length"), "不足・余分な商品行があるカートを停止すること");
assert.ok(popupScript.includes('"cartVerified"'), "CSVにカート照合結果を出力すること");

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

assert.ok(background.includes('purchaseSession.status !== "checkout-ready"'), "購入結果の記録がCheckout確認後に限定されること");
assert.ok(background.includes('["completed", "failed"].includes(outcome)'), "注文完了・購入失敗の両方を記録できること");
assert.ok(popupScript.includes('outcome: "completed"'), "注文完了の手動記録をBackgroundへ送信すること");
assert.ok(popupScript.includes('outcome: "failed"'), "購入失敗の手動記録をBackgroundへ送信すること");
assert.ok(popupHtml.includes('id="markOrderFailed"'), "購入失敗の手動記録ボタンが存在すること");
assert.ok(popupScript.includes("buildProductGroups"), "シリーズを明示された親コード単位でグループ化すること");
const groupBuilderStart = popupScript.indexOf("function buildProductGroups(candidates, productSeries = [])");
const groupBuilderEnd = popupScript.indexOf("function normalizePrioritySlots", groupBuilderStart);
assert.ok(groupBuilderStart >= 0 && groupBuilderEnd > groupBuilderStart, "商品選択画面のグループ生成関数が存在すること");
const groupBuilderSource = popupScript.slice(groupBuilderStart, groupBuilderEnd);
assert.ok(groupBuilderSource.includes("return [...groups.values()]"), "カタログ全件から選択グループを生成すること");
assert.ok(popupScript.includes("function productGroupSearchText(item)"), "シリーズ名・商品名・SKU・手触りを共通検索対象にすること");
assert.ok(popupScript.includes("groups.filter(item => productGroupSearchText(item).includes(query))"), "検索結果を件数上限で切り捨てず全一致を表示すること");

// 実データ全件を選択UIの親グループ／バリエーションへ割り当て、
// すべての商品コード・名称が検索可能であることを網羅検査する。
const uiGroups = new Map();
for (const series of []) {
  if (series?.code) uiGroups.set(series.code, { code: series.code, name: series.name || series.code, variants: [] });
}
for (const item of catalog) {
  const groupCode = item.parentCode || item.code;
  if (!uiGroups.has(groupCode)) uiGroups.set(groupCode, { code: groupCode, name: "", variants: [] });
  const group = uiGroups.get(groupCode);
  if (item.code === groupCode) group.name = item.name.replace(/（親シリーズ）/g, "");
  else group.variants.push(item);
}
for (const group of uiGroups.values()) {
  if (!group.name) group.name = group.variants[0]?.name.replace(/\\s+[A-Z]?\\d{3}-\\d+$/, "") || group.code;
  if (!group.variants.length) {
    const single = catalog.find(item => item.code === group.code);
    if (single) group.variants.push(single);
  }
}
const visibleCodes = new Set();
const visibleVariantCodes = new Set();
for (const group of uiGroups.values()) {
  assert.ok(group.code && group.name, `選択グループのコード・名称があること: ${group.code}`);
  visibleCodes.add(group.code); // 親コードはシリーズ選択欄に表示される
  for (const variant of group.variants) {
    assert.ok(!visibleVariantCodes.has(variant.code), `選択UIで購入対象SKUが重複しないこと: ${variant.code}`);
    visibleVariantCodes.add(variant.code);
    visibleCodes.add(variant.code);
    const searchable = [group.code, group.name, variant.code, variant.name, variant.texture, variant.variantName || ""].join(" ").toLocaleLowerCase("ja");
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
assert.ok(popupScript.includes('const parentCode = candidate.parentCode || "";'), "シリーズ一覧でも枝番だけで親シリーズを推定しないこと");
assert.ok(popupScript.includes("priority-variant"), "希望枠内でバリエーションを選択できること");
assert.ok(popupScript.includes("同じSKUコードの商品は複数の希望枠に指定できません。"), "希望枠の重複判定をシリーズではなく個別SKU単位にすること");
assert.ok(!popupScript.includes("同じシリーズを複数の希望枠に指定できません。"), "同一シリーズの別バリエーション選択を禁止しないこと");
assert.ok(popupScript.includes("priority-search") && popupScript.includes("priority-group"), "シリーズ検索とクリック式ドロップダウンがあること");
assert.ok(background.includes("priorityCandidates"), "選択した希望バリエーションだけを購入候補にすること");
assert.ok(background.includes("parentOf(other) === item.code"), "複数バリエーションの親シリーズ自体を購入候補にしないこと");
assert.ok(background.includes("normalizeMatchText"), "商品コードが未表示の場合も商品名から商品ページ候補を探すこと");
assert.ok(background.includes("const uniqueMatches = [...new Map(matches.map(match => [match.candidate.code, match])).values()]"), "同時に検知した希望商品をSKU単位で重複排除すること");
assert.ok(background.includes("type: \"START_BATCH_PURCHASE\""), "一括購入処理をcontent scriptへ渡すこと");
assert.ok(background.includes("batchCandidates"), "購入セッションに一括購入対象を保存すること");
assert.ok(productIdentityUtils.includes("function buildBatchCartPayload(verifiedCandidates, now = Date.now())"), "複数商品用の一括カートpayload生成関数が独立ユーティリティにあること");
assert.ok(contentScript.includes('fetch(shopifyAjaxPath("cart/add.js")'), "Shopify Cart APIの複数商品追加を使うこと");
assert.ok(contentScript.includes('const requestPath = shopifyAjaxPath("products/" + encodeURIComponent(handle) + ".js")') &&
  contentScript.includes("fetchReadWithRetry(fetch, requestPath") &&
  contentScript.includes("response = jsonFetch.response"), "商品JSONを候補ごとに取得し、一時的な通信失敗だけ再試行すること");
assert.ok(contentScript.includes("Promise.allSettled(candidates.map"), "商品データ照合を並列実行し、失敗候補を個別に扱うこと");
assert.ok(contentScript.includes("resolvePurchasableProductVariantWithLearnedId"), "購入処理は商品識別の後に、在庫・鮮度を確認する専用ゲートを通すこと");
assert.ok(productIdentityUtils.includes("variant?.available !== true") && productIdentityUtils.includes("inventoryVerified: true"), "購入用Variant確定はavailable=trueの場合だけ在庫確認済みにすること");
assert.ok(productIdentityUtils.includes("item?.inventoryVerified !== true || item?.available !== true") && productIdentityUtils.includes("isInventorySnapshotFresh"), "カートpayload生成でも在庫確認済み・available=true・鮮度を再検証すること");
assert.ok(background.includes('item.isProductPage !== true &&') && !background.includes('item.state !== "sold-out" &&'), "一覧の在庫表示は候補発見・商品識別の継続可否にのみ使い、購入可否とは分離すること");
assert.ok(background.includes('if (productPage) {'), "旧単品フローの商品候補判定と購入用在庫ゲートを分離すること");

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
assert.equal(staleMapping.status, "matched", "古い学習IDはSKU・バリエーション名で再照合できること");
assert.equal(staleMapping.learnedMappingStale, true, "古い学習IDを更新対象として識別すること");
assert.equal(resolverBundle.resolveProductVariantWithLearnedId(dynamicCandidate, dynamicProduct, 600000000099, 600000000099, "mellojoy-souffle").status, "failed", "登録済みIDの不一致は自動上書きしないこと");

assert.ok(contentScript.includes('message?.type === "START_BATCH_PURCHASE"'), "一括購入メッセージを受け取ること");
assert.ok(contentScript.includes("重複投入防止のため再送しません"), "一括追加の応答不明時に再送しないこと");

assert.ok(background.includes("if (page.code) return page.code === candidate.code || page.code === parentOf(candidate);"), "SKUが表示された場合は別SKUを商品名で誤一致させないこと");
assert.ok(background.includes("let detectionQueue = Promise.resolve();"), "同時の商品検知を直列化して二重開始を防ぐこと");
assert.ok(background.includes("if (!result.ok || message.cartError)"), "カート内容が不一致ならチェックアウトへ進まないこと");
assert.ok(background.includes('message.status === "cart-added" && purchaseSession.status !== "adding-to-cart"'), "重複したカート追加結果を無視すること");
assert.ok(background.includes("let purchaseQueue = Promise.resolve();"), "カートと購入結果の状態遷移を直列化すること");
assert.ok(background.includes('message.status === "checkout-ready" &&') &&
  background.includes('"checkout-opening", "checkout-arrived", "queue-waiting", "checkout-ready"'),
  "Checkout画面到達後の状態通知だけを許可し、カート確認前のcheckout通知を拒否すること");
assert.ok(background.includes("/cart(?:[/?#]|$)/.test(sender.tab.url)"), "カート確認メッセージの送信元URLを確認すること");
assert.ok(background.includes("/checkouts?(?:[/?#]|$)/.test(sender.tab.url)"), "checkout通知の送信元URLを確認すること");
assert.ok(background.includes("purchaseSession.batchCandidates") && background.includes("fallbackCandidate.variantName || purchaseSession.variantName"), "カート内で希望バリエーションをセッション情報からも照合すること");
assert.ok(contentScript.includes("cartIdentityMatches"), "カートドロワーで商品名・バリエーションを確認すること");
assert.ok(contentScript.includes("hasWrongVariantCode"), "カートドロワーで別SKUを検出して停止すること");
assert.ok(contentScript.includes("希望バリエーション名を商品ページで確認できません"), "単一バリエーション商品でも希望触感を確認すること");
assert.ok(contentScript.includes("選択されたバリエーションが希望商品と一致しません"), "選択後のバリエーションを再確認すること");
assert.ok(contentScript.includes("if (hasVariantControls && !selected)"), "バリエーション選択UIがあるのに希望選択肢を特定できない場合は停止すること");
assert.ok(background.includes("nextJapanStartEpoch") && background.includes("mellojoy-daily-start"), "日本時間11:55の毎日開始アラームを使うこと");
assert.ok(background.includes("CONFIRM_DAILY_RUN") && background.includes("CANCEL_DAILY_RUN"), "日次起動の確定・キャンセル処理があること");
assert.ok(background.includes('state.dailyConfirmedDate !== japanDate()'), "前日の起動確定では当日の商品検知を許可しないこと");
assert.ok(background.includes('dailyConfirmedDate !== japanDate()'), "日付が変わったら起動確定を失効させること");
assert.ok(popupHtml.includes("本日のBot作動を確定して監視予約"), "本日のBot起動確定ボタンを表示すること");
assert.ok(popupScript.includes("商品設定が変更されたため起動未確定"), "商品設定変更時に起動確定を解除すること");

assert.ok(contentScript.includes("lastItemSignatures"), "商品ごとに前回の検知情報を保持すること");
assert.ok(contentScript.includes("changedCount: changed.length"), "変化した商品だけをバックグラウンドへ送ること");
assert.ok(contentScript.includes("scheduleScan(true)"), "監視設定変更時は現在の商品情報を再同期すること");
assert.ok(contentScript.includes("performance.now()"), "DOM収集・JSON/HTML解析時間を計測すること");
assert.ok(contentScript.includes('type: "PERFORMANCE_METRICS"'), "処理時間をバックグラウンドへ記録すること");
assert.ok(contentScript.includes("fetchMs"), "公式HTML取得時間を計測すること");
assert.ok(contentScript.includes("responseBytes"), "取得したHTMLの応答サイズを計測すること");
assert.ok(contentScript.includes("cartProcessMs: performance.now() - purchaseStartedAt"), "商品ページからカート確認までの処理時間を計測すること");
assert.ok(background.includes("detectionToCartMs"), "商品検知からカート確認までの経過時間を計測すること");
assert.ok(background.includes('japanClock() >= "12:10:00"'), "背景処理を12:10:00で終了すること");
assert.ok(contentScript.includes('clock < "12:10:00"'), "ページ監視を12:10:00未満に限定すること");
assert.ok(contentScript.includes('second: "2-digit"'), "監視時間判定に秒を含めること");
assert.ok(thumbnailUtils.includes("totalMinutes < 730"), "画像取得も12:10ちょうどで終了すること");
assert.ok(background.includes("message.metrics?.cartProcessMs"), "商品ページ内のカート処理時間を受け取ること");
assert.ok(contentScript.includes("cartBaselineMs"), "購入前カート確認の時間を個別計測すること");
assert.ok(contentScript.includes("productJsonWallMs"), "商品JSONの並列取得時間を計測すること");
assert.ok(contentScript.includes("productJsonTotalMs"), "商品JSONリクエストの累積時間を計測すること");
assert.ok(contentScript.includes("variantValidationMs"), "商品名・商品CD・variantの照合時間を計測すること");
assert.ok(contentScript.includes("cartAddRequestMs"), "一括カート追加POSTの時間を個別計測すること");
assert.ok(contentScript.includes("preCartAddReadyMs"), "カート追加可能状態までの時間を計測すること");
assert.ok(background.includes("candidateMatchingMs"), "バックグラウンド候補照合時間を計測すること");
assert.ok(contentScript.includes("detectionTiming.candidateMatchingMs"), "候補照合時間を購入計測へ引き継ぐこと");
assert.ok(contentScript.includes("productJsonWallEndedAt - productJsonWallStartedAt"), "商品JSONの並列時間をリクエスト期間だけで計測すること");
assert.ok(popupScript.includes('"candidateMatchingMs"'), "詳細な購入計測値をCSVへ出力すること");
assert.ok(popupScript.includes('"productJsonWallMs"') && popupScript.includes('"cartAddRequestMs"'), "商品JSONとカート追加の計測値をCSVへ出力すること");
assert.ok(contentScript.includes('source: "poll-html"'), "HTML方式の計測を識別できること");
assert.ok(contentScript.includes('source: "page-comparison"'), "ページ別の初回検知時刻を記録すること");
assert.ok(contentScript.includes('source: "page-comparison-poll"'), "商品一覧ページを比較用に定期取得すること");
assert.ok(contentScript.includes("nextCollectionPollAt = startedAtEpoch + 1000"), "商品一覧の比較取得を約1秒間隔に統一すること");
assert.ok(contentScript.includes("const comparisonRetryDelays = [1000, 2000, 4000, 8000, 15000, 30000]"), "商品一覧の取得失敗時は段階的にバックオフすること");
assert.ok(!contentScript.includes("nextCollectionPollAt = Date.now() + 5000"), "旧5秒間隔の比較取得を残さないこと");
assert.ok(contentScript.includes('recordPageComparison("homepage", items)'), "トップページの初回検知を記録すること");
assert.ok(contentScript.includes('recordPageComparison("collection", items, observedAt)'), "商品一覧の初回検知を記録すること");
assert.ok(contentScript.includes('source: "ajax-product-json"'), "Ajax JSON方式の計測を識別できること");
assert.ok(contentScript.includes('"/products/" + productHandle + ".js"'), "検証済みの商品ハンドルからAjax Product API URLを構築すること");
assert.ok(contentScript.includes("let ajaxProbeDone = false"), "Ajax API診断を1ページにつき1回に制限すること");
assert.ok(contentScript.includes("variantCount:"), "Ajax APIの商品バリエーション数を計測すること");
assert.ok(background.includes('"バリエーション " + Number(metrics.variantCount'), "Ajax APIの応答項目をログ表示すること");
assert.ok(background.includes('"取得 " + Number(metrics.fetchMs'), "ネットワーク取得時間をログ表示すること");
assert.ok(background.includes('message?.type === "PERFORMANCE_METRICS"'), "処理時間を通信ログへ保存すること");
assert.ok(contentScript.includes("pollOfficialPage();") && contentScript.includes("}, 1000);"), "毎秒監視間隔を維持すること");
assert.ok(contentScript.includes("CHECK_MONITOR_OWNER") && contentScript.includes("isMonitorOwner && location.pathname === \"/\"") && contentScript.includes("pollOfficialPage();") && contentScript.includes("pollComparisonCollection();"), "所有者確認後にトップページの初回HTML確認を開始すること");
assert.ok(contentScript.includes("nextPollAt = requestStartedAtEpoch + 1000"), "トップページHTMLの取得間隔をリクエスト開始時刻基準にすること");
assert.ok(contentScript.includes("nextCollectionPollAt = startedAtEpoch + 1000"), "商品一覧HTMLの取得間隔をリクエスト開始時刻基準にすること");
assert.ok(contentScript.includes("async function probeAjaxProduct(items, generation)"), "Ajax診断を独立した非同期処理に分離すること");
assert.ok(!contentScript.includes("collectionPage"), "商品一覧タブ用の古い監視分岐を残さないこと");
assert.ok(contentScript.includes("void probeAjaxProduct(items, request.generation)"), "Ajax診断をHTML監視の完了待ちにしないこと");
assert.ok(!contentScript.includes("await probeAjaxProduct(items)"), "Ajax診断の応答待ちでHTML監視を止めないこと");
assert.ok(popupScript.includes('chrome.storage.local.get(["enabled", "dailyConfirmedDate", "status"'), "ポップアップが本日の起動確定日をstorageから読み込むこと");
assert.ok(popupScript.includes("function canResetPurchase(status)"), "購入セッションの解除可否を共通判定すること");
assert.ok(popupScript.includes('$("#fetchThumbnails").disabled = confirmedToday'), "監視中は画像収集ボタンを無効にすること");
assert.ok(thumbnailCollector.includes("監視中は通信負荷を抑えるため、公式画像の取得を停止しています。"), "画像収集関数側でも監視中の通信を拒否すること");
assert.ok(popupScript.includes('if (!canResetPurchase(purchaseSession?.status))'), "解除ボタンのクリック時にも進行中状態を再確認すること");

assert.ok(contentScript.includes("new MutationObserver"), "DOM変化をページ再読み込みなしで監視すること");
assert.ok(contentScript.includes("async function pollOfficialPage()"), "公式ページの商品情報を定期確認すること");
assert.ok(contentScript.includes('cache: "no-cache"'), "通常ページの条件付き再検証を利用すること");
assert.ok(contentScript.includes("new DOMParser().parseFromString"), "取得したHTMLをDOM解析して商品情報を照合すること");
assert.ok(contentScript.includes("root !== document"), "取得HTML側は画面レイアウトに依存せず商品情報を判定すること");
assert.ok(contentScript.includes("card.textContent"), "取得HTMLからも商品カードのテキストを取得すること");
assert.ok(contentScript.includes("const retryDelays = [1000, 2000, 4000, 8000, 15000, 30000]"), "失敗時に通信間隔を段階的に延ばすこと");
assert.ok(monitorNetworkUtils.includes("function pollingResponsePolicy("), "HTTP応答を安全停止・再試行に分類すること");
assert.ok(monitorNetworkUtils.includes("function pollingFailureDecision("), "通信失敗回数に応じて段階的再試行・停止を判定すること");
assert.ok(contentScript.includes("response.status") && contentScript.includes("responsePolicy.stop"), "HTTP状態に応じて監視を制御すること");
assert.ok(contentScript.includes("if (!response.ok) throw new Error"), "HTTPエラー時も再試行間隔を延ばすこと");
assert.ok(contentScript.includes('pollingResponsePolicy(response.status, response.url)'), "公式サイト外への転送を含む不正応答を検知すること");
assert.ok(background.includes('message?.type === "MONITOR_ACCESS_BLOCKED"'), "通信条件による監視停止をバックグラウンドへ反映すること");
assert.ok(!contentScript.includes("location.reload()"), "監視のための定期的な全面再読み込みを行わないこと");

assert.ok(contentScript.includes("officialImageUrl"), "公式ストア画像URLのみをサムネイルに保存すること");
assert.ok(thumbnailCollector.includes("codes.length !== 1"), "複数SKUを含む曖昧な商品カードに画像を割り当てないこと");
assert.ok(thumbnailUtils.includes("(?:A|D|Z)\\d{3}(?:-\\d{1,2})?"), "A系を含む枝番付きSKUを完全なコードとして抽出すること");
assert.ok(!thumbnailCollector.includes("item.parentCode ? imageByCode.get"), "親シリーズ画像を個別バリエーションへ流用しないこと");
assert.ok(thumbnailUtils.includes('thumbnailSource: "official-exact-sku"'), "公式画像のSKU完全一致取得元を記録すること");
assert.ok(contentScript.includes("variantLabels"), "公式商品フォームからバリエーション名を取得すること");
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
assert.ok(thumbnailUtils.includes("totalMinutes >= 715 && totalMinutes < 730"), "公式画像取得を日本時間11:55〜12:10に制限すること");
assert.ok(thumbnailCollector.includes("if (enabled && dailyConfirmedDate === today)") && thumbnailCollector.includes("productUrl.hostname !== \"www.mellojoyjapan.com\""), "公式画像収集は監視中を避け、日本公式URLだけを取得すること");
assert.ok(thumbnailCollector.includes("isWithinOfficialWindow"), "ポップアップからの画像取得に時間制限を適用すること");
assert.ok(thumbnailCollector.includes("if (current?.manualImageUrl) continue;"), "登録済み商品ページの画像を再取得し、手動画像だけ保護すること");
assert.ok(!thumbnailCollector.includes("imageByCode.has(code)"), "一覧画像の検出で登録済み商品ページの再取得をスキップしないこと");
assert.ok(thumbnailCollector.includes("if (!imageUrl || item.manualImageUrl) return item;"), "既存の自動画像を公式画像で更新し、手動画像は保護すること");
assert.ok(thumbnailCollector.includes("登録URL確認 "), "画像取得結果に登録済み商品ページの確認件数を表示すること");

assert.ok(checkoutProgressScript.includes('type: "CHECKOUT_PROGRESS"') &&
  checkoutProgressScript.includes("detectCheckoutQueueIndicator") &&
  checkoutProgressScript.includes("checkoutUiIsReady") &&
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
assert.ok(background.includes("let purchaseQueue = Promise.resolve();") &&
  background.includes("purchaseQueue = purchaseQueue.then(async () => {") &&
  !background.includes("checkoutTraceWriteQueue"),
  "Checkout進捗とwebNavigation計測のpurchaseSession更新を同じ直列キューに統一すること");
assert.ok(background.includes("checkoutPreparationMs") &&
  background.includes("checkoutNavigationRequestedAt") &&
  background.includes("checkoutRequestToArrivalMs") &&
  background.includes("queueWaitMs") &&
  background.includes("checkoutReadyAfterQueueMs"),
  "Checkout前処理・画面到達・待機時間を別々に保存すること");
assert.ok(popupScript.includes("renderCheckoutTiming") &&
  popupHtml.includes('id="checkoutTiming"'),
  "Checkout遷移・待機時間を購入状況パネルに表示すること");
assert.ok(background.includes("for (const item of items) {") && background.includes("MellojoyDiscoveryUtils.matchKeywords(item, discoveryKeywords)"), "既存SKUに加え、コード未確認のキーワード一致商品も新商品照合リストへ記録すること");
assert.ok(background.includes("if (!item.code && (!matchedKeywords.length || !officialProductUrl)) continue;"), "コード未確認のキーワード候補は一致キーワードと日本公式商品URLを必須にすること");
assert.ok(popupHtml.includes('id="discoveryKeywords"') && popupHtml.includes('id="saveDiscoveryKeywords"'), "自由な新商品検知キーワードを設定・保存できること");
assert.ok(background.includes("catalogMatchCode: registered.has(item.code) ? item.code : \"\""), "既存カタログとのSKU一致を記録すること");
assert.ok(popupScript.includes("選択した既存商品に統合"), "検出商品を選択した既存商品へ統合できること");
assert.ok(popupScript.includes('register.textContent = "新規登録"'), "未登録商品をカタログへ追加できること");
assert.ok(popupScript.includes("MellojoyThumbnailUtils.applyManual"), "検出画像を既存商品へ手動割り当てできること");
assert.ok(popupScript.includes("discoveredProducts: (latest.discoveredProducts || []).filter"), "既存商品への統合後に検出候補一覧から除外すること");
assert.ok(popupScript.includes('markDiscoveryRegistered(latest.discoveredProducts || [], item, "registered")'), "新規登録結果を記録すること");
assert.ok(popupScript.includes("updateDiscoveryResolution(item, \"hold\")"), "検出商品を保留できること");
assert.ok(popupScript.includes("updateDiscoveryResolution(item, \"ignored\")"), "検出商品を対象外にできること");
assert.ok(popupScript.includes("同じ商品コードが別商品または別URLで登録済みです") && popupScript.includes("current.some(candidate => candidate.code === code)"), "既存SKUの二重登録・別URLとのコード衝突を防ぐこと");
assert.ok(popupScript.includes("enabledForPurchase: false"), "新規登録商品を自動購入対象にしないこと");

assert.ok(popupScript.includes('const CODE_PATTERN = /^(?:A|D|Z)\\d{3}(?:-\\d{1,2})?$/i;'), "A系・Z系の枝番付き個別商品コードを受け付けること");
assert.ok(popupScript.includes('kind.value === "variant"'), "親シリーズから派生商品を登録できること");
assert.ok(popupScript.includes('kind.value === "series"'), "親シリーズ単体を管理コードとして登録できること");
assert.ok(popupScript.includes("productSeries: [...series.filter"), "親シリーズ情報を購入商品とは別に保存すること");
assert.ok(popupScript.includes('function renderProductSeries'), "親シリーズ管理欄を表示すること");
assert.ok(popupScript.includes("function buildProductGroups(candidates, productSeries = [])"), "優先順位検索に親シリーズ一覧を含めること");
assert.ok(popupScript.includes("buildProductGroups(candidates, productSeries)"), "登録済み親シリーズを検索候補へ統合すること");
assert.ok(popupScript.includes("state.productSeries || []"), "ローカル親シリーズ一覧を検索UIへ渡すこと");
assert.ok(popupScript.includes('商品名を変更'), "登録済み商品の名前を変更できること");
assert.ok(popupScript.includes('商品カタログから削除'), "登録済み商品を確認付きで削除できること");
assert.ok(popupScript.includes('履歴から削除'), "新商品検出履歴を削除できること");
assert.ok(popupScript.includes('refreshPopup();') && !popupScript.includes('load();'), "画面更新処理を明示的なrefreshPopupに統一すること");
assert.ok(background.includes('deletedDiscoveryKeys.has(discoveryKey)'), "削除した検出履歴を再検出時に復活させないこと");

assert.ok(popupScript.includes("discoveredProducts: (latest.discoveredProducts || []).filter"), "既存商品へ統合した検出候補を一覧から除去すること");
assert.ok(popupScript.includes('const updated = (discoveries || []).filter(discovery => discoveryKey(discovery) !== key)'), "新規登録・親シリーズ登録済み候補を一覧から除去すること");
assert.ok(popupScript.includes('const tombstones = [...new Set([...deletedDiscoveries, key])].slice(-500)'), "解決済み候補を再検出しても一覧に復活させないこと");

assert.ok(popupScript.includes("const refreshMatches = () =>"), "コード・商品名から既存商品候補を検索すること");
assert.ok(popupScript.includes("const makeChoice = (entry, imageUrl, meta, onChoose)"), "照合候補を画像付きで表示すること");
assert.ok(popupScript.includes("const seriesImage = code =>"), "親シリーズ候補に子商品のサムネイルを表示すること");
assert.ok(popupScript.includes("const manualBranch = document.createElement(\"input\")"), "枝番を手入力できること");
assert.ok(popupScript.includes("const branchSelect = document.createElement(\"select\")"), "枝番をプルダウンから選択できること");
assert.ok(popupScript.includes("const textureChoices ="), "種類・手触りを候補から選べること");
assert.ok(popupScript.includes("markDiscoveryRegistered(latest.discoveredProducts || [], item, \"registered\")"), "新規登録後に検出商品を一覧から除外すること");
assert.ok(!popupHtml.includes('id="addForm"'), "商品登録導線を旧コードのみの簡易登録フォームに分散させないこと");
console.log("商品登録UI: PASS（既存候補のコード・名称検索、画像付き照合、親シリーズ画像選択、枝番プルダウン・手入力、種類選択、登録後の検出欄除外）");

// Keep Checkout progress and navigation-trace persistence on the shared purchase queue.


// AUD-001: purchaseSession must be committed through one serialized coordinator.
const purchaseSessionUtilsSource = fs.readFileSync("extension/purchase-session-utils.js", "utf8");
const purchaseSessionSandbox = { console, Date, Promise, TypeError, Math, Number, Set };
purchaseSessionSandbox.globalThis = purchaseSessionSandbox;
vm.runInNewContext(purchaseSessionUtilsSource, purchaseSessionSandbox, { filename: "purchase-session-utils.js" });
const purchaseSessionUtils = purchaseSessionSandbox.MellojoyPurchaseSessionUtils;
assert.ok(purchaseSessionUtils?.createPurchaseSessionCoordinator, "purchaseSession coordinator utility is loaded");
assert.ok(background.startsWith('importScripts("performance-log-utils.js"') &&
  background.includes('"purchase-session-utils.js"') &&
  background.includes("createPurchaseSessionCoordinator"), "Service Worker loads the shared session coordinator");
assert.ok(!background.includes("purchaseQueue"), "legacy independent purchase queue is removed");
assert.ok(!background.includes("chrome.storage.local.set({ purchaseSession:"), "session writes do not bypass the coordinator");
assert.ok(popupScript.includes('"RESET_PURCHASE_SESSION"') &&
  !popupScript.includes('chrome.storage.local.set({ purchaseSession: { status: "idle" }'), "popup reset delegates to guarded background mutation");
assert.ok(contentScript.includes("sessionId: activePurchaseSessionId") &&
  checkoutProgressScript.includes("sessionId: activeSessionId"), "content and checkout events carry session identity");

function makePurchaseSessionStorage(initial) {
  const state = JSON.parse(JSON.stringify(initial));
  return {
    state,
    async get() {
      await Promise.resolve();
      return JSON.parse(JSON.stringify(state));
    },
    async set(patch) {
      await Promise.resolve();
      Object.assign(state, JSON.parse(JSON.stringify(patch)));
    }
  };
}

const raceStorage = makePurchaseSessionStorage({
  purchaseSession: { status: "checkout-opening", sessionId: "race-1", generation: 1, revision: 0 },
  purchaseSessionGeneration: 1
});
const raceCoordinator = purchaseSessionUtils.createPurchaseSessionCoordinator(raceStorage);
const arrivalFirst = await Promise.all([
  raceCoordinator.mutate(current => ({ session: { ...current, status: "checkout-arrived" } }), {
    sessionId: "race-1", statuses: ["checkout-opening"]
  }),
  raceCoordinator.mutate(current => ({ session: { ...current, status: "stopped", reason: "timeout" } }), {
    sessionId: "race-1", statuses: ["checkout-opening"]
  })
]);
assert.equal(raceStorage.state.purchaseSession.status, "checkout-arrived", "Checkout arrival wins over a later stale timeout");
assert.equal(arrivalFirst.filter(result => result.ok).length, 1, "only one competing arrival/timeout transition commits");

raceStorage.state.purchaseSession = { status: "checkout-opening", sessionId: "race-2", generation: 2, revision: 0 };
const timeoutFirst = await Promise.all([
  raceCoordinator.mutate(current => ({ session: { ...current, status: "stopped", reason: "timeout" } }), {
    sessionId: "race-2", statuses: ["checkout-opening"]
  }),
  raceCoordinator.mutate(current => ({ session: { ...current, status: "checkout-arrived" } }), {
    sessionId: "race-2", statuses: ["checkout-opening"]
  })
]);
assert.equal(raceStorage.state.purchaseSession.status, "stopped", "a committed timeout cannot be overwritten by late arrival");
assert.equal(timeoutFirst.filter(result => result.ok).length, 1, "only one competing timeout/arrival transition commits");

raceStorage.state.purchaseSession = { status: "queue-waiting", sessionId: "race-3", generation: 3, revision: 0 };
await raceCoordinator.mutate(current => ({ session: { ...current, status: "checkout-ready" } }), {
  sessionId: "race-3", statuses: ["queue-waiting"]
});
const lateQueue = await raceCoordinator.mutate(current => ({ session: { ...current, status: "queue-waiting" } }), {
  sessionId: "race-3", statuses: ["checkout-opening", "queue-waiting"]
});
assert.equal(lateQueue.ok, false, "late queue waiting cannot regress Checkout-ready");
assert.equal(raceStorage.state.purchaseSession.status, "checkout-ready", "Checkout-ready state is preserved");

raceStorage.state.purchaseSession = { status: "checkout-ready", sessionId: "race-4", generation: 4, revision: 0 };
const manualOutcome = await raceCoordinator.mutate(current => ({
  session: { ...current, status: "completed", completedAt: 123 }
}), { sessionId: "race-4", statuses: ["checkout-ready"] });
const lateManualQueue = await raceCoordinator.mutate(current => ({
  session: { ...current, status: "queue-waiting" }
}), { sessionId: "race-4", statuses: ["checkout-opening", "checkout-arrived", "queue-waiting"] });
assert.equal(manualOutcome.ok, true, "manual result is committed");
assert.equal(lateManualQueue.ok, false, "late automatic event cannot overwrite manual terminal result");
assert.equal(raceStorage.state.purchaseSession.status, "completed", "manual result remains terminal");

raceStorage.state.purchaseSession = { status: "checkout-opening", sessionId: "new-session", generation: 8, revision: 0 };
const staleSessionEvent = await raceCoordinator.mutate(current => ({
  session: { ...current, status: "checkout-arrived" }
}), { sessionId: "old-session", generation: 7 });
assert.equal(staleSessionEvent.ok, false, "events from a previous session are rejected");
assert.equal(raceStorage.state.purchaseSession.sessionId, "new-session", "old session cannot overwrite the current session");

raceStorage.state.purchaseSession = { status: "idle", sessionId: "serial-test", generation: 9, revision: 0, counter: 0 };
const serialUpdates = await Promise.all(Array.from({ length: 50 }, () =>
  raceCoordinator.mutate(current => ({
    session: { ...current, counter: current.counter + 1 }
  }), { sessionId: "serial-test", statuses: ["idle"] })
));
assert.equal(raceStorage.state.purchaseSession.counter, 50, "concurrent session mutations do not lose updates");
assert.equal(raceStorage.state.purchaseSession.revision, 50, "session revision increments once per committed mutation");

await assert.rejects(
  raceCoordinator.mutate(async current => ({ session: { ...current, status: "bad-async-mutation" } }), {
    sessionId: "serial-test", statuses: ["idle"]
  }),
  /must be synchronous/,
  "async mutation callbacks are rejected so queue locks never include external work"
);
console.log("AUD-001 purchaseSession concurrency tests: PASS (arrival/timeout, queue regression, manual result, stale session, 50 concurrent writes, sync-only mutation)");
