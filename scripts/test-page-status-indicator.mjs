import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

// Load without chrome/document: only the pure status logic is exported.
const context = { Intl, Date, Math, Number, String, Object, Set, globalThis: {} };
vm.runInNewContext(fs.readFileSync("extension/page-status-indicator.js", "utf8"), context);
const { describeStatus, canTakeOver } = context.globalThis.MellojoyPageStatusIndicator;
const base = { backgroundOk: true, enabled: true, dailyConfirmedDate: "2026-12-17", today: "2026-12-17",
  monitorStart: "11:55", clock: "12:01:00", isOwner: true, purchaseStatus: "idle", now: 100000 };

assert.equal(describeStatus({ ...base, backgroundOk: false }).tone, "error", "background unreachable is an error");
assert.equal(describeStatus({ ...base, enabled: false }).title, "Connected · not armed for today");
assert.equal(describeStatus({ ...base, dailyConfirmedDate: "2026-12-16" }).tone, "warn", "yesterday's confirmation does not count");
assert.equal(describeStatus({ ...base, clock: "10:00:00" }).title, "Connected · armed");
assert.match(describeStatus({ ...base, clock: "10:00:00" }).detail, /11:55 JST/);
assert.equal(describeStatus({ ...base, clock: "12:10:00" }).title, "Connected · today's window has ended");
assert.equal(describeStatus({ ...base, isOwner: false }).title, "Connected · another tab is monitoring");
assert.match(describeStatus({ ...base, lastScanAt: 0 }).detail, /first check/);
const fresh = describeStatus({ ...base, lastScanAt: 98000 });
assert.equal(fresh.tone, "ok");
assert.match(fresh.detail, /Last check 2 s ago/);
const stale = describeStatus({ ...base, lastScanAt: 80000 });
assert.equal(stale.tone, "warn", "no successful check for over 10 s is a warning");
assert.match(stale.title, /20 s/);
assert.equal(describeStatus({ ...base, purchaseStatus: "adding-to-cart", enabled: false }).tone, "busy", "purchase state wins over arming state");
assert.match(describeStatus({ ...base, detectionOnlyMode: true, lastScanAt: 99000 }).detail, /Detection-only/);

// The queue shows the shop's estimate, and warns when the cart sold out while waiting.
const queueBase = { ...base, clock: "12:30:00", purchaseStatus: "queue-waiting" };
const waiting = describeStatus({ ...queueBase, queue: { soldOut: false, title: "In queue, about 92 min", detail: "Leave this tab open." } });
assert.equal(waiting.title, "In queue, about 92 min");
assert.equal(waiting.tone, "busy");
assert.equal(describeStatus({ ...queueBase, queue: { soldOut: true, title: "Sold out while in queue", detail: "" } }).tone, "warn");
assert.equal(describeStatus({ ...queueBase, takenOver: true, queue: waiting }).title, "You have control");

// "Take over": offered while the bot may act or the alarm rings, not hours before the window.
assert.equal(canTakeOver(base), true, "during the window");
assert.equal(canTakeOver({ ...base, clock: "10:00:00" }), false, "an accidental click before the window must not skip the run");
assert.equal(canTakeOver({ ...base, clock: "12:10:00" }), false);
assert.equal(canTakeOver({ ...base, enabled: false }), false);
assert.equal(canTakeOver({ ...base, enabled: false, alarmActive: true }), true, "a ringing alarm can always be answered");
for (const purchaseStatus of ["adding-to-cart", "checking-cart", "checkout-opening", "queue-waiting", "checkout-ready"]) {
  assert.equal(canTakeOver({ ...base, clock: "12:30:00", purchaseStatus }), true, purchaseStatus);
}
assert.equal(canTakeOver({ ...base, purchaseStatus: "completed" }), false);
assert.equal(canTakeOver({ ...base, takenOver: true }), false);
assert.equal(canTakeOver({ ...base, backgroundOk: false }), false);
assert.equal(describeStatus({ ...base, takenOver: true, purchaseStatus: "stopped" }).title, "You have control");

const manifest = JSON.parse(fs.readFileSync("extension/manifest.json", "utf8"));
const scripts = manifest.content_scripts.find(entry => entry.js.includes("content.js")).js;
assert.ok(scripts.indexOf("page-status-indicator.js") >= 0 && scripts.indexOf("page-status-indicator.js") < scripts.indexOf("content.js"),
  "indicator loads before content.js in the isolated world");
const source = fs.readFileSync("extension/page-status-indicator.js", "utf8");
assert.ok(source.includes('attachShadow({ mode: "closed" })'), "badge is isolated from the product collector");
assert.ok(!/fetch\(/.test(source), "badge sends no network requests");
const content = fs.readFileSync("extension/content.js", "utf8");
assert.equal(content.split("MellojoyPageStatusIndicator?.markScan?.()").length - 1, 2, "both successful poll paths report activity");
const popup = fs.readFileSync("extension/popup.js", "utf8");
assert.ok(popup.includes('type: "PAGE_STATUS_PING"'), "popup asks the active tab for its status");
console.log("Page status indicator tests passed.");
