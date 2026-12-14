import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const context = { globalThis: null, Intl, Date, Object, String };
context.globalThis = context;
vm.runInNewContext(fs.readFileSync("extension/daily-metric-reset-utils.js", "utf8"), context);
const api = context.MellojoyDailyMetricResetUtils;
assert.equal(api.japanDateKey(Date.parse("2026-12-13T14:59:59.000Z")), "2026-12-13", "JSTの日付境界直前");
assert.equal(api.japanDateKey(Date.parse("2026-12-13T15:00:00.000Z")), "2026-12-14", "JSTの日付境界で翌日に切り替わる");
const existing = { performanceMetricsDate: "2026-12-13", performanceMetrics: [{at:1}], criticalPerformanceMetrics:[{at:2}], performanceMetricsSchemaVersion:2 };
const same = api.ensureCurrentDay(existing, "2026-12-13");
assert.equal(same.changed, false, "同じ日なら保持");
const next = api.ensureCurrentDay(existing, "2026-12-14");
assert.equal(next.changed, true);
assert.equal(next.values.performanceMetrics.length, 0, "通常ログを日付変更時にリセット");
assert.equal(next.values.criticalPerformanceMetrics.length, 0, "重要ログも日付変更時にリセット");
assert.equal(next.values.performanceMetricsBytes, 2);
assert.equal(next.values.criticalPerformanceMetricsBytes, 2);
assert.equal(next.values.performanceMetricsDate, "2026-12-14");
const migration = api.ensureCurrentDay({performanceMetrics:[{at:Date.parse("2026-12-14T00:10:00+09:00")} ]}, "2026-12-14");
assert.equal(migration.migrated, true, "初回導入時は既存データの日付を判定");
assert.equal(migration.reset, false, "初回導入時でも当日分の既存ログは保持");
assert.deepEqual(JSON.parse(JSON.stringify(migration.values)), {performanceMetricsDate:"2026-12-14"});
const staleMigration = api.ensureCurrentDay({
  performanceMetrics:[{at:Date.parse("2026-12-13T23:59:59+09:00")}],
  criticalPerformanceMetrics:[{at:Date.parse("2026-12-14T00:00:01+09:00")}]
}, "2026-12-14");
assert.equal(staleMigration.reset, true, "日付キーがない旧データに前日ログがあれば両枠を初期化");
assert.equal(staleMigration.values.performanceMetrics.length, 0);
assert.equal(staleMigration.values.criticalPerformanceMetrics.length, 0);
console.log("日付変更リセット: PASS（JST境界・通常枠・重要枠・初回移行保持）");
