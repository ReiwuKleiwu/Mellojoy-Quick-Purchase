import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const window = {};
const context = { window, URL, JSON, String, Error, RegExp, Object, Date, globalThis: window };
vm.runInNewContext(fs.readFileSync("extension/discord-webhook-utils.js", "utf8"), context);
const api = window.MellojoyDiscordWebhookUtils;
const popupHtml = fs.readFileSync("extension/popup.html", "utf8");
const popupScript = fs.readFileSync("extension/popup.js", "utf8");
for (const id of [
  "discordNotifyProductDetection", "discordNotifyInventoryConfirmed", "discordNotifyCartAdded",
  "discordNotifyCartVerified", "discordNotifyCheckout", "discordNotifyQueue", "discordNotifyErrors",
  "discordNotifyPurchaseCompleted", "discordNotifyPurchaseFailed"
]) {
  assert.ok(popupHtml.includes('id="' + id + '"'), "設定画面に " + id + " があること");
  assert.ok(popupScript.includes("#" + id), "設定画面で " + id + " を読み書きすること");
}
assert.ok(popupScript.includes('addEventListener("change"'), "通知設定は変更時に保存すること");
const defaults = api.normalizeNotificationPreferences();
assert.deepEqual(JSON.parse(JSON.stringify(defaults)), {
  productDetection: true, inventoryConfirmed: true, cartAdded: true,
  cartVerified: true, checkout: true, queue: true, errors: true,
  purchaseCompleted: true, purchaseFailed: true
});
const customized = api.normalizeNotificationPreferences({ productDetection: false, queue: false, unknown: false });
assert.equal(customized.productDetection, false);
assert.equal(customized.inventoryConfirmed, true);
assert.equal(customized.queue, false);
assert.equal(api.shouldNotifyEvent(customized, "商品検知"), false);
assert.equal(api.shouldNotifyEvent(customized, "順番待ち通過"), false);
assert.equal(api.shouldNotifyEvent(customized, "安全停止"), true);
assert.equal(api.shouldNotifyEvent(customized, "購入完了"), true);
assert.equal(api.shouldNotifyEvent(customized, "購入失敗"), true);
assert.equal(api.shouldNotifyEvent(api.normalizeNotificationPreferences({ purchaseCompleted: false }), "購入完了"), false);
assert.equal(api.shouldNotifyEvent(api.normalizeNotificationPreferences({ purchaseFailed: false }), "購入失敗"), false);
assert.equal(api.shouldNotifyEvent(customized, "未定義イベント"), true);
const valid = "https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const first = api.claimNotificationDedupe({}, "queue-started|session-1", 1000);
assert.equal(first.claimed, true);
assert.equal(api.claimNotificationDedupe(first.entries, "queue-started|session-1", 2000).claimed, false);
assert.equal(api.claimNotificationDedupe(first.entries, "queue-started|session-2", 2000).claimed, true);
assert.equal(api.claimNotificationDedupe(first.entries, "queue-started|session-1", 1000 + 13 * 60 * 60 * 1000).claimed, true);
const payload = api.createEventPayload({ label: "Checkout到達", title: "Checkout画面に到達", message: "注文確定・決済は行っていません。" });
assert.match(payload.content, /Checkout画面に到達/);
assert.match(payload.content, /注文確定・決済は行っていません/);
assert.deepEqual(JSON.parse(JSON.stringify(payload.allowed_mentions)), { parse: [] });
assert.ok(payload.content.length <= 1900);
const completedPayload = api.createEventPayload({
  label: "購入完了", title: "注文完了を確認", message: "公式サイトで注文完了を手動確認しました。"
});
assert.ok(completedPayload.content.endsWith("\n# 脱法成功"), "購入完了通知の末尾に「# 脱法成功」を付けること");
const failedPayload = api.createEventPayload({
  label: "購入失敗", title: "購入失敗を記録", message: "注文を完了できませんでした。"
});
assert.ok(failedPayload.content.endsWith("\n# 脱法失敗"), "購入失敗通知の末尾に「# 脱法失敗」を付けること");
const ordinaryPayload = api.createEventPayload({
  label: "Checkout到達", title: "Checkout画面に到達", message: "注文確定は行っていません。"
});
assert.ok(!ordinaryPayload.content.includes("\n# "), "通常通知には結果見出しを付けないこと");
assert.ok(!payload.content.includes(valid));
let request;
const sent = await api.sendEventWebhook(valid, { label: "在庫ありVariant確定", title: "在庫ありVariantを確認", message: "Z072-2 / Variant ID 49841091936496" }, async (url, options) => {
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
