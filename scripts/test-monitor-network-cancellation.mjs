import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const utility = fs.readFileSync("extension/monitor-network-utils.js", "utf8");
const content = fs.readFileSync("extension/content.js", "utf8");
const manifest = JSON.parse(fs.readFileSync("extension/manifest.json", "utf8"));
const context = vm.createContext({ AbortController });
vm.runInContext(utility, context, { timeout: 1000 });
const gate = context.MellojoyMonitorNetwork.createRequestGate();
const homepage = gate.begin(), collection = gate.begin();
assert.equal(gate.getActiveCount(), 2, "トップページ・商品一覧の2通信を追跡する");
assert.equal(homepage.isCurrent(), true, "開始直後の要求は有効");
const oldGeneration = homepage.generation;
gate.invalidate();
assert.equal(homepage.controller.signal.aborted, true, "監視停止時にトップページ通信を中断");
assert.equal(collection.controller.signal.aborted, true, "監視停止時に商品一覧通信を中断");
assert.equal(homepage.isInvalidated(), true, "停止前の要求を古い世代として扱う");
assert.equal(homepage.isCurrent(), false, "古い要求は検知処理へ進めない");
assert.equal(gate.begin(oldGeneration), null, "古い世代から補助通信を開始できない");
assert.equal(gate.getActiveCount(), 0, "中断した要求を追跡対象から除く");
const fresh = gate.begin();
assert.equal(fresh.isCurrent(), true, "次の監視世代は新規に開始できる");
assert.notEqual(fresh.generation, oldGeneration, "監視再開時は世代が更新される");
fresh.finish(); gate.invalidate();
assert.equal(fresh.controller.signal.aborted, false, "完了済み要求には後続の停止を伝播しない");
const timeoutRequest = gate.begin();
timeoutRequest.controller.abort();
assert.equal(timeoutRequest.isInvalidated(), false, "個別タイムアウトは監視停止と区別する");
assert.equal(timeoutRequest.isCurrent(), true, "個別タイムアウトを監視世代全体の停止にしない");
timeoutRequest.finish();

// Delayed responses from two in-flight monitor requests may arrive after stop + restart.
// They must neither update page state nor be counted as communication failures.
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};
const delayedHomepage = deferred();
const delayedCollection = deferred();
const oldHomepageRequest = gate.begin();
const oldCollectionRequest = gate.begin();
let acceptedResponses = [];
let communicationFailureCount = 0;
const consumeDelayed = async (request, pending) => {
  try {
    const value = await pending.promise;
    if (request.isCurrent()) acceptedResponses.push(value);
  } catch (error) {
    if (!request.isInvalidated()) communicationFailureCount += 1;
  } finally {
    request.finish();
  }
};
const oldHomepageTask = consumeDelayed(oldHomepageRequest, delayedHomepage);
const oldCollectionTask = consumeDelayed(oldCollectionRequest, delayedCollection);
assert.equal(gate.getActiveCount(), 2, "トップ・一覧の遅延通信を同時に追跡する");
const stoppedGeneration = gate.invalidate();
assert.equal(oldHomepageRequest.controller.signal.aborted, true, "停止時に遅延トップ通信をAbortする");
assert.equal(oldCollectionRequest.controller.signal.aborted, true, "停止時に遅延一覧通信をAbortする");
const restartedRequest = gate.begin();
assert.equal(restartedRequest.generation, stoppedGeneration, "再開後は新しい監視世代を使う");
delayedHomepage.resolve({ page: "homepage", result: "stale-success" });
delayedCollection.reject(new Error("late network failure after stop"));
await Promise.all([oldHomepageTask, oldCollectionTask]);
assert.deepEqual(acceptedResponses, [], "再開後に到着した旧世代の成功応答も破棄する");
assert.equal(communicationFailureCount, 0, "停止済み世代の遅延失敗を通信障害として数えない");
assert.equal(restartedRequest.isCurrent(), true, "旧応答の到着で再開後の監視世代を無効化しない");
restartedRequest.finish();

const liveFailureRequest = gate.begin();
try {
  await Promise.reject(new Error("temporary network failure"));
} catch (error) {
  if (!liveFailureRequest.isInvalidated()) communicationFailureCount += 1;
}
assert.equal(communicationFailureCount, 1, "再開後の有効な通信失敗は障害回数へ加算する");
const failurePolicy = context.MellojoyMonitorNetwork.pollingFailureDecision(
  new Error("temporary network failure"), communicationFailureCount
);
assert.equal(failurePolicy.stop, false, "再開後の単発通信失敗では監視を停止しない");
assert.equal(failurePolicy.delayMs, 1000, "再開後の単発通信失敗は1秒後に再試行する");
liveFailureRequest.finish();

const freshResponseRequest = gate.begin();
if (freshResponseRequest.isCurrent()) acceptedResponses.push({ page: "homepage", result: "fresh-success" });
assert.deepEqual(acceptedResponses, [{ page: "homepage", result: "fresh-success" }],
  "再開後の新しい監視世代の応答だけを反映する");
freshResponseRequest.finish();

const scripts = manifest.content_scripts.find(entry => entry.js.includes("content.js")).js;
assert.ok(scripts.indexOf("monitor-network-utils.js") < scripts.indexOf("content.js"), "監視ユーティリティを先に読み込む");
for (const [fn,next] of [["async function pollOfficialPage()","async function pollComparisonCollection()"],["async function pollComparisonCollection()",'chrome.storage.local.get(["enabled"']]) {
 const start=content.indexOf(fn),end=content.indexOf(next,start+fn.length),body=content.slice(start,end);
 assert.ok(start>=0&&end>start&&body.includes("monitorRequestGate.begin()"),fn+"が監視世代に参加する");
 assert.ok(body.includes("isMonitorRequestCurrent(request)"),fn+"がawait後に古い応答を破棄する");
 assert.ok(body.includes("if (request.isInvalidated()) return;") || (fn === "async function pollComparisonCollection()" && body.includes("collectionPollStopped || request.isInvalidated()")),fn+"の中断を通信失敗に数えない");
}
assert.ok(content.includes("probeAjaxProduct(items, request.generation)"),"一覧由来の補助JSON診断へ世代を引き継ぐ");
assert.ok(content.includes("if (!isMonitorRequestCurrent(request)) return;"),"補助JSON診断もawait後に状態を再確認する");
assert.ok(content.includes('message?.type === "START_BATCH_PURCHASE"')&&content.includes("invalidateMonitorRequests();"),"購入開始時に監視通信を中断する");
console.log("監視通信キャンセル: PASS（世代無効化・並行通信中断・古い応答破棄・タイムアウト分離・遅延応答後の再開）");
console.log("オフライン実行: 実ショップ・カート・注文・決済には接続していません。");
