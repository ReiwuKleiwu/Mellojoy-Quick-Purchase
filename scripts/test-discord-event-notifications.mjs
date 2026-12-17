import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const window = {};
const context = { window, URL, JSON, String, Error, RegExp, Object, Date, globalThis: window };
vm.runInNewContext(fs.readFileSync("extension/discord-webhook-utils.js", "utf8"), context);
const api = window.MellojoyDiscordWebhookUtils;
const popupHtml = (fs.readFileSync("extension/popup.html", "utf8") + fs.readFileSync("extension/control.html", "utf8"));
const popupScript = fs.readFileSync("extension/popup.js", "utf8");
for (const id of [
  "discordNotifyProductDetection", "discordNotifyInventoryConfirmed", "discordNotifyCartAdded",
  "discordNotifyCartVerified", "discordNotifyCheckout", "discordNotifyQueue", "discordNotifyErrors",
  "discordNotifyPurchaseCompleted", "discordNotifyPurchaseFailed", "discordNotifyStockAvailable"
]) {
  assert.ok(popupHtml.includes('id="' + id + '"'), "設定画面に " + id + " があること");
  assert.ok(popupScript.includes("#" + id), "設定画面で " + id + " を読み書きすること");
}
assert.ok(popupScript.includes('addEventListener("change"'), "通知設定は変更時に保存すること");
const defaults = api.normalizeNotificationPreferences();
assert.deepEqual(JSON.parse(JSON.stringify(defaults)), {
  productDetection: true, inventoryConfirmed: true, cartAdded: true,
  cartVerified: true, checkout: true, queue: true, errors: true,
  purchaseCompleted: true, purchaseFailed: true, stockAvailable: true
});
const customized = api.normalizeNotificationPreferences({ productDetection: false, queue: false, unknown: false });
assert.equal(customized.productDetection, false);
assert.equal(customized.inventoryConfirmed, true);
assert.equal(customized.queue, false);
assert.equal(api.shouldNotifyEvent(customized, "product-detected"), false);
assert.equal(api.shouldNotifyEvent(customized, "queue-passed"), false);
assert.equal(api.shouldNotifyEvent(customized, "safety-stop"), true);
assert.equal(api.shouldNotifyEvent(customized, "order-completed"), true);
assert.equal(api.shouldNotifyEvent(customized, "purchase-failed"), true);
assert.equal(api.shouldNotifyEvent(api.normalizeNotificationPreferences({ purchaseCompleted: false }), "order-completed"), false);
assert.equal(api.shouldNotifyEvent(api.normalizeNotificationPreferences({ purchaseFailed: false }), "purchase-failed"), false);
assert.equal(api.shouldNotifyEvent(customized, "未定義イベント"), true);
const valid = "https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const first = api.claimNotificationDedupe({}, "queue-started|session-1", 1000);
assert.equal(first.claimed, true);
assert.equal(api.claimNotificationDedupe(first.entries, "queue-started|session-1", 2000).claimed, false);
assert.equal(api.claimNotificationDedupe(first.entries, "queue-started|session-2", 2000).claimed, true);
assert.equal(api.claimNotificationDedupe(first.entries, "queue-started|session-1", 1000 + 13 * 60 * 60 * 1000).claimed, true);
const payload = api.createEventPayload({ label: "checkout-reached", title: "Checkout画面に到達", message: "注文確定・決済は行っていません。" });
assert.match(payload.content, /Checkout画面に到達/);
assert.match(payload.content, /注文確定・決済は行っていません/);
assert.deepEqual(JSON.parse(JSON.stringify(payload.allowed_mentions)), { parse: [] });
assert.ok(payload.content.length <= 1900);
const completedPayload = api.createEventPayload({
  label: "order-completed", title: "注文完了を確認", message: "公式サイトで注文完了を手動確認しました。"
});
assert.ok(completedPayload.content.endsWith("\n# SUCCESS"), "購入完了通知の末尾に「# SUCCESS」を付けること");
assert.ok(completedPayload.content.startsWith("**[Order completed]**"), "Discordには英語のイベント名を表示すること");
const failedPayload = api.createEventPayload({
  label: "purchase-failed", title: "購入失敗を記録", message: "The order could not be completed."
});
assert.ok(failedPayload.content.endsWith("\n# FAILED"), "購入失敗通知の末尾に「# FAILED」を付けること");
const ordinaryPayload = api.createEventPayload({
  label: "checkout-reached", title: "Checkout画面に到達", message: "注文確定は行っていません。"
});
assert.ok(!ordinaryPayload.content.includes("\n# "), "通常通知には結果見出しを付けないこと");
assert.ok(!payload.content.includes(valid));
let request;
const sent = await api.sendEventWebhook(valid, { label: "variant-in-stock", title: "在庫ありVariantを確認", message: "Z072-2 / Variant ID 49841091936496" }, async (url, options) => {
  request = { url, options }; return { ok: true, status: 204 };
});
assert.equal(sent.ok, true);
assert.equal(request.url, valid);
assert.equal(request.options.method, "POST");
assert.equal(request.options.credentials, "omit");
assert.equal(request.options.redirect, "error");
assert.match(JSON.parse(request.options.body).content, /Z072-2/);
const failed = await api.sendEventWebhook(valid, { label: "test", message: "test" }, async () => { throw new Error("secret " + valid); });
assert.equal(failed.ok, false);
assert.ok(!JSON.stringify(failed).includes(valid));
console.log("Discord event notification and preference UI tests passed.");

// Stock notifications for every product, independent of priority slots.
assert.equal(api.shouldNotifyEvent(api.normalizeNotificationPreferences({ stockAvailable: false }), "stock-available"), false);
assert.equal(api.shouldNotifyEvent(api.normalizeNotificationPreferences(), "stock-available"), true);
const normalizeUrl = url => {
  try { const parsed = new URL(url); return /^\/products\/[^/]+$/.test(parsed.pathname) ? parsed.origin + parsed.pathname.toLowerCase() : ""; }
  catch { return ""; }
};
const urlA = "https://www.mellojoyjapan.com/products/A001";
const urlB = "https://www.mellojoyjapan.com/products/b002";
let stock = api.selectNewlyInStockItems([
  { code: "A001", name: "Unregistered product", url: urlA + "?variant=1", state: "available" },
  { code: "B002", name: "Sold out product", url: urlB, state: "sold-out" },
  { code: "", name: "No code or url", url: "", state: "available" },
  { code: "A001", name: "Duplicate in same batch", url: urlA, state: "available" }
], {}, normalizeUrl, 1000);
assert.deepEqual([...stock.newlyInStock.map(item => item.code)], ["A001"], "全商品のうち在庫ありの商品だけを1回通知すること");
assert.equal(api.selectNewlyInStockItems([{ code: "A001", url: urlA, state: "available" }], stock.states, normalizeUrl, 2000).newlyInStock.length, 0,
  "在庫ありが続く商品は再通知しないこと");
const unknown = api.selectNewlyInStockItems([{ code: "A001", url: urlA, state: "unknown" }], stock.states, normalizeUrl, 3000);
assert.equal(api.selectNewlyInStockItems([{ code: "A001", url: urlA, state: "available" }], unknown.states, normalizeUrl, 4000).newlyInStock.length, 0,
  "unknown表示を挟んでも再通知しないこと");
const soldOut = api.selectNewlyInStockItems([{ code: "A001", url: urlA, state: "sold-out" }], stock.states, normalizeUrl, 5000);
assert.equal(soldOut.newlyInStock.length, 0);
assert.equal(api.selectNewlyInStockItems([{ code: "A001", url: urlA, state: "available" }], soldOut.states, normalizeUrl, 6000).newlyInStock.length, 1,
  "売り切れ後の再入荷は再通知すること");
const restock = api.selectNewlyInStockItems([{ code: "B002", url: urlB, state: "available" }], stock.states, normalizeUrl, 7000);
assert.deepEqual([...restock.newlyInStock.map(item => item.code)], ["B002"], "売り切れ表示から在庫ありへ変わった商品を通知すること");
const manyStates = Object.fromEntries(Array.from({ length: 1200 }, (_, i) => ["k" + i, { state: "available", at: i }]));
assert.ok(Object.keys(api.selectNewlyInStockItems([], manyStates, normalizeUrl, 9999).states).length <= 1000, "保存する状態数に上限を設けること");
const stockMessages = api.formatStockMessages(Array.from({ length: 40 }, (_, i) => ({
  code: "Z" + String(i).padStart(3, "0"), name: "Product\nname " + i, url: "https://www.mellojoyjapan.com/products/z" + i
})));
assert.ok(stockMessages.length > 1, "多数の商品は複数メッセージに分割すること");
assert.ok(stockMessages.every(text => text.length <= 1400), "各メッセージはDiscordの上限内に収めること");
assert.equal(stockMessages.join("\n").split("\n- ").length, 40, "分割しても全商品を含めること");
assert.ok(!stockMessages.join("").includes("Product\nname"), "商品名の改行を除去すること");
const backgroundSource = fs.readFileSync("extension/background.js", "utf8");
assert.ok(backgroundSource.includes("notifyDiscordStockAvailability(items, sender.tab?.id).catch"), "検知した全商品を在庫通知へ渡すこと");
assert.ok(backgroundSource.indexOf("notifyDiscordStockAvailability(items, sender.tab?.id).catch") > backgroundSource.indexOf('decision.kind === "batch-start"'),
  "在庫通知は購入ルート開始後に実行し、購入処理を待たせないこと");
const stockPayload = api.createEventPayload({ label: "stock-available", title: "2 products in stock", message: "- A001 x" });
assert.ok(stockPayload.content.startsWith("**[In stock]**"), "在庫通知も英語ラベルで表示すること");
assert.ok(api.createTestPayload().content.includes("connection test succeeded"), "接続テストも英語で送ること");
assert.ok(!/[\u3040-\u30ff\u4e00-\u9fff]/.test(api.formatStockMessages([{ url: "https://www.mellojoyjapan.com/products/x" }]).join("")),
  "コード・商品名がない場合の表示も英語にすること");

// The live shop marks only sold-out cards; an unmarked card ("unknown") counts as in stock.
const unmarked = api.selectNewlyInStockItems([
  { code: "C001", url: "https://www.mellojoyjapan.com/products/c001", state: "unknown" },
  { code: "C002", url: "https://www.mellojoyjapan.com/products/c002", state: "sold-out" }
], {}, normalizeUrl, 1000);
assert.deepEqual([...unmarked.newlyInStock.map(item => item.code)], ["C001"], "売り切れ表示のない商品を在庫ありとして通知すること");
const restockUnmarked = api.selectNewlyInStockItems([
  { code: "C002", url: "https://www.mellojoyjapan.com/products/c002", state: "unknown" }
], unmarked.states, normalizeUrl, 2000);
assert.deepEqual([...restockUnmarked.newlyInStock.map(item => item.code)], ["C002"], "売り切れ表示が消えた商品を通知すること");

// A product whose Product JSON said "unavailable" is re-checked at most every STOCK_RECHECK_MS.
const recheckStates = { "https://www.mellojoyjapan.com/products/c003": { state: "recheck", at: 1000 } };
const c003 = [{ code: "C003", url: "https://www.mellojoyjapan.com/products/c003", state: "unknown" }];
assert.equal(api.selectNewlyInStockItems(c003, recheckStates, normalizeUrl, 1000 + api.STOCK_RECHECK_MS - 1).newlyInStock.length, 0,
  "JSONで在庫なしと確認した商品を毎回再確認しないこと");
assert.equal(api.selectNewlyInStockItems(c003, recheckStates, normalizeUrl, 1000 + api.STOCK_RECHECK_MS).newlyInStock.length, 1,
  "一定時間後に再確認すること");
const noted = api.formatStockMessages([{ code: "C004", name: "x", url: "https://www.mellojoyjapan.com/products/c004", stockNote: "✓ verified in stock: Default" }]);
assert.match(noted[0], /✓ verified in stock: Default/, "確認結果をメッセージに含めること");
