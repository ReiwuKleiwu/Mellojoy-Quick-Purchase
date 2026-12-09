import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const utilitySource = fs.readFileSync("extension/checkout-navigation-trace-utils.js", "utf8");
const sandbox = { URL, globalThis: {} };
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
const events = Array.from({ length: 45 }, (_, i) => ({ type: "event", index: i }));
assert.equal(utils.appendNavigationTrace(events, { type: "latest" }, 40).length, 40);
assert.equal(utils.appendNavigationTrace(events, { type: "latest" }, 40).at(-1).type, "latest");

const manifest = JSON.parse(fs.readFileSync("extension/manifest.json", "utf8"));
assert.ok(manifest.permissions.includes("webNavigation"), "遷移イベントの観測権限を含む");
assert.ok(manifest.permissions.includes("webRequest"), "読み取り専用の応答時刻観測権限を含む");

const background = fs.readFileSync("extension/background.js", "utf8");
for (const eventName of ["onBeforeNavigate", "onBeforeRedirect", "onCommitted", "onCompleted", "onErrorOccurred"]) {
  assert.ok(background.includes("chrome.webNavigation." + eventName), eventName + "を記録する");
}
for (const eventName of ["onBeforeRequest", "onHeadersReceived", "onCompleted", "onErrorOccurred"]) {
  assert.ok(background.includes("chrome.webRequest." + eventName), eventName + "を記録する");
}
assert.ok(background.includes('source: "checkout-navigation-trace"'), "時系列を性能ログへ出力する");
assert.ok(background.includes("checkoutNavigationFirstResponseMs"), "最初の応答ヘッダー到達時間を保持する");
assert.ok(background.includes("checkoutNavigationRedirectCount"), "リダイレクト数を保持する");
assert.ok(!background.includes("details.requestHeaders"), "リクエストヘッダーを収集しない");
assert.ok(!background.includes("details.responseHeaders"), "レスポンスヘッダー内容を保存しない");

console.log("Checkout navigation trace tests: PASS");
console.log("検証: リダイレクト・応答時間・遷移完了/エラー・URL秘匿・履歴上限");
console.log("実ショップ通信・カート操作・注文確定・決済は行いません。");
