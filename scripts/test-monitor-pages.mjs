import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

// Exercise the production monitor-control page gate without Chrome or store access.
const source = fs.readFileSync("extension/monitor-control-utils.js", "utf8");
const context = vm.createContext({});
vm.runInContext(source, context);
const isMonitorablePage = context.MellojoyMonitorControlUtils.isMonitorablePage;
assert.equal(typeof isMonitorablePage, "function", "本番monitor-control utilityの監視ページ判定を取得できる");

const cases = [
  ["公式トップページ", "/", "idle", true],
  ["商品一覧ページは比較専用", "/collections/all", "idle", false],
  ["商品一覧の別パスも単独監視しない", "/collections/new", "idle", false],
  ["購入対象の商品ページ", "/products/sample-item", "opening-product", true],
  ["待機中の商品ページ", "/products/sample-item", "idle", false],
  ["カートページ", "/cart", "idle", false],
  ["チェックアウトページ", "/checkout", "idle", false],
  ["他のページ", "/pages/about", "idle", false]
];
for (const [name, path, status, expected] of cases) {
  assert.equal(isMonitorablePage(path, status), expected, name + "の監視対象判定");
}
console.log("監視ページ判定テスト: " + cases.length + "ケース PASS");
console.log("トップページ / 比較専用の商品一覧タブ除外 / 購入中の商品ページを確認しました。");
console.log("オフライン実行: 公式サイト・カート・チェックアウト・決済には接続していません。");
