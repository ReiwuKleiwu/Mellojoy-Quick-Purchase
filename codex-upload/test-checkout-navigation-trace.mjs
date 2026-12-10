import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const utilitySource = fs.readFileSync("extension/checkout-navigation-trace-utils.js", "utf8");
const sandbox = { URL, globalThis: {} };
vm.runInNewContext(utilitySource, sandbox);
const utils = sandbox.globalThis.MellojoyCheckoutNavigationTraceUtils;

for (const value of [null, undefined, "", "   ", "invalid", -1]) {
  assert.equal(utils.nullableFiniteNumber(value), null, "欠損・空・不正・負の時間をnullとして保持する");
}
assert.equal(utils.nullableFiniteNumber(0), 0, "実測0msを0として保持する");
assert.equal(utils.nullableFiniteNumber("0"), 0, "文字列化された実測0msも0として保持する");
assert.equal(utils.nullableFiniteNumber(125.5), 125.5, "正の実測時間を保持する");
assert.equal(utils.elapsedBetween(100, 100), 0, "同じ有効な開始・終了時刻から実測0msを算出する");
assert.equal(utils.elapsedBetween(100, 125), 25, "有効な時刻の差を算出する");
assert.equal(utils.elapsedBetween(null, 125), null, "開始時刻が未計測なら区間も未計測にする");
assert.equal(utils.elapsedBetween(125, 100), null, "終了時刻が開始前なら不正区間として未計測にする");
assert.equal(utils.formatDuration(null), "計測不可", "Popupで未計測を0ms表示しない");
assert.equal(utils.formatDuration(0), "0ms", "Popupで実測0msを維持する");
assert.equal(utils.formatDuration(1500), "1.5秒", "Popupで正の時間を表示する");

assert.deepEqual(
  JSON.parse(JSON.stringify(utils.classifyNavigationUrl("https://www.mellojoyjapan.com/checkout?token=secret"))),
  { hostClass: "official", routeClass: "checkout" },
  "URLのクエリを保存せず公式Checkoutとして分類する"
);
assert.deepEqual(
  JSON.parse(JSON.stringify(utils.classifyNavigationUrl("https://queue.example.test/waiting-room?id=private"))),
  { hostClass: "external", routeClass: "waiting-room" },
  "外部待機列への遷移もドメインやクエリを保存せず分類する"
);
assert.deepEqual(
  JSON.parse(JSON.stringify(utils.classifyNavigationUrl("https://www.mellojoyjapan.com/cart"))),
  { hostClass: "official", routeClass: "other" }
);
const events = Array.from({ length: 45 }, (_, i) => ({ type: "event", index: i }));
assert.equal(utils.appendNavigationTrace(events, { type: "latest" }, 40).length, 40);
assert.equal(utils.appendNavigationTrace(events, { type: "latest" }, 40).at(-1).type, "latest");
const redactedEvent = utils.sanitizeNavigationTraceEvent({
  type: "redirect", hostClass: "official", routeClass: "checkout", observedAt: 10,
  url: "https://www.mellojoyjapan.com/checkouts/opaque-session?token=secret#fragment",
  sessionId: "session-secret", elapsedFromRequestMs: 0
});
assert.deepEqual(JSON.parse(JSON.stringify(redactedEvent)), {
  type: "redirect", hostClass: "official", routeClass: "checkout", observedAt: 10,
  elapsedFromRequestMs: 0
}, "navigation traceは完全URL・path token・query・fragment・session IDを除外する");
assert.equal(utils.sanitizeNavigationTraceEvent({
  type: "navigation-error", hostClass: "official", routeClass: "checkout", observedAt: 11,
  error: "https://shop.test/checkouts/private?token=secret"
}).error, "navigation-error", "URLを含む未知のエラー文字列を保存しない");

const manifest = JSON.parse(fs.readFileSync("extension/manifest.json", "utf8"));
assert.ok(manifest.permissions.includes("webNavigation"), "遷移イベントの観測権限を含む");

const background = fs.readFileSync("extension/background.js", "utf8");
for (const eventName of ["onBeforeNavigate", "onBeforeRedirect", "onCommitted", "onCompleted", "onErrorOccurred"]) {
  assert.ok(background.includes('registerCheckoutTraceListener(chrome.webNavigation, "' + eventName + '"'), eventName + "を記録する");
}
assert.ok(background.includes('source: "checkout-navigation-trace"'), "時系列を性能ログへ出力する");
assert.ok(background.includes("checkoutNavigationRedirectCount"), "webNavigationのリダイレクト数を保持する");
assert.ok(background.includes("navigationTtfbMs"), "Navigation Timingの応答開始時間を保持する");
assert.ok(!background.includes("checkoutPageUrl"), "Checkoutの完全URLを永続保存しない");
assert.ok(!background.includes("url.origin + url.pathname"), "Checkout pathnameをsender診断ログに保存しない");
assert.ok(background.includes("senderRouteClass: senderRoute.routeClass"), "Checkout診断には秘匿済みルート分類だけを保存する");

const content = fs.readFileSync("extension/checkout-progress.js", "utf8");
const timingStart = content.indexOf("  function extractCheckoutNavigationTiming(");
const timingEnd = content.indexOf("\n  function checkoutUiIsReady", timingStart);
assert.ok(timingStart >= 0 && timingEnd > timingStart, "本番のNavigation Timing抽出関数を取得できる");
const timing = vm.runInNewContext("(" + content.slice(timingStart, timingEnd).trim() + ")()", {
  performance: {
    getEntriesByType: () => [{
      redirectCount: 2, redirectStart: 1, redirectEnd: 26,
      requestStart: 30, responseStart: 180, responseStatus: 200,
      domInteractive: 420, domContentLoadedEventEnd: 510, loadEventEnd: 700
    }],
    getEntriesByName: () => [{ startTime: 390 }]
  },
  location: { pathname: "/checkout" },
  Number, Math, String
});
assert.equal(timing.checkoutPageRoute, "checkout");
assert.equal(timing.navigationRedirectCount, 2);
assert.equal(timing.navigationRedirectDurationMs, 25);
assert.equal(timing.navigationRequestStartMs, 30);
assert.equal(timing.navigationResponseStartMs, 180);
assert.equal(timing.navigationTtfbMs, 150);
assert.equal(timing.navigationResponseStatus, 200);
assert.equal(timing.navigationFirstContentfulPaintMs, 390);
assert.equal(timing.navigationDomInteractiveMs, 420);
assert.equal(timing.navigationLoadEventEndMs, 700);
const missingTiming = vm.runInNewContext("(" + content.slice(timingStart, timingEnd).trim() + ")()", {
  performance: { getEntriesByType: () => [], getEntriesByName: () => [] },
  location: { pathname: "/checkout" }, Number, Math, String
});
for (const key of ["navigationRedirectCount", "navigationRedirectDurationMs", "navigationRequestStartMs",
  "navigationResponseStartMs", "navigationTtfbMs", "navigationResponseStatus",
  "navigationFirstContentfulPaintMs", "navigationDomInteractiveMs", "navigationDomContentLoadedMs",
  "navigationLoadEventEndMs"]) {
  assert.equal(missingTiming[key], null, key + "は未計測をnullで返す");
}

console.log("Checkout navigation trace tests: PASS");
console.log("検証: リダイレクト・Navigation Timing応答時間・遷移完了/エラー・URL秘匿・履歴上限");
console.log("実ショップ通信・カート操作・注文確定・決済は行いません。");
