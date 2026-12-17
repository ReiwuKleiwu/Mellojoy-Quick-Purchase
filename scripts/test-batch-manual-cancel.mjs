import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const popupHtml = (fs.readFileSync("extension/popup.html", "utf8") + fs.readFileSync("extension/control.html", "utf8"));
const popup = fs.readFileSync("extension/popup.js", "utf8");
const background = fs.readFileSync("extension/background.js", "utf8");
const contentScript = fs.readFileSync("extension/content.js", "utf8");
const batchCommunicationTest = fs.readFileSync("scripts/test-batch-communication.mjs", "utf8");

assert.match(popupHtml, /id="cancelPurchase"/, "Popupにバッチ購入キャンセル操作を置く");
assert.match(popup, /\$\("#cancelPurchase"\)\.addEventListener\("click"/, "手動キャンセル操作をclick handlerへ接続する");
assert.match(popup, /type:\s*"CANCEL_PURCHASE"/, "PopupからBackgroundへキャンセル要求を送る");
assert.match(popup, /Cancel the running batch purchase/, "キャンセル前にユーザーへ確認する");
assert.match(background, /message\?\.type\s*===\s*"CANCEL_PURCHASE"/, "Backgroundでキャンセル要求を処理する");
assert.match(background, /purchaseSessionStore\.update\(\(\) => cancelled/, "キャンセルした購入セッションをStorageへ保存する");
assert.match(contentScript, /message\?\.type\s*===\s*"CANCEL_PURCHASE"/, "BackgroundからのキャンセルmessageをContent Scriptで処理する");
assert.match(contentScript, /function cancelActiveBatchPurchase\(message\)/, "Content Scriptが実行中のバッチだけを対象にする");
assert.match(batchCommunicationTest, /manual cancellation during two pending Product JSON requests/, "二つの商品要求が進行中にキャンセルする統合fixtureを持つ");

function between(source, start, end, label) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  assert.ok(from >= 0 && to > from, label + "を本番コードから抽出できる");
  return source.slice(from, to).trim();
}
const updateCandidateResults = between(background, "function updatePurchaseCandidateResults(", "function buildManualBatchCancellationSession(", "候補状態更新関数");
const cancellationBuilder = between(background, "function buildManualBatchCancellationSession(", "function isPurchaseResultApplicable(", "手動キャンセル状態生成");
const resultGuard = between(background, "function isPurchaseResultApplicable(", "function handleManualBatchPurchaseCancellation(", "遅延結果ガード");
const backgroundHandler = between(background, "function handleManualBatchPurchaseCancellation(", "function japanDate(", "Backgroundキャンセルハンドラ");
const contentCancel = between(contentScript, "function cancelActiveBatchPurchase(message)", "const shopifyAjaxPath =", "Content Scriptキャンセル関数");
const activeSession = {
  mode: "batch", status: "adding-to-cart", sessionId: "session-123", startedAt: 123456,
  tabId: 42, candidateResults: [
    { code: "A001", status: "verifying", stage: "variant-check" },
    { code: "A002", status: "verifying", stage: "variant-check" }
  ]
};
let session = structuredClone(activeSession);
let contentMessage = null;
let cancelAccepted = false;
const context = vm.createContext({
  Number, String, Array, Set, Date, Promise, console,
  activeBatchPurchase: {
    sessionId: activeSession.sessionId,
    sessionStartedAt: activeSession.startedAt,
    cancel: () => { cancelAccepted = true; }
  },
  purchaseQueue: { enqueue: task => task() },
  chrome: {
    storage: { local: { get: async () => ({ purchaseSession: session }) } },
    tabs: { sendMessage: async (tabId, message) => {
      assert.equal(tabId, activeSession.tabId);
      contentMessage = message;
      return { ok: vm.runInContext("cancelActiveBatchPurchase", context)(message) };
    } }
  },
  purchaseSessionStore: {
    getSessionKey: value => value.sessionId + "|" + value.startedAt,
    update: async (update, options) => {
      assert.equal(options.expectedSessionKey, activeSession.sessionId + "|" + activeSession.startedAt);
      assert.deepEqual([...options.expectedStatuses], ["adding-to-cart"]);
      session = update(session);
      return { ok: true, session };
    }
  }
});
vm.runInContext([
  updateCandidateResults,
  contentCancel,
  cancellationBuilder,
  resultGuard,
  backgroundHandler,
  "globalThis.cancelActiveBatchPurchase = cancelActiveBatchPurchase;"
].join("\n"), context);

const message = {
  tabId: activeSession.tabId, sessionId: activeSession.sessionId, sessionStartedAt: activeSession.startedAt
};
let response;
const responseReady = new Promise(resolve => {
  const accepted = vm.runInContext("handleManualBatchPurchaseCancellation", context)(message, resolve);
  assert.equal(accepted, true, "Backgroundのmessage handlerは非同期応答を維持する");
});
response = await responseReady;
assert.equal(response.ok, true, "Popupキャンセルを成功として返す");
assert.equal(cancelAccepted, true, "BackgroundがContent Scriptの実行中処理をキャンセルする");
assert.equal(contentMessage.type, "CANCEL_PURCHASE");
assert.equal(contentMessage.sessionId, activeSession.sessionId);
assert.equal(contentMessage.sessionStartedAt, activeSession.startedAt);
assert.equal(session.status, "stopped", "購入セッションを終了状態に保存する");
assert.match(session.reason, /Manual cancel/, "停止理由は手動キャンセルと明示する");
assert.ok(session.candidateResults.every(item => item.status === "stopped" && item.stage === "manual-cancel"),
  "実行中の商品ごとに手動キャンセル停止状態を保存する");

assert.equal(vm.runInContext("isPurchaseResultApplicable", context)(session, {
  status: "stopped", sessionId: activeSession.sessionId, sessionStartedAt: activeSession.startedAt
}, activeSession.tabId), false, "遅延した停止結果で手動キャンセル状態を上書きしない");
assert.equal(vm.runInContext("isPurchaseResultApplicable", context)(session, {
  status: "cart-added", sessionId: activeSession.sessionId, sessionStartedAt: activeSession.startedAt
}, activeSession.tabId), false, "遅延した成功結果で手動キャンセル状態を上書きしない");

const rejectedSession = { ...activeSession, status: "checkout-ready" };
assert.equal(vm.runInContext("buildManualBatchCancellationSession", context)(rejectedSession, message), null,
  "終了済みセッションはキャンセル対象にしない");
const wrongSessionMessage = { ...message, sessionId: "stale-session" };
assert.equal(vm.runInContext("buildManualBatchCancellationSession", context)(activeSession, wrongSessionMessage), null,
  "古いセッションIDから現在の購入をキャンセルさせない");

console.log("Batch manual cancellation integration: PASS");
console.log("検証: Popup → Background → Content Script / Storage状態保存 / 商品別停止理由 / 遅延結果ガード");
