// Browser E2E: the daily monitoring window is edited in the Control room's Schedule section, saved
// through the background, shown on the popup board and moves an armed run's start alarm.
// Every request except the extension's own pages is aborted; nothing reaches the real shop.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const work = fs.mkdtempSync(path.join(os.tmpdir(), "mellojoy-monitor-window-"));
const screenshotDir = process.env.SCREENSHOT_DIR || "";
const blocked = [];
let context;
try {
  context = await chromium.launchPersistentContext(path.join(work, "profile"), {
    channel: process.env.PLAYWRIGHT_CHANNEL || "chromium",
    headless: process.env.HEADED !== "1",
    viewport: { width: 1200, height: 900 },
    args: [`--disable-extensions-except=${path.join(root, "extension")}`, `--load-extension=${path.join(root, "extension")}`]
  });
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.protocol === "chrome-extension:") return route.continue();
    blocked.push(url.hostname);
    return route.abort();
  });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker", { timeout: 20000 });
  const extensionId = new URL(worker.url()).host;
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/control.html#schedule`);
  await page.waitForFunction(() => /Current window/.test(document.querySelector("#monitorWindowStatus")?.textContent || ""));

  // Defaults are shown, with the local equivalent.
  assert.equal(await page.inputValue("#monitorWindowStart"), "11:55");
  assert.equal(await page.inputValue("#monitorWindowRelease"), "12:00");
  assert.equal(await page.inputValue("#monitorWindowEnd"), "12:10");
  assert.match(await page.textContent("#monitorWindowStatus"), /11:55–12:10 JST \(restock 12:00\).*\(default\)/);
  assert.match(await page.textContent("#monitorWindowStartLocal"), /^\d\d:\d\d your time$/);
  if (screenshotDir) await page.screenshot({ path: path.join(screenshotDir, "schedule-default.png"), fullPage: true });

  // The bar shows the window to scale, with the mascot on the restock time.
  const bar = () => page.evaluate(() => {
    const box = selector => document.querySelector(selector).getBoundingClientRect();
    const mark = box("#windowRestock"), before = box("#windowBefore"), after = box("#windowAfter");
    return { text: document.querySelector("#windowTimeline").innerText.replace(/\s+/g, " ").trim(), before: before.width, after: after.width,
      offset: Math.abs(mark.left + mark.width / 2 - after.left), faces: [...document.querySelectorAll("#windowTimeline [data-face]")]
        .filter(face => getComputedStyle(face).display !== "none").map(face => face.dataset.face) };
  });
  const shown = await bar();
  assert.equal(shown.text, "5 min before the restock 11:55 Start 12:00 Restock 10 min after the restock 12:10 End");
  assert.ok(Math.abs(shown.after / shown.before - 2) < 0.02, "10 minutes are twice as wide as 5");
  assert.ok(shown.offset < 1, "The mascot stands on the restock time");
  assert.deepEqual(shown.faces, ["happy"], "The mascot on the bar has one face, whatever the run does");
  await page.fill("#monitorWindowStart", "12:00");
  assert.equal(await page.isVisible("#windowBefore"), false, "Restock at the start: no part before it");
  await page.fill("#monitorWindowStart", "11:55");

  // An invalid window is refused and nothing is stored.
  await page.fill("#monitorWindowEnd", "11:58");
  assert.equal(await page.isVisible("#windowTimeline"), false, "An invalid window has no bar");
  assert.match(await page.textContent("#monitorWindowStatus"), /end time must be at least 1 minute after the restock/i);
  await page.click("#saveMonitorWindow");
  assert.equal(await worker.evaluate(async () => (await chrome.storage.local.get("monitorEnd")).monitorEnd ?? "12:10"), "12:10");
  if (screenshotDir) await page.screenshot({ path: path.join(screenshotDir, "schedule-invalid.png"), fullPage: true });

  // Pick a valid window later today (JST) so arming and rescheduling can be checked.
  const jstMinutes = await worker.evaluate(() => {
    const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .format(new Date()).split(":").map(Number);
    return h * 60 + m;
  });
  const hhmm = minutes => String(Math.floor(minutes / 60)).padStart(2, "0") + ":" + String(minutes % 60).padStart(2, "0");
  const laterToday = jstMinutes < 22 * 60;
  const startMinutes = laterToday ? jstMinutes + 30 : 15 * 60 + 55;
  const win = { start: hhmm(startMinutes), release: hhmm(startMinutes + 5), end: hhmm(startMinutes + 15) };
  await page.fill("#monitorWindowStart", win.start);
  await page.fill("#monitorWindowRelease", win.release);
  await page.fill("#monitorWindowEnd", win.end);
  assert.match(await page.textContent("#monitorWindowStatus"), /Not saved yet/);
  await page.click("#saveMonitorWindow");
  await page.waitForFunction(() => /Saved:/.test(document.querySelector("#monitorWindowStatus")?.textContent || ""));
  const stored = await worker.evaluate(async () => chrome.storage.local.get(["monitorStart", "replenishTime", "monitorEnd"]));
  assert.deepEqual({ ...stored }, { monitorStart: win.start, replenishTime: win.release, monitorEnd: win.end }, "The window is stored");
  assert.equal(await page.textContent("#productJsonCollectionStart"), win.start, "The collection heading follows the window");
  if (screenshotDir) await page.screenshot({ path: path.join(screenshotDir, "schedule-saved.png"), fullPage: true });

  // The popup board shows the configured times.
  const popup = await context.newPage();
  await popup.setViewportSize({ width: 400, height: 640 });
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await popup.waitForFunction(start => (document.querySelector("#statusDetail")?.textContent || "").includes(start), win.start);
  assert.match(await popup.textContent("#statusDetail"), new RegExp("from " + win.start + " to " + win.end + " JST"));
  if (screenshotDir) await popup.screenshot({ path: path.join(screenshotDir, "popup-board.png") });

  if (laterToday) {
    // Arm today's run from the Control room: the start alarm follows the window ...
    const armed = await page.evaluate(() => chrome.runtime.sendMessage({ type: "CONFIRM_DAILY_RUN" }));
    assert.equal(armed.ok, true, "Today's run can be armed before the window");
    const expectedAlarm = async start => worker.evaluate(async start => {
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo" }).format(new Date());
      const alarm = await chrome.alarms.get("mellojoy-daily-start");
      return { scheduled: alarm?.scheduledTime, expected: globalThis.MellojoyMonitorWindowUtils.jstEpoch(today, start) };
    }, start);
    let alarm = await expectedAlarm(win.start);
    assert.equal(alarm.scheduled, alarm.expected, "The daily start alarm is set to the configured start");

    // ... and moves when the window changes while armed but not yet running.
    const moved = { start: hhmm(startMinutes + 10), release: hhmm(startMinutes + 15), end: hhmm(startMinutes + 20) };
    const result = await page.evaluate(window => chrome.runtime.sendMessage({ type: "SET_MONITOR_WINDOW", window }), moved);
    assert.equal(result.ok, true);
    alarm = await expectedAlarm(moved.start);
    assert.equal(alarm.scheduled, alarm.expected, "The armed run's alarm moves with the window");
    const state = await worker.evaluate(async () => chrome.storage.local.get(["enabled", "dailyConfirmedDate"]));
    assert.equal(state.enabled, true, "Changing the window keeps the run armed");
  } else {
    console.log("Skipped the arming check: it is after 22:00 JST, so no window fits later today.");
  }

  // The background refuses malformed input sent directly, too.
  const refused = await page.evaluate(() => chrome.runtime.sendMessage({ type: "SET_MONITOR_WINDOW", window: { start: "23:50", release: "23:55", end: "00:10" } }));
  assert.equal(refused.ok, false, "A window across midnight is refused by the background");

  // Default restores 11:55–12:10.
  await page.click("#resetMonitorWindow");
  await page.waitForFunction(() => /Saved: 11:55–12:10/.test(document.querySelector("#monitorWindowStatus")?.textContent || ""));
  assert.deepEqual({ ...(await worker.evaluate(async () => chrome.storage.local.get(["monitorStart", "replenishTime", "monitorEnd"]))) },
    { monitorStart: "11:55", replenishTime: "12:00", monitorEnd: "12:10" });

  console.log("Monitoring window E2E passed (all non-extension requests aborted" +
    (blocked.length ? ": " + [...new Set(blocked)].join(", ") : "") + ").");
} finally {
  await context?.close().catch(() => {});
  fs.rmSync(work, { recursive: true, force: true });
}
