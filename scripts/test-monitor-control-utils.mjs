import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const moduleSource = fs.readFileSync("extension/monitor-control-utils.js", "utf8");
const contentSource = fs.readFileSync("extension/content.js", "utf8");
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
assert.equal(utils.isPurchaseInProgress({ status: "idle" }), false, "idleは購入進行中ではない");
assert.equal(utils.isMonitoringActive({ enabled: false, purchaseSession: { status: "idle" } }, "12:30:00"),
  false, "無効・時間外・待機中は監視停止");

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

const helperStart = contentSource.indexOf("function hasProductLink(");
const helperEnd = contentSource.indexOf("const observer = new MutationObserver", helperStart);
assert.ok(helperStart >= 0 && helperEnd > helperStart, "本番のMutationObserver向けDOM判定関数を取得できる");
const domHelpers = vm.runInNewContext(
  "(() => { " + contentSource.slice(helperStart, helperEnd) + "; return { hasProductLink, relevantMutation }; })()",
  { location: { pathname: "/" } }
);
const productLink = {};
const productCard = {
  matches: selector => selector.includes('[class*="card"]'),
  querySelector: selector => selector.includes('/products/') ? productLink : null
};
const productTarget = {
  nodeType: 1,
  closest: selector => selector.includes('[class*="card"]') ? productCard : null
};
assert.equal(domHelpers.relevantMutation({ type: "attributes", target: productTarget }), true,
  "商品カード内の属性変化を監視対象にする");
const unrelatedTarget = { nodeType: 1, closest: () => null };
assert.equal(domHelpers.relevantMutation({ type: "attributes", target: unrelatedTarget }), false,
  "商品に関係しない属性変化は除外する");
const productForm = {};
const productPageTarget = {
  nodeType: 1,
  closest: selector => selector.includes('form[action*="/cart/add"]') ? productForm : null
};
const productPageHelpers = vm.runInNewContext(
  "(() => { " + contentSource.slice(helperStart, helperEnd) + "; return { relevantMutation }; })()",
  { location: { pathname: "/products/sample" } }
);
assert.equal(productPageHelpers.relevantMutation({ type: "attributes", target: productPageTarget }), true,
  "商品ページのカートフォーム変化を監視対象にする");
const insertedProductNode = {
  nodeType: 1,
  matches: () => false,
  querySelector: selector => selector.includes('/products/') ? productLink : null
};
assert.equal(domHelpers.relevantMutation({
  type: "childList", target: unrelatedTarget, addedNodes: [insertedProductNode]
}), true, "追加ノード内の商品リンクを監視対象にする");

assert.ok(contentSource.includes("new MutationObserver(records =>"), "本番Content ScriptにMutationObserverを維持");
assert.ok(contentSource.includes('attributeFilter: ["disabled", "aria-disabled", "class", "data-available", "data-stock", "src", "href"]'),
  "監視対象属性を維持");
assert.ok(contentSource.includes("pendingMutationRecordCount += records.length"), "MutationObserverの記録件数を維持");
assert.ok(contentSource.includes("requestAnimationFrame(() =>"), "DOMスキャンをrequestAnimationFrameで集約");
assert.ok(contentSource.includes("startPolling("), "本番Content Scriptから制御モジュールのタイマーを起動");
assert.ok(contentSource.includes("pollOfficialPage();") && contentSource.includes("pollComparisonCollection();"),
  "1秒tickから従来の2系統のHTML監視を呼び出す");

console.log("監視制御モジュールテスト: PASS");
console.log("時間境界・購入進行中・所有タブ限定tick・1秒間隔・状態参照維持・停止処理を確認");
console.log("MutationObserverの監視属性・記録集約・requestAnimationFrame・HTML監視接続を確認");
console.log("オフライン実行: 実ショップ・カート・Checkout・決済には接続していません。");
