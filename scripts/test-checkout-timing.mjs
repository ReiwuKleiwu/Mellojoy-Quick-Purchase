import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const utilitySource = fs.readFileSync("extension/checkout-timing-utils.js", "utf8");
const sandbox = { globalThis: {} };
vm.runInNewContext(utilitySource, sandbox);
const utils = sandbox.globalThis.MellojoyCheckoutTimingUtils;

assert.equal(utils.toFiniteOrNull(null), null);
assert.equal(utils.toFiniteOrNull(undefined), null);
assert.equal(utils.toFiniteOrNull(""), null);
assert.equal(utils.toFiniteOrNull("0"), 0);
assert.equal(utils.toFiniteOrNull(0), 0);
assert.equal(utils.toFiniteOrNull("12.5"), 12.5);
assert.equal(utils.toFiniteOrNull(Number.NaN), null);
assert.equal(utils.toFiniteOrNull(Number.POSITIVE_INFINITY), null);
assert.equal(utils.toNonNegativeOrNull(-1), null);
assert.equal(utils.toNonNegativeOrNull(0), 0);
assert.equal(utils.elapsedMs(null, 100), null);
assert.equal(utils.elapsedMs(100, null), null);
assert.equal(utils.elapsedMs(100, 99), null);
assert.equal(utils.elapsedMs(100, 100), 0);
assert.equal(utils.elapsedMs(100, 125.5), 25.5);
const noQueueIntervals = utils.deriveCheckoutIntervals({
  cartVerifiedAt: 1000, checkoutNavigationRequestedAt: 2000, checkoutReadyAt: 9000
});
assert.equal(noQueueIntervals.queueMeasurementStatus, "not-observed");
assert.equal(noQueueIntervals.queueWaitMs, null, "待機未検知は0msではなくnull");
assert.equal(noQueueIntervals.checkoutReadyAfterQueueMs, null, "待機通過未計測なら準備後時間もnull");
assert.equal(noQueueIntervals.checkoutRequestToReadyMs, 7000);
assert.equal(noQueueIntervals.cartVerifiedToCheckoutReadyMs, 8000);

const completedQueueIntervals = utils.deriveCheckoutIntervals({
  cartVerifiedAt: 1000, checkoutNavigationRequestedAt: 2000,
  queueStartedAt: 3000, queuePassedAt: 23000, queueWaitMonotonicMs: 20000,
  checkoutReadyAt: 28000, checkoutReadyAfterQueueMonotonicMs: 5000
});
assert.equal(completedQueueIntervals.queueMeasurementStatus, "complete");
assert.equal(completedQueueIntervals.queueTimingClock, "performance.now");
assert.equal(completedQueueIntervals.queueWaitMs, 20000);
assert.equal(completedQueueIntervals.checkoutReadyAfterQueueMs, 5000);
const zeroQueueIntervals = utils.deriveCheckoutIntervals({
  queueStartedAt: 1000, queuePassedAt: 1000, queueWaitMonotonicMs: 0,
  checkoutReadyAt: 1000, checkoutReadyAfterQueueMonotonicMs: 0
});
assert.equal(zeroQueueIntervals.queueMeasurementStatus, "complete");
assert.equal(zeroQueueIntervals.queueWaitMs, 0, "単調時計で実測した0msは有効値として保持する");
assert.equal(zeroQueueIntervals.checkoutReadyAfterQueueMs, 0);
assert.equal(completedQueueIntervals.checkoutRequestToReadyMs, 26000);

const invalidMonotonicQueueIntervals = utils.deriveCheckoutIntervals({
  queueStartedAt: 5000, queuePassedAt: 6000, queueWaitMonotonicMs: -1,
  checkoutReadyAt: 7000, checkoutReadyAfterQueueMonotonicMs: 100
});
assert.equal(invalidMonotonicQueueIntervals.queueMeasurementStatus, "incomplete");
assert.equal(invalidMonotonicQueueIntervals.queueWaitMs, null);

const incompleteQueueIntervals = utils.deriveCheckoutIntervals({
  cartVerifiedAt: 1000, checkoutNavigationRequestedAt: 2000,
  queueStartedAt: 3000, checkoutReadyAt: 28000
});
assert.equal(incompleteQueueIntervals.queueMeasurementStatus, "incomplete");
assert.equal(incompleteQueueIntervals.queueWaitMs, null,
  "待機開始後に通過イベントが欠けた場合、準備完了時刻で待機終了を補完しない");
assert.equal(incompleteQueueIntervals.checkoutReadyAfterQueueMs, null);
assert.equal(incompleteQueueIntervals.checkoutRequestToReadyMs, 26000);
const queueReleaseWithoutDuration = utils.deriveCheckoutIntervals({
  queueStartedAt: 3000, queuePassedAt: 23000, checkoutReadyAt: 28000,
  checkoutReadyAfterQueueMonotonicMs: 5000
});
assert.equal(queueReleaseWithoutDuration.queueMeasurementStatus, "incomplete");
assert.equal(queueReleaseWithoutDuration.queueWaitMs, null);
assert.equal(queueReleaseWithoutDuration.checkoutReadyAfterQueueMs, 5000,
  "queue waitが不完全でも、release後の準備時間が計測できれば保持する");

const invalidQueueIntervals = utils.deriveCheckoutIntervals({
  queueStartedAt: 5000, queuePassedAt: 4000, checkoutReadyAt: 6000
});
assert.equal(invalidQueueIntervals.queueMeasurementStatus, "incomplete");
assert.equal(invalidQueueIntervals.queueWaitMs, null,
  "wall clockだけでは待機時間を確定しない");
assert.equal(utils.formatDuration(null), "");
assert.equal(utils.formatDuration(undefined), "");
assert.equal(utils.formatDuration(0), "0ms");
assert.equal(utils.formatDuration(12.4), "12ms");
assert.equal(utils.formatDuration(1250), "1.3 s");


const lifecycleSource = fs.readFileSync("extension/checkout-lifecycle-diagnostics-utils.js", "utf8");
let monotonicNow = 10;
const lifecycleDocument = { readyState: "loading", visibilityState: "visible" };
const lifecycleSandbox = { globalThis: {}, performance: { now: () => monotonicNow }, document: lifecycleDocument };
vm.runInNewContext(lifecycleSource, lifecycleSandbox);
const lifecycle = lifecycleSandbox.globalThis.MellojoyCheckoutLifecycleDiagnosticsUtils.createTracker({
  performanceRef: lifecycleSandbox.performance, documentRef: lifecycleDocument
});
monotonicNow = 120; lifecycle.markDomContentLoaded();
monotonicNow = 260; lifecycle.markLoad();
monotonicNow = 500; lifecycle.markCheckoutArrival();
lifecycleDocument.readyState = "complete";
monotonicNow = 1250; lifecycle.markCheckoutReady();
const lifecycleSnapshot = lifecycle.snapshot();
assert.equal(lifecycleSnapshot.checkoutObserverStartToDomContentLoadedMs, 110);
assert.equal(lifecycleSnapshot.checkoutObserverStartToLoadMs, 250);
assert.equal(lifecycleSnapshot.checkoutObserverStartToArrivalMs, 490);
assert.equal(lifecycleSnapshot.checkoutObserverStartToReadyMs, 1240);
assert.equal(lifecycleSnapshot.checkoutArrivalToReadyMonotonicMs, 750);
assert.equal(lifecycleSnapshot.checkoutDocumentReadyState, "complete");
assert.equal(lifecycleSnapshot.checkoutDocumentVisibilityState, "visible");
assert.equal(lifecycleSnapshot.checkoutLifecycleElapsedMs, 1240);
lifecycle.markCheckoutReady();
assert.equal(lifecycle.snapshot().checkoutArrivalToReadyMonotonicMs, 750, "first mark is retained");

const performanceLogSource = fs.readFileSync("extension/performance-log-utils.js", "utf8");
const logSandbox = { globalThis: {} };
vm.runInNewContext(performanceLogSource, logSandbox);
const logUtils = logSandbox.globalThis.MellojoyPerformanceLogUtils;
const stored = logUtils.appendMetric({}, {
  at: 1,
  metrics: { source: "checkout-progress", checkoutNavigationDispatchMs: 0, checkoutRequestToArrivalMs: null }
});
assert.equal(stored.performanceMetrics[0].metrics.checkoutNavigationDispatchMs, 0, "JSON保存で実測0msを保持する");
assert.equal(stored.performanceMetrics[0].metrics.checkoutRequestToArrivalMs, null, "JSON保存で未計測nullを保持する");
assert.deepEqual(JSON.parse(JSON.stringify(stored.performanceMetrics[0].metrics)), {
  source: "checkout-progress", checkoutNavigationDispatchMs: 0, checkoutRequestToArrivalMs: null
}, "JSON exportでnullと0を区別する");

const background = fs.readFileSync("extension/background.js", "utf8");
const popup = fs.readFileSync("extension/popup.js", "utf8");
const popupHtml = (fs.readFileSync("extension/popup.html", "utf8") + fs.readFileSync("extension/control.html", "utf8"));
const manifest = JSON.parse(fs.readFileSync("extension/manifest.json", "utf8"));
assert.ok(background.includes('importScripts("checkout-navigation-trace-utils.js", "checkout-timing-utils.js")'));
assert.ok(background.includes("checkoutTimingUtils.toNonNegativeOrNull(next.checkoutNavigationDispatchMs)"));
assert.ok(background.includes("checkoutTimingUtils.deriveCheckoutIntervals(next)"));
assert.ok(background.includes("checkoutRequestToReadyMs: checkoutTimingUtils.toNonNegativeOrNull(next.checkoutRequestToReadyMs)"));
assert.ok(background.includes('queueMeasurementStatus: next.queueMeasurementStatus || "not-observed"'));
assert.ok(!background.includes("if (next.queueStartedAt && !next.queuePassedAt) next.queuePassedAt = observedAt"),
  "Checkout準備完了時刻を待機終了時刻に代用しない");
assert.ok(popupHtml.includes('<script src="checkout-timing-utils.js"></script>'));
assert.ok(popup.includes("MellojoyCheckoutTimingUtils.formatDuration(value)"));
const checkoutScripts = manifest.content_scripts.find(item => item.js?.includes("checkout-progress.js")).js;
assert.ok(checkoutScripts.indexOf("checkout-timing-utils.js") < checkoutScripts.indexOf("checkout-progress.js"));


const checkoutLifecycleScripts = manifest.content_scripts.find(item => item.js?.includes("checkout-progress.js")).js;
assert.ok(checkoutLifecycleScripts.indexOf("checkout-lifecycle-diagnostics-utils.js") < checkoutLifecycleScripts.indexOf("checkout-progress.js"));
const checkoutProgress = fs.readFileSync("extension/checkout-progress.js", "utf8");
assert.ok(checkoutProgress.includes("checkoutLifecycle.markCheckoutArrival()"));
assert.ok(checkoutProgress.includes("checkoutLifecycle.markCheckoutReady()"));
assert.ok(checkoutProgress.includes("checkoutUiBlockingReason"));

console.log("Checkout timing + lifecycle diagnostics tests: PASS");
console.log("検証: null/undefined/空文字/不正値と実測0ms、区間計測、Popup表示、実行環境の読み込み順");
console.log("実ショップ通信・カート操作・注文確定・決済は行いません。");
