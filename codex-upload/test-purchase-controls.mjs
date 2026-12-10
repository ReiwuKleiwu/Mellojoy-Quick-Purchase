import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const utilitySource = fs.readFileSync("extension/popup-state-utils.js", "utf8");
const utils = vm.runInNewContext(utilitySource + "\nglobalThis.MellojoyPopupStateUtils");
const { canResetPurchase } = utils;
const popupSource = fs.readFileSync("extension/popup.js", "utf8");

const cases = [
  ["idle", false],
  ["opening-product", false],
  ["adding-to-cart", false],
  ["cart-added", false],
  ["checking-cart", false],
  ["checkout-opening", false],
  ["checkout-arrived", false],
  ["queue-waiting", false],
  ["checkout-ready", true],
  ["stopped", true],
  ["error", true],
  ["completed", true],
  ["failed", true],
  ["unknown-future-state", false]
];
for (const [status, expected] of cases) {
  assert.equal(canResetPurchase(status), expected, status + "の解除可否");
}
assert.ok(popupSource.includes("if (!canResetPurchase(purchaseSession?.status))"),
  "クリック時にも最新状態で解除を再確認すること");
assert.ok(popupSource.includes('$("#markOrderComplete").disabled = session.status !== "checkout-ready"'),
  "注文完了記録はチェックアウト確認待ち状態に限定すること");
console.log("購入セッション操作ガードテスト: " + cases.length + "ケース PASS");
