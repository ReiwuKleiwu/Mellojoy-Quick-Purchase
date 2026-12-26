// Unit tests for the user-configurable daily monitoring window (JST) and the decisions that use it.
// Offline: no request is sent to the shop.
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const load = (file, extra = {}) => {
  const context = { Intl, Date, Math, Number, String, Object, Array, Set, setInterval, clearInterval, ...extra };
  context.globalThis = context;
  vm.runInNewContext(fs.readFileSync("extension/" + file, "utf8"), context, { filename: file });
  return context;
};
const W = load("monitor-window-utils.js").MellojoyMonitorWindowUtils;

// Validation
assert.equal(W.validateWindow({ start: "11:55", release: "12:00", end: "12:10" }).ok, true, "The default window is valid");
assert.equal(W.validateWindow({ start: "15:55", release: "16:00", end: "16:10" }).ok, true, "Any time of the JST day can be used");
assert.equal(W.validateWindow({ start: "12:00", release: "12:00", end: "12:01" }).ok, true, "Start may equal restock");
assert.equal(W.validateWindow({ start: "11:55", release: "11:50", end: "12:10" }).ok, false, "Restock before start is refused");
assert.equal(W.validateWindow({ start: "11:55", release: "12:10", end: "12:10" }).ok, false, "End must be after restock");
assert.equal(W.validateWindow({ start: "23:50", release: "23:55", end: "00:10" }).ok, false, "The window cannot cross midnight JST");
assert.equal(W.validateWindow({ start: "11:00", release: "11:30", end: "12:01" }).ok, false, "More than 60 minutes is refused");
assert.equal(W.validateWindow({ start: "11:00", release: "11:30", end: "12:00" }).ok, true, "Exactly 60 minutes is allowed");
for (const bad of ["", "1155", "24:00", "11:60", "9:05", "11:55:00", null]) {
  assert.equal(W.validateWindow({ start: bad, release: "12:00", end: "12:10" }).ok, false, "Malformed time is refused: " + bad);
}

// Normalisation from storage
const legacy = W.normalizeWindow({ monitorStart: "11:55", replenishTime: "12:00" });
assert.equal(legacy.end, "12:10", "A stored state without monitorEnd keeps the old 12:10 end");
assert.equal(legacy.isDefault, true);
const custom = W.normalizeWindow({ monitorStart: "15:55", replenishTime: "16:00", monitorEnd: "16:10" });
assert.equal([custom.startClock, custom.releaseClock, custom.endClock].join(" "), "15:55:00 16:00:00 16:10:00");
assert.equal(W.normalizeWindow({ monitorStart: "12:30", replenishTime: "12:00", monitorEnd: "12:10" }).start, "11:55",
  "An invalid stored window falls back to the default as a whole");
assert.equal(JSON.stringify(W.toStorage(custom)), JSON.stringify({ monitorStart: "15:55", replenishTime: "16:00", monitorEnd: "16:10" }));

// Window checks (end exclusive)
assert.equal(W.isInWindow(custom, "15:54:59"), false);
assert.equal(W.isInWindow(custom, "15:55:00"), true);
assert.equal(W.isInWindow(custom, "16:09:59"), true);
assert.equal(W.isInWindow(custom, "16:10:00"), false);
assert.equal(W.isInPurchaseWindow(custom, "15:59:59"), false);
assert.equal(W.isInPurchaseWindow(custom, "16:00:00"), true);
assert.equal(W.isBeforeWindow(custom, "15:54:59"), true);
assert.equal(W.isAfterWindow(custom, "16:10:00"), true);

// JST epochs: JST is UTC+9 all year.
assert.equal(new Date(W.jstEpoch("2026-12-20", "11:55")).toISOString(), "2026-12-20T02:55:00.000Z");
assert.equal(new Date(W.jstEpoch("2026-12-20", "08:30")).toISOString(), "2026-12-19T23:30:00.000Z", "Early JST times fall on the previous UTC day");
const beforeStart = Date.parse("2026-12-20T02:00:00Z"); // 11:00 JST
assert.equal(new Date(W.nextJstEpoch("11:55", beforeStart)).toISOString(), "2026-12-20T02:55:00.000Z", "Next start is today");
const afterStart = Date.parse("2026-12-20T04:00:00Z"); // 13:00 JST
assert.equal(new Date(W.nextJstEpoch("11:55", afterStart)).toISOString(), "2026-12-21T02:55:00.000Z", "Next start is tomorrow");
assert.equal(W.localTimeOf("11:55", beforeStart, "Europe/Berlin"), "03:55", "11:55 JST is 03:55 in Germany in winter");
assert.equal(W.localTimeOf("11:55", Date.parse("2026-07-01T00:00:00Z"), "Europe/Berlin"), "04:55", "and 04:55 in summer");

// Page monitoring gate and watchdog follow the stored window.
const control = load("monitor-control-utils.js").MellojoyMonitorControlUtils;
const stored = { enabled: true, monitorStart: "15:55", monitorEnd: "16:10" };
assert.equal(control.isWithinMonitoringWindow(stored, "12:00:00"), false, "The old fixed window no longer applies");
assert.equal(control.isWithinMonitoringWindow(stored, "15:55:00"), true);
assert.equal(control.isWithinMonitoringWindow(stored, "16:10:00"), false);
assert.equal(control.isWithinMonitoringWindow({ enabled: true }, "12:09:59"), true, "Without a stored window the default applies");

const watchdog = load("monitor-watchdog-utils.js").MellojoyMonitorWatchdogUtils;
const watchState = { enabled: true, dailyConfirmedDate: "2026-12-20", lastAutoStartDate: "2026-12-20", ...stored, purchaseSession: { status: "idle" } };
assert.equal(watchdog.decideWatchdogAction({ now: 100000, clock: "12:05:00", today: "2026-12-20", state: watchState }).action, "reset");
assert.equal(watchdog.decideWatchdogAction({ now: 100000, clock: "16:05:00", today: "2026-12-20", state: watchState }).action, "recover");

// Product data collection alarm uses the window.
const alarm = load("product-json-collection-alarm-utils.js").MellojoyProductJsonCollectionAlarmUtils;
const scheduled = { scheduledDate: "2026-12-20", today: "2026-12-20", state: "scheduled", scheduledFor: 5000, now: 1000, alarmExists: false,
  windowStart: "15:55", windowEnd: "16:10" };
assert.equal(alarm.decideRecovery({ ...scheduled, clock: "12:30:00" }).action, "ensure-alarm", "12:30 is before a 15:55 window");
assert.equal(alarm.decideRecovery({ ...scheduled, clock: "16:10:00" }).action, "expire");
assert.equal(alarm.decideRecovery({ ...scheduled, clock: "12:30:00", windowStart: undefined, windowEnd: undefined }).action, "expire",
  "Without a window the default 12:10 end applies");

// Shop-page badge
const indicator = load("page-status-indicator.js").MellojoyPageStatusIndicator;
const badge = { backgroundOk: true, enabled: true, dailyConfirmedDate: "2026-12-20", today: "2026-12-20", isOwner: true, now: 1 };
assert.match(indicator.describeStatus({ ...badge, monitorStart: "15:55", monitorEnd: "16:10", clock: "12:30:00" }).detail, /starts automatically at 15:55/);
assert.match(indicator.describeStatus({ ...badge, monitorStart: "15:55", monitorEnd: "16:10", clock: "16:10:00" }).detail, /from 15:55 to 16:10 JST/);

// Departure board
const board = load("board-state-utils.js").MellojoyBoardStateUtils;
const at = iso => new Date(iso).getTime();
const win = { start: "15:55", release: "16:00", end: "16:10" };
const today = "2026-12-20";
const armedBefore = board.describeBoard({ now: at("2026-12-20T03:30:00Z"), enabled: true, dailyConfirmedDate: today, window: win, timeZone: "Europe/Berlin" });
assert.equal(armedBefore.word, "ARMED", "12:30 JST is before the 15:55 window");
assert.equal(armedBefore.time, "3:30:00", "Countdown runs to the configured restock time");
assert.match(armedBefore.timeLabel, /until 16:00 JST · 08:00 your time/);
assert.match(armedBefore.detail, /Monitoring starts 15:55 JST \(07:55 your time\)/);
const live = board.describeBoard({ now: at("2026-12-20T07:01:00Z"), enabled: true, dailyConfirmedDate: today, window: win });
assert.equal(live.word, "LIVE", "16:01 JST is inside the configured window");
const closed = board.describeBoard({ now: at("2026-12-20T07:10:00Z"), enabled: false, window: win, timeZone: "Europe/Berlin" });
assert.equal(closed.word, "CLOSED");
const idle = board.describeBoard({ now: at("2026-12-20T01:00:00Z"), enabled: false, window: win, timeZone: "Europe/Berlin" });
assert.match(idle.detail, /from 15:55 to 16:10 JST/);
assert.equal(idle.time, "16:00");
const defaultBoard = board.describeBoard({ now: at("2026-12-20T01:00:00Z"), enabled: false, timeZone: "Europe/Berlin" });
assert.match(defaultBoard.detail, /from 11:55 to 12:10 JST/, "Without a window the default is shown");
assert.match(defaultBoard.timeLabel, /04:00 your time/);

// UI wiring: the Control room offers the setting and saves only through the validating background handler.
const controlHtml = fs.readFileSync("extension/control.html", "utf8");
const popupScript = fs.readFileSync("extension/popup.js", "utf8");
const background = fs.readFileSync("extension/background.js", "utf8");
for (const id of ["monitorWindowStart", "monitorWindowRelease", "monitorWindowEnd", "saveMonitorWindow", "resetMonitorWindow"]) {
  assert.ok(controlHtml.includes('id="' + id + '"'), "Control room has #" + id);
}
assert.ok(controlHtml.indexOf("monitor-window-utils.js") < controlHtml.indexOf("popup.js"), "The window utils load before popup.js");
assert.ok(popupScript.includes('type: "SET_MONITOR_WINDOW"'), "The UI saves through the background");
assert.ok(!/chrome\.storage\.local\.set\(\{[^}]*monitorEnd/.test(popupScript), "The UI never writes the window to storage directly");
const handler = background.slice(background.indexOf('message?.type === "SET_MONITOR_WINDOW"'), background.indexOf('message?.type === "CANCEL_DAILY_RUN"'));
assert.ok(handler.includes("isExtensionUiSender(sender)"), "Only the extension's own pages may change the window");
assert.ok(handler.includes("Disarm today's run first"), "The window cannot change while monitoring is live");
assert.ok(handler.includes("A purchase is in progress"), "The window cannot change during a purchase");

console.log("Monitoring window tests: PASS");
console.log("Offline: no request was sent to the shop.");
