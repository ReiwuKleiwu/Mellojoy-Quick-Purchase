import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const context = { Number, String, Set, Object, Math, globalThis: {} };
vm.runInNewContext(fs.readFileSync("extension/monitor-watchdog-utils.js", "utf8"), context);
const { decideWatchdogAction, STALL_MS, START_GRACE_MS, MAX_RECOVERY_ATTEMPTS } = context.globalThis.MellojoyMonitorWatchdogUtils;
const today = "2026-12-17";
const state = { enabled: true, dailyConfirmedDate: today, lastAutoStartDate: today, monitorStart: "11:55", purchaseSession: { status: "idle" } };
const base = { now: 100000, clock: "11:57:00", today, state, heartbeatAt: 99000, graceUntil: 0, attempts: 0 };

assert.ok(STALL_MS < 15000 && STALL_MS >= 6000, "stall threshold stays above one hung request (5 s) and well below 15 s");
assert.equal(decideWatchdogAction(base).action, "none", "recent poll report is healthy");
assert.equal(decideWatchdogAction({ ...base, heartbeatAt: 100000 - STALL_MS - 1 }).action, "recover", "silence beyond the threshold triggers recovery");
assert.equal(decideWatchdogAction({ ...base, heartbeatAt: 100000 - STALL_MS - 1 }).attempt, 1);
assert.equal(decideWatchdogAction({ ...base, heartbeatAt: 0, graceUntil: 0 }).action, "recover", "no report at all after the start is a stall");
assert.equal(decideWatchdogAction({ ...base, heartbeatAt: 0, graceUntil: 100500 }).action, "none", "a freshly (re)loaded tab gets a grace period");
assert.equal(decideWatchdogAction({ ...base, heartbeatAt: 0, graceUntil: 100000 - STALL_MS + START_GRACE_MS + 1 }).action, "none",
  "the stall clock starts when the grace period started");
assert.equal(decideWatchdogAction({ ...base, heartbeatAt: 1, attempts: MAX_RECOVERY_ATTEMPTS }).action, "give-up");
assert.equal(decideWatchdogAction({ ...base, heartbeatAt: 1, attempts: MAX_RECOVERY_ATTEMPTS, gaveUp: true }).action, "none", "give up only once");
assert.equal(decideWatchdogAction({ ...base, clock: "12:10:00" }).action, "reset", "nothing to watch after 12:10 JST");
assert.equal(decideWatchdogAction({ ...base, clock: "11:54:59" }).action, "reset", "nothing to watch before the start");
assert.equal(decideWatchdogAction({ ...base, state: { ...state, enabled: false } }).action, "reset", "a deliberately stopped monitor is not restarted");
assert.equal(decideWatchdogAction({ ...base, state: { ...state, lastAutoStartDate: "2026-12-16" } }).action, "reset", "only after today's start");
assert.equal(decideWatchdogAction({ ...base, heartbeatAt: 1, state: { ...state, purchaseSession: { status: "adding-to-cart" } } }).action, "none",
  "never interfere with a running purchase");

const background = fs.readFileSync("extension/background.js", "utf8");
assert.ok(background.includes('"monitor-watchdog-utils.js"'), "background loads the watchdog");
assert.ok(background.includes('if (["poll-html", "page-comparison-poll", "poll-paused"].includes(metrics.source)) recordMonitorHeartbeat(sender.tab?.id)'), "every poll report is a heartbeat");
assert.ok(background.indexOf('"Monitoring stalled – " + silentText') < background.indexOf("outcome = await recoverMonitorTab()"),
  "the Discord warning is sent before the (possibly slow) restart");
assert.ok(background.includes("isOwner: tab.id === ownerId && !reload"), "a tab about to be reloaded does not start polling first");
assert.ok(START_GRACE_MS >= 15000,
  "a freshly started shop tab gets at least 15 s for its first check (8 s caused a needless restart on 2026-12-20)");
console.log("Monitor watchdog tests passed.");
