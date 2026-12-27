import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const source = fs.readFileSync("extension/content.js", "utf8");
const aggregationSource = fs.readFileSync("extension/detection-aggregation-utils.js", "utf8");
const dispatchSource = fs.readFileSync("extension/detection-dispatch-utils.js", "utf8");
function extract(startText, endText, label) {
  const start = source.indexOf(startText);
  const end = source.indexOf(endText, start);
  assert.ok(start >= 0 && end > start, label + "を本番コードから抽出できる");
  return source.slice(start, end).trim();
}
const aggregationContext = vm.createContext({ URL });
vm.runInContext(aggregationSource, aggregationContext);
const hasPair = aggregationContext.MellojoyDetectionAggregationUtils.hasFreshDetectionSourcePair;
const merge = aggregationContext.MellojoyDetectionAggregationUtils.mergeDetectionSnapshots;
assert.equal(typeof hasPair, "function", "本番のページペア判定ユーティリティを読み込める");
assert.equal(typeof merge, "function", "本番のページ横断マージユーティリティを読み込める");

function createDispatchHarness() {
  const messages = [], timers = new Map();
  let nextTimerId = 1;
  let currentTime = Date.now();
  const dependencies = {
    now: () => currentTime,
    setTimeoutFn: callback => { const id = nextTimerId++; timers.set(id, callback); return id; },
    clearTimeoutFn: id => timers.delete(id),
    sendMessage: message => { messages.push(message); return Promise.resolve({ ok: true, ms: 1 }); },
    hasFreshDetectionSourcePair: hasPair,
    mergeDetectionSnapshots: merge,
    lastItemSignatures: new Map(),
    getLatestDomMutationMetrics: () => null
  };
  const context = vm.createContext({ Map, Set, Number, Array, String, URL });
  vm.runInContext(dispatchSource, context);
  const controller = context.MellojoyDetectionDispatchUtils.createDetectionDispatchController(dependencies);
  return {
    dispatch: (...args) => controller.dispatch(...args), messages, timers,
    runNextTimer() {
      const entry = timers.entries().next().value;
      assert.ok(entry, "検知集約タイマーが登録される");
      timers.delete(entry[0]);
      currentTime += 1500;
      entry[1]();
    }
  };
}

const homepage = [
  { code: "A018", name: "クラウドフロストドーナツ", url: "https://www.mellojoyjapan.com/products/a", state: "available" },
  { code: "A021", name: "癒しの猫爪", url: "https://www.mellojoyjapan.com/products/b", state: "unknown" }
];
const collection = [
  { code: "A029", name: "カップケーキか？", url: "https://www.mellojoyjapan.com/products/c", state: "available" },
  { code: "A021", name: "癒しの猫爪（一覧表記）", url: "https://www.mellojoyjapan.com/products/b", state: "available" }
];
const snapshots = [
  { source: "homepage", observedAt: 10000, items: homepage },
  { source: "collection", observedAt: 10100, items: collection }
];
assert.equal(hasPair(snapshots, 10200), true, "両ページのスナップショットが新鮮なら初回マージを開始する");
assert.equal(hasPair([snapshots[0]], 10200), false, "片方のページしか届いていない場合は初回待機を継続する");
assert.equal(hasPair(snapshots, 13000), false, "TTLを超えたページ結果を新鮮とみなさない");

const merged = merge(snapshots, 10200);
assert.deepEqual(Array.from(merged, item => item.code), ["A018", "A021", "A029"], "トップと一覧の別商品を1セットへ統合し、同一SKUを重複排除する");
assert.equal(merged.find(item => item.code === "A021").state, "available", "より新しいページ観測を採用する");
assert.equal(merged.find(item => item.code === "A021").name, "癒しの猫爪（一覧表記）", "重複SKUは最新スナップショットの情報を採用する");
assert.equal(merged.find(item => item.code === "A021").detectedAt, 10100, "detectedAtは最新スナップショット時刻を保持する");
assert.equal(merged.find(item => item.code === "A021").firstDetectedAt, 10000,
  "firstDetectedAtは最初に観測されたページ時刻を保持する");

const conflicting = merge([
  { source: "homepage", observedAt: 11000, items: [{ ...homepage[0], state: "available" }] },
  { source: "collection", observedAt: 11000, items: [{ ...homepage[0], state: "sold-out" }] }
], 11000);
assert.equal(conflicting[0].state, "unknown", "同時刻の在庫表示不一致はunknownへ倒す");

const expiredMerge = merge([
  { source: "homepage", observedAt: 10000, items: homepage },
  { source: "collection", observedAt: 6000, items: collection }
], 12500);
assert.deepEqual(Array.from(expiredMerge, item => item.code), ["A018", "A021"], "古いページ結果を購入候補セットから除外する");

const pageStateOnly = [{ source: "page-state", observedAt: 13000, items: [
  { code: "Z072-8", name: "メロジョイ", url: "https://www.mellojoyjapan.com/products/mellojoy", state: "unknown", available: false }
] }];
assert.equal(hasPair(pageStateOnly, 13000), false, "ページ内データだけではトップ・一覧の初回ペア完了とみなさない");
const pageStateMerged = merge(pageStateOnly, 13000);
assert.equal(pageStateMerged.length, 1, "ページ内商品データも候補統合に取り込む");
assert.equal(pageStateMerged[0].code, "Z072-8", "ページ内商品データのSKUを保持する");
assert.equal(pageStateMerged[0].state, "unknown", "ページ内データの在庫状態をunknownのまま維持する");

const urlOnly = merge([
  { source: "homepage", observedAt: 20000, items: [{ code: "", name: "コードなし商品", url: "https://www.mellojoyjapan.com/products/no-code", state: "unknown" }] },
  { source: "collection", observedAt: 20100, items: [{ code: "", name: "コードなし商品（一覧）", url: "https://www.mellojoyjapan.com/products/no-code", state: "unknown" }] }
], 20100);
assert.equal(urlOnly.length, 1, "SKUがない商品は商品URLで重複排除する");

assert.ok(dispatchSource.includes("initialMergeWaitMs = 1500"), "初回は最大1.5秒の限定待機で片ページ遅延を吸収する");
assert.ok(dispatchSource.includes("snapshotTtlMs = 2600"), "古いページスナップショットをTTLで除外する");
assert.ok(dispatchSource.includes("batchSettleMs = 650"), "通常監視中も650msの短い集約窓を設ける");
assert.ok(dispatchSource.includes('source: "merged-detection"'), "統合結果を専用sourceとしてログに記録する");
assert.ok(dispatchSource.includes("initialMergeFallback: initialTimeout"), "片ページ遅延時のフォールバックをログに記録する");


const harness = createDispatchHarness();
harness.dispatch(homepage, { source: "poll-html" });
assert.equal(harness.messages.filter(message => message.type === "PRODUCT_DETECTIONS").length, 0,
  "初回の片ページ結果だけでは購入候補メッセージを送らない");
harness.dispatch(collection, { source: "collection-html" });
const combinedMessage = harness.messages.find(message => message.type === "PRODUCT_DETECTIONS");
assert.ok(combinedMessage, "2ページ目の結果が届いたら統合メッセージを送る");
assert.deepEqual(Array.from(combinedMessage.items, item => item.code), ["A018", "A021", "A029"],
  "実際のディスパッチ処理でトップ・一覧の候補を1セットにする");
assert.equal(combinedMessage.metrics.source, "merged-detection", "統合処理のsourceを記録する");
assert.deepEqual(Array.from(combinedMessage.metrics.sourcePages).sort(), ["collection", "homepage"],
  "統合に使ったページをログに記録する");

// DOMスキャンの計測値は、後から到着した商品一覧HTMLの計測値で上書きされずに残る。
const telemetryHarness = createDispatchHarness();
telemetryHarness.dispatch(homepage, {
  source: "dom", collectMs: 3.25, cardLinkAnalysisCount: 12, cardLinkCacheHits: 8,
  cardMetadataBuildCount: 4, cardMetadataCacheHits: 6
});
telemetryHarness.dispatch(collection, {
  source: "collection-html", collectMs: 9.5, fetchMs: 20
});
const telemetryMessage = telemetryHarness.messages.find(message => message.type === "PRODUCT_DETECTIONS");
assert.ok(telemetryMessage, "DOMと一覧の計測を含む統合候補を送信する");
assert.equal(telemetryMessage.metrics.collectMs, 9.5, "従来のcollectMsは最後に到着したページの計測値として維持する");
assert.equal(telemetryMessage.metrics.domCollectMs, 3.25, "DOM専用の収集時間を独立して保持する");
assert.equal(telemetryMessage.metrics.domCardLinkAnalysisCount, 12, "DOM内カード解析回数を保持する");
assert.equal(telemetryMessage.metrics.domCardLinkCacheHits, 8, "DOM内リンク解析キャッシュ再利用数を保持する");
assert.equal(telemetryMessage.metrics.domCardMetadataBuildCount, 4, "DOM内カード情報生成回数を保持する");
assert.equal(telemetryMessage.metrics.domCardMetadataCacheHits, 6, "DOM内カード情報キャッシュ再利用数を保持する");
assert.equal(telemetryMessage.metrics.domDetectedItemCount, homepage.length, "DOM側で検知した候補数を保持する");

const fallbackHarness = createDispatchHarness();
fallbackHarness.dispatch(homepage, { source: "poll-html" });
fallbackHarness.runNextTimer();
const fallbackMessage = fallbackHarness.messages.find(message => message.type === "PRODUCT_DETECTIONS");
assert.ok(fallbackMessage, "1.5秒の初回待機後は片ページでフォールバックする");
assert.equal(fallbackMessage.metrics.initialMergeFallback, true, "フォールバックをログへ記録する");


const cycleHarness = createDispatchHarness();
cycleHarness.dispatch([homepage[0]], { source: "poll-html" });
cycleHarness.dispatch([collection[0]], { source: "collection-html" });
assert.equal(cycleHarness.messages.filter(message => message.type === "PRODUCT_DETECTIONS").length, 1,
  "初回の両ページスナップショットを統合する");
const newOn = (page, code) => ({ code, name: "New on the " + page, url: "https://www.mellojoyjapan.com/products/new-" + page, state: "available" });
const cycleDetections = () => cycleHarness.messages.filter(message => message.type === "PRODUCT_DETECTIONS");
cycleHarness.dispatch([homepage[0], newOn("home", "A034")], { source: "poll-html" });
assert.equal(cycleDetections().length, 1, "a product only on the home page waits for the collection page");
cycleHarness.dispatch([collection[0], newOn("collection", "A033")], { source: "collection-html" });
assert.equal(cycleDetections().length, 2, "a new product on the collection page ends the wait");
assert.deepEqual(Array.from(cycleDetections()[1].items, item => item.code).sort(), ["A033", "A034"],
  "products found on different pages still form one candidate set");
assert.equal(cycleDetections()[1].metrics.mergeWindowMs, 0);
cycleHarness.dispatch([homepage[0], newOn("home", "A034"), newOn("later", "A036")], { source: "poll-html" });
assert.equal(cycleDetections().length, 2, "without the collection page the settle time still applies");
cycleHarness.runNextTimer();
assert.equal(cycleDetections().length, 3);
assert.equal(cycleDetections()[2].metrics.mergeWindowMs, 650, "the settle time is logged");

// The product data list reports at once, too, and only adds products: the page's own list stays as it is.
const dataHarness = createDispatchHarness();
const dataDetections = () => dataHarness.messages.filter(message => message.type === "PRODUCT_DETECTIONS");
dataHarness.dispatch([homepage[0]], { source: "poll-html" });
dataHarness.dispatch([collection[0]], { source: "collection-html" });
dataHarness.dispatch([newOn("data", "A035")], { source: "collection-json" });
assert.equal(dataDetections().length, 2, "no settle time for a product in the data list");
assert.deepEqual(Array.from(dataDetections()[1].items, item => item.code), ["A035"]);
assert.ok(dataDetections()[1].metrics.sourcePages.includes("collection-json"));

console.log("複数ページ検知統合テスト: PASS");
console.log("検証: 初回両ページ待機・片ページ遅延・TTL・SKU重複・URL重複・最新情報優先・在庫表示競合");
console.log("オフライン実行: 実ショップ、カート、注文、決済には接続していません。");
