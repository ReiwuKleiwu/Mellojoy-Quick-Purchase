import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const moduleSource = fs.readFileSync("extension/dom-scan-executor.js", "utf8");
const monitorControlSource = fs.readFileSync("extension/monitor-control-utils.js", "utf8");
const contentSource = fs.readFileSync("extension/content.js", "utf8");
const detectionDispatchSource = fs.readFileSync("extension/detection-dispatch-utils.js", "utf8");
const context = vm.createContext({});
vm.runInContext(monitorControlSource, context, { timeout: 1000 });
vm.runInContext(moduleSource, context, { timeout: 1000 });
const isMonitorablePage = context.MellojoyMonitorControlUtils.isMonitorablePage;
const create = context.MellojoyDomScanExecutor.createScanExecutor;

let owner = true;
let active = true;
let withinWindow = true;
let collectCalls = 0;
let resets = 0;
let forceConsumes = 0;
let perf = 10;
let epoch = 5000;
const collectedMetrics = { cardCount: 3 };
const collectedItems = [{ code: "A035", state: "available" }];
const executor = create({
  isMonitoringActive: () => active,
  isWithinMonitoringWindow: () => withinWindow,
  isOwner: () => owner,
  isMonitorablePage,
  collect(root, href, metrics) {
    collectCalls += 1;
    assert.equal(root, documentRef, "現在のDocumentを収集対象にする");
    assert.equal(href, "https://www.mellojoyjapan.com/", "現在のページURLを渡す");
    Object.assign(metrics, collectedMetrics);
    return collectedItems;
  },
  documentRef,
  locationRef: { pathname: "/", href: "https://www.mellojoyjapan.com/" },
  performanceRef: { now: () => (perf += 4) },
  now: () => (epoch += 10)
});
function documentRef() {}

const input = {
  state: {}, clock: "12:00:00", session: { status: "idle" },
  pendingMutationObservedAt: 4900, pendingMutationRecordCount: 2,
  pendingMutationTargetCount: 1, pendingMutationAddedNodeCount: 3,
  resetMutationState() { resets += 1; },
  consumeForce() { forceConsumes += 1; return true; }
};
active = false;
assert.equal(executor.execute({ ...input, state: null }), null, "監視が無効なら実行しない");
active = true;
owner = false;
assert.equal(executor.execute(input), null, "所有権がなければ実行しない");
owner = true;
const productPathExecutor = create({
  isMonitoringActive: () => true, isWithinMonitoringWindow: () => true, isOwner: () => true,
  isMonitorablePage,
  collect: () => { collectCalls += 1; return []; }, documentRef,
  locationRef: { pathname: "/products/sample", href: "https://www.mellojoyjapan.com/products/sample" },
  performanceRef: { now: () => 1 }, now: () => 1
});
assert.equal(productPathExecutor.execute({ session: { status: "idle" } }), null,
  "待機中の商品ページではスキャンしない");
const productScan = productPathExecutor.execute({ session: { status: "opening-product" } });
assert.ok(productScan, "購入遷移中の商品ページはスキャンする");
assert.equal(productScan.pathname, "/products/sample");

const result = executor.execute(input);
assert.ok(result, "所有者トップページのスキャンを実行する");
assert.equal(collectCalls, 2, "有効なトップページと購入中商品ページだけ収集する");
assert.equal(resets, 1, "収集前にMutation計測の保留状態を消費する");
assert.equal(forceConsumes, 1, "収集成功後に強制送信フラグを消費する");
assert.deepEqual(Array.from(result.items, item => item.code), ["A035"]);
assert.equal(result.collectMs, 4, "収集時間をperformance.nowで計測する");
assert.deepEqual({ ...result.collectMetrics }, collectedMetrics, "Collectorの追加計測値を保持する");
assert.equal(result.force, true, "強制送信フラグを検知側へ渡す");
assert.equal(result.withinWindow, true, "監視時間内判定を返す");
assert.deepEqual({ ...result.domMutationMetrics }, {
  domMutationObservedAt: 4900,
  domScanStartedAt: 5010,
  domScanCompletedAt: 5020,
  domMutationToScanStartMs: 110,
  domMutationToScanCompleteMs: 120,
  domMutationToScanMs: 120,
  mutationRecordCount: 2,
  mutationTargetCount: 1,
  mutationAddedNodeCount: 3
}, "Mutation発生・scan開始・scan完了・対象件数を分離して計測する");

let consumeAfterThrow = 0;
const throwing = create({
  isMonitoringActive: () => true, isWithinMonitoringWindow: () => true, isOwner: () => true,
  isMonitorablePage,
  collect() { throw new Error("collector failed"); }, documentRef,
  locationRef: { pathname: "/", href: "https://www.mellojoyjapan.com/" },
  performanceRef: { now: () => 1 }
});
assert.throws(() => throwing.execute({
  session: { status: "idle" },
  resetMutationState() {},
  consumeForce() { consumeAfterThrow += 1; return true; }
}), /collector failed/);
assert.equal(consumeAfterThrow, 0, "収集失敗時は強制送信フラグを消費しない");

assert.ok(contentSource.includes("MellojoyDomScanExecutor.createScanExecutor"),
  "Content Scriptが本番スキャン実行モジュールを利用する");
assert.ok(contentSource.includes("scanExecutor.execute(") &&
  contentSource.includes("recordPageComparison(\"homepage\", scan.items)") &&
  contentSource.includes("dispatchDetections(scan.items"),
  "Content Scriptはページ比較・検知統合の既存境界を維持する");
assert.ok(contentSource.includes("isMonitorablePage: (pathname, sessionStatus)") &&
  moduleSource.includes("options.isMonitorablePage") && !moduleSource.includes('pathname === "/'),
  "DOM scan executorもmonitor-control utilityの単一ページ判定を利用すること");

// Verify the same DOM timing values survive the real detection-dispatch aggregation path.
const dispatchContext = vm.createContext({ setTimeout, clearTimeout });
vm.runInContext(detectionDispatchSource, dispatchContext, { timeout: 1000 });
const dispatchMessages = [];
const scheduledDispatches = new Map();
let nextDispatchTimerId = 1;
const dispatchController = dispatchContext.MellojoyDetectionDispatchUtils.createDetectionDispatchController({
  now: () => 6000,
  setTimeoutFn: callback => { const id = nextDispatchTimerId++; scheduledDispatches.set(id, callback); return id; },
  clearTimeoutFn: id => { scheduledDispatches.delete(id); },
  sendMessage: message => {
    dispatchMessages.push(message);
    return Promise.resolve({ ok: true, ms: 2 });
  },
  hasFreshDetectionSourcePair: () => true,
  mergeDetectionSnapshots: snapshots => snapshots.flatMap(snapshot => snapshot.items)
});
dispatchController.dispatch([{ code: "A035", state: "available" }], {
  source: "dom",
  domMutationObservedAt: 4900,
  domScanStartedAt: 5010,
  domScanCompletedAt: 5020,
  domMutationToScanStartMs: 110,
  domMutationToScanCompleteMs: 120,
  domMutationToScanMs: 120,
  mutationRecordCount: 2,
  mutationTargetCount: 1,
  mutationAddedNodeCount: 3
}, true);
const detectionMessage = dispatchMessages.find(message => message.type === "PRODUCT_DETECTIONS");
assert.ok(detectionMessage, "DOM snapshotをBackgroundへdispatchする");
assert.equal(detectionMessage.metrics.duplicateSuppressedCount, 0);
assert.equal(detectionMessage.metrics.detectionDispatchAttemptCount, 1);

dispatchController.dispatch([{ code: "A035", state: "available" }], {
  source: "dom", domMutationObservedAt: 4900
}, false);
assert.equal(scheduledDispatches.size, 1, "同一内容の再dispatchをmerge settleまで保留する");
const duplicateFlush = scheduledDispatches.values().next().value;
scheduledDispatches.clear();
duplicateFlush();
assert.equal(dispatchMessages.filter(message => message.type === "PRODUCT_DETECTIONS").length, 1,
  "同一内容の再dispatchは送信を抑止する");
dispatchController.dispatch([{ code: "A036", state: "available" }], {
  source: "dom", domMutationObservedAt: 4900
}, false);
const changedFlush = scheduledDispatches.values().next().value;
assert.ok(changedFlush, "変更候補のmerge settleを予約する");
scheduledDispatches.clear();
changedFlush();
const afterDuplicateMessage = dispatchMessages.filter(message => message.type === "PRODUCT_DETECTIONS").at(-1);
assert.deepEqual(JSON.parse(JSON.stringify(afterDuplicateMessage.items.map(item => item.code))), ["A036"]);
assert.equal(afterDuplicateMessage.metrics.duplicateSuppressedCount, 1,
  "前回送信以降に抑止した重複候補数を次の実送信へ集約する");
assert.equal(afterDuplicateMessage.metrics.detectionDispatchAttemptCount, 2,
  "前回実送信以降のdispatch試行回数を集約する");
for (const [field, expected] of Object.entries({
  domMutationObservedAt: 4900,
  domScanStartedAt: 5010,
  domScanCompletedAt: 5020,
  domMutationToScanStartMs: 110,
  domMutationToScanCompleteMs: 120,
  mutationRecordCount: 2,
  mutationTargetCount: 1,
  mutationAddedNodeCount: 3,
  domMutationToDetectionDispatchMs: 1100
})) {
  assert.equal(detectionMessage.metrics[field], expected, field + "を検知dispatchまで保持する");
}

console.log("DOMスキャン実行テスト: PASS");
console.log("監視条件 / 所有権 / 商品ページ購入状態 / DOM収集 / 収集計測 / Mutation計測 / 強制送信フラグを確認");
console.log("オフライン実行: 実ショップ・カート・Checkout・決済には接続していません。");
