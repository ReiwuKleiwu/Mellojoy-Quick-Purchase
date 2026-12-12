import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const context = { Object, String, Number, Boolean, globalThis: null };
context.globalThis = context;
vm.runInNewContext(fs.readFileSync("extension/product-json-collection-alarm-utils.js", "utf8"), context);
const decide = context.MellojoyProductJsonCollectionAlarmUtils.decideRecovery;
const base = {
  scheduledDate: "2026-12-12", today: "2026-12-12",
  state: "scheduled", scheduledFor: Date.parse("2026-12-12T02:55:00Z"),
  now: Date.parse("2026-12-12T02:55:00Z"), clock: "11:55:00",
  alarmExists: false
};

assert.deepEqual({ ...decide({ ...base, scheduledDate: "" }) }, {
  action: "none", reason: "no-active-schedule"
}, "未予約なら何もしない");
assert.equal(decide({ ...base, scheduledDate: "2026-12-11" }).action, "clear-stale",
  "前日以前の予約は今日の収集として実行しない");
assert.equal(decide({ ...base, clock: "12:10:00" }).action, "expire",
  "12:10以降は必ず期限切れにする");
assert.equal(decide({ ...base, clock: "11:54:59", alarmExists: true }).action, "none",
  "開始前に既存Alarmがあれば重複作成しない");
const missingBeforeWindow = decide({ ...base, clock: "11:54:59", alarmExists: false });
assert.equal(missingBeforeWindow.action, "ensure-alarm",
  "開始前にAlarmが消失していれば保存済み予定時刻で再作成する");
assert.equal(missingBeforeWindow.when, base.scheduledFor);
assert.equal(decide({ ...base, clock: "11:55:00", alarmExists: false }).action, "run-now",
  "開始時刻を過ぎてAlarmがなければ監視窓内で回復実行する");
assert.equal(decide({ ...base, clock: "12:09:59", alarmExists: true }).action, "run-now",
  "Alarmが残っていても予定時刻を過ぎた起動時は一度だけ回復実行する");
assert.equal(decide({ ...base, clock: "11:55:00", scheduledFor: base.now + 1000 }).action, "ensure-alarm",
  "予定時刻より前に誤って即時実行せず、未来のAlarmを維持する");
assert.equal(decide({ ...base, clock: "11:54:59", scheduledFor: base.now + 1000 }).action, "ensure-alarm",
  "未来の予定時刻を維持してAlarmを設定する");
assert.equal(decide({ ...base, state: "cancelled" }).action, "none",
  "キャンセル済み予約を復旧しない");
assert.equal(decide({ ...base, state: "completed" }).action, "none",
  "完了済み予約を再実行しない");
assert.equal(decide({ ...base, state: "running" }).reason, "already-running-or-interrupted",
  "実行中状態を重複起動しない");
assert.equal(decide({ ...base, scheduledFor: null, clock: "11:54:59" }).action, "expire",
  "予定時刻が欠損した予約を推測で実行しない");

const background = fs.readFileSync("extension/background.js", "utf8");
assert.ok(background.startsWith('importScripts("background-monitor-ownership-utils.js"'));
assert.ok(background.includes('"product-json-collection-alarm-utils.js"'),
  "Service WorkerでAlarm recovery utilityを読み込む");
assert.ok(background.includes('reconcileProductJsonCollectionAlarm("browser-startup")') &&
  background.includes('reconcileProductJsonCollectionAlarm("extension-installed")'),
  "Service Worker起動・更新時にAlarmを再照合する");
assert.ok(background.includes('reconcileProductJsonCollectionAlarm("alarm-fired")'),
  "Alarm発火も共通の状態判定へ集約する");
assert.ok(background.includes('source: "product-json-collection-alarm-recovery"'),
  "Alarm復旧のtrigger/action/reasonをPerformance logに残す");
assert.ok(background.indexOf("productJsonCollectionStatus: { state: \"scheduled\"") <
  background.indexOf("chrome.alarms.create(PRODUCT_JSON_COLLECTION_ALARM"),
  "予約状態を永続化してからAlarmを作成し、作成前のSW停止でも復旧可能にする");

console.log("Product JSON collection alarm recovery decision tests passed.");
