import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync("extension/detection-dispatch-utils.js", "utf8");
const context = vm.createContext({ Map, Object, Number, String, Array, Promise, Set, RegExp, setTimeout, clearTimeout });
vm.runInContext(source, context, { timeout: 1000 });
const createController = context.MellojoyDetectionDispatchUtils.createDetectionDispatchController;
assert.equal(typeof createController, "function");

const messages = [];
const timers = new Map();
let nextTimerId = 0;
const runPendingTimer = () => {
  const entry = timers.entries().next().value;
  assert.ok(entry, "settle timer should be scheduled");
  timers.delete(entry[0]);
  entry[1]();
};
const controller = createController({
  now: () => 10_000,
  setTimeoutFn: callback => { const id = ++nextTimerId; timers.set(id, callback); return id; },
  clearTimeoutFn: id => timers.delete(id),
  sendMessage: async message => { messages.push(message); return { ok: true, ms: 2 }; },
  hasFreshDetectionSourcePair: () => true,
  mergeDetectionSnapshots: snapshots => snapshots.flatMap(snapshot => snapshot.items)
});

const base = {
  code: "A040", productTitle: "A040 Official Product", name: "A040 Official Product",
  url: "https://www.mellojoyjapan.com/products/a040", state: "available",
  isProductPage: false, imageUrl: "https://cdn.shopify.com/a040.jpg", variantName: ""
};

controller.dispatch([base], { source: "homepage", observedAt: 10_000 });
controller.dispatch([{ ...base, name: "A040 Official Product 追加済み 数量1" }],
  { source: "homepage", observedAt: 10_000 });
runPendingTimer();
assert.equal(messages.filter(message => message.type === "PRODUCT_DETECTIONS").length, 1,
  "商品identityが同じなら操作UI文言だけの変化で再dispatchしない");

controller.dispatch([{ ...base, state: "sold-out" }], { source: "homepage", observedAt: 10_000 });
runPendingTimer();
const detections = messages.filter(message => message.type === "PRODUCT_DETECTIONS");
assert.equal(detections.length, 2, "実際の在庫状態変化はdispatchする");
assert.equal(detections[1].items[0].state, "sold-out");
assert.equal(detections[1].metrics.duplicateSuppressedCount, 1,
  "抑止した重複件数を次回dispatch metricsへ含める");
assert.equal(detections[1].metrics.detectionDispatchAttemptCount, 2,
  "重複抑止された試行もdispatch attempt数へ含める");

await Promise.resolve();
await Promise.resolve();
assert.ok(messages.some(message => message.type === "PERFORMANCE_METRICS"),
  "dispatch後のperformance metricsをBackgroundへ送信する");
controller.reset();
controller.dispatch([base], { source: "homepage", observedAt: 10_000 });
assert.equal(messages.filter(message => message.type === "PRODUCT_DETECTIONS").length, 3,
  "reset後は新しい監視世代として同一商品を再dispatchできる");

// A product that newly appears on the collection page is reported at once, without the settle time.
{
  const sent = [], pending = new Map();
  let id = 0;
  const fast = createController({
    now: () => 10_000,
    setTimeoutFn: callback => { pending.set(++id, callback); return id; },
    clearTimeoutFn: timer => pending.delete(timer),
    sendMessage: async message => { if (message.type === "PRODUCT_DETECTIONS") sent.push(message); return { ok: false }; },
    hasFreshDetectionSourcePair: snapshots => new Set(snapshots.map(item => item.source)).size === 2,
    mergeDetectionSnapshots: snapshots => snapshots.flatMap(snapshot => snapshot.items)
  });
  const collection = { source: "collection-html", observedAt: 10_000 };
  const soldOut = { ...base, state: "sold-out" };
  fast.dispatch([soldOut], { source: "homepage", observedAt: 10_000 });
  fast.dispatch([soldOut], collection);
  assert.equal(sent.length, 1, "the first pair of pages is reported as before");
  fast.dispatch([soldOut], collection);
  assert.equal(pending.size, 1, "an unchanged collection page keeps the settle time");
  const restocked = { ...base, code: "Z001", state: "unknown", url: "https://www.mellojoyjapan.com/products/z001" };
  fast.dispatch([soldOut, restocked], collection);
  assert.equal(sent.length, 2, "a new product on the collection page is sent immediately");
  assert.ok(sent[1].items.some(item => item.code === "Z001"));
  assert.equal(sent[1].metrics.mergeWindowMs, 0);
  assert.equal(pending.size, 0, "the waiting timer is replaced, so nothing is sent twice");
  fast.dispatch([base, restocked], collection);
  assert.equal(sent.length, 3, "sold out to available on the collection page is sent immediately");
  fast.dispatch([restocked, { ...base, code: "A035" }], { source: "homepage", observedAt: 10_000 });
  assert.equal(sent.length, 3, "a home page change still waits for the more complete collection page");
}

console.log("Detection dispatch controller tests: PASS");
console.log("UI-only text suppression / stock-state change dispatch / duplicate metrics / reset verified offline.");
console.log("実ショップ通信・カート・Checkout・注文・決済なし。")
