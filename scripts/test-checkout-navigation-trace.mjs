import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const utilitySource = fs.readFileSync("extension/checkout-navigation-trace-utils.js", "utf8");
const timingUtilsSource = fs.readFileSync("extension/checkout-timing-utils.js", "utf8");
const sandbox = { URL, globalThis: {} };
vm.runInNewContext(timingUtilsSource, sandbox);
vm.runInNewContext(utilitySource, sandbox);
const utils = sandbox.globalThis.MellojoyCheckoutNavigationTraceUtils;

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
const formattedNavigationEvent = utils.buildNavigationTraceEvent(
  "redirect",
  { url: "https://www.mellojoyjapan.com/checkout?token=private", timeStamp: 123 },
  { statusCode: 302 }
);
assert.deepEqual(JSON.parse(JSON.stringify(formattedNavigationEvent)), {
  type: "redirect", hostClass: "official", routeClass: "checkout", observedAt: 123, statusCode: 302
}, "navigation event formatting is pure and stores only URL classification, not the URL");
const events = Array.from({ length: 45 }, (_, i) => ({ type: "event", index: i }));
assert.equal(utils.appendNavigationTrace(events, { type: "latest" }, 40).length, 40);
assert.equal(utils.appendNavigationTrace(events, { type: "latest" }, 40).at(-1).type, "latest");

const manifest = JSON.parse(fs.readFileSync("extension/manifest.json", "utf8"));
assert.ok(manifest.permissions.includes("webNavigation"), "遷移イベントの観測権限を含む");

const background = fs.readFileSync("extension/background.js", "utf8");
assert.ok(background.includes("checkoutTraceUtils.buildNavigationTraceEvent") &&
  !background.includes("function navigationTraceEvent("),
  "Backgroundは共有utilityへ純粋なnavigation event整形を委譲する");
for (const eventName of ["onBeforeNavigate", "onBeforeRedirect", "onCommitted", "onCompleted", "onErrorOccurred"]) {
  assert.ok(background.includes('registerCheckoutTraceListener(chrome.webNavigation, "' + eventName + '"'), eventName + "を記録する");
}
assert.ok(background.includes('source: "checkout-navigation-trace"'), "時系列を性能ログへ出力する");
assert.ok(background.includes("checkoutNavigationRedirectCount"), "webNavigationのリダイレクト数を保持する");
assert.ok(background.includes("navigationTtfbMs"), "Navigation Timingの応答開始時間を保持する");
assert.ok(!background.includes("checkoutPageUrl"), "Checkoutの完全URLを永続保存しない");

const content = fs.readFileSync("extension/checkout-progress.js", "utf8");
const timingStart = content.indexOf("  function extractCheckoutNavigationTiming(");
const timingEnd = content.indexOf("\n  function checkoutUiReadiness", timingStart);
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
  Number, Math, String, globalThis: sandbox.globalThis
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
const zeroTiming = vm.runInNewContext("(" + content.slice(timingStart, timingEnd).trim() + ")()", {
  performance: { getEntriesByType: () => [{ redirectCount: 0, redirectStart: 0, redirectEnd: 0,
    requestStart: 0, responseStart: 0, responseStatus: 200, domInteractive: 0,
    domContentLoadedEventEnd: 0, loadEventEnd: 0 }], getEntriesByName: () => [{ startTime: 0 }] },
  location: { pathname: "/checkout" }, Number, Math, String, globalThis: sandbox.globalThis
});
assert.equal(zeroTiming.navigationTtfbMs, 0, "実測TTFB 0msを保持する");
assert.equal(zeroTiming.navigationFirstContentfulPaintMs, 0, "実測FCP 0msを保持する");
const missingTiming = vm.runInNewContext("(" + content.slice(timingStart, timingEnd).trim() + ")()", {
  performance: { getEntriesByType: () => [], getEntriesByName: () => [] },
  location: { pathname: "/checkout" }, Number, Math, String, globalThis: sandbox.globalThis
});
assert.equal(missingTiming.navigationTtfbMs, null, "未計測TTFBはnullを保持する");
assert.equal(missingTiming.navigationFirstContentfulPaintMs, null, "未計測FCPはnullを保持する");

console.log("Checkout navigation trace tests: PASS");
console.log("検証: リダイレクト・Navigation Timing応答時間・遷移完了/エラー・URL秘匿・履歴上限");
console.log("実ショップ通信・カート操作・注文確定・決済は行いません。");
