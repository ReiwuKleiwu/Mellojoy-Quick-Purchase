import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const window = {};
const context = { window, URL, JSON, String, Error, RegExp, Object, globalThis: window };
vm.runInNewContext(fs.readFileSync("extension/discord-webhook-utils.js", "utf8"), context);
const api = window.MellojoyDiscordWebhookUtils;
const valid = "https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
assert.equal(api.normalizeWebhookUrl(valid), valid);
for (const value of [
  "http://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz123456",
  "https://discordapp.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz123456",
  "https://discord.com.evil.example/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz123456",
  "https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz123456?wait=true",
  "https://discord.com/api/webhooks/not-an-id/abcdefghijklmnopqrstuvwxyz123456",
  "https://example.com/hook"
]) assert.throws(() => api.normalizeWebhookUrl(value));
assert.equal(api.normalizeWebhookUrl(""), "");
let request;
const sent = await api.sendTestWebhook(valid, async (url, options) => {
  request = { url, options };
  return { ok: true, status: 204 };
});
assert.equal(sent.ok, true);
assert.equal(request.url, valid);
assert.equal(request.options.method, "POST");
assert.equal(request.options.credentials, "omit");
assert.equal(request.options.redirect, "error");
assert.deepEqual(JSON.parse(request.options.body).allowed_mentions, { parse: [] });
const failed = await api.sendTestWebhook(valid, async () => ({ ok: false, status: 429 }));
assert.equal(failed.ok, false);
assert.match(failed.reason, /429/);
const network = await api.sendTestWebhook(valid, async () => { throw new Error("contains secret URL"); });
assert.equal(network.ok, false);
assert.ok(!JSON.stringify(network).includes(valid));
assert.equal((await api.sendTestWebhook("", async () => { throw new Error("must not run"); })).ok, false);
console.log("Discord webhook utility tests passed.");
