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
assert.equal(diagnostics.setOwner(true), false, "同じ所有状態は重複記録しない");
assert.equal(diagnostics.tick({ visibilityState: "visible", online: true }), null);
now += 1000;
assert.equal(diagnostics.tick({ visibilityState: "visible", online: true }), 1000);
assert.equal(metrics.length, 1, "通常の1秒間隔ではログを増やさない");
now += 5000;
assert.equal(diagnostics.tick({ visibilityState: "visible", online: true }), 5000);
assert.equal(metrics[1].source, "monitor-loop-gap");
assert.equal(metrics[1].gapMs, 5000);
assert.equal(diagnostics.setOwner(false, { visibilityState: "visible", online: true }), true);
assert.equal(metrics[2].event, "owner-changed");
assert.equal(metrics[2].isOwner, false);
now += 6000;
diagnostics.tick();
assert.equal(metrics.length, 3, "所有権を失った間はtick gapを誤記録しない");
console.log("監視ループ診断テストOK: 所有権初期状態・変更 / 1秒通常tick / 長時間gap / 非所有時の除外");
