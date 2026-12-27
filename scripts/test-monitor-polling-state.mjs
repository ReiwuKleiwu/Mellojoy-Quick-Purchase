import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
const source = fs.readFileSync("extension/monitor-polling-state-utils.js", "utf8");
const context = vm.createContext({ Date, Number, Object });
vm.runInContext(source, context, { timeout: 1000 });
const create = context.MellojoyPollingStateUtils.createPollingState;
const state = create();
assert.equal(state.tryStart(100), true, "初回pollを開始できる");
assert.equal(state.tryStart(100), false, "in-flight中の重複pollを拒否する");
assert.equal(state.isInFlight(), true, "開始後はin-flight状態");
state.onSuccess(100);
assert.equal(state.getFailureCount(), 0, "成功時に連続失敗数をリセット");
assert.equal(state.getNextAt(), 1100, "成功時は開始時刻+1秒");
assert.equal(state.tryStart(1099), false, "1秒未満の再開始を拒否");
assert.equal(state.finish(), true, "finallyでin-flightを解除");
assert.equal(state.finish(), false, "二重finishは状態を壊さない");
assert.equal(state.tryStart(1100), true, "次回時刻到達後に再開");

// Runs timer beats against the pacing and returns the start times of the polls.
const startsFor = (beats, poll = create()) => beats.filter(at => {
  if (!poll.tryStart(at)) return false;
  poll.onSuccess(at + 1); // content.js reads the start time just after tryStart()
  poll.finish();
  return true;
});
const jitter = [0, 4, -3, 2, -6, 5, -1, 0, -8, 3];
const beats = Array.from({ length: 600 }, (_, i) => 10000 + i * 1000 + jitter[i % jitter.length]);
assert.equal(startsFor(beats).length, 600, "a beat that fires a few ms early must not be skipped");
const dense = startsFor(Array.from({ length: 60000 }, (_, i) => 10000 + i * 10));
assert.ok(dense.length <= 601, "never more than one request per second on average: " + dense.length + " in 600 s");
const twoClocks = startsFor(beats.flatMap(at => [at, at + 930]).sort((a, b) => a - b));
assert.ok(twoClocks.length <= 601, "the page timer and the worker beat together do not raise the rate");
const early = create();
early.tryStart(1000); early.onSuccess(1000); early.finish();
assert.equal(early.tryStart(1899), false, "more than 100 ms early is refused");
const waiting = create();
waiting.onFailure(new Error("HTTP 503"), 1000, () => ({ stop: false, delayMs: 2000, reason: "" }));
assert.equal(waiting.tryStart(2999), false, "the back-off after a failure is never shortened");
assert.equal(waiting.tryStart(3000), true);

const retry = create(), counts = [];
for (const [now, delay] of [[2000, 1000], [4000, 2000], [7000, 4000]]) {
  const decision = retry.onFailure(new Error("network"), now, (_error, count) => {
    counts.push(count); return { stop: false, delayMs: delay, reason: "" };
  });
  assert.equal(decision.stop, false);
  assert.equal(retry.getNextAt(), now + delay, "backoff遅延を次回時刻に反映");
  assert.equal(retry.getFailureCount(), counts.length, "連続失敗数を保持");
}
assert.deepEqual(counts, [1, 2, 3], "失敗判定へ単調増加する回数を渡す");
retry.onSuccess(8000);
assert.equal(retry.getFailureCount(), 0, "再成功で連続失敗数をリセット");
const stopped = create();
const decision = stopped.onFailure(new Error("blocked"), 9000, () => ({ stop: true, delayMs: null, reason: "blocked" }));
assert.equal(decision.stop, true, "停止ポリシーを保持");
assert.equal(stopped.getNextAt(), Number.MAX_SAFE_INTEGER, "停止時は通常pollを再開しない");
assert.equal(stopped.tryStart(Number.MAX_SAFE_INTEGER - 1), false, "停止状態は再試行しない");
const custom = create({ intervalMs: 250 }); custom.onSuccess(1000);
assert.equal(custom.getNextAt(), 1250, "明示したintervalを適用");

// Restock burst: the product list is asked twice as often in the first minute, never after an HTTP 429.
const pace = context.MellojoyPollingStateUtils.collectionPollIntervalMs;
assert.deepEqual([["11:59:59"], ["12:00:00"], ["12:00:59"], ["12:01:00"], ["12:00:10", true], ["bad"]]
  .map(([clock, rateLimited]) => pace({ clock, restockTime: "12:00", rateLimited })), [1000, 500, 500, 1000, 1000, 1000]);
assert.equal(pace({ clock: "12:00:10", restockTime: "12:00", dataListWorks: true }), 1500, "the page steps back while the data list works");
assert.equal(pace({ clock: "12:01:00", restockTime: "12:00", dataListWorks: true }), 1000);
const homePace = context.MellojoyPollingStateUtils.homePollIntervalMs;
assert.deepEqual([["11:59:59"], ["12:00:00"], ["12:00:59"], ["12:01:00"], ["12:00:10", true]]
  .map(([clock, rateLimited]) => homePace({ clock, restockTime: "12:00", rateLimited })), [1000, 5000, 5000, 1000, 1000]);
let interval = 500;
const burst = create({ getIntervalMs: () => interval });
const burstStarts = startsFor(Array.from({ length: 6000 }, (_, i) => 10000 + i * 10), burst);
assert.ok(burstStarts.length >= 119 && burstStarts.length <= 121, "two requests per second on average: " + burstStarts.length + " in 60 s");
interval = 1000;
const calmStarts = startsFor(Array.from({ length: 6000 }, (_, i) => 80000 + i * 10), burst);
assert.ok(calmStarts.length <= 61, "back to one request per second: " + calmStarts.length);
const paused = create();
assert.equal(paused.tryStart(1000), true);
paused.pauseUntil(9000);
paused.onSuccess(1000); paused.finish();
assert.equal(paused.tryStart(8999) || !paused.isPaused(8999), false, "a request that succeeds later does not end the pause");
assert.equal(paused.tryStart(9000), true);

let recoveryNow = 5000;
const recoveryMetrics = [];
const recoveryTracker = context.MellojoyPollingStateUtils.createRecoveryTracker({
  now: () => recoveryNow,
  sendMetric: metric => recoveryMetrics.push(metric)
});
assert.equal(recoveryTracker.onFailure("homepage", { retryableServerError: true }, recoveryNow), true);
recoveryNow += 2000;
assert.equal(recoveryTracker.onFailure("homepage", { retryableServerError: true }, recoveryNow), true);
assert.equal(recoveryTracker.onFailure("collection", new Error("network"), recoveryNow), false,
  "HTTP 5xx以外はサーバー障害の計測対象にしない");
recoveryNow += 3500;
assert.equal(recoveryTracker.onSuccess("homepage", 200, recoveryNow), true);
assert.equal(recoveryMetrics.length, 1);
assert.equal(recoveryMetrics[0].source, "poll-recovery");
assert.equal(recoveryMetrics[0].pageType, "homepage");
assert.equal(recoveryMetrics[0].outageStartedAt, 5000);
assert.equal(recoveryMetrics[0].recoveredAt, 10500);
assert.equal(recoveryMetrics[0].recoveryDurationMs, 5500);
assert.equal(recoveryMetrics[0].failedAttempts, 2);
assert.equal(recoveryMetrics[0].recoveredStatus, 200);
assert.equal(recoveryTracker.onSuccess("homepage", 304, recoveryNow), false,
  "復旧計測は一度だけ記録する");

console.log("Polling state machine tests: PASS");
console.log("in-flight / 1-second cadence / backoff / stop / recovery verified offline.");
