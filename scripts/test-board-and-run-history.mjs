// Unit tests for the popup's departure-board header and the per-day run history.
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const context = { Intl, Date, Math, Number, String, Object, Array, Set, globalThis: {} };
vm.runInNewContext(fs.readFileSync("extension/board-state-utils.js", "utf8"), context);
vm.runInNewContext(fs.readFileSync("extension/run-history-utils.js", "utf8"), context);
const { describeBoard } = context.globalThis.MellojoyBoardStateUtils;
const history = context.globalThis.MellojoyRunHistoryUtils;
const at = iso => new Date(iso).getTime();
const today = "2026-12-17";
const tz = "Europe/Berlin";

// Board header
let board = describeBoard({ now: at("2026-12-17T01:00:00Z"), timeZone: tz });
assert.equal(board.word, "NOT ARMED");
assert.equal(board.action, "arm", "not armed before the window: primary action arms today's run");
assert.match(board.timeLabel, /04:00 your time/, "shows the release time in the user's time zone");

board = describeBoard({ now: at("2026-12-17T01:20:00Z"), enabled: true, dailyConfirmedDate: today, timeZone: tz });
assert.equal(board.word, "ARMED");
assert.equal(board.action, "disarm");
assert.equal(board.time, "1:40:00", "armed: the header counts down to 12:00 JST at display size");

board = describeBoard({ now: at("2026-12-17T03:00:05Z"), enabled: true, dailyConfirmedDate: today, lastAutoStartDate: today,
  watchdog: { heartbeatAt: at("2026-12-17T03:00:04Z") }, timeZone: tz });
assert.equal(board.word, "LIVE");
assert.equal(board.tone, "ok");
assert.equal(board.time, "12:00:05", "live: the header shows the JST clock");
assert.match(board.detail, /Last check 1 s ago/);
assert.equal(board.alert, null);

board = describeBoard({ now: at("2026-12-17T03:00:30Z"), enabled: true, dailyConfirmedDate: today, lastAutoStartDate: today,
  watchdog: { heartbeatAt: at("2026-12-17T03:00:04Z"), alerted: true }, timeZone: tz });
assert.equal(board.tone, "stop");
assert.match(board.alert, /stalled/, "a stalled monitor shows a red alert strip");

board = describeBoard({ now: at("2026-12-17T03:00:10Z"), enabled: true, dailyConfirmedDate: today, purchaseStatus: "adding-to-cart", timeZone: tz });
assert.equal(board.word, "BUYING");
assert.equal(board.action, "none", "no primary action while products are added to the cart");

board = describeBoard({ now: at("2026-12-17T03:00:30Z"), enabled: true, dailyConfirmedDate: today, purchaseStatus: "stopped", timeZone: tz });
assert.equal(board.word, "NEEDS YOU", "a stopped purchase that waits for the user is not shown as LIVE");
assert.equal(board.tone, "stop");

board = describeBoard({ now: at("2026-12-17T03:00:30Z"), enabled: true, dailyConfirmedDate: today, purchaseStatus: "stopped",
  retryableStop: true, timeZone: tz });
assert.equal(board.word, "WATCHING", "a stop before any cart add is retried by the bot, so it is not shown as needing the user");
board = describeBoard({ now: at("2026-12-17T03:00:30Z"), enabled: true, dailyConfirmedDate: today, purchaseStatus: "stopped",
  retryableStop: true, soldOutRecheck: true, timeZone: tz });
assert.equal(board.word, "WATCHING", "a sold-out selected variant is watched, not shown as needing the user");
assert.match(board.detail, /still sold out/);

for (const purchaseStatus of ["completed", "failed"]) {
  board = describeBoard({ now: at("2026-12-17T03:00:30Z"), enabled: true, dailyConfirmedDate: today, purchaseStatus, timeZone: tz });
  assert.equal(board.word, "NEEDS YOU", "an armed run that cannot buy is never shown as ARMED or LIVE: " + purchaseStatus);
  assert.equal(board.action, "disarm");
}
board = describeBoard({ now: at("2026-12-17T03:00:30Z"), purchaseStatus: "queue-waiting", sessionAbandoned: true, timeZone: tz });
assert.equal(board.word, "NEEDS YOU", "an interrupted purchase asks the user to unlock");

board = describeBoard({ now: at("2026-12-18T01:00:00Z"), enabled: true, dailyConfirmedDate: "2026-12-18", cartAddLock: true, timeZone: tz });
assert.equal(board.word, "NEEDS YOU", "an unconfirmed cart add lock is shown even when the run is armed for a later day");
assert.match(board.detail, /unconfirmed/);

board = describeBoard({ now: at("2026-12-17T03:02:00Z"), enabled: true, dailyConfirmedDate: today, purchaseStatus: "checkout-ready", timeZone: tz });
assert.equal(board.action, "open-checkout");

board = describeBoard({ now: at("2026-12-17T04:00:00Z"), lastAutoStartDate: today, runSummaryText: "1 at checkout", timeZone: tz });
assert.equal(board.word, "DEPARTED");
assert.match(board.detail, /^1 at checkout/);

board = describeBoard({ now: at("2026-12-17T08:00:00Z"), timeZone: tz });
assert.equal(board.word, "CLOSED");
assert.match(board.detail, /00:00 JST \(16:00 your time\)/, "after the window: says when arming reopens, in local time");

board = describeBoard({ now: at("2026-12-17T02:57:00Z"), timeZone: tz });
assert.equal(board.tone, "warn", "window open but not armed: warns");
assert.equal(board.action, "arm");
assert.equal(describeBoard({ now: at("2026-12-17T01:00:00Z"), detectionOnlyMode: true }).testMode, true);

// Run history
let runs = [];
runs = history.appendRunEvent(runs, { event: "monitor-start", title: "Monitoring started", at: at("2026-12-17T02:55:00Z") });
runs = history.appendRunEvent(runs, { event: "stock-available", title: "3 products in stock", at: at("2026-12-17T03:00:01Z"), increment: 3 });
runs = history.appendRunEvent(runs, { event: "stock-available", title: "3 products in stock (2/2)", at: at("2026-12-17T03:00:01Z"), increment: 0 });
runs = history.appendRunEvent(runs, { event: "cart-added", title: "Cart add request succeeded", at: at("2026-12-17T03:00:02Z") });
runs = history.appendRunEvent(runs, { event: "checkout-reached", title: "Checkout page reached", at: at("2026-12-17T03:00:04Z") });
runs = history.appendRunEvent(runs, { event: "checkout-reached", title: "Checkout page reached", at: at("2026-12-17T03:00:05Z") });
assert.equal(runs.length, 1, "events of one JST day form one run");
assert.equal(runs[0].date, today);
assert.equal(runs[0].events.length, 5, "an identical repeat within 10 minutes is recorded once");
assert.equal(runs[0].summary.inStock, 3, "a stock alert counts its products; continuation messages count 0");
assert.equal(runs[0].events[0].label, "Monitoring started", "events carry English labels");
const result = history.describeRun(runs[0]);
assert.equal(result.word, "SUCCESS");
assert.match(result.text, /1 at checkout/);
assert.equal(history.runDurationMs(runs[0]), 5 * 60 * 1000 + 4000, "duration runs from monitor start to the last recorded event");

runs = history.appendRunEvent(runs, { event: "monitor-alert", title: "Monitoring stalled", at: at("2026-12-18T02:55:10Z") });
assert.equal(runs.length, 2, "the next JST day starts a new run");
assert.equal(history.describeRun(runs[1]).word, "STALLED");
for (let day = 0; day < 40; day += 1) {
  runs = history.appendRunEvent(runs, { event: "monitor-start", title: "x", at: at("2027-01-01T03:00:00Z") + day * 86400000 });
}
assert.equal(runs.length, history.MAX_RUNS, "only the most recent runs are kept");
console.log("Board header and run history tests passed.");
