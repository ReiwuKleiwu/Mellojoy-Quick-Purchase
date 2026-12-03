import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const source = fs.readFileSync("extension/popup.js", "utf8");
const start = source.indexOf("function canResetPurchase(");
const end = source.indexOf("\nfunction sessionLabel", start);
assert.ok(start >= 0 && end > start, "購入セッション解除判定を取得できる");
const canResetPurchase = vm.runInNewContext("(" + source.slice(start, end).trim() + ")", {});

const cases = [
  ["idle", false],
  ["opening-product", false],
  ["adding-to-cart", false],
  ["cart-added", false],
  ["checking-cart", false],
  ["checkout-opening", false],
  ["checkout-ready", true],
  ["stopped", true],
  ["error", true],
  ["completed", true],
  ["unknown-future-state", false]
];
for (const [status, expected] of cases) {
  assert.equal(canResetPurchase(status), expected, status + "の解除可否");
}
assert.ok(source.includes('if (!canResetPurchase(purchaseSession?.status))'), "クリック時にも最新状態で解除を再確認すること");
assert.ok(source.includes('$("#markOrderComplete").disabled = session.status !== "checkout-ready"'), "注文完了記録はチェックアウト確認待ち状態に限定すること");
console.log("購入セッション操作ガードテスト: " + cases.length + "ケース PASS");
