import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const source = fs.readFileSync("extension/background.js", "utf8");
const purchaseSessionQueueUtilsSource = fs.readFileSync("extension/purchase-session-queue-utils.js", "utf8");
const cartAddUncertaintyUtilsSource = fs.readFileSync("extension/cart-add-uncertainty-utils.js", "utf8");
const performanceLogUtilsSource = fs.readFileSync("extension/performance-log-utils.js", "utf8");
const dailyMetricResetUtilsSource = fs.readFileSync("extension/daily-metric-reset-utils.js", "utf8");
const productJsonSnapshotUtilsSource = fs.readFileSync("extension/product-json-snapshot-utils.js", "utf8");
const discoveryUtilsSource = fs.readFileSync("extension/discovery-utils.js", "utf8");
const thumbnailUtilsSource = fs.readFileSync("extension/thumbnail-utils.js", "utf8");
const productJsonCollectionUtilsSource = fs.readFileSync("extension/product-json-collection-utils.js", "utf8");
const productJsonCollectionAlarmUtilsSource = fs.readFileSync("extension/product-json-collection-alarm-utils.js", "utf8");
const productPageHtmlUtilsSource = fs.readFileSync("extension/product-page-html-utils.js", "utf8");
const cartValidationUtilsSource = fs.readFileSync("extension/cart-validation-utils.js", "utf8");
const discordWebhookUtilsSource = fs.readFileSync("extension/discord-webhook-utils.js", "utf8");
const checkoutNavigationTraceUtilsSource = fs.readFileSync("extension/checkout-navigation-trace-utils.js", "utf8");
const checkoutTimingUtilsSource = fs.readFileSync("extension/checkout-timing-utils.js", "utf8");
const purchaseFlowTimingUtilsSource = fs.readFileSync("extension/purchase-flow-timing-utils.js", "utf8");
const backgroundDetectionDecisionUtilsSource = fs.readFileSync("extension/background-detection-decision-utils.js", "utf8");
const backgroundMonitorOwnershipUtilsSource = fs.readFileSync("extension/background-monitor-ownership-utils.js", "utf8");
const ownershipContext = { URL, Number, Array, Object, String, globalThis: null };
ownershipContext.globalThis = ownershipContext;
vm.runInNewContext(backgroundMonitorOwnershipUtilsSource, ownershipContext);
const senderGate = ownershipContext.MellojoyBackgroundMonitorOwnershipUtils.isAllowedDetectionSender;
assert.equal(senderGate("https://www.mellojoyjapan.com/", 7, 7, { status: "idle" }), true, "所有者トップページの検知を許可する");


async function detect({ candidates, prioritySlots, items, discoveryKeywords = [], purchaseSession = { status: "idle" }, clock = "12:00", dailyConfirmedDate = "2026-12-02" }) {
  const state = {
    enabled: true,
    dailyConfirmedDate,
    monitorStart: "11:55",
    candidates,
    prioritySlots,
    lastDetections: {},
    discoveredProducts: [],
    discoveryKeywords,
    purchaseSession,
    monitorOwnerTabId: 7,
    communicationLogs: []
  };
  const tabUpdates = [];
  const tabMessages = [];
  const listeners = {};
  const chrome = {
    runtime: {
      onInstalled: { addListener(fn) { listeners.installed = fn; } },
      onStartup: { addListener(fn) { listeners.startup = fn; } },
      onMessage: { addListener(fn) { (listeners.messages ||= []).push(fn); listeners.message ||= fn; } },
      getURL(path) { return "chrome-extension://test/" + path; },
      getManifest() { return { version: "0.1.11" }; }
    },
    alarms: {
      onAlarm: { addListener(fn) { listeners.alarm = fn; } },
      clear: async () => true,
      create: () => {}
    },
    storage: {
      local: {
        get: async keys => {
          if (keys == null) return { ...state };
          if (Array.isArray(keys)) return Object.fromEntries(keys.map(key => [key, state[key]]));
          if (typeof keys === "string") return { [keys]: state[keys] };
          return { ...state };
        },
        set: async values => Object.assign(state, values)
      },
      onChanged: { addListener() {} }
    },
    tabs: {
      onRemoved: { addListener() {} },
      onUpdated: { addListener() {} },
      query: async () => [],
      create: async () => ({ id: 99 }),
      reload: async () => {},
      update: async (id, change) => { tabUpdates.push({ id, ...change }); },
      sendMessage: async (id, message) => { tabMessages.push({ id, message }); }
    },
    notifications: { create: async () => "notification-id" }
  };
  class FakeDateTimeFormat {
    constructor(locale, options = {}) { this.options = options; }
    format() { return this.options.hour ? clock : "2026-12-02"; }
    formatToParts() {
      return [
        { type: "year", value: "2026" },
        { type: "month", value: "12" },
        { type: "day", value: "02" }
      ];
    }
  }
  const context = {
    chrome, console, Date, URL, Map, Set, Object, Array, String, Number, Promise, setTimeout, clearTimeout,
    crypto: { randomUUID: () => "test-purchase-session-id" },
    Intl: { DateTimeFormat: FakeDateTimeFormat }
  };
  context.importScripts = (...paths) => {
    for (const path of paths) {
      if (path === "i18n-ja.js" || path === "i18n.js") {
        vm.runInNewContext(fs.readFileSync("extension/" + path, "utf8"), context, { filename: path });
      } else if (path === "background-monitor-ownership-utils.js") {
        vm.runInNewContext(backgroundMonitorOwnershipUtilsSource, context, { filename: path });
      } else if (path === "purchase-session-queue-utils.js") {
        vm.runInNewContext(purchaseSessionQueueUtilsSource, context, { filename: path });
      } else if (path === "cart-add-uncertainty-utils.js") {
        vm.runInNewContext(cartAddUncertaintyUtilsSource, context, { filename: path });
      } else if (path === "performance-log-utils.js") {
        vm.runInNewContext(performanceLogUtilsSource, context, { filename: path });
      } else if (path === "daily-metric-reset-utils.js") {
        vm.runInNewContext(dailyMetricResetUtilsSource, context, { filename: path });
      } else if (path === "product-json-snapshot-utils.js") {
        vm.runInNewContext(productJsonSnapshotUtilsSource, context, { filename: path });
      } else if (path === "discovery-utils.js") {
        vm.runInNewContext(discoveryUtilsSource, context, { filename: path });
      } else if (path === "thumbnail-utils.js") {
        vm.runInNewContext(thumbnailUtilsSource, context, { filename: path });
      } else if (path === "product-json-collection-utils.js") {
        vm.runInNewContext(productJsonCollectionUtilsSource, context, { filename: path });
      } else if (path === "product-json-collection-alarm-utils.js") {
        vm.runInNewContext(productJsonCollectionAlarmUtilsSource, context, { filename: path });
      } else if (path === "product-page-html-utils.js") {
        vm.runInNewContext(productPageHtmlUtilsSource, context, { filename: path });
      } else if (path === "cart-validation-utils.js") {
        vm.runInNewContext(cartValidationUtilsSource, context, { filename: path });
      } else if (path === "discord-webhook-utils.js") {
        vm.runInNewContext(discordWebhookUtilsSource, context, { filename: path });
      } else if (path === "run-history-utils.js") {
        vm.runInNewContext(fs.readFileSync("extension/run-history-utils.js", "utf8"), context, { filename: path });
      } else if (path === "monitor-watchdog-utils.js") {
        vm.runInNewContext(fs.readFileSync("extension/monitor-watchdog-utils.js", "utf8"), context, { filename: path });
      } else if (path === "background-detection-decision-utils.js") {
        vm.runInNewContext(backgroundDetectionDecisionUtilsSource, context, { filename: path });
      } else if (path === "checkout-navigation-trace-utils.js") {
        vm.runInNewContext(checkoutNavigationTraceUtilsSource, context, { filename: path });
      } else if (path === "checkout-timing-utils.js") {
        vm.runInNewContext(checkoutTimingUtilsSource, context, { filename: path });
      } else if (path === "wake-alarm-utils.js") {
        vm.runInNewContext(fs.readFileSync("extension/wake-alarm-utils.js", "utf8"), context, { filename: path });
      } else if (/^checkout-(?:recorder|sample)-/.test(path)) {
        vm.runInNewContext(fs.readFileSync("extension/" + path, "utf8"), context, { filename: path });
      } else if (path === "purchase-session-recovery-utils.js") {
        vm.runInNewContext(fs.readFileSync("extension/purchase-session-recovery-utils.js", "utf8"), context, { filename: path });
      } else if (path === "monitor-window-utils.js") {
        vm.runInNewContext(fs.readFileSync("extension/monitor-window-utils.js", "utf8"), context, { filename: path });
      } else if (path === "purchase-flow-timing-utils.js") {
        vm.runInNewContext(purchaseFlowTimingUtilsSource, context, { filename: path });
      } else {
        assert.fail("Service Workerが未知のファイルを読み込もうとしました: " + path);
      }
    }
  };
  vm.runInNewContext(source, context, { filename: "background.js" });
  let response;
  await new Promise(resolve => {
    const message = { type: "PRODUCT_DETECTIONS", items, sentAt: Date.now() };
    const sender = { tab: { id: 7, url: "https://www.mellojoyjapan.com/" } };
    const keepAlive = (listeners.messages || []).map(listener => listener(message, sender, value => { response = value; resolve(); })).some(value => value === true);
    assert.equal(keepAlive, true, "商品検知メッセージは非同期応答を維持する");
  });
  assert.equal(response?.ok, true, "商品検知処理が正常終了する");
  return { state, tabUpdates, tabMessages, listeners };
}

const discoveryUtilsContext = { URL };
vm.runInNewContext(discoveryUtilsSource, discoveryUtilsContext);
assert.equal(discoveryUtilsContext.MellojoyDiscoveryUtils.normalizeKeyword(" チョコ　レコード "), "チョコレコード",
  "キーワードは全角半角・空白を正規化する");
assert.equal(discoveryUtilsContext.MellojoyDiscoveryUtils.matchKeywords(
  { name: "メロジョイ チョコレコード" }, ["チョコ レコード", "桜"]
).join(","), "チョコ レコード", "正規化した商品名の部分に一致したキーワードだけを返す");
const discoveryUtils = discoveryUtilsContext.MellojoyDiscoveryUtils;
const registeredCatalog = [
  { code: "Z089", name: "チョコレコード", productUrl: "https://www.mellojoyjapan.com/products/choco-record" },
  { code: "Z090", name: "チョコレコード 限定版", productUrl: "https://www.mellojoyjapan.com/products/choco-record-limited" }
];
const sameNameDifferentUrl = { code: "", name: "チョコレコード", url: "https://www.mellojoyjapan.com/products/choco-record-new" };
const nameAssessment = discoveryUtils.assessCatalogCandidate(sameNameDifferentUrl, registeredCatalog);
assert.equal(nameAssessment.status, "possible-duplicate", "同名・別URLの商品は重複確定ではなく要確認候補に分類する");
assert.equal(nameAssessment.nameMatches.length, 1, "名称一致候補を一覧化する");
assert.equal(discoveryUtils.removeCatalogDuplicates([sameNameDifferentUrl], registeredCatalog).length, 1,
  "名称一致だけでは検知候補を自動除外しない");
const codeCollision = discoveryUtils.assessCatalogCandidate({
  code: "Z089", name: "別の新商品", url: "https://www.mellojoyjapan.com/products/other-product"
}, registeredCatalog);
assert.equal(codeCollision.status, "code-conflict", "同一コード・別URLはコード衝突として分類する");
const sameUrl = { code: "", name: "別名でも同じURL", url: "https://www.mellojoyjapan.com/products/choco-record?variant=123" };
assert.equal(discoveryUtils.assessCatalogCandidate(sameUrl, registeredCatalog).status, "already-registered",
  "同じ公式商品URLは既存商品として扱う");
assert.equal(discoveryUtils.removeCatalogDuplicates([sameUrl], registeredCatalog).length, 0,
  "公式商品URLが完全一致する候補だけを自動除外する");

const variants = [
  { code: "Z078-1", parentCode: "Z078", name: "ふわふわ肉球ミルクパフ", texture: "ねっとりヨーグルト", variantId: 780781 },
  { code: "Z078-3", parentCode: "Z078", name: "ふわふわ肉球ミルクパフ", texture: "もちもちもち", variantId: 780783 }
];
const slots = [
  { groupCode: "Z078", variantCode: "Z078-3" },
  { groupCode: "Z078", variantCode: "Z078-1" },
  { groupCode: "", variantCode: "" }
];

const wrongVariant = await detect({
  candidates: variants,
  prioritySlots: [slots[0], { groupCode: "", variantCode: "" }, { groupCode: "", variantCode: "" }],
  items: [{
    code: "Z078-1", name: "ふわふわ肉球ミルクパフ", url: "https://www.mellojoyjapan.com/products/variant-one",
    state: "available", isProductPage: false
  }]
});
assert.equal(wrongVariant.tabUpdates.length, 0, "別SKUは同じ商品名でも希望バリエーションに誤一致しない");
assert.equal(wrongVariant.state.purchaseSession.status, "idle", "別SKU検出時は購入フローを開始しない");

const parentCode = await detect({
  candidates: variants,
  prioritySlots: slots,
  items: [{
    code: "Z078", name: "ふわふわ肉球ミルクパフ", url: "https://www.mellojoyjapan.com/products/paw-puff",
    state: "available", isProductPage: false
  }]
});
assert.equal(parentCode.tabUpdates.length, 0, "一括購入では商品ページへ個別遷移しない");
assert.equal(parentCode.tabMessages[0]?.message.type, "START_BATCH_PURCHASE", "親シリーズコードを希望SKUの一括照合候補として扱う");
assert.equal(parentCode.state.purchaseSession.batchCandidates.map(item => item.code).join(","), "Z078-3,Z078-1", "親シリーズページから希望バリエーションを優先順に全件候補化する");
assert.equal(parentCode.state.purchaseSession.code, "Z078-3", "同一シリーズでは第1希望SKUを優先する");

const exactCode = await detect({
  candidates: variants,
  prioritySlots: slots,
  items: [{
    code: "Z078-3", name: "ふわふわ肉球ミルクパフ", url: "https://www.mellojoyjapan.com/products/variant-three",
    state: "available", isProductPage: false
  }]
});
assert.equal(exactCode.tabMessages[0]?.message.type, "START_BATCH_PURCHASE", "希望SKUの完全一致を一括購入処理へ渡す");
assert.equal(exactCode.state.purchaseSession.batchCandidates.map(item => item.code).join(","), "Z078-3", "一致したSKUだけを一括対象にする");
assert.equal(exactCode.state.purchaseSession.code, "Z078-3", "完全一致した希望SKUを購入セッションに保存する");

const noSku = await detect({
  candidates: variants,
  prioritySlots: slots,
  items: [{
    code: "", name: "ふわふわ肉球ミルクパフ", url: "https://www.mellojoyjapan.com/products/no-sku",
    state: "available", isProductPage: false
  }]
});
assert.equal(noSku.tabMessages[0]?.message.type, "START_BATCH_PURCHASE", "SKUが表示されない場合も商品名で候補URLを補完する");

const partialTitle = await detect({
  candidates: variants,
  prioritySlots: [{ groupCode: "Z078", variantCode: "Z078-3" }, { groupCode: "", variantCode: "" }, { groupCode: "", variantCode: "" }],
  items: [{
    code: "", name: "肉球ミルクパフ", url: "https://www.mellojoyjapan.com/products/partial-title",
    state: "available", isProductPage: false
  }]
});
assert.equal(partialTitle.tabMessages[0]?.message.type, "START_BATCH_PURCHASE",
  "公式一覧名が登録商品名の5文字以上の一部でも希望候補として検知する");
assert.equal(partialTitle.state.purchaseSession.batchCandidates[0]?.code, "Z078-3",
  "部分一致でも選択中の優先Variantだけを候補にする");

const tooShortTitle = await detect({
  candidates: variants,
  prioritySlots: [{ groupCode: "Z078", variantCode: "Z078-3" }, { groupCode: "", variantCode: "" }, { groupCode: "", variantCode: "" }],
  items: [{
    code: "", name: "肉球", url: "https://www.mellojoyjapan.com/products/too-short-title",
    state: "available", isProductPage: false
  }]
});
assert.equal(tooShortTitle.tabMessages.length, 0, "短すぎる一般語の断片では誤検知しない");

const soldOut = await detect({
  candidates: variants,
  prioritySlots: slots,
  items: [{
    code: "Z078-3", name: "ふわふわ肉球ミルクパフ", url: "https://www.mellojoyjapan.com/products/sold-out",
    state: "sold-out", isProductPage: false
  }]
});
assert.equal(soldOut.tabUpdates.length, 0, "売り切れ表示の商品も商品ページへ個別遷移しない");
assert.equal(soldOut.tabMessages.length, 0, "売り切れ表示の商品は購入用Product JSON再取得の対象にしない");
assert.equal(soldOut.state.purchaseSession.status, "idle", "明示的な売り切れ表示では購入処理を開始しない");

const unknownStock = await detect({
  candidates: variants,
  prioritySlots: slots,
  items: [{
    code: "Z078-3", name: "ふわふわ肉球ミルクパフ", url: "https://www.mellojoyjapan.com/products/unknown-stock",
    state: "unknown", isProductPage: false, detectedAt: 1760000000100, firstDetectedAt: 1760000000000
  }]
});
assert.equal(unknownStock.tabMessages[0]?.message.type, "START_BATCH_PURCHASE",
  "DOM在庫状態がunknownでも希望商品を厳格なProduct JSON preflightへ渡す");
assert.equal(unknownStock.state.purchaseSession.status, "adding-to-cart",
  "unknown状態の候補はProduct JSON preflight開始セッションを作る");
assert.equal(unknownStock.state.purchaseSession.batchCandidates[0]?.detectedState, "unknown",
  "DOM在庫状態unknownを診断情報として保持する");
assert.equal(unknownStock.state.purchaseSession.batchCandidates[0]?.inventoryDetectedAt, 1760000000000,
  "Product JSON再取得の基準はマージ完了時刻でなく最初のraw detection時刻を保持する");

// 2026-12-15実ログの優先枠パターンを再現：A041だけが第1希望、DOM在庫状態はunknown。
const a041UnknownStock = await detect({
  candidates: [{ code: "A041", name: "オー！ドーナツ", variantName: "ムースクリーム", variantId: 50556280537328 }],
  prioritySlots: [
    { groupCode: "A041", variantCode: "A041" },
    { groupCode: "", variantCode: "" },
    { groupCode: "", variantCode: "" }
  ],
  items: [{
    code: "A041", name: "Mellojoy -ムースクリーム - オー！ドーナツー",
    url: "https://www.mellojoyjapan.com/products/a041", state: "unknown", isProductPage: false
  }]
});
assert.equal(a041UnknownStock.tabMessages[0]?.message.type, "START_BATCH_PURCHASE",
  "実ログと同じA041第1希望・DOM在庫unknownでもProduct JSON preflightへ進む");

// 第1希望がA041のままなら、未選択のZ087を自動購入候補へ昇格させない。
const unselectedDetectedProduct = await detect({
  candidates: [
    { code: "A041", name: "オー！ドーナツ", variantId: 50556280537328 },
    { code: "Z087-1", parentCode: "Z087", name: "モメンドウフ", variantId: 50772836188400 }
  ],
  prioritySlots: [
    { groupCode: "A041", variantCode: "A041" },
    { groupCode: "", variantCode: "" },
    { groupCode: "", variantCode: "" }
  ],
  items: [{
    code: "Z087", name: "メロジョイモメンドウフ",
    url: "https://www.mellojoyjapan.com/products/z087", state: "unknown", isProductPage: false
  }]
});
assert.equal(unselectedDetectedProduct.state.purchaseSession.status, "idle",
  "優先枠に登録していない検知商品は自動で購入対象にしない");

const decisionAuditContext = {};
vm.runInNewContext(backgroundDetectionDecisionUtilsSource, decisionAuditContext);
const unmatchedAudit = decisionAuditContext.MellojoyBackgroundDetectionDecisionUtils.decideDetectionAction({
  candidates: [{ code: "A041", name: "オー！ドーナツ", variantId: 50556280537328 }],
  prioritySlots: [{ groupCode: "A041", variantCode: "A041" }],
  items: [{
    code: "Z087", name: "メロジョイモメンドウフ",
    url: "https://www.mellojoyjapan.com/products/z087", state: "unknown", isProductPage: false
  }]
});
assert.equal(unmatchedAudit.reasonCode, "no-selected-product-match",
  "検知した商品が優先枠と一致しない理由を診断情報へ残す");
assert.deepEqual(Array.from(unmatchedAudit.diagnostics.selectedPriorityCodes), ["A041"],
  "診断情報に実際の優先枠コードを残す");
assert.deepEqual(Array.from(unmatchedAudit.diagnostics.detectedProductCodes), ["Z087"],
  "診断情報に検知した未選択商品コードを残す");

const keywordOnlyDiscovery = await detect({
  candidates: variants,
  prioritySlots: [],
  discoveryKeywords: ["チョコ レコード", "桜"],
  items: [{
    code: "", name: "メロジョイ　チョコレコード", url: "https://www.mellojoyjapan.com/products/choco-record",
    state: "available", isProductPage: false
  }]
});
assert.equal(keywordOnlyDiscovery.state.discoveredProducts.length, 1,
  "商品コードが取得できなくても、公式商品名が自由キーワードに一致すれば検知履歴へ保存する");
assert.equal(keywordOnlyDiscovery.state.discoveredProducts[0].matchedKeywords.join(","), "チョコ レコード",
  "一致したキーワードを候補に保存する");
assert.equal(keywordOnlyDiscovery.state.purchaseSession.status, "idle",
  "自由キーワード一致だけでは購入セッションを開始しない");
assert.equal(keywordOnlyDiscovery.tabMessages.length, 0, "自由キーワード一致だけでは購入メッセージを送らない");
assert.equal(keywordOnlyDiscovery.tabUpdates.length, 0, "自由キーワード一致だけでは商品ページへ遷移しない");

const keywordMiss = await detect({
  candidates: variants,
  prioritySlots: [],
  discoveryKeywords: ["チョコレコード"],
  items: [{
    code: "", name: "メロジョイ新作ケーキ", url: "https://www.mellojoyjapan.com/products/new-cake",
    state: "available", isProductPage: false
  }]
});
assert.equal(keywordMiss.state.discoveredProducts.length, 0, "キーワードに一致しないコード未確認商品は候補に保存しない");

const keywordNonOfficial = await detect({
  candidates: variants,
  prioritySlots: [],
  discoveryKeywords: ["チョコレコード"],
  items: [{
    code: "", name: "チョコレコード", url: "https://example.com/products/choco-record",
    state: "available", isProductPage: false
  }]
});
assert.equal(keywordNonOfficial.state.discoveredProducts.length, 0, "コード未確認のキーワード候補は日本公式の商品URLに限定する");

const untrustedDetectionPayload = await detect({
  candidates: [{ code: "A041", name: "オー！ドーナツ", variantId: 50556280537328 }],
  prioritySlots: [
    { groupCode: "A041", variantCode: "A041" },
    { groupCode: "", variantCode: "" },
    { groupCode: "", variantCode: "" }
  ],
  items: [{
    code: "A041", name: "オー！ドーナツ",
    url: "https://evil.example/products/a041",
    imageUrl: "https://evil.example/track.png",
    state: "unknown", isProductPage: false
  }]
});
assert.equal(untrustedDetectionPayload.state.lastDetections.A041.url, "",
  "検知URLは公式商品URL以外をStorageへ保存しない");
assert.equal(untrustedDetectionPayload.state.discoveredProducts.length, 0,
  "公式商品URLを確認できない検知結果はDiscovery履歴へ保存しない");
assert.equal(untrustedDetectionPayload.state.candidates[0].imageUrl, undefined,
  "外部画像URLは既存候補のimageUrlへ取り込まない");

console.log("検知シナリオテストOK: 別SKU誤一致防止 / 親SKU / 完全一致 / 安全な部分一致 / 短すぎる断片の除外 / 自由キーワード / コードなし候補 / 購入処理非連動 / 優先順位 / DOM在庫unknown時のProduct JSON preflight移行");


const bothVariants = await detect({
  candidates: variants,
  prioritySlots: slots,
  items: [
    { code: "Z078-1", name: "ふわふわ肉球ミルクパフ", url: "https://www.mellojoyjapan.com/products/variant-one", state: "available", isProductPage: false },
    { code: "Z078-3", name: "ふわふわ肉球ミルクパフ", url: "https://www.mellojoyjapan.com/products/variant-three", state: "available", isProductPage: false }
  ]
});
assert.equal(bothVariants.state.purchaseSession.batchCandidates.map(item => item.code).join(","), "Z078-3,Z078-1", "複数商品が同時に出た場合は全商品を希望順位順に一括対象へ入れる");
assert.equal(bothVariants.tabMessages[0]?.message.type, "START_BATCH_PURCHASE", "複数希望を1回の一括購入処理へ渡す");

const alreadyRunning = await detect({
  candidates: variants,
  prioritySlots: slots,
  purchaseSession: { status: "adding-to-cart", code: "Z078-3", tabId: 7 },
  items: [{ code: "Z078-1", name: "ふわふわ肉球ミルクパフ", url: "https://www.mellojoyjapan.com/products/variant-one", state: "available", isProductPage: false }]
});
assert.equal(alreadyRunning.tabUpdates.length, 0, "購入処理中は別商品への二重遷移をしない");
assert.equal(alreadyRunning.tabMessages.length, 0, "購入処理中は二重の購入開始通知を送らない");

async function dispatch(harness, type, payload, tabUrl = "https://www.mellojoyjapan.com/cart") {
  let response;
  await new Promise(resolve => {
    const keepAlive = harness.listeners.message(
      { type, ...payload },
      { tab: { id: 7, url: tabUrl } },
      value => { response = value; resolve(); }
    );
    assert.equal(keepAlive, true, type + "は非同期応答を維持する");
  });
  return response;
}

const wrongCart = await detect({
  candidates: variants,
  prioritySlots: slots,
  purchaseSession: { status: "checking-cart", code: "Z078-3", parentCode: "Z078", variantName: "もちもちもち", tabId: 7 }
});
await dispatch(wrongCart, "CART_PAGE_LOADED", {
  cartData: { item_count: 1, items: [{ sku: "Z078-1", variant_id: 780781, product_title: "ふわふわ肉球ミルクパフ", variant_title: "ねっとりヨーグルト", quantity: 1 }] },
  cartFetchStatus: 200,
  cartFetchMs: 12
});
assert.equal(wrongCart.state.purchaseSession.status, "stopped", "カート内の別SKUはチェックアウトへ進めない");
assert.equal(wrongCart.tabMessages.length, 0, "別SKUのカートではチェックアウト指示を送らない");

const unexpectedCartCode = await detect({
  candidates: variants,
  prioritySlots: slots,
  purchaseSession: { status: "checking-cart", code: "Z078-3", parentCode: "Z078", variantName: "もちもちもち", tabId: 7 }
});
await dispatch(unexpectedCartCode, "CART_PAGE_LOADED", {
  cartData: { item_count: 1, items: [{ sku: "A036", variant_id: 999999, product_title: "別商品", variant_title: "通常", quantity: 1 }] },
  cartFetchStatus: 200,
  cartFetchMs: 10
});
assert.equal(unexpectedCartCode.state.purchaseSession.status, "stopped", "カート内に別商品のSKUがある場合も安全停止する");

const correctCart = await detect({
  candidates: variants,
  prioritySlots: slots,
  purchaseSession: { status: "checking-cart", code: "Z078-3", parentCode: "Z078", variantName: "もちもちもち", tabId: 7 }
});
await dispatch(correctCart, "CART_PAGE_LOADED", {
  cartData: { item_count: 1, items: [{ sku: "Z078-3", variant_id: 780783, product_title: "ふわふわ肉球ミルクパフ", variant_title: "もちもちもち", quantity: 1 }] },
  cartFetchStatus: 200,
  cartFetchMs: 9
}, "https://www.mellojoyjapan.com/cart?view=ajax");
assert.equal(correctCart.state.purchaseSession.status, "checkout-opening", "正しいSKU・商品名・触感・数量ならチェックアウトへ進む");
assert.equal(correctCart.tabMessages[0]?.message.type, "GO_TO_CHECKOUT", "正しいカート内容のときだけチェックアウト指示を送る");

const validCheckoutQuery = await detect({
  candidates: variants,
  prioritySlots: slots,
  purchaseSession: { status: "checkout-opening", code: "Z078-3", tabId: 7 }
});
await dispatch(validCheckoutQuery, "PURCHASE_RESULT", { status: "checkout-ready" }, "https://www.mellojoyjapan.com/checkouts/test?token=sample");
assert.equal(validCheckoutQuery.state.purchaseSession.status, "checkout-ready", "公式チェックアウトURLのクエリ付きURLを受け入れる");

const duplicateCartResult = await detect({
  candidates: variants,
  prioritySlots: slots,
  purchaseSession: { status: "checkout-opening", code: "Z078-3", tabId: 7 }
});
await dispatch(duplicateCartResult, "PURCHASE_RESULT", { status: "cart-added" }, "https://www.mellojoyjapan.com/products/paw-puff");
assert.equal(duplicateCartResult.tabMessages.length, 0, "重複したカート追加通知では二度目のチェックアウト指示を送らない");

console.log("購入安全テストOK: 希望順位 / 処理中の二重開始防止 / 別SKUカート停止 / 正しいカート確認 / 重複結果防止");


const secondChoice = await detect({
  candidates: variants,
  prioritySlots: [{ groupCode: "Z078", variantCode: "Z078-1" }, { groupCode: "Z078", variantCode: "Z078-3" }, { groupCode: "", variantCode: "" }],
  items: [
    { code: "Z078-1", name: "ふわふわ肉球ミルクパフ", url: "https://www.mellojoyjapan.com/products/variant-one", state: "available", isProductPage: false },
    { code: "Z078-3", name: "ふわふわ肉球ミルクパフ", url: "https://www.mellojoyjapan.com/products/variant-three", state: "available", isProductPage: false }
  ]
});
assert.equal(secondChoice.state.purchaseSession.code, "Z078-1", "希望順位を入れ替えた場合は新しい第1希望を優先する");

const onlySecondChoice = await detect({
  candidates: variants,
  prioritySlots: slots,
  items: [{ code: "Z078-1", name: "ふわふわ肉球ミルクパフ", url: "https://www.mellojoyjapan.com/products/variant-one", state: "available", isProductPage: false }]
});
assert.equal(onlySecondChoice.state.purchaseSession.code, "Z078-1", "第1希望がない場合は在庫のある第2希望を選択する");

const finalSecondBeforeEnd = await detect({
  candidates: variants,
  prioritySlots: slots,
  clock: "12:09:59",
  items: [{ code: "Z078-3", name: "ふわふわ肉球ミルクパフ", url: "https://www.mellojoyjapan.com/products/variant-three", state: "available", isProductPage: false }]
});
assert.equal(finalSecondBeforeEnd.state.purchaseSession.code, "Z078-3", "終了時刻直前の12:09:59は監視対象に含める");

const exactEnd = await detect({
  candidates: variants,
  prioritySlots: slots,
  clock: "12:10:00",
  items: [{ code: "Z078-3", name: "ふわふわ肉球ミルクパフ", url: "https://www.mellojoyjapan.com/products/variant-three", state: "available", isProductPage: false }]
});
assert.equal(exactEnd.state.purchaseSession.status, "idle", "12:10:00ちょうどに監視・購入処理を開始しない");

const emptyPriorities = await detect({
  candidates: variants,
  prioritySlots: [{ groupCode: "", variantCode: "" }, { groupCode: "", variantCode: "" }, { groupCode: "", variantCode: "" }],
  items: [{ code: "Z078-3", name: "ふわふわ肉球ミルクパフ", url: "https://www.mellojoyjapan.com/products/variant-three", state: "available", isProductPage: false }]
});
assert.equal(emptyPriorities.state.purchaseSession.status, "idle", "希望枠が空なら自動で商品を選択しない");

const invalidCandidate = await detect({
  candidates: [{ ...variants[1], status: "コード不一致" }],
  prioritySlots: [{ groupCode: "Z078", variantCode: "Z078-3" }],
  items: [{ code: "Z078-3", name: "ふわふわ肉球ミルクパフ", url: "https://www.mellojoyjapan.com/products/variant-three", state: "available", isProductPage: false }]
});
assert.equal(invalidCandidate.state.purchaseSession.status, "idle", "コード不一致として登録された商品は購入候補から除外する");

const beforeStart = await detect({
  candidates: variants,
  prioritySlots: slots,
  clock: "11:54",
  items: [{ code: "Z078-3", name: "ふわふわ肉球ミルクパフ", url: "https://www.mellojoyjapan.com/products/variant-three", state: "available", isProductPage: false }]
});
assert.equal(beforeStart.state.purchaseSession.status, "idle", "11:55より前は商品検知・購入開始をしない");

const exactProductPage = await detect({
  candidates: variants,
  prioritySlots: slots,
  items: [{ code: "Z078-3", name: "ふわふわ肉球ミルクパフ", url: "https://www.mellojoyjapan.com/products/variant-three", state: "available", isProductPage: true, variantName: "もちもちもち" }]
});
assert.equal(exactProductPage.state.purchaseSession.status, "idle", "商品ページタブから新しい一括購入を開始しない");
const legacyProductPage = await detect({
  candidates: variants,
  prioritySlots: slots,
  purchaseSession: { status: "opening-product", code: "Z078-3", tabId: 7 },
  items: [{ code: "Z078-3", name: "ふわふわ肉球ミルクパフ", url: "https://www.mellojoyjapan.com/products/variant-three", state: "available", isProductPage: true, variantName: "もちもちもち" }]
});
assert.equal(legacyProductPage.state.purchaseSession.status, "stopped", "旧バージョンから引き継いだ単品セッションは安全停止する");
assert.match(legacyProductPage.state.purchaseSession.reason, /older version/);
assert.equal(legacyProductPage.tabMessages.length, 0, "旧DOM単品購入メッセージを送信しない");


const wrongProductPage = await detect({
  candidates: variants,
  prioritySlots: [slots[0], { groupCode: "", variantCode: "" }, { groupCode: "", variantCode: "" }],
  items: [{ code: "Z078-1", name: "ふわふわ肉球ミルクパフ", url: "https://www.mellojoyjapan.com/products/variant-one", state: "available", isProductPage: true }]
});
assert.equal(wrongProductPage.state.purchaseSession.status, "idle", "商品ページの別SKUでは購入処理を開始しない");

const unknownStockProductPage = await detect({
  candidates: variants,
  prioritySlots: slots,
  items: [{ code: "Z078-3", name: "ふわふわ肉球ミルクパフ", url: "https://www.mellojoyjapan.com/products/variant-three", state: "unknown", isProductPage: true }]
});
assert.equal(unknownStockProductPage.state.purchaseSession.status, "idle", "商品ページ単独タブでは新しい監視・購入処理を開始しない");

const prematureCheckout = await detect({
  candidates: variants,
  prioritySlots: slots,
  purchaseSession: { status: "adding-to-cart", code: "Z078-3", tabId: 7 }
});
await dispatch(prematureCheckout, "PURCHASE_RESULT", { status: "checkout-ready" }, "https://www.mellojoyjapan.com/checkouts/test");
assert.equal(prematureCheckout.state.purchaseSession.status, "adding-to-cart", "カート照合前のチェックアウト通知では状態を進めない");

const cartAddedFlow = await detect({
  candidates: variants,
  prioritySlots: slots,
  purchaseSession: { status: "adding-to-cart", code: "Z078-3", variantName: "もちもちもち", tabId: 7 }
});
await dispatch(cartAddedFlow, "PURCHASE_RESULT", {
  status: "cart-added", metrics: { cartProcessMs: 40 }
}, "https://www.mellojoyjapan.com/products/paw-puff");
assert.equal(cartAddedFlow.state.purchaseSession.status, "checking-cart", "カート追加確認後はカート全体の照合へ進む");
assert.equal(cartAddedFlow.tabUpdates[0]?.url, "https://www.mellojoyjapan.com/cart", "カート追加後に公式カートページを開く");
await dispatch(cartAddedFlow, "CART_PAGE_LOADED", {
  cartData: { item_count: 1, items: [{ sku: "Z078-3", variant_id: 780783, product_title: "ふわふわ肉球ミルクパフ", variant_title: "もちもちもち", quantity: 1 }] },
  cartFetchStatus: 200,
  cartFetchMs: 7
});
assert.equal(cartAddedFlow.state.purchaseSession.status, "checkout-opening", "カート照合成功後だけチェックアウトへ進む");

const directCartNavigation = await detect({
  candidates: variants,
  prioritySlots: slots,
  purchaseSession: { status: "adding-to-cart", code: "Z078-3", variantName: "もちもちもち", tabId: 7 }
});
await dispatch(directCartNavigation, "CART_PAGE_LOADED", {
  cartData: { item_count: 1, items: [{ sku: "Z078-3", variant_id: 780783, product_title: "ふわふわ肉球ミルクパフ", variant_title: "もちもちもち", quantity: 1 }] },
  cartFetchStatus: 200,
  cartFetchMs: 7
});
assert.equal(directCartNavigation.state.purchaseSession.status, "checkout-opening", "商品追加直後にカートページへ遷移するテーマにも対応する");

const transitionRace = await detect({
  candidates: variants,
  prioritySlots: slots,
  purchaseSession: { status: "checking-cart", code: "Z078-3", variantName: "もちもちもち", tabId: 7 }
});
const correctCartSnapshot = {
  cartData: { item_count: 1, items: [{ sku: "Z078-3", variant_id: 780783, product_title: "ふわふわ肉球ミルクパフ", variant_title: "もちもちもち", quantity: 1 }] },
  cartFetchStatus: 200,
  cartFetchMs: 8
};
await Promise.all([
  dispatch(transitionRace, "CART_PAGE_LOADED", correctCartSnapshot),
  dispatch(transitionRace, "CART_PAGE_LOADED", correctCartSnapshot)
]);
assert.equal(transitionRace.state.purchaseSession.status, "checkout-opening", "同時のカート確認通知でも状態遷移は一度だけ");
assert.equal(transitionRace.tabMessages.filter(item => item.message.type === "GO_TO_CHECKOUT").length, 1, "カート照合が競合してもチェックアウト指示は一度だけ");

const wrongCartSource = await detect({
  candidates: variants,
  prioritySlots: slots,
  purchaseSession: { status: "checking-cart", code: "Z078-3", variantName: "もちもちもち", tabId: 7 }
});
await dispatch(wrongCartSource, "CART_PAGE_LOADED", {
  cartData: { item_count: 1, items: [{ sku: "Z078-3", variant_id: 780783, product_title: "ふわふわ肉球ミルクパフ", variant_title: "もちもちもち", quantity: 1 }] },
  cartFetchStatus: 200
}, "https://www.mellojoyjapan.com/products/paw-puff");
assert.equal(wrongCartSource.state.purchaseSession.status, "checking-cart", "商品ページからの偽カート通知を拒否する");

const wrongCheckoutSource = await detect({
  candidates: variants,
  prioritySlots: slots,
  purchaseSession: { status: "checkout-opening", code: "Z078-3", tabId: 7 }
});
await dispatch(wrongCheckoutSource, "PURCHASE_RESULT", { status: "checkout-ready" }, "https://www.mellojoyjapan.com/products/paw-puff");
assert.equal(wrongCheckoutSource.state.purchaseSession.status, "checkout-opening", "商品ページからの偽checkout通知を拒否する");

const duplicateDetectionCandidates = variants.map(candidate => ({ ...candidate, name: "別名の登録候補" }));
const duplicateDetection = await detect({
  candidates: duplicateDetectionCandidates,
  prioritySlots: slots,
  items: []
});
const duplicateDetectionMessage = {
  type: "PRODUCT_DETECTIONS",
  sentAt: Date.now(),
  items: [{ code: "Z078-3", name: "ふわふわ肉球ミルクパフ", url: "https://www.mellojoyjapan.com/products/variant-three", state: "available", isProductPage: false }]
};
await Promise.all([
  new Promise(resolve => duplicateDetection.listeners.message(duplicateDetectionMessage, { tab: { id: 7, url: "https://www.mellojoyjapan.com/" } }, resolve)),
  new Promise(resolve => duplicateDetection.listeners.message(duplicateDetectionMessage, { tab: { id: 7, url: "https://www.mellojoyjapan.com/" } }, resolve))
]);
assert.equal(duplicateDetection.tabMessages.filter(item => item.message.type === "START_BATCH_PURCHASE").length, 1, "同時の商品検知通知が重なっても一括購入開始は一度だけ");
assert.equal(duplicateDetection.state.discoveredProducts.filter(item => item.code === "Z078-3").length, 1,
  "同じ商品コード・URLの検知通知が重なっても検出履歴は1件だけ保存する");

console.log("送信元・重複通知テストOK: 偽カート通知 / 偽checkout通知 / 同時検知の二重遷移防止");


console.log("境界・安全テストOK: 優先順位入替 / 第2希望 / 空枠 / 無効SKU / 11:55前 / 商品ページ一致・不一致 / 在庫不明 / 早すぎるcheckout通知 / 状態遷移競合");

const previousDayConfirmation = await detect({
  candidates: variants,
  prioritySlots: slots,
  dailyConfirmedDate: "2026-12-01",
  items: [{ code: "Z078-3", name: "ふわふわ肉球ミルクパフ", url: "https://www.mellojoyjapan.com/products/variant-three", state: "available", isProductPage: false }]
});
assert.equal(previousDayConfirmation.tabUpdates.length, 0, "前日の起動確定は翌日に引き継がない");
assert.equal(previousDayConfirmation.state.purchaseSession.status, "idle", "前日の確定状態では翌日の購入処理を開始しない");

const preStartWindow = await detect({
  candidates: variants,
  prioritySlots: slots,
  clock: "11:54",
  items: [{ code: "Z078-3", name: "ふわふわ肉球ミルクパフ", url: "https://www.mellojoyjapan.com/products/variant-three", state: "available", isProductPage: false }]
});
assert.equal(preStartWindow.tabUpdates.length, 0, "11:55より前は確定済みでも商品処理を開始しない");
const confirmToday = await detect({
  candidates: variants,
  prioritySlots: slots,
  dailyConfirmedDate: "",
  items: []
});
const confirmResult = await new Promise(resolve => {
  confirmToday.listeners.message({ type: "CONFIRM_DAILY_RUN" }, { url: "chrome-extension://test/popup.html" }, resolve);
});
assert.equal(confirmResult.ok, true, "本日の起動確定を受け付ける");
assert.equal(confirmToday.state.dailyConfirmedDate, "2026-12-02", "確定した日付を保存する");
assert.equal(confirmToday.state.enabled, true, "確定後だけ本日の監視を有効にする");

const cancelToday = await detect({
  candidates: variants,
  prioritySlots: slots,
  items: []
});
await new Promise(resolve => {
  cancelToday.listeners.message({ type: "CANCEL_DAILY_RUN" }, { url: "chrome-extension://test/popup.html" }, resolve);
});
assert.equal(cancelToday.state.enabled, false, "キャンセルすると監視を無効化する");
assert.equal(cancelToday.state.dailyConfirmedDate, "", "キャンセル時に日次確定を消去する");

const tooLateConfirmation = await detect({
  candidates: variants,
  prioritySlots: slots,
  clock: "12:10:00",
  items: []
});
const tooLateResult = await new Promise(resolve => {
  tooLateConfirmation.listeners.message({ type: "CONFIRM_DAILY_RUN" }, { url: "chrome-extension://test/popup.html" }, resolve);
});
assert.equal(tooLateResult.ok, false, "12:10:00以降の確定を拒否する");
assert.equal(tooLateConfirmation.state.enabled, false, "時間外の確定ではBotを有効にしない");

console.log("日次起動確認テストOK: 前日確定の失効 / 11:55前の待機 / 確定 / キャンセル / 12:10:00以降の拒否");
