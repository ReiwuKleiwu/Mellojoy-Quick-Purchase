import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const source = fs.readFileSync("extension/background.js", "utf8");
const purchaseSessionQueueUtilsSource = fs.readFileSync("extension/purchase-session-queue-utils.js", "utf8");
const cartAddUncertaintyUtilsSource = fs.readFileSync("extension/cart-add-uncertainty-utils.js", "utf8");
const contentSource = fs.readFileSync("extension/content.js", "utf8");
const discoveryUtilsSource = fs.readFileSync("extension/discovery-utils.js", "utf8");
const detectionDecisionSource = fs.readFileSync("extension/background-detection-decision-utils.js", "utf8");
const start = source.indexOf("async function handleDetections(");
const end = source.indexOf("\nchrome.runtime.onMessage.addListener", start);
assert.ok(start >= 0 && end > start, "本番の検知処理を抽出できる");
const handlerSource = source.slice(start, end);
assert.ok(contentSource.includes("if (!monitorControl.getState().detectionOnlyMode) void probeAjaxProduct(items, request.generation);"),
  "検知のみモードでは診断用Product JSON取得も抑止する");
assert.ok(contentSource.includes('chrome.storage.local.get(["enabled", "monitorStart", "purchaseSession", "detectionOnlyMode", "prioritySlots"])'),
  "content scriptが検知のみモード設定を読み込む");
assert.ok(contentSource.includes('if (monitorControl.getState().detectionOnlyMode) throw new Error("検知のみモードでは購入処理を開始できません");'),
  "単品・一括購入関数の内部でも検知のみモードを遮断する");
assert.ok(contentSource.includes('message?.type === "START_PURCHASE" && !monitorControl.getState().detectionOnlyMode'),
  "検知のみモード中は単品購入開始メッセージを受け付けない");
assert.ok(/message\?\.type === "START_BATCH_PURCHASE" && sender\?\.id === chrome\.runtime\.id &&\s*!monitorControl\.getState\(\)\.detectionOnlyMode/.test(contentSource),
  "検知のみモード中は同一拡張Backgroundからの一括購入開始メッセージも受け付けない");
assert.ok(contentSource.includes('message?.type === "GO_TO_CHECKOUT" && !monitorControl.getState().detectionOnlyMode'),
  "検知のみモード中はチェックアウト遷移メッセージを受け付けない");

function harness(detectionOnlyMode, purchaseSession = { status: "idle" }) {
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
    purchaseSession
  };
  const sent = [], logs = [], metrics = [];
  const context = {
    URL,
    crypto: { randomUUID: () => "test-purchase-session-id" },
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
  vm.runInNewContext(detectionDecisionSource, context, { filename: "background-detection-decision-utils.js" });
  vm.runInNewContext(handlerSource, context);
  return { state, sent, logs, metrics, run: context.handleDetections };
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

console.log("検知のみモード統合テスト: PASS");
console.log("確認: 複数ページ候補保存・sourcePages記録・購入セッション未開始・background/content両側の購入開始/チェックアウト遮断・通常モード維持");
console.log("オフライン実行: 実ショップ、商品JSON、カート、注文、決済には接続していません。");
