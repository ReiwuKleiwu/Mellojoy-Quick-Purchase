import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const source = fs.readFileSync("extension/page-comparison-utils.js", "utf8");
const comparisonContext = vm.createContext({ URL });
vm.runInContext(source, comparisonContext);
const buildEvents = comparisonContext.MellojoyPageComparisonUtils.buildPageComparisonEvents;
assert.equal(typeof buildEvents, "function", "本番のページ比較イベント生成ユーティリティを読み込める");

const seen = new Map();
const product = {
  code: "z071-6",
  name: "桜シーズン",
  url: "https://www.mellojoyjapan.com/products/sakura",
  state: "sold-out"
};
const first = buildEvents("homepage", [product], seen, 1000);
assert.equal(first.length, 1, "初回表示を1件記録する");
assert.equal(first[0].event, "first-seen");
assert.equal(first[0].productCode, "Z071-6");
assert.equal(first[0].firstSeenAt, 1000);

const repeated = buildEvents("homepage", [product], seen, 2000);
assert.equal(repeated.length, 0, "同じ状態の繰り返しでは初回記録を重複させない");

const unknownAfterSoldOut = buildEvents("homepage", [{ ...product, state: "unknown" }], seen, 2500);
assert.equal(unknownAfterSoldOut.length, 0, "unknown は既知の売切状態を上書きしない");
const repeatedSoldOut = buildEvents("homepage", [{ ...product, state: "sold-out" }], seen, 2600);
assert.equal(repeatedSoldOut.length, 0, "unknown のあと同じ売切状態に戻っても変化扱いしない");
const pendingAvailable = buildEvents("homepage", [{ ...product, state: "available" }], seen, 2700);
assert.equal(pendingAvailable.length, 0, "状態変化の1回目の観測は保留する");
const unknownDuringPending = buildEvents("homepage", [{ ...product, state: "unknown" }], seen, 2800);
assert.equal(unknownDuringPending.length, 0, "unknown は既知状態・確認中状態を上書きしない");
const soldOutDuringPending = buildEvents("homepage", [{ ...product, state: "sold-out" }], seen, 2900);
assert.equal(soldOutDuringPending.length, 0, "元の状態に戻った表示揺れは変化扱いしない");
const pendingAvailableAgain = buildEvents("homepage", [{ ...product, state: "available" }], seen, 3000);
assert.equal(pendingAvailableAgain.length, 0, "新しい状態の1回目は再度保留する");
const unknownAfterPending = buildEvents("homepage", [{ ...product, state: "unknown" }], seen, 3100);
assert.equal(unknownAfterPending.length, 0, "unknown は確認中の新状態を破棄しない");
const availableConfirmed = buildEvents("homepage", [{ ...product, state: "available" }], seen, 3200);
assert.equal(availableConfirmed.length, 1, "同じ新状態を2回確認したら変化を記録する");
assert.equal(availableConfirmed[0].event, "stock-state-change");
assert.equal(availableConfirmed[0].firstSeenAt, 1000, "状態変化後も初回検知時刻を保持する");
const unknownAfterAvailable = buildEvents("homepage", [{ ...product, state: "unknown" }], seen, 3300);
assert.equal(unknownAfterAvailable.length, 0, "unknown は既知の在庫あり状態も上書きしない");
const unknownFirst = buildEvents("homepage", [{ ...product, code: "Z072-2", state: "unknown" }], seen, 3400);
assert.equal(unknownFirst.length, 1, "初回unknownは初回検知として記録する");
const firstKnownAfterUnknown = buildEvents("homepage", [{ ...product, code: "Z072-2", state: "sold-out" }], seen, 3500);
assert.equal(firstKnownAfterUnknown.length, 0, "初回unknown後の最初の既知状態は基準値として扱う");
const collection = buildEvents("collection", [product], seen, 4000);
assert.equal(collection.length, 1, "同じ商品でもページ別に初回検知を記録する");
assert.equal(collection[0].pageType, "collection");
assert.equal(collection[0].firstSeenAt, 4000);

const noCode = buildEvents("homepage", [{
  code: "", name: "コード未表示商品",
  url: "https://www.mellojoyjapan.com/products/no-code",
  state: "unknown"
}], seen, 5000);
assert.equal(noCode.length, 1, "商品コードがない場合は商品URLで識別する");

console.log("ページ比較イベントテスト: 安定状態確認・重複抑制ケース PASS");
console.log("初回検知・重複抑制・known state遷移・unknown無視・ページ別分離・SKUなしURL識別を確認しました。");
console.log("オフライン実行: 公式サイト・カート・チェックアウト・決済には接続していません。");

const backgroundSource = fs.readFileSync("extension/background.js", "utf8");
const helperStart = backgroundSource.indexOf("function shouldRecordPageComparisonMetric(");
const helperEnd = backgroundSource.indexOf("\nasync function buildPageComparisonDeltaMetric(", helperStart);
assert.ok(helperStart >= 0 && helperEnd > helperStart, "バックグラウンドの永続重複判定関数を取得できる");
const sessionState = {};
const storage = {
  session: {
    get: async keys => Array.isArray(keys)
      ? Object.fromEntries(keys.map(key => [key, sessionState[key]]))
      : { [keys]: sessionState[keys] },
    set: async values => Object.assign(sessionState, values)
  }
};
const dateStart = backgroundSource.indexOf("function japanDate()");
const dateEnd = backgroundSource.indexOf("\nlet pageComparisonMetricWriteQueue =", dateStart);
assert.ok(dateStart >= 0 && dateEnd > dateStart, "日本時間の日付関数を取得できる");
const japanDate = vm.runInNewContext(
  "(" + backgroundSource.slice(dateStart, dateEnd).trim() + ")",
  { Date, Intl }
);
const shouldRecord = vm.runInNewContext(
  backgroundSource.slice(helperStart, helperEnd).trim() + "\nglobalThis.shouldRecordPageComparisonMetric",
  { chrome: { storage }, URL, Date, Object, String, Number, Intl, Promise, japanDate,
    pageComparisonMetricWriteQueue: Promise.resolve(), STOCK_STATE_CHANGE_DUPLICATE_WINDOW_MS: 5000 }
);
const metric = { source:"page-comparison", event:"first-seen", pageType:"homepage", productCode:"A035" };
assert.equal(await shouldRecord(metric), true, "初回のページ比較イベントは記録する");
assert.equal(await shouldRecord(metric), false, "同じ日の再読み込み後の同一イベントは永続ストレージで抑止する");
assert.equal(await shouldRecord({ ...metric, pageType:"collection" }), true, "トップと一覧は別々に初回記録する");
assert.equal(await shouldRecord({ ...metric, event:"stock-state-change" }), true, "在庫状態が欠けるイベントは既存動作を維持する");
const stockChange = { ...metric, event:"stock-state-change", stockState:"available", observedAt:10000 };
assert.equal(await shouldRecord(stockChange), true, "在庫状態変化の初回イベントを記録する");
assert.equal(await shouldRecord({ ...stockChange, observedAt:13000 }), false,
  "同じ商品・ページ・在庫状態の5秒以内の重複を抑止する");
assert.equal(await shouldRecord({ ...stockChange, stockState:"sold-out", observedAt:14000 }), true,
  "別の在庫状態への正当な遷移は記録する");
assert.equal(await shouldRecord({ ...stockChange, pageType:"collection", observedAt:11000 }), true,
  "同じ商品でも別ページ由来の観測は独立して記録する");
assert.equal(await shouldRecord({ ...stockChange, observedAt:15001 }), true,
  "5秒を超えた同じ状態への再遷移は記録できる");
const concurrentStock = { ...metric, productCode:"A036", event:"stock-state-change", stockState:"available", observedAt:20000 };
const concurrentResults = await Promise.all([shouldRecord(concurrentStock), shouldRecord(concurrentStock)]);
assert.equal(concurrentResults.filter(Boolean).length, 1, "同時到着した同一イベントも直列化して1件だけ記録する");
assert.equal(await shouldRecord({ ...metric, productCode:"A040" }), true, "別商品コードは初回記録する");
assert.equal(Object.keys(sessionState.pageComparisonMetricKeys).length, 3, "first-seenキーは同日分だけ保持する");
assert.equal(Object.keys(sessionState.pageComparisonStockChangeKeys).length, 4,
  "在庫状態変化キーは商品・ページ・状態別に保持する");

// Simulate a 4m10s monitoring window with a content-script reload every 30 seconds.
// Each fresh content-script Map emits first-seen again, but session storage must persistently keep one.
const repeatedState = {};
const repeatedStorage = {
  session: {
    get: async keys => Array.isArray(keys)
      ? Object.fromEntries(keys.map(key => [key, repeatedState[key]]))
      : { [keys]: repeatedState[keys] },
    set: async values => Object.assign(repeatedState, values)
  }
};
const shouldRecordRepeated = vm.runInNewContext(
  backgroundSource.slice(helperStart, helperEnd).trim() + "\nglobalThis.shouldRecordPageComparisonMetric",
  { chrome: { storage: repeatedStorage }, URL, Date, Object, String, Number, Intl, Promise, japanDate,
    pageComparisonMetricWriteQueue: Promise.resolve(), STOCK_STATE_CHANGE_DUPLICATE_WINDOW_MS: 5000 }
);
const repeatedProduct = {
  code: "A035", name: "ミニランド",
  url: "https://www.mellojoyjapan.com/products/mellojoy-a035",
  state: "unknown"
};
let contentFirstSeenCount = 0;
let persistedFirstSeenCount = 0;
for (let elapsedMs = 0; elapsedMs <= 240000; elapsedMs += 30000) {
  const eventsAfterReload = buildEvents("homepage", [repeatedProduct], new Map(), 100000 + elapsedMs);
  assert.equal(eventsAfterReload.length, 1, "各30秒後のcontent script再生成はfirst-seenを再送する");
  contentFirstSeenCount += eventsAfterReload.length;
  if (await shouldRecordRepeated({ ...eventsAfterReload[0], source: "page-comparison" })) {
    persistedFirstSeenCount += 1;
  }
}
assert.equal(contentFirstSeenCount, 9, "0〜4分の30秒間隔で9回の再検知を再現する");
assert.equal(persistedFirstSeenCount, 1, "約4分10秒相当の監視中、永続記録は初回1件だけに抑止する");

// Build and verify a cross-page timestamp delta for the same product code.
const deltaState = {};
const deltaStorage = {
  session: {
    get: async keys => Array.isArray(keys)
      ? Object.fromEntries(keys.map(key => [key, deltaState[key]]))
      : { [keys]: deltaState[keys] },
    set: async values => Object.assign(deltaState, values)
  }
};
const deltaContext = { chrome: { storage: deltaStorage }, URL, Date, Object, String, Number, Math, Intl, Promise, japanDate,
  pageComparisonMetricWriteQueue: Promise.resolve(), STOCK_STATE_CHANGE_DUPLICATE_WINDOW_MS: 5000 };
const shouldRecordDelta = vm.runInNewContext(
  backgroundSource.slice(helperStart, helperEnd).trim() + "\nglobalThis.shouldRecordPageComparisonMetric", deltaContext
);
const deltaStart = backgroundSource.indexOf("async function buildPageComparisonDeltaMetric(");
const deltaEnd = backgroundSource.indexOf("\nfunction japanClock(", deltaStart);
assert.ok(deltaStart >= 0 && deltaEnd > deltaStart, "トップ/一覧の初回検知差分生成関数を取得できる");
const buildDelta = vm.runInNewContext(
  "(" + backgroundSource.slice(deltaStart, deltaEnd).trim() + ")", deltaContext
);
const homepageMetric = {
  source: "page-comparison", event: "first-seen", pageType: "homepage",
  productCode: "A035", productUrl: "https://www.mellojoyjapan.com/products/mellojoy-a035",
  firstSeenAt: 100000, observedAt: 100000
};
const collectionMetric = {
  ...homepageMetric, pageType: "collection", firstSeenAt: 103250, observedAt: 103250
};
assert.equal(await shouldRecordDelta(homepageMetric), true);
assert.equal(await buildDelta(homepageMetric), null, "片方だけの検知では差分を作らない");
assert.equal(await shouldRecordDelta(collectionMetric), true);
const homepageEarlierDelta = await buildDelta(collectionMetric);
assert.equal(homepageEarlierDelta.productCode, "A035");
assert.equal(homepageEarlierDelta.homepageFirstSeenAt, 100000);
assert.equal(homepageEarlierDelta.collectionFirstSeenAt, 103250);
assert.equal(homepageEarlierDelta.collectionMinusHomepageMs, 3250, "一覧がトップより3250ms遅いことを記録する");
assert.equal(homepageEarlierDelta.absoluteDeltaMs, 3250);
assert.equal(homepageEarlierDelta.firstSeenEarlierOn, "homepage");
assert.equal(await buildDelta(collectionMetric), null, "同一商品コードの差分は1日1回だけ記録する");

const reverseHome = {
  ...homepageMetric, productCode: "Z089", firstSeenAt: 208500, observedAt: 208500
};
const reverseCollection = {
  ...collectionMetric, productCode: "Z089", firstSeenAt: 207000, observedAt: 207000
};
assert.equal(await shouldRecordDelta(reverseCollection), true);
assert.equal(await buildDelta(reverseCollection), null);
assert.equal(await shouldRecordDelta(reverseHome), true);
const collectionEarlierDelta = await buildDelta(reverseHome);
assert.equal(collectionEarlierDelta.collectionMinusHomepageMs, -1500, "一覧がトップより1500ms早い場合は負の差分を記録する");
assert.equal(collectionEarlierDelta.firstSeenEarlierOn, "collection");

const metricsHandlerStart = backgroundSource.indexOf('if (message?.type === "PERFORMANCE_METRICS")');
const metricsHandlerEnd = backgroundSource.indexOf('if (message?.type === "PRODUCT_DETECTIONS")', metricsHandlerStart);
const metricsHandler = backgroundSource.slice(metricsHandlerStart, metricsHandlerEnd);
assert.ok(metricsHandler.includes("buildPageComparisonDeltaMetric(metrics)"),
  "ページ比較イベント受信時にトップ/一覧の差分生成を呼び出す");
assert.ok(metricsHandler.includes("addPerformanceMetric(deltaMetric)"),
  "生成した差分を性能ログへ保存する");

console.log("バックグラウンド永続重複抑止テスト: PASS（再読み込み・ページ別・状態変化・別SKU）");
console.log("4分10秒相当の再読み込みシミュレーション: content scriptの9回再検知を永続ログ1件へ抑止");
console.log("トップ/一覧の検知時刻差: 同一商品コードの差分・先行ページ・重複記録防止を確認");
