import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const timingUtilsSource = fs.readFileSync("extension/checkout-timing-utils.js", "utf8");
const lifecycleUtilsSource = fs.readFileSync("extension/checkout-lifecycle-diagnostics-utils.js", "utf8");
const source = fs.readFileSync("extension/checkout-progress.js", "utf8");
const backgroundSource = fs.readFileSync("extension/background.js", "utf8");
const exportUtilsSource = fs.readFileSync("extension/popup-export-utils.js", "utf8");
const manifest = JSON.parse(fs.readFileSync("extension/manifest.json", "utf8"));
const progressEntry = manifest.content_scripts.find(item => item.js?.includes("checkout-progress.js"));
assert.ok(progressEntry, "Checkout専用スクリプトをmanifestへ登録する");
assert.equal(progressEntry.run_at, "document_start", "Checkout専用スクリプトをdocument_startで起動する");
assert.ok(progressEntry.js.indexOf("checkout-timing-utils.js") < progressEntry.js.indexOf("checkout-progress.js"), "Checkout計測ヘルパーを先に読み込む");
assert.ok(!source.includes("setTimeout(inspect, 300)"), "固定300msの到着検知待機を設けない");

const sent = [];
const listeners = {};
let observerCallback = null;
const observedAttributeTargets = [];
let monotonicNow = 100;
let bodyTextReadCount = 0;
let bodyTextValue = "";
const document = {
  readyState: "loading",
  title: "Queue fixture",
  body: null,
  addEventListener(name, callback) { listeners[name] = callback; },
  querySelectorAll(selector) {
    if (selector === "iframe") return this.body?.iframes || [];
    if (selector === 'form[action*="/checkouts"]') return this.body?.forms || [];
    return this.body?.fields || [];
  }
};
class FakeMutationObserver {
  constructor(callback) { observerCallback = callback; }
  observe(target, options) {
    if (target === document) {
      assert.equal(options.childList, true, "document_startからdocument全体のchildListを監視する");
      assert.equal(options.subtree, true);
      assert.equal(options.characterData, true);
      assert.equal(options.attributes, undefined, "全documentへの属性監視は行わず負荷を抑える");
    } else {
      assert.equal(options.attributes, true, "Checkout form/fieldだけ属性変化を監視する");
      assert.ok(options.attributeFilter.includes("hidden") && options.attributeFilter.includes("aria-hidden") &&
        options.attributeFilter.includes("style") && options.attributeFilter.includes("disabled"));
      observedAttributeTargets.push(target);
    }
  }
}
const context = {
  window: { addEventListener(name, callback) { listeners["window:" + name] = callback; } },
  location: { origin: "https://www.mellojoyjapan.com", pathname: "/checkout", href: "https://www.mellojoyjapan.com/checkout" },
  document,
  sessionStorage: { getItem(key) { return key === "mellojoyPurchaseSessionIdentity" ? JSON.stringify({ startedAt: 123, sessionId: "e2e-session" }) : null; } },
  MutationObserver: FakeMutationObserver,
  chrome: { storage: { local: { get() { return Promise.resolve({ purchaseSession: { startedAt: 123, sessionId: "e2e-session" } }); } } }, runtime: { sendMessage(message) { sent.push(message); return Promise.resolve({ ok: true }); } } },
  performance: {
    now() { return monotonicNow; },
    getEntriesByType() { return [{ redirectCount: 0, redirectStart: 0, redirectEnd: 0, requestStart: 2, responseStart: 90, responseStatus: 200, domInteractive: 180, domContentLoadedEventEnd: 210, loadEventEnd: 0 }]; },
    getEntriesByName() { return [{ startTime: 160 }]; }
  },
  getComputedStyle() { return { display: "block", visibility: "visible" }; },
  queueMicrotask,
  Date, Number, Math, String, RegExp, URL
};
vm.runInNewContext(timingUtilsSource, context);
vm.runInNewContext(lifecycleUtilsSource, context);
vm.runInNewContext(source, context);
assert.equal(sent.length, 0, "body生成前は誤った到着イベントを送らない");
async function waitForSent(predicate, message) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (predicate()) return;
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.ok(predicate(), message);
}

bodyTextValue = "現在の待ち時間：約26分です。順番待ちをしています。";
document.body = {
  get innerText() { bodyTextReadCount += 1; return bodyTextValue; },
  set innerText(value) { bodyTextValue = String(value); },
  fields: [], forms: [], iframes: []
};
listeners.DOMContentLoaded();
// Progress messages are intentionally serialized and acknowledged asynchronously.
await waitForSent(() => sent.some(item => item.state === "queue-waiting"), "到着・画面構造・順番待ちイベントの非同期送信が完了する");
assert.deepEqual(sent.map(item => item.state), ["checkout-arrived", "checkout-diagnostics", "queue-waiting"],
  "DOMContentLoaded直後に到着・構造・順番待ちを順番どおり記録する");
assert.equal(sent[0].checkoutUiReady, false, "Checkout到着時点で入力UIが未準備ならfalseを記録する");
assert.equal(sent[0].checkoutUiReadinessReason, "not-ready", "到着時の未準備理由をenumで記録する");
assert.equal(sent[0].checkoutUiBlockingReason, "queue-indicator", "到着時にqueueによるready阻害をenumで記録する");
assert.equal(sent[0].checkoutDocumentReadyState, "loading");
assert.equal(sent[0].checkoutObserverStartToArrivalMs, 0, "observer開始と同時の到着を0msとして保持する");
assert.ok(sent.some(item => item.state === "checkout-diagnostics"), "Checkout画面構造の初回スナップショットを送信する");
const firstStructure = sent.find(item => item.state === "checkout-diagnostics");
assert.equal(firstStructure.checkoutIframeCount, 0);
assert.equal(firstStructure.checkoutFormCount, 0);
assert.equal(firstStructure.checkoutBodyPresent, true);
assert.equal(sent.find(item => item.state === "queue-waiting").queueEstimateText, "26分");

document.body.innerText = "現在の待ち時間：約14分です。順番待ちをしています。";
observerCallback([{}, {}]);
observerCallback([{}]);
await waitForSent(() => sent.some(item => item.queueEstimateText === "14分"), "待ち時間更新イベントの送信が完了する");
assert.equal(sent.at(-1).queueEstimateText, "14分", "待ち時間表示の更新を追跡する");
assert.equal(sent.at(-1).checkoutObserverCallbackCount, 2,
  "同一microtask前の複数Observer callbackを累積する");
assert.equal(sent.at(-1).checkoutObserverRecordCount, 3,
  "同一microtask前に届いた全recordを累積する");
assert.equal(sent.at(-1).checkoutObserverInspectCount, 2,
  "複数callbackを1回のinspectへcoalesceする");

document.title = "Checkout fixture";
document.body.innerText = "Checkout";
monotonicNow = 2100;
observerCallback([{}, {}]);
await waitForSent(() => sent.some(item => item.state === "queue-passed"), "順番待ち通過イベントの送信が完了する");
assert.equal(sent.at(-1).state, "queue-passed", "待機列からの通過を検知する");
assert.equal(sent.at(-1).queueWaitMonotonicMs, 2000,
  "待機開始から通過までperformance.now()差分を送信する");

document.body.innerText = "連絡先";
document.body.fields = [];
document.body.forms = [{ hidden: false, getAttribute() { return null; }, getBoundingClientRect() { return { width: 400, height: 300 }; } }];
document.body.iframes = [
  { hidden: false, getAttribute() { return null; }, getBoundingClientRect() { return { width: 200, height: 100 }; } },
  { hidden: true, getAttribute() { return null; }, getBoundingClientRect() { return { width: 200, height: 100 }; } }
];
monotonicNow = 2600;
observerCallback([{}, {}]);
await waitForSent(() => sent.some(item => item.state === "checkout-ready"), "Checkout準備完了イベントの送信が完了する");
assert.ok(sent.some(item => item.type === "CHECKOUT_PROGRESS" && item.state === "checkout-ready"),
  "Checkout入力欄の表示を検知する");
assert.equal(sent.at(-1).sessionStartedAt, 123, "Checkout準備完了の結果に開始時刻を引き継ぐ");
assert.equal(sent.at(-1).sessionId, "e2e-session", "Checkout準備完了の結果にセッション識別子を引き継ぐ");
const checkoutReadyProgress = sent.filter(item =>
  item.type === "CHECKOUT_PROGRESS" && item.state === "checkout-ready").at(-1);
assert.equal(checkoutReadyProgress.checkoutReadyAfterQueueMonotonicMs, 500,
  "待機通過からCheckout準備完了までを単調時計で測る");
assert.equal(checkoutReadyProgress.checkoutUiReady, true, "Checkout準備完了をbooleanで記録する");
assert.equal(checkoutReadyProgress.checkoutUiReadinessReason, "visible-checkout-field",
  "表示中のCheckoutフォームで準備完了を判定する");
assert.equal(checkoutReadyProgress.checkoutUiBlockingReason, "ready");
assert.equal(checkoutReadyProgress.checkoutArrivalToReadyMonotonicMs, 2500,
  "Checkout到着からreadyまでの同一document単調時計区間を記録する");
assert.equal(checkoutReadyProgress.checkoutDocumentVisibilityState, "unknown");
assert.equal(checkoutReadyProgress.checkoutVisibleFormCount, 1);
assert.equal(checkoutReadyProgress.checkoutIframeCount, 2);
assert.equal(checkoutReadyProgress.checkoutVisibleIframeCount, 1,
  "iframeの存在数と表示中の数を分けて記録する");
assert.equal(checkoutReadyProgress.checkoutBodyPresent, true);
assert.ok(observedAttributeTargets.includes(document.body.forms[0]),
  "Checkoutフォームだけを対象に可視状態の属性変化を監視する");
const bodyReadsAtReady = bodyTextReadCount;
observerCallback([{}]);
await new Promise(resolve => setImmediate(resolve));
assert.equal(bodyTextReadCount, bodyReadsAtReady,
  "Checkout準備完了後は注文結果ルート以外で本文全文の再走査を止める");
assert.equal(bodyTextReadCount, 4,
  "各inspectでdocument.body.innerTextを1回だけ読み、Checkout準備判定に同じ文字列を再利用する");
context.location.pathname = "/orders/123";
observerCallback([{}]);
await new Promise(resolve => setImmediate(resolve));
assert.equal(bodyTextReadCount, 5,
  "同一documentが公式注文結果routeへ移った場合は既存の注文結果検知用inspectを再開する");
assert.ok(source.includes("checkoutUiReadiness(pageText)"),
  "Checkout準備判定はinspect済みの本文文字列を再利用する");
assert.ok(source.includes("visible-checkout-field") && source.includes("checkout-body-text") && source.includes("not-ready"),
  "Checkout準備理由は本文を保存せずenumで分類する");
assert.equal(checkoutReadyProgress.checkoutObserverCallbackCount, 4,
  "MutationObserverのcallback回数を累積して状態遷移時に送信する");
assert.equal(checkoutReadyProgress.checkoutObserverRecordCount, 7,
  "MutationObserverが受け取ったrecord数を累積する");
assert.equal(checkoutReadyProgress.checkoutObserverInspectCount, 4,
  "DOMContentLoadedとObserver後のinspect回数を記録する");
for (const field of [
  "checkoutObserverTextReadMs", "checkoutObserverInspectElapsedMs"
]) {
  assert.ok(Number.isFinite(checkoutReadyProgress[field]) && checkoutReadyProgress[field] >= 0,
    field + "を非負の実測値として送信する");
}
assert.ok(source.includes("checkoutObserverCallbackCount") &&
  source.includes("checkoutObserverRecordCount") &&
  source.includes("checkoutObserverTextReadMs"),
  "Observer負荷計測は本文ではなく件数・所要時間だけを扱う");
for (const field of [
  "checkoutObserverCallbackCount", "checkoutObserverRecordCount",
  "checkoutObserverInspectCount", "checkoutObserverTextReadMs",
  "checkoutObserverInspectElapsedMs", "checkoutUiReady", "checkoutUiReadinessReason",
  "checkoutObserverStartToDomContentLoadedMs", "checkoutObserverStartToLoadMs",
  "checkoutObserverStartToArrivalMs", "checkoutObserverStartToReadyMs",
  "checkoutArrivalToReadyMonotonicMs", "checkoutLifecycleElapsedMs",
  "checkoutDocumentReadyState", "checkoutDocumentVisibilityState", "checkoutUiBlockingReason",
  "checkoutFormCount", "checkoutVisibleFormCount", "checkoutFieldCount",
  "checkoutVisibleFieldCount", "checkoutIframeCount", "checkoutVisibleIframeCount",
  "checkoutBodyPresent", "checkoutStructureSignature"
]) {
  assert.ok(backgroundSource.includes(field), field + "をBackground performance logへ渡す");
  assert.ok(exportUtilsSource.includes('"' + field + '"'), field + "を性能CSVへ出力する");
}
const sentBeforeNonCheckout = sent.length;

const nonCheckoutContext = {
  ...context,
  window: {},
  location: { origin: "https://www.mellojoyjapan.com", pathname: "/cart", href: "https://www.mellojoyjapan.com/cart" },
  chrome: { runtime: { sendMessage(message) { sent.push(message); return Promise.resolve(); } } }
};
vm.runInNewContext(source, nonCheckoutContext);
assert.equal(sent.length, sentBeforeNonCheckout, "Checkout以外のページでは監視イベントを送信しない");

console.log("Early Checkout progress observer tests: PASS");
console.log("検証: document_start起動・300ms待機なし・待機表示更新・通過・Checkout準備完了");
console.log("実ショップ通信・カート操作・注文確定・決済は行いません。");

assert.ok(source.includes("MAX_CHECKOUT_STRUCTURE_EVENTS") &&
  source.includes("checkoutStructureSignature"), "画面構造の変化だけを上限付きで記録する");
assert.ok(source.includes("checkoutReadySent && !isOrderOutcomeRoute()"),
  "Checkout準備完了後は注文結果ルート以外の本文走査を終了する");
assert.ok(backgroundSource.includes('"checkout-diagnostics"') &&
  exportUtilsSource.includes('"checkoutIframeCount"'), "構造診断イベントをBackgroundとCSVへ保存する");
