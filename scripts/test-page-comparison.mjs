import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const source = fs.readFileSync("extension/content.js", "utf8");
const start = source.indexOf("function buildPageComparisonEvents(");
const end = source.indexOf("\n  const comparisonSeen", start);
assert.ok(start >= 0 && end > start, "本番のページ比較イベント生成関数を取得できる");
const buildEvents = vm.runInNewContext(
  "(" + source.slice(start, end).trim() + ")",
  { URL, STOCK_STATE_CONFIRMATION_COUNT: 2, STOCK_STATE_CONFIRMATION_WINDOW_MS: 5000 }
);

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
const helperStart = backgroundSource.indexOf("async function shouldRecordPageComparisonMetric(");
const helperEnd = backgroundSource.indexOf("\nfunction japanClock(", helperStart);
assert.ok(helperStart >= 0 && helperEnd > helperStart, "バックグラウンドの永続重複判定関数を取得できる");
const sessionState = {};
const storage = {
  session: {
    get: async key => ({ [key]: sessionState[key] }),
    set: async values => Object.assign(sessionState, values)
  }
};
const dateStart = backgroundSource.indexOf("function japanDate()");
const dateEnd = backgroundSource.indexOf("\nasync function shouldRecordPageComparisonMetric(", dateStart);
assert.ok(dateStart >= 0 && dateEnd > dateStart, "日本時間の日付関数を取得できる");
const japanDate = vm.runInNewContext(
  "(" + backgroundSource.slice(dateStart, dateEnd).trim() + ")",
  { Date, Intl }
);
const shouldRecord = vm.runInNewContext(
  "(" + backgroundSource.slice(helperStart, helperEnd).trim() + ")",
  { chrome: { storage }, URL, Date, Object, String, Number, Intl, japanDate }
);
const metric = { source:"page-comparison", event:"first-seen", pageType:"homepage", productCode:"A035" };
assert.equal(await shouldRecord(metric), true, "初回のページ比較イベントは記録する");
assert.equal(await shouldRecord(metric), false, "同じ日の再読み込み後の同一イベントは永続ストレージで抑止する");
assert.equal(await shouldRecord({ ...metric, pageType:"collection" }), true, "トップと一覧は別々に初回記録する");
assert.equal(await shouldRecord({ ...metric, event:"stock-state-change" }), true, "在庫状態変化イベントは重複抑止しない");
assert.equal(await shouldRecord({ ...metric, productCode:"A040" }), true, "別商品コードは初回記録する");
assert.equal(Object.keys(sessionState.pageComparisonMetricKeys).length, 3, "同日分のイベントキーだけを保持する");
console.log("バックグラウンド永続重複抑止テスト: PASS（再読み込み・ページ別・状態変化・別SKU）");
