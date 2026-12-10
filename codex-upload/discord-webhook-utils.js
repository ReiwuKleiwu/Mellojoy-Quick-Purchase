(() => {
  "use strict";
  function normalizeWebhookUrl(value) {
    const raw = String(value || "").trim();
    if (!raw) return "";
    let url;
    try { url = new URL(raw); } catch { throw new Error("Discord Webhook URLの形式を確認してください。"); }
    if (url.protocol !== "https:" || url.hostname !== "discord.com" || url.port || url.username || url.password ||
        url.search || url.hash || !/^\/api\/webhooks\/\d{17,20}\/[A-Za-z0-9._-]{20,}$/.test(url.pathname)) {
      throw new Error("discord.com のWebhook URLだけを設定できます。");
    }
    return url.href;
  }
  function createTestPayload() {
    return {
      content: "Mellojoy Quick Purchase：Discord通知の接続テストに成功しました。",
      allowed_mentions: { parse: [] }
    };
  }
  const DEFAULT_NOTIFICATION_PREFERENCES = Object.freeze({
    productDetection: true, inventoryConfirmed: true, cartAdded: true,
    cartVerified: true, checkout: true, queue: true, errors: true,
    purchaseCompleted: true, purchaseFailed: true
  });
  const NOTIFICATION_EVENT_CATEGORY = Object.freeze({
    "商品検知": "productDetection", "在庫ありVariant確定": "inventoryConfirmed",
    "カート追加API成功": "cartAdded", "カート照合成功": "cartVerified",
    "Checkout到達": "checkout", "順番待ち開始": "queue",
    "順番待ち通過": "queue", "安全停止": "errors",
    "購入完了": "purchaseCompleted", "購入失敗": "purchaseFailed"
  });
  function normalizeNotificationPreferences(value) {
    const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
    return Object.fromEntries(Object.entries(DEFAULT_NOTIFICATION_PREFERENCES)
      .map(([key, fallback]) => [key, typeof source[key] === "boolean" ? source[key] : fallback]));
  }
  function shouldNotifyEvent(preferences, event) {
    const category = NOTIFICATION_EVENT_CATEGORY[String(event || "")];
    if (!category) return true;
    return normalizeNotificationPreferences(preferences)[category];
  }
  function claimNotificationDedupe(existing, key, now = Date.now(), ttlMs = 12 * 60 * 60 * 1000, maxEntries = 500) {
    const entries = { ...(existing && typeof existing === "object" ? existing : {}) };
    for (const [storedKey, timestamp] of Object.entries(entries)) {
      if (!Number.isFinite(Number(timestamp)) || now - Number(timestamp) > ttlMs || Number(timestamp) > now) delete entries[storedKey];
    }
    if (entries[key]) return { claimed: false, entries };
    entries[key] = now;
    const bounded = Object.entries(entries).sort((a, b) => Number(a[1]) - Number(b[1])).slice(-maxEntries);
    return { claimed: true, entries: Object.fromEntries(bounded) };
  }
  function createEventPayload(event) {
    const label = String(event?.label || "Mellojoy通知").replace(/[\r\n]+/g, " ").slice(0, 80);
    const title = String(event?.title || "").replace(/[\r\n]+/g, " ").slice(0, 120);
    const message = String(event?.message || "").replace(/\r/g, "").slice(0, 1500);
    const resultHeading = label === "購入完了" ? "# 脱法成功" : label === "購入失敗" ? "# 脱法失敗" : "";
    const content = ["【" + label + "】", title, message, resultHeading].filter(Boolean).join("\n").slice(0, 1900);
    return { content, allowed_mentions: { parse: [] } };
  }
  async function sendEventWebhook(value, event, fetchImpl) {
    const url = normalizeWebhookUrl(value);
    if (!url) return { ok: false, reason: "Webhook URLが未設定です。" };
    if (typeof fetchImpl !== "function") return { ok: false, reason: "通信機能を利用できません。" };
    try {
      const response = await fetchImpl(url, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(createEventPayload(event)), credentials: "omit",
        cache: "no-store", redirect: "error", referrerPolicy: "no-referrer"
      });
      return response.ok ? { ok: true, status: response.status }
        : { ok: false, status: response.status, reason: "DiscordがHTTP " + response.status + "を返しました。" };
    } catch { return { ok: false, reason: "Discordへの通知送信に失敗しました。" }; }
  }
  async function sendTestWebhook(value, fetchImpl) {
    const url = normalizeWebhookUrl(value);
    if (!url) return { ok: false, reason: "Webhook URLが未設定です。" };
    if (typeof fetchImpl !== "function") return { ok: false, reason: "通信機能を利用できません。" };
    try {
      const response = await fetchImpl(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(createTestPayload()),
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
        referrerPolicy: "no-referrer"
      });
      return response.ok
        ? { ok: true, status: response.status }
        : { ok: false, status: response.status, reason: "DiscordがHTTP " + response.status + "を返しました。" };
    } catch {
      return { ok: false, reason: "Discordへの接続に失敗しました。URL・ネットワーク・Webhookの状態を確認してください。" };
    }
  }
  globalThis.MellojoyDiscordWebhookUtils = Object.freeze({
    normalizeWebhookUrl, createTestPayload, sendTestWebhook,
    DEFAULT_NOTIFICATION_PREFERENCES, normalizeNotificationPreferences, shouldNotifyEvent,
    claimNotificationDedupe, createEventPayload, sendEventWebhook
  });
})();