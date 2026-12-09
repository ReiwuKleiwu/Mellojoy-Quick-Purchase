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
  globalThis.MellojoyDiscordWebhookUtils = Object.freeze({ normalizeWebhookUrl, createTestPayload, sendTestWebhook });
})();