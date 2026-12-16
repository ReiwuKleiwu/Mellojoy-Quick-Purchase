import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync("extension/monitor-loop-diagnostics-utils.js", "utf8");
const context = {};
vm.runInNewContext(source, context);
let now = 1000;
const metrics = [];
const diagnostics = context.MellojoyMonitorLoopDiagnosticsUtils.createMonitorLoopDiagnostics({
  now: () => now,
  gapThresholdMs: 2500,
  sendMetric: metric => metrics.push(metric)
});
assert.equal(diagnostics.setOwner(true, { visibilityState: "visible", online: true }), true);
assert.equal(metrics[0].source, "monitor-owner-state");
assert.equal(metrics[0].event, "initial-check");
assert.equal(diagnostics.getLastTickAt(), 1000, "初回所有権確認時点を監視間隔の基準にする");
assert.equal(diagnostics.setOwner(true), false, "同じ所有状態は重複記録しない");

now += 1000;
assert.equal(diagnostics.tick({ visibilityState: "visible", online: true }), 1000);
assert.equal(metrics.length, 1, "通常の1秒間隔ではログを増やさない");

now += 197000;
assert.equal(diagnostics.tick({ visibilityState: "visible", online: true }), 197000);
assert.equal(metrics[1].source, "monitor-loop-gap");
assert.equal(metrics[1].gapMs, 197000, "初回のinterval tick前に発生した長時間停止も検知する");

now += 1000;
assert.equal(diagnostics.tick({ visibilityState: "visible", online: true }), 1000);
assert.equal(metrics.length, 2, "長時間gapの後の通常tickではログを増やさない");

assert.equal(diagnostics.setOwner(false, { visibilityState: "visible", online: true }), true);
assert.equal(metrics[2].event, "owner-changed");
assert.equal(metrics[2].isOwner, false);
assert.equal(diagnostics.getLastTickAt(), 0, "所有権を失ったらgap計測基準をリセットする");

now += 6000;
assert.equal(diagnostics.tick(), null);
assert.equal(metrics.length, 3, "所有権を失った間はtick gapを誤記録しない");

assert.equal(diagnostics.setOwner(true), true);
const ownerResumedAt = now;
now += 1000;
assert.equal(diagnostics.tick(), 1000, "所有権復帰時点から新しい計測区間を開始する");
assert.equal(diagnostics.getLastTickAt(), ownerResumedAt + 1000);
assert.equal(metrics.length, 4, "所有権復帰直後の通常tickは異常扱いしない");


now += 20017;
assert.equal(diagnostics.tick({ visibilityState: "visible", online: true, hasFocus: true }), 20017);
const gapMetric = metrics.at(-1);
assert.equal(gapMetric.source, "monitor-loop-gap");
assert.equal(gapMetric.gapMs, 20017);
assert.equal(gapMetric.expectedIntervalMs, 1000);
assert.equal(gapMetric.delayBeyondIntervalMs, 19017);
assert.equal(gapMetric.visibilityState, "visible");
assert.equal(gapMetric.online, true);
assert.equal(gapMetric.hasFocus, true);
assert.equal(gapMetric.lastTickAt, now - 20017);

diagnostics.recordEvent("visibilitychange", { visibilityState: "hidden", online: true, hasFocus: false });
const lifecycleMetric = metrics.at(-1);
assert.equal(lifecycleMetric.source, "monitor-lifecycle");
assert.equal(lifecycleMetric.event, "visibilitychange");
assert.equal(lifecycleMetric.sinceLastTickMs, 0);
assert.equal(lifecycleMetric.visibilityState, "hidden");
assert.equal(lifecycleMetric.hasFocus, false);
assert.equal(diagnostics.recordLongTask(249, 10), false, "短いLong Taskは記録しない");
assert.equal(diagnostics.recordLongTask(1250, 20, { visibilityState: "visible", online: true }), true);
assert.equal(metrics.at(-1).source, "monitor-long-task");
assert.equal(metrics.at(-1).longTaskDurationMs, 1250);
assert.equal(metrics.at(-1).longTaskStartTime, 20);

console.log("監視ループ診断テストOK: 初回owner基準 / 1秒tick / 初回197秒gap / owner喪失・復帰");
