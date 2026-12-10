import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

// Exercise the production page gate without Chrome, network, or store access.
const source = fs.readFileSync("extension/content.js", "utf8");
const start = source.indexOf("function isMonitorablePage(");
const end = source.indexOf("\n  const { buildPageComparisonEvents }", start);
assert.ok(start >= 0 && end > start, "本番の監視ページ判定関数を取得できる");
const isMonitorablePage = vm.runInNewContext(
  "(" + source.slice(start, end).trim() + ")",
  {}
);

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

