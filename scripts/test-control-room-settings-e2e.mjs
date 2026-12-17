// Browser E2E: settings that the Background only accepts from the extension's own pages must work
// from the Control room, which runs in a tab (the popup has no tab). Discord is intercepted; no
// request reaches the real shop or Discord.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const work = fs.mkdtempSync(path.join(os.tmpdir(), "mellojoy-control-room-"));
const discordBodies = [];
let context;
try {
  context = await chromium.launchPersistentContext(path.join(work, "profile"), {
    channel: process.env.PLAYWRIGHT_CHANNEL || "chromium",
    headless: process.env.HEADED !== "1",
    args: [`--disable-extensions-except=${path.join(root, "extension")}`, `--load-extension=${path.join(root, "extension")}`]
  });
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.protocol === "chrome-extension:") return route.continue();
    if (url.hostname === "discord.com") {
      discordBodies.push(route.request().postDataJSON());
      return route.fulfill({ status: 204, body: "" });
    }
    return route.abort();
  });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker", { timeout: 20000 });
  const extensionId = new URL(worker.url()).host;
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/control.html#notifications`);

  const webhook = "https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMN";
  await page.locator("#discordWebhookUrl").fill(webhook);
  await page.locator("#saveDiscordWebhook").click();
  await page.waitForFunction(() => /saved/i.test(document.querySelector("#discordWebhookStatus")?.textContent || ""));
  assert.doesNotMatch(await page.locator("#discordWebhookStatus").textContent(), /own pages/, "the Control room may save settings");
  const stored = await worker.evaluate(async () => (await chrome.storage.local.get("discordWebhookUrl")).discordWebhookUrl);
  assert.equal(stored, webhook, "the webhook URL is stored");

  await page.locator("#testDiscordWebhook").click();
  await page.waitForFunction(() => /succeeded/i.test(document.querySelector("#discordWebhookStatus")?.textContent || ""));
  assert.ok(discordBodies.some(body => /connection test succeeded/i.test(body.content)), "the test message is sent");

  // Unlocking a stopped purchase is also an own-pages-only action.
  await worker.evaluate(() => chrome.storage.local.set({ purchaseSession: { status: "stopped", sessionId: "x", startedAt: Date.now(), tabId: 1 } }));
  const unlock = await page.evaluate(() => chrome.runtime.sendMessage({ type: "RESET_PURCHASE_SESSION" }));
  assert.equal(unlock?.ok, true, "the Control room may release the purchase lock: " + JSON.stringify(unlock));
  console.log("Control room settings E2E passed (Discord intercepted; no real shop or Discord requests).");
} finally {
  await context?.close();
  fs.rmSync(work, { recursive: true, force: true });
}
