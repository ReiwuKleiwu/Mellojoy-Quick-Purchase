import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const window = {};
const context = { window, Date, JSON, Map, Set, Array, Object, String, Number, RegExp, Error };
vm.runInNewContext(fs.readFileSync("extension/performance-log-utils.js", "utf8"), context);
vm.runInNewContext(fs.readFileSync("extension/thumbnail-utils.js", "utf8"), context);
vm.runInNewContext(fs.readFileSync("extension/checkout-navigation-trace-utils.js", "utf8"), context);
vm.runInNewContext(fs.readFileSync("extension/backup-utils.js", "utf8"), context);
const api = window.MellojoyBackupUtils;
const popupScript = fs.readFileSync("extension/popup.js", "utf8");
const popupDiscoveryUtils = fs.readFileSync("extension/popup-discovery-utils.js", "utf8");
const popupDiscoveryUI = fs.readFileSync("extension/popup-discovery-ui.js", "utf8");
assert.ok(popupScript.includes("series: state.productSeries || []") &&
  popupScript.includes("preparationUtils: MellojoyPopupDiscoveryUtils") &&
  popupDiscoveryUI.includes("preparationUtils.buildSeriesEntries(candidates, series || [])") &&
  popupDiscoveryUtils.includes("function buildSeriesEntries(candidates, productSeries = [])"), "復元後の商品登録UIは保存状態のproductSeriesを専用utilityへ渡すこと");
const original = {
  enabled: true, dailyConfirmedDate: "2026-12-04", monitorOwnerTabId: 12,
  purchaseSession: { status: "adding-to-cart" }, status: "Monitoring",
  candidates: [{ code: "A035", name: "ミニランド", imageUrl: "https://cdn.shopify.com/s/files/1/0000/local.webp" }],
  discoveredProducts: [{ id: "d1", code: "Z099", url: "https://shop.example/products/z099" }],
  productJsonSnapshots: [{ handle: "mellojoy-z099", title: "Z099", productId: 99, versions: [{ fingerprint: "old", fetchedAt: 1 }] }],
  productPageHtmlSnapshots: [{ handle: "mellojoy-z099", title: "Z099", fetchedAt: 1, sourceType: "product-page-html" }],
  imageLibrary: [{ id: "img1", url: "https://cdn.shopify.com/s/files/1/0000/local.webp" }],
  variantMappings: { Z099: { variantId: 999, verifiedAt: 123 } },
  prioritySlots: [{ groupCode: "A035", variantCode: "A035" }],
  communicationLogs: [{ at: 1 }], performanceMetrics: [{ at: 2, metrics: { fetchMs: 10 } }], criticalPerformanceMetrics: [{ at: 3, metrics: { source: "cart-validation", cartVerified: false } }]
};
const webhookSecret = "https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
original.discordWebhookUrl = webhookSecret;
original.discordNotificationPreferences = { productDetection: false, queue: false };
const envelope = api.createBackupEnvelope(original, "2026-12-04T00:00:00.000Z");
assert.equal(envelope.data.discordWebhookUrl, undefined, "Webhook URLをバックアップへ含めない");
assert.deepEqual(JSON.parse(JSON.stringify(envelope.data.discordNotificationPreferences)), { productDetection: false, queue: false },
  "通知カテゴリのON/OFF設定は新PCへ移行できるようバックアップへ含める");
assert.equal(envelope.format, "mellojoy-quick-purchase-backup");
assert.equal(envelope.schemaVersion, 1);
assert.equal(envelope.data.enabled, false, "監視ON状態を復元しない");
assert.equal(envelope.data.purchaseSession.status, "idle", "購入セッションを待機状態にする");
assert.equal(envelope.data.candidates[0].imageUrl, original.candidates[0].imageUrl, "画像URLを保持する");
assert.equal(envelope.data.imageLibrary.length, 0, "割り当て済み画像をバックアップの未割り当てライブラリから除外する");
assert.equal(api.validateBackupEnvelope(JSON.parse(JSON.stringify(envelope))).candidates.length, 1);
assert.throws(() => api.validateBackupEnvelope({}), /not a Quick Purchase backup/);
assert.throws(() => api.validateBackupEnvelope({ ...envelope, schemaVersion: 99 }), /Unsupported/);
assert.throws(() => api.validateBackupEnvelope({ ...envelope, data: [] }), /invalid/i);
const current = { candidates: [{ code: "A035", name: "ローカル編集名", imageUrl: "https://cdn.shopify.com/s/files/1/0000/local.webp" }, { code: "A040", name: "現在PCだけの商品" }], imageLibrary: [{ id: "local-image", url: "https://cdn.shopify.com/s/files/1/0000/local.webp" }, { id: "unassigned-image", url: "https://cdn.shopify.com/s/files/1/0000/unassigned.webp" }], productJsonSnapshots: [{ handle: "mellojoy-z099", title: "Z099", productId: 99, versions: [{ fingerprint: "new", fetchedAt: 2 }] }], productPageHtmlSnapshots: [{ handle: "mellojoy-z099", title: "Z099", fetchedAt: 2, sourceType: "product-page-html" }], communicationLogs: [] };
current.discordWebhookUrl = webhookSecret;
current.discordNotificationPreferences = { errors: false };
const merged = api.mergeBackupData(current, envelope.data);
assert.deepEqual(JSON.parse(JSON.stringify(merged.discordNotificationPreferences)),
  { errors: false, productDetection: false, queue: false },
  "通知設定をバックアップから統合し、現在PCだけの設定も保持する");
assert.equal(merged.discordWebhookUrl, webhookSecret, "復元時に現在PCのWebhook URLを維持する");
const untrustedIncoming = api.mergeBackupData({}, { discordWebhookUrl: "https://attacker.example/secret" });
assert.equal(untrustedIncoming.discordWebhookUrl, undefined, "バックアップからWebhook URLを注入できない");
assert.equal(merged.candidates.length, 2, "既存とバックアップの商品をコード単位で統合する");
assert.equal(merged.candidates.find(x => x.code === "A035").name, "ミニランド", "バックアップの候補データを復元する");
assert.equal(merged.candidates.find(x => x.code === "A040").name, "現在PCだけの商品", "現在PCにしかない候補を保持する");
assert.equal(merged.imageLibrary.length, 1, "復元時に割り当て済み画像を除外し、未割り当て画像だけ統合する");
assert.equal(merged.imageLibrary[0].id, "unassigned-image", "未割り当て画像は復元後も保持する");
assert.equal(merged.candidates.find(x => x.code === "A035").imageUrl, "https://cdn.shopify.com/s/files/1/0000/local.webp", "現在PCの商品画像URLを保持する");
assert.equal(merged.productJsonSnapshots.length, 1, "商品JSON履歴をhandle単位で重複排除する");
assert.equal(merged.productJsonSnapshots[0].versions.length, 2, "別PCで取得した商品JSON履歴を統合する");
assert.equal(merged.productPageHtmlSnapshots.length, 1, "HTML取得履歴をHandle単位で重複排除する");
assert.equal(merged.productPageHtmlSnapshots[0].fetchedAt, 2, "より新しいHTML取得結果を保持する");
assert.equal(merged.enabled, false);
assert.equal(merged.purchaseSession.status, "idle");
assert.equal(merged.prioritySlots[0].variantCode, "A035", "バックアップの希望枠を復元する");
const summary = api.summarizeBackup(envelope.data);
assert.equal(summary.candidates, 1);
assert.equal(summary.discoveredProducts, 1);
assert.equal(summary.productPageHtmlSnapshots, 1, "HTML取得履歴をバックアップ件数に含める");
assert.equal(summary.imageLibrary, 0, "割り当て済み画像をバックアップのライブラリ件数に含めない");
assert.equal(summary.performanceMetrics, 2, "バックアップ件数は通常・重要ログを合算する");
assert.equal(summary.criticalPerformanceMetrics, 1);
const proposal = api.buildCatalogProposal(
  [{ code: "A035", name: "ミニランド", status: "未確認", enabledForPurchase: false }],
  [{ code: "A035", name: "上書きしない" }, { code: "Z099", name: "新商品", parentCode: "Z090" }, { code: "invalid", name: "bad" }, { code: "Z098", name: "" }]
);
assert.equal(proposal.catalog.length, 2, "既存商品を保持して有効な新商品だけ追加する");
assert.equal(proposal.catalog.find(x => x.code === "A035").name, "ミニランド", "既存カタログを上書きしない");
assert.equal(proposal.catalog.find(x => x.code === "Z099").parentCode, "Z090", "明示的な親コードだけ保持する");
assert.deepEqual(Array.from(proposal.addedCodes), ["Z099"]);
assert.ok(proposal.markdown.includes("| Z099 | 新商品 |"));
assert.throws(() => api.validateBackupEnvelope({ ...envelope, data: { huge: "x".repeat(8 * 1024 * 1024) } }), /too large/);
console.log("Backup and catalog export tests passed: 23 assertions.");
