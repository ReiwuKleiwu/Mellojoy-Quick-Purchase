import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const moduleSource = fs.readFileSync("extension/monitor-control-utils.js", "utf8");
const contentSource = fs.readFileSync("extension/content.js", "utf8");
const detectionDispatchSource = fs.readFileSync("extension/detection-dispatch-utils.js", "utf8");
const sandbox = { setInterval, clearInterval };
vm.runInNewContext(moduleSource, sandbox);
const utils = sandbox.MellojoyMonitorControlUtils;

const defaultState = { enabled: true, monitorStart: "11:55", purchaseSession: { status: "idle" } };
assert.equal(utils.isWithinMonitoringWindow(defaultState, "11:54:59"), false, "開始時刻前は監視窓外");
assert.equal(utils.isWithinMonitoringWindow(defaultState, "11:55:00"), true, "開始時刻ちょうどは監視窓内");
assert.equal(utils.isWithinMonitoringWindow(defaultState, "12:09:59"), true, "終了時刻直前は監視窓内");
assert.equal(utils.isWithinMonitoringWindow(defaultState, "12:10:00"), false, "12:10:00ちょうどに監視窓を閉じる");
assert.equal(utils.isWithinMonitoringWindow({ ...defaultState, enabled: false }, "12:00:00"), false, "無効時は監視窓外");
assert.equal(utils.isWithinMonitoringWindow({ enabled: true }, "11:54:59"), false, "monitorStart未指定時も11:55より前は監視窓外");
assert.equal(utils.isWithinMonitoringWindow({ enabled: true }, "11:55:00"), true, "monitorStart未指定時は11:55から監視窓内");

for (const status of ["opening-product", "adding-to-cart", "checking-cart", "checkout-opening"]) {
  assert.equal(utils.isPurchaseInProgress({ status }), true, status + "は購入進行中");
  assert.equal(utils.isMonitoringActive({ enabled: false, purchaseSession: { status } }, "12:30:00"), true,
    status + "は監視時間外でも進行状態を維持");
}
for (const status of ["idle", "completed", "failed", "stopped", "error", "queue-error", "checkout-error"]) {
  assert.equal(utils.isPurchaseInProgress({ status }), false, status + "は購入進行中ではない");
}
for (const status of ["checkout-arrived", "queue-waiting", "queue-passed", "checkout-ready"]) {
  assert.equal(utils.isPurchaseInProgress({ status }), false,
    status + "はDOM商品検知を延長するmonitor-control進行状態ではない");
  assert.equal(utils.isMonitoringActive({
    enabled: false, purchaseSession: { status }
  }, "12:45:00"), false,
  status + "の後も11:55〜12:10のDOM検知・商品poll gateを延長しない");
}
assert.equal(utils.isMonitoringActive({
  enabled: false, purchaseSession: { status: "completed" }
}, "12:45:00"), false, "注文完了記録後はセッション追跡を終了する");
assert.equal(utils.isMonitoringActive({
  enabled: false, purchaseSession: { status: "failed" }
}, "12:45:00"), false, "購入失敗記録後はセッション追跡を終了する");
assert.equal(utils.isMonitoringActive({
  enabled: false, purchaseSession: { status: "stopped" }
}, "12:45:00"), false, "手動停止後はセッション追跡を終了する");
assert.equal(utils.isMonitoringActive({ enabled: false, purchaseSession: { status: "idle" } }, "12:30:00"),
  false, "無効・時間外・待機中は監視停止");

assert.equal(utils.isMonitorablePage("/", "idle"), true, "トップページは監視対象");
assert.equal(utils.isMonitorablePage("/products/example", "opening-product"), true,
  "購入セッションで開いた商品ページは監視対象");
assert.equal(utils.isMonitorablePage("/products/example", "idle"), false,
  "通常の商品ページは監視対象外");
assert.equal(utils.isMonitorablePage("/collections/all", "opening-product"), false,
  "コレクションページは監視対象外");
assert.equal(utils.isMonitorablePage("/checkout", "opening-product"), false,
  "Checkoutページは監視対象外");

const scheduled = [];
const cleared = [];
let nextId = 1;
let ticks = 0;
const control = utils.createMonitorControl({
  initialState: defaultState,
  setIntervalFn: (callback, delay) => {
    scheduled.push({ callback, delay });
    return nextId++;
  },
  clearIntervalFn: id => cleared.push(id)
});
const stateRef = control.getState();
assert.equal(control.startPolling(() => { ticks += 1; }), true, "最初のタイマー開始");
assert.equal(control.startPolling(() => { ticks += 100; }), false, "二重開始を拒否");
assert.equal(scheduled.length, 1, "タイマーは1本だけ");
assert.equal(scheduled[0].delay, 1000, "既定の監視間隔は1秒");
scheduled[0].callback();
assert.equal(ticks, 0, "所有権がないタブではtickしない");
control.setOwner(true);
scheduled[0].callback();
assert.equal(ticks, 1, "所有タブだけtickする");
control.setOwner(false);
scheduled[0].callback();
assert.equal(ticks, 1, "所有権喪失後はtickしない");
control.replaceState({ enabled: false });
assert.notEqual(control.getState(), stateRef, "初回storage読込は新しい状態スナップショットへ置き換える");
assert.equal(stateRef.enabled, true, "置換前の状態スナップショットを保持する");
assert.equal(control.getState().enabled, false, "置換後の最新状態を取得する");
const currentStateRef = control.getState();
control.updateState({ detectionOnlyMode: true });
assert.equal(control.getState(), currentStateRef, "storage変更イベントは現在の状態オブジェクトを維持する");
assert.equal(currentStateRef.detectionOnlyMode, true, "storage変更を既存の状態参照へ反映する");
assert.equal(control.stopPolling(), true, "タイマー停止");
assert.deepEqual(cleared, [1], "開始したタイマーだけを解除する");
assert.equal(control.stopPolling(), false, "停止済みタイマーを二重解除しない");

const observerSource = fs.readFileSync("extension/dom-mutation-observer.js", "utf8");
const schedulerSource = fs.readFileSync("extension/dom-scan-scheduler.js", "utf8");
assert.ok(contentSource.includes("MellojoyDomMutationObserver.observe"), "本番Content Scriptが独立Observerモジュールを使用する");
assert.ok(contentSource.includes("MellojoyDomScanScheduler.createFrameScheduler"), "本番Content Scriptが独立スキャン予約モジュールを使用する");
assert.ok(observerSource.includes("new MutationObserverCtor") &&
  observerSource.includes("records.some(record => isRelevantMutation(record, locationRef))"),
  "Observer生成と関連DOM判定を独立モジュールへ委譲する");
assert.ok(observerSource.includes('attributeFilter: ["disabled", "aria-disabled", "class", "data-available", "data-stock", "src", "href"]'),
  "Observerの属性フィルターを維持する");
assert.ok(schedulerSource.includes("requestFrameFn(() =>") && schedulerSource.includes("if (queued) return false") &&
  schedulerSource.includes("finally") && contentSource.includes("scanScheduler.schedule()"),
  "requestAnimationFrameの予約重複抑制と例外後の予約解除を維持する");
assert.ok(contentSource.includes("pendingMutationRecordCount += Number(mutationBatch.recordCount) || records.length") &&
  contentSource.includes("pendingMutationTargetCount += Number(mutationBatch.targetCount) || 0") &&
  contentSource.includes("pendingMutationAddedNodeCount += Number(mutationBatch.addedNodeCount) || 0") &&
  detectionDispatchSource.includes("domMutationToScanMs"),
  "DOM変更batchのrecord / target / added node件数とMutation-to-scan計測をContent Scriptに維持する");
assert.ok(contentSource.includes("monitorControl.isOwner()") &&
  contentSource.includes("dispatchDetections(items"),
  "所有権判定と検知送信はContent Script側に維持する");

console.log("監視制御モジュールテスト: PASS");
console.log("時間境界・購入進行中・所有タブ限定tick・1秒間隔・状態参照維持・停止処理を確認");
console.log("Observer・フレーム予約の独立モジュール接続と、所有権・検知送信のContent Script残置を確認");
console.log("オフライン実行: 実ショップ・カート・Checkout・決済には接続していません。");
