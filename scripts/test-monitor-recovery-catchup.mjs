import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const sandbox = { globalThis: null };
sandbox.globalThis = sandbox;
const sources = [
  "extension/monitor-network-utils.js",
  "extension/monitor-polling-state-utils.js",
  "extension/detection-aggregation-utils.js",
  "extension/detection-dispatch-utils.js"
].map(path => fs.readFileSync(path, "utf8")).join("\n");
vm.runInNewContext(sources, sandbox);

let now = 10000;
const messages = [];
const timers = new Map();
let timerId = 0;
const setTimeoutFn = callback => { const id = ++timerId; timers.set(id, callback); return id; };
const clearTimeoutFn = id => timers.delete(id);
const homepagePoll = sandbox.MellojoyPollingStateUtils.createPollingState();
const collectionPoll = sandbox.MellojoyPollingStateUtils.createPollingState();

for (const poll of [homepagePoll, collectionPoll]) {
  assert.equal(poll.tryStart(now), true, "障害発生時のpollを開始できる");
  const error = Object.assign(new Error("HTTP 500"), { httpStatus: 500, retryableServerError: true });
  const decision = poll.onFailure(error, now, sandbox.MellojoyMonitorNetwork.pollingFailureDecision);
  assert.equal(decision.stop, false, "HTTP 500では監視を停止しない");
  assert.equal(decision.delayMs, 1000, "最初の再試行は1秒後");
  poll.finish();
}
now += 1000;
for (const poll of [homepagePoll, collectionPoll]) {
  assert.equal(poll.tryStart(now), true, "再試行時刻にpollを再開する");
  poll.onSuccess(now);
  poll.finish();
  assert.equal(poll.getFailureCount(), 0, "復旧成功で連続失敗数をリセットする");
}

const dispatcher = sandbox.MellojoyDetectionDispatchUtils.createDetectionDispatchController({
  now: () => now,
  setTimeoutFn,
  clearTimeoutFn,
  sendMessage: message => { messages.push(message); return Promise.resolve({ ok: true, ms: 0 }); },
  hasFreshDetectionSourcePair: sandbox.MellojoyDetectionAggregationUtils.hasFreshDetectionSourcePair,
  mergeDetectionSnapshots: sandbox.MellojoyDetectionAggregationUtils.mergeDetectionSnapshots
});
const existing = { code: "A001", productTitle: "Existing", url: "https://www.mellojoyjapan.com/products/a001", state: "sold-out" };
const newlyPublished = { code: "Z103-1", productTitle: "New release", url: "https://www.mellojoyjapan.com/products/z103-1", state: "unknown" };

// After the 500 outage, each successful poll supplies the current complete page snapshot.
// The new release exists in the recovered collection response even though it did not exist
// in the last successful pre-outage snapshot.
dispatcher.dispatch([existing], { source: "poll-html", observedAt: now });
dispatcher.dispatch([existing, newlyPublished], { source: "collection-html", observedAt: now });
const detection = messages.find(message => message.type === "PRODUCT_DETECTIONS");
assert.ok(detection, "復旧後のページ全件スナップショットから検知通知を作る");
assert.ok(detection.items.some(item => item.code === "Z103-1"),
  "障害中に公開された新商品を復旧後の最新一覧から取りこぼさない");
assert.equal(detection.items.find(item => item.code === "Z103-1").state, "unknown",
  "catch-up検知はDOM状態だけで購入可否を確定しない");
assert.equal(messages.some(message => /CART|ORDER|CHECKOUT/.test(message.type || "")), false,
  "このテストはカート・注文・決済処理を実行しない");

console.log("Monitor recovery catch-up tests: PASS");
console.log("HTTP 500 -> retry -> HTTP 200 current snapshots -> newly published product detected offline.");
