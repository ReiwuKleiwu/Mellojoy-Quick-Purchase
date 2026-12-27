import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const source = fs.readFileSync("extension/background.js", "utf8");
const purchaseSessionQueueUtilsSource = fs.readFileSync("extension/purchase-session-queue-utils.js", "utf8");
const cartAddUncertaintyUtilsSource = fs.readFileSync("extension/cart-add-uncertainty-utils.js", "utf8");
const contentSource = fs.readFileSync("extension/content.js", "utf8");
const discoveryUtilsSource = fs.readFileSync("extension/discovery-utils.js", "utf8");
const thumbnailUtilsSource = fs.readFileSync("extension/thumbnail-utils.js", "utf8");
const detectionDecisionSource = fs.readFileSync("extension/background-detection-decision-utils.js", "utf8");
const start = source.indexOf("async function handleDetections(");
const end = source.indexOf("\nchrome.runtime.onMessage.addListener", start);
assert.ok(start >= 0 && end > start, "本番の検知処理を抽出できる");
const handlerSource = source.slice(start, end);
assert.ok(detectionDecisionSource.includes("message.preflightRetryEligible !== true") &&
  detectionDecisionSource.includes("message.cartAddAttempted !== false") &&
  source.includes("isPreflightRetryMessageEligible") &&
  source.includes("canReevaluatePreflightSession") &&
  source.includes("uncertaintyState[globalThis.MellojoyCartAddUncertaintyUtils.STORAGE_KEY]"),
  "Background uses shared guards to validate every candidate failure and the absence of a Cart Add attempt lock");
assert.ok(source.includes("const canReevaluatePreflight = soldOutRecheck || globalThis.MellojoyBackgroundDetectionDecisionUtils") &&
  source.includes("canReevaluatePreflightSession(purchaseSession, sender.tab.id, cartAddAttemptLock, 2)") &&
  detectionDecisionSource.includes("!cartAddAttemptLock") &&
  detectionDecisionSource.includes("Number(purchaseSession.preflightRetryCount || 0) < Math.max(0, Number(maxRetries) || 0)") &&
  source.includes('expectedStatuses: canReevaluatePreflight ? ["stopped"] : ["idle"]'),
  "late candidate retry requires stopped same-tab session, no uncertainty lock, and bounded retry count");
assert.ok(contentSource.includes("if (!monitorControl.getState().detectionOnlyMode) void probeAjaxProduct(items, request.generation);"),
  "検知のみモードでは診断用Product JSON取得も抑止する");
assert.ok(contentSource.includes('chrome.storage.local.get(["enabled", "monitorStart", "monitorEnd", "replenishTime", "purchaseSession", "detectionOnlyMode", "directBuyEnabled", "prioritySlots"])'),
  "The content script reads the detection-only setting");
assert.ok(!contentSource.includes('message?.type === "START_PURCHASE"') &&
  !contentSource.includes("async function startPurchase(") &&
  !source.includes('decision.kind === "legacy-start"'),
  "旧式の単品DOM購入開始経路はBackground / Content Scriptの両方から削除する");
assert.ok(detectionDecisionSource.includes('return { kind: "legacy-stop" }'),
  "旧バージョンのopening-product sessionは安全停止する");
assert.ok(/message\?\.type === "START_BATCH_PURCHASE" && sender\?\.id === chrome\.runtime\.id &&\s*!monitorControl\.getState\(\)\.detectionOnlyMode/.test(contentSource),
  "検知のみモード中は同一拡張Backgroundからの一括購入開始メッセージも受け付けない");
assert.ok(contentSource.includes('message?.type === "GO_TO_CHECKOUT" && !monitorControl.getState().detectionOnlyMode'),
  "検知のみモード中はチェックアウト遷移メッセージを受け付けない");
assert.ok(contentSource.includes("rejectedCandidates.length === candidates.length") &&
  contentSource.includes("preflightRetryEligible") &&
  contentSource.includes("cartAddAttempted: addAttempted"),
  "後続候補の再評価は全候補が安全なpreflight失敗かつCart Add未実行の場合だけ許可する");

function harness(detectionOnlyMode, purchaseSession = { status: "idle" }, extraState = {}) {
  const state = {
    enabled: true,
    detectionOnlyMode,
    dailyConfirmedDate: "2026-12-04",
    monitorStart: "11:55",
    monitorOwnerTabId: 7,
    candidates: [
      { code: "A018", name: "クラウドフロストドーナツ" },
      { code: "A021", name: "癒しの猫爪" },
      { code: "A029", name: "カップケーキか？" }
    ],
    prioritySlots: ["A018", "A021", "A029"],
    lastDetections: {},
    discoveredProducts: [],
    deletedDiscoveries: [],
    purchaseSession,
    cartAddAttemptLock: null,
    ...extraState
  };
  const sent = [], logs = [], metrics = [];
  const context = {
    URL,
    crypto: { randomUUID: () => "test-purchase-session-id" },
    detectionDecisionAuditFingerprints: new Set(),
    chrome: {
      runtime: { getManifest: () => ({ version: "0.1.11" }) },
      storage: { local: {
        get: async () => ({ ...state }),
        set: async values => Object.assign(state, values)
      }},
      tabs: { sendMessage: async (tabId, message) => { sent.push({ tabId, message }); } }
    },
    japanDate: () => "2026-12-04",
    japanClock: () => "12:00:00",
    isAllowedDetectionSender: () => true,
    normalizeMatchText: value => String(value || "").normalize("NFKC").toLocaleLowerCase("ja").replace(/[\\s　·・‐‑–—]+/g, ""),
    addCommunicationLog: entry => { logs.push(entry); return Promise.resolve(); },
    addPerformanceMetric: entry => { metrics.push(entry); return Promise.resolve(); },
    notify: async () => {},
    Date, String, Number, Map, Set, Array, Object, Promise
  };
  vm.runInNewContext(purchaseSessionQueueUtilsSource, context, { filename: "purchase-session-queue-utils.js" });
  vm.runInNewContext(cartAddUncertaintyUtilsSource, context, { filename: "cart-add-uncertainty-utils.js" });
  context.purchaseQueue = context.MellojoyPurchaseSessionQueueUtils.createSerialQueue();
  context.purchaseSessionStore = context.MellojoyPurchaseSessionQueueUtils.createPurchaseSessionStore({
    queue: context.purchaseQueue, storage: context.chrome.storage.local
  });
  vm.runInNewContext(discoveryUtilsSource, context, { filename: "discovery-utils.js" });
  vm.runInNewContext(thumbnailUtilsSource, context, { filename: "thumbnail-utils.js" });
  vm.runInNewContext(detectionDecisionSource, context, { filename: "background-detection-decision-utils.js" });
  vm.runInNewContext(fs.readFileSync("extension/monitor-window-utils.js", "utf8"), context, { filename: "monitor-window-utils.js" });
  context.monitorWindowUtils = context.MellojoyMonitorWindowUtils;
  context.loadMonitorWindow = async () => context.monitorWindowUtils.normalizeWindow(state);
  vm.runInNewContext(handlerSource, context);
  return { state, sent, logs, metrics, run: context.handleDetections,
    decisionUtils: context.MellojoyBackgroundDetectionDecisionUtils };
}

const items = [
  { code: "A018", name: "クラウドフロストドーナツ", url: "https://www.mellojoyjapan.com/products/a018", state: "available" },
  { code: "A021", name: "癒しの猫爪", url: "https://www.mellojoyjapan.com/products/a021", state: "available" },
  { code: "A029", name: "カップケーキか？", url: "https://www.mellojoyjapan.com/products/a029", state: "available" }
];
const message = {
  type: "PRODUCT_DETECTIONS",
  items,
  metrics: { source: "merged-detection", sourcePages: ["homepage", "collection"], sourceSnapshotCount: 2, mergeWindowMs: 650 }
};
const dry = harness(true);
await dry.run(message, { tab: { id: 7, url: "https://www.mellojoyjapan.com/" } });
assert.equal(dry.sent.length, 0, "検知のみモードでは商品ページ・購入処理メッセージを送信しない");
assert.equal(dry.state.purchaseSession.status, "idle", "購入セッションを開始しない");
assert.equal(dry.state.detectionTestRuns.length, 1, "検知統合テスト結果を保存する");
assert.deepEqual(Array.from(dry.state.detectionTestRuns[0].candidates, item => item.code), ["A018", "A021", "A029"],
  "トップ・一覧由来の希望商品を同じ一括候補セットとして保存する");
assert.deepEqual(Array.from(dry.state.detectionTestRuns[0].sourcePages), ["homepage", "collection"],
  "統合元の2ページを記録する");
assert.equal(dry.metrics[0].source, "detection-only-test", "性能ログにも検知のみモードを記録する");

const blockedLegacy = harness(true, { status: "opening-product", tabId: 7, code: "A018" });
await blockedLegacy.run(message, { tab: { id: 7, url: "https://www.mellojoyjapan.com/" } });
assert.equal(blockedLegacy.sent.length, 0, "検知のみモードは既存の商品ページ購入セッションも進めない");

const live = harness(false);
await live.run(message, { tab: { id: 7, url: "https://www.mellojoyjapan.com/" } });
assert.equal(live.sent.length, 1, "通常モードの購入開始メッセージ経路は維持される");
assert.equal(live.sent[0].message.type, "START_BATCH_PURCHASE", "通常モードでは従来の一括購入処理へ渡す");


const retryableStoppedSession = {
  status: "stopped", mode: "batch", sessionId: "previous-session", startedAt: 1000,
  tabId: 7, sourceUrl: "https://www.mellojoyjapan.com/",
  preflightRetryEligible: true, cartAddAttempted: false, preflightRetryCount: 0,
  batchCandidates: [{ code: "A018" }, { code: "A021" }],
  preflightAttemptedCandidateCodes: ["A018", "A021"]
};
const lateCandidate = harness(false, retryableStoppedSession);
await lateCandidate.run(message, { tab: { id: 7, url: "https://www.mellojoyjapan.com/" } });
assert.equal(lateCandidate.sent.length, 1, "Cart Add未実行のpreflight失敗後は未試行の優先候補を再評価する");
assert.equal(lateCandidate.sent[0].message.type, "START_BATCH_PURCHASE");
assert.deepEqual(Array.from(lateCandidate.sent[0].message.candidates, item => item.code), ["A029"],
  "前回試行済みA018/A021は除外し、後から検知したA029だけを再評価する");
assert.equal(lateCandidate.state.purchaseSession.status, "adding-to-cart");
assert.equal(lateCandidate.state.purchaseSession.preflightRetryCount, 1);
assert.deepEqual(Array.from(lateCandidate.state.purchaseSession.preflightAttemptedCandidateCodes), ["A018", "A021", "A029"]);
assert.equal(lateCandidate.state.purchaseSession.preflightRetrySourceSessionId, "previous-session");
assert.equal(lateCandidate.metrics.some(item => item.source === "late-priority-candidate-re-evaluation"), true,
  "後続候補再評価を性能ログへ記録する");

const retryBlockedByLock = harness(false, retryableStoppedSession, {
  cartAddAttemptLock: { attemptId: "uncertain-attempt", sessionId: "previous-session" }
});
await retryBlockedByLock.run(message, { tab: { id: 7, url: "https://www.mellojoyjapan.com/" } });
assert.equal(retryBlockedByLock.sent.length, 0, "Cart Add uncertainty lockがある場合は再評価しない");

const retryBlockedByManualCancel = harness(false, {
  ...retryableStoppedSession, preflightRetryEligible: false
});
await retryBlockedByManualCancel.run(message, { tab: { id: 7, url: "https://www.mellojoyjapan.com/" } });
assert.equal(retryBlockedByManualCancel.sent.length, 0, "手動キャンセル等の非retryable停止から再開しない");

const retryBlockedAfterPost = harness(false, {
  ...retryableStoppedSession, cartAddAttempted: true
});
await retryBlockedAfterPost.run(message, { tab: { id: 7, url: "https://www.mellojoyjapan.com/" } });
assert.equal(retryBlockedAfterPost.sent.length, 0, "Cart Add開始後は後続候補を追加しない");

const retryBlockedOnOtherTab = harness(false, retryableStoppedSession);
await retryBlockedOnOtherTab.run(message, { tab: { id: 8, url: "https://www.mellojoyjapan.com/" } });
assert.equal(retryBlockedOnOtherTab.sent.length, 0, "別タブからは再評価しない");

const retryBlockedAtLimit = harness(false, {
  ...retryableStoppedSession, preflightRetryCount: 2
});
await retryBlockedAtLimit.run(message, { tab: { id: 7, url: "https://www.mellojoyjapan.com/" } });
assert.equal(retryBlockedAtLimit.sent.length, 0, "再評価は最大2回に制限する");

const retryNoNewCandidates = harness(false, {
  ...retryableStoppedSession,
  preflightAttemptedCandidateCodes: ["A018", "A021", "A029"],
  batchCandidates: [{ code: "A018" }, { code: "A021" }, { code: "A029" }]
});
await retryNoNewCandidates.run(message, { tab: { id: 7, url: "https://www.mellojoyjapan.com/" } });
assert.equal(retryNoNewCandidates.sent.length, 0, "既に全優先候補を試行済みなら再評価しない");


const eligibilityHarness = harness(false);
const retryResultSession = {
  status: "adding-to-cart", mode: "batch", sessionId: "session-x", startedAt: 1000,
  tabId: 7, cartAddAttempted: false,
  batchCandidates: [{ code: "A018" }, { code: "A021" }]
};
const retryResultMessage = {
  status: "stopped", preflightRetryEligible: true, cartAddAttempted: false,
  preflightFailureKinds: [
    { code: "A018", failureKind: "product-data-unavailable" },
    { code: "A021", failureKind: "availability-unknown" }
  ]
};
assert.equal(eligibilityHarness.decisionUtils.isPreflightRetryMessageEligible(
  retryResultSession, retryResultMessage, null), true,
  "全候補の取得不能・在庫不明だけならCart Add前の再評価を許可する");
assert.equal(eligibilityHarness.decisionUtils.isPreflightRetryMessageEligible(
  retryResultSession, { ...retryResultMessage, preflightFailureKinds: [
    { code: "A018", failureKind: "product-data-unavailable" },
    { code: "A021", failureKind: "variant-id-mismatch" }
  ] }, null), false,
  "Variant ID不一致が混ざる場合は再評価を許可しない");
assert.equal(eligibilityHarness.decisionUtils.isPreflightRetryMessageEligible(
  retryResultSession, retryResultMessage, { attemptId: "uncertain" }), false,
  "uncertainty lockが存在する場合は再評価を許可しない");
assert.equal(eligibilityHarness.decisionUtils.isPreflightRetryMessageEligible(
  retryResultSession, { ...retryResultMessage, cartAddAttempted: true }, null), false,
  "Cart Add開始済みなら再評価を許可しない");
assert.equal(eligibilityHarness.decisionUtils.isPreflightRetryMessageEligible(
  retryResultSession, { ...retryResultMessage, preflightFailureKinds: [{ code: "A018", failureKind: "sold-out" }] }, null), false,
  "全候補分のfailure classificationが揃わなければ再評価を許可しない");
assert.equal(eligibilityHarness.decisionUtils.canReevaluatePreflightSession(
  retryableStoppedSession, 7, null, 2), true);
assert.equal(eligibilityHarness.decisionUtils.canReevaluatePreflightSession(
  retryableStoppedSession, 8, null, 2), false);
assert.equal(eligibilityHarness.decisionUtils.canReevaluatePreflightSession(
  retryableStoppedSession, 7, { attemptId: "uncertain" }, 2), false);

console.log("検知のみモード・後続候補再評価統合テスト: PASS");
console.log("確認: 複数ページ候補保存・sourcePages記録・購入セッション未開始・background/content両側の購入開始/チェックアウト遮断・通常モード維持");
console.log("オフライン実行: 実ショップ、商品JSON、カート、注文、決済には接続していません。");
