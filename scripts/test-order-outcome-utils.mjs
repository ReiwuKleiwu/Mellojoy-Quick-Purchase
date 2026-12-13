import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const context = { globalThis: null, String, RegExp, Object };
context.globalThis = context;
vm.runInNewContext(fs.readFileSync("extension/order-outcome-utils.js", "utf8"), context);
const api = context.MellojoyOrderOutcomeUtils;
assert.equal(api.detectOrderOutcome({
  pathname: "/checkouts/cn/example/thank_you",
  pageText: "ご注文ありがとうございます。注文が完了しました。"
}).outcome, "completed", "注文完了画面と明確な注文完了文言の両方が必要");
assert.equal(api.detectOrderOutcome({
  pathname: "/checkouts/cn/example",
  pageText: "Your card was declined. Please use another payment method."
}).outcome, "failed", "明示的な決済拒否だけを購入失敗と判定");
assert.equal(api.detectOrderOutcome({
  pathname: "/checkouts/cn/example",
  pageText: "Something went wrong. Please try again later."
}).outcome, "unknown", "一般的なCheckoutエラーを注文失敗と誤判定しない");
assert.equal(api.detectOrderOutcome({
  pathname: "/products/example",
  pageText: "ご注文ありがとうございます。"
}).outcome, "unknown", "商品ページ上の文言だけでは注文完了にしない");
console.log("Official order outcome detection tests passed.");
