import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const observerSource = fs.readFileSync("extension/dom-mutation-observer.js", "utf8");
const schedulerSource = fs.readFileSync("extension/dom-scan-scheduler.js", "utf8");

let observerCallback, observedTarget, observedOptions, disconnectCalled = false;
class FakeMutationObserver {
  constructor(callback) { observerCallback = callback; }
  observe(target, options) { observedTarget = target; observedOptions = options; }
  disconnect() { disconnectCalled = true; }
}
const observerContext = vm.createContext({ MutationObserver: FakeMutationObserver });
vm.runInContext(observerSource, observerContext);
const observerApi = observerContext.MellojoyDomMutationObserver;
assert.ok(observerApi && typeof observerApi.observe === "function", "本番Observerモジュールを読み込める");

const productLink = {
  nodeType: 1,
  matches: selector => selector.includes('a[href*="/products/"]'),
  querySelector: () => null
};
const card = {
  nodeType: 1,
  matches: selector => selector.includes('[class*="card"]'),
  querySelector: selector => selector.includes("/products/") ? productLink : null
};
const productTarget = {
  nodeType: 1,
  parentElement: null,
  closest: selector => selector.includes('[class*="card"]') ? card : null
};
const irrelevantTarget = { nodeType: 1, parentElement: null, closest: () => null };
const addedProduct = {
  nodeType: 1,
  matches: () => false,
  querySelector: selector => selector.includes("/products/") ? productLink : null
};
const delivered = [];
const target = {};
const observer = observerApi.observe({
  target,
  locationRef: { pathname: "/" },
  onRelevantMutations: (records, metrics) => delivered.push({ records, metrics })
});
assert.equal(observedTarget, target, "documentElement相当のtargetを監視する");
assert.deepEqual(Object.keys(observedOptions), ["childList", "subtree", "characterData", "attributes", "attributeFilter"],
  "Observerオプションの構造を固定する");
assert.equal(observedOptions.childList, true);
assert.equal(observedOptions.subtree, true);
assert.equal(observedOptions.characterData, true);
assert.equal(observedOptions.attributes, true);
assert.deepEqual(Array.from(observedOptions.attributeFilter),
  ["disabled", "aria-disabled", "class", "data-available", "data-stock", "src", "href"]);

observerCallback([{ type: "attributes", target: productTarget, addedNodes: [] }]);
assert.equal(delivered.length, 1, "商品カード配下の変更を通知する");
assert.equal(delivered[0].metrics.recordCount, 1, "Observer callback内のrecord数を計測する");
assert.equal(delivered[0].metrics.targetCount, 1, "変更対象target数を計測する");
assert.equal(delivered[0].metrics.addedNodeCount, 0, "追加ノード数を計測する");
assert.ok(Number.isFinite(delivered[0].metrics.observedAt), "Observer発火時刻を記録する");
observerCallback([{ type: "attributes", target: irrelevantTarget, addedNodes: [] }]);
assert.equal(delivered.length, 1, "商品に関係しない変更は通知しない");
observerCallback([{ type: "childList", target: irrelevantTarget, addedNodes: [addedProduct] }]);
assert.equal(delivered.length, 2, "追加ノード内の商品リンクを通知する");
assert.equal(delivered[1].metrics.targetCount, 1);
assert.equal(delivered[1].metrics.addedNodeCount, 1, "追加ノード数を通知する");
assert.equal(observerApi.isRelevantMutation(
  { type: "attributes", target: irrelevantTarget, addedNodes: [] }, { pathname: "/products/example" }), false,
  "商品ページでも無関係なDOM変更を除外する");
const productForm = {};
const formTarget = {
  nodeType: 1,
  closest: selector => selector.includes('form[action*="/cart/add"]') ? productForm : null
};
assert.equal(observerApi.isRelevantMutation(
  { type: "attributes", target: formTarget, addedNodes: [] }, { pathname: "/products/example" }), true,
  "商品ページのカートフォーム変更を監視対象にする");
assert.equal(typeof observer.disconnect, "function", "呼び出し元が監視を停止できる");
observer.disconnect();
assert.equal(disconnectCalled, true, "disconnectを元のObserverへ委譲する");

const frames = [];
let frameCalls = 0;
const schedulerContext = vm.createContext({});
vm.runInContext(schedulerSource, schedulerContext);
const schedulerApi = schedulerContext.MellojoyDomScanScheduler;
const scheduler = schedulerApi.createFrameScheduler({
  requestFrameFn: callback => frames.push(callback),
  onFrame: () => { frameCalls += 1; }
});
assert.equal(scheduler.schedule(), true, "最初のスキャン予約を受け付ける");
assert.equal(scheduler.schedule(), false, "同一フレーム内の重複予約をまとめる");
assert.equal(frames.length, 1, "requestAnimationFrameは1回だけ登録する");
assert.equal(scheduler.isQueued(), true, "フレーム実行前は予約中");
frames.shift()();
assert.equal(frameCalls, 1, "予約されたスキャン処理を1回実行する");
assert.equal(scheduler.isQueued(), false, "実行後に予約状態を解除する");
assert.equal(scheduler.schedule(), true, "実行後は次のスキャンを予約できる");
frames.shift()();
assert.equal(frameCalls, 2, "次フレームのスキャンを実行する");

const throwingScheduler = schedulerApi.createFrameScheduler({
  requestFrameFn: callback => frames.push(callback),
  onFrame: () => { throw new Error("expected test error"); }
});
throwingScheduler.schedule();
assert.throws(() => frames.shift()(), /expected test error/, "スキャン例外を呼び出し元へ伝播する");
assert.equal(throwingScheduler.isQueued(), false, "例外発生時も予約状態を解除する");

assert.throws(() => observerApi.observe({ target, onRelevantMutations: null }), /needs|required/,
  "Observerの必須引数不足を拒否する");
assert.throws(() => schedulerApi.createFrameScheduler({ onFrame: null }), /needs|required/,
  "Schedulerの必須引数不足を拒否する");

console.log("DOM MutationObserver・スキャン予約テスト: PASS");
console.log("商品カード・追加リンク・商品フォーム・無関係DOM・監視属性・disconnectを確認");
console.log("requestAnimationFrameの同一フレーム重複抑制・例外後の再予約を確認");
console.log("オフライン実行: 実ショップ・カート・Checkout・決済には接続していません。");
