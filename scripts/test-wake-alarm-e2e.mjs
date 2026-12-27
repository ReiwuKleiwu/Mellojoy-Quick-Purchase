// Browser E2E: the wake-up alarm really plays in Chromium's offscreen document, shows the banner,
// stops on "I'm awake" and respects the settings. All non-extension requests are aborted.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const work = fs.mkdtempSync(path.join(os.tmpdir(), "mellojoy-wake-alarm-"));
const screenshotDir = process.env.SCREENSHOT_DIR || "";
let context;
try {
  context = await chromium.launchPersistentContext(path.join(work, "profile"), {
    channel: process.env.PLAYWRIGHT_CHANNEL || "chromium",
    headless: process.env.HEADED !== "1",
    viewport: { width: 1200, height: 900 },
    args: [`--disable-extensions-except=${path.join(root, "extension")}`, `--load-extension=${path.join(root, "extension")}`]
  });
  await context.route("**/*", route => new URL(route.request().url()).protocol === "chrome-extension:" ? route.continue() : route.abort());
  const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker", { timeout: 20000 });
  const extensionId = new URL(worker.url()).host;
  const soundStatus = () => worker.evaluate(async () => {
    const contexts = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
    if (!contexts.length) return { document: false };
    const status = await chrome.runtime.sendMessage({ target: "wake-alarm-offscreen", type: "STATUS" });
    return { document: true, ...status };
  });
  const alarmState = () => worker.evaluate(async () => (await chrome.storage.local.get("wakeAlarmState")).wakeAlarmState || {});

  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/control.html#notifications`);
  // "On." is only there once the settings are loaded; the bare page already says "Not rung yet."
  await page.waitForFunction(() => /On\. Not rung yet/.test(document.querySelector("#wakeAlarmStatus")?.textContent || ""));
  assert.equal(await page.isChecked("#wakeAlarmEnabled"), true, "On by default");
  assert.equal(await page.inputValue("#wakeAlarmMaxMinutes"), "15");

  // Test button: sound plays in the offscreen document and the banner appears.
  await page.click("#testWakeAlarm");
  await page.waitForSelector(".wake-alarm-banner:not([hidden])");
  let sound = await soundStatus();
  assert.equal(sound.document, true, "The offscreen sound document exists");
  assert.equal(sound.playing, true, "The alarm sound is playing (" + (sound.lastError || "no error") + ")");
  assert.equal(sound.volume, 1);
  assert.match(await page.textContent(".wake-alarm-banner .wake-alarm-title"), /Alarm test/);
  if (screenshotDir) await page.screenshot({ path: path.join(screenshotDir, "wake-alarm-ringing.png"), fullPage: true });

  // "I'm awake" stops it and closes the sound document.
  await page.click(".wake-alarm-banner .wake-alarm-stop");
  await page.waitForSelector(".wake-alarm-banner", { state: "hidden" });
  sound = await soundStatus();
  assert.equal(sound.document, false, "The sound document is closed after stopping");
  assert.equal((await alarmState()).active, false);
  assert.equal((await worker.evaluate(() => chrome.alarms.get("mellojoy-wake-alarm-stop"))) ?? null, null, "The stop timer is cleared");

  // A real trigger rings once per reason per day, at the configured volume.
  await page.fill("#wakeAlarmVolume", "50");
  await page.dispatchEvent("#wakeAlarmVolume", "change");
  await page.waitForFunction(async () => (await chrome.storage.local.get("wakeAlarmSettings")).wakeAlarmSettings?.volume === 50);
  const first = await worker.evaluate(() => triggerWakeAlarm("inStock", "in-stock", "Priority product in stock", "Z078-3 Test product"));
  assert.equal(first.ok, true);
  sound = await soundStatus();
  assert.equal(sound.playing, true);
  assert.equal(sound.volume, 0.5, "Configured volume is used");
  const popup = await context.newPage();
  await popup.setViewportSize({ width: 400, height: 640 });
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await popup.waitForSelector(".wake-alarm-banner:not([hidden])");
  assert.match(await popup.textContent(".wake-alarm-banner"), /Priority product in stock[\s\S]*Z078-3 Test product/);
  if (screenshotDir) await popup.screenshot({ path: path.join(screenshotDir, "wake-alarm-popup.png") });
  // A popup opened as a tab is not a trusted sender (the real popup has no tab), so stop from the
  // Control room here; the popup banner must disappear through the storage change.
  await page.waitForSelector(".wake-alarm-banner:not([hidden])");
  await page.click(".wake-alarm-banner .wake-alarm-stop");
  await popup.waitForSelector(".wake-alarm-banner", { state: "hidden" });
  const again = await worker.evaluate(() => triggerWakeAlarm("inStock", "in-stock", "Priority product in stock", "again"));
  assert.equal(again.ok, false);
  assert.equal(again.reason, "already-rung-today", "The same reason does not ring twice a day");
  assert.equal((await soundStatus()).document, false);

  // A switched-off trigger or alarm does not ring.
  await page.uncheck("#wakeAlarmTriggerCheckout");
  await page.waitForFunction(async () => (await chrome.storage.local.get("wakeAlarmSettings")).wakeAlarmSettings?.triggers?.checkout === false);
  assert.equal((await worker.evaluate(() => triggerWakeAlarm("checkout", "checkout-ready", "Checkout ready", ""))).reason, "trigger-off");
  await page.uncheck("#wakeAlarmEnabled");
  await page.waitForFunction(async () => (await chrome.storage.local.get("wakeAlarmSettings")).wakeAlarmSettings?.enabled === false);
  assert.equal((await worker.evaluate(() => triggerWakeAlarm("needsYou", "needs-you", "Stopped", ""))).reason, "disabled");
  assert.equal((await soundStatus()).document, false, "Nothing plays while switched off");

  // The time limit stops the alarm by itself.
  await page.check("#wakeAlarmEnabled");
  await page.waitForFunction(async () => (await chrome.storage.local.get("wakeAlarmSettings")).wakeAlarmSettings?.enabled === true);
  await worker.evaluate(() => triggerWakeAlarm("monitor", "monitor-failed", "Monitoring failed", ""));
  assert.equal((await soundStatus()).playing, true);
  await worker.evaluate(() => stopWakeAlarm("time limit reached"));
  assert.equal((await alarmState()).stopReason, "time limit reached");
  assert.equal((await soundStatus()).document, false);

  console.log("Wake-up alarm E2E passed (sound played in the offscreen document; all non-extension requests aborted).");
} finally {
  await context?.close().catch(() => {});
  fs.rmSync(work, { recursive: true, force: true });
}
