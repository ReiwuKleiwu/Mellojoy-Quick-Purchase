import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

// Exercise the production page gate without Chrome, network, or store access.
const source = fs.readFileSync("extension/content.js", "utf8");
const start = source.indexOf("function isMonitorablePage(");
const end = source.indexOf("\n  function japanClock()", start);
assert.ok(start >= 0 && end > start, "本番の監視ページ判定関数を取得できる");
const isMonitorablePage = vm.runInNewContext(
  "(" + source.slice(start, end).trim() + ")",
  {}
);

const cases = [
  ["公式トップページ", "/", "idle", true],
  ["商品一覧ページ", "/collections/all", "idle", true],
  ["商品一覧の別パス", "/collections/new", "idle", true],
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
console.log("トップページ / 商品一覧 / 購入中の商品ページを確認しました。");
console.log("オフライン実行: 公式サイト・カート・チェックアウト・決済には接続していません。");

const collectStart = source.indexOf("function officialImageUrl(");
const collectEnd = source.indexOf("function isMonitorablePage(", collectStart);
assert.ok(collectStart >= 0 && collectEnd > collectStart, "本番の商品リンク収集関数を取得できる");
const collectSource = source.slice(collectStart, collectEnd);
const collect = vm.runInNewContext(
  "(function() { const CODE_RE = /\\\\b(?:A|Z)\\\\d{3}(?:-\\\\d{1,2})?\\\\b/g; const SOLD_OUT = /売り切れ|在庫切れ|sold\\\\s*out|out\\\\s*of\\\\s*stock/i; const ADD_LABEL = /カートに追加|add\\\\s*to\\\\s*cart|購入する/i; " +
    collectSource + "; return collect; })()",
  { URL, location: { origin: "https://www.mellojoyjapan.com", href: "https://www.mellojoyjapan.com/" }, document: {} }
);
const card = {
  innerText: "新商品 サンプル A018",
  textContent: "新商品 サンプル A018",
  querySelector: () => null,
  querySelectorAll: () => []
};
const homepageLink = {
  href: "https://www.mellojoyjapan.com/products/sample-item",
  innerText: "新商品 サンプル A018",
  textContent: "新商品 サンプル A018",
  closest: () => card,
  getAttribute: () => ""
};
const homepageRoot = { querySelectorAll: () => [homepageLink] };
const homepageItems = collect(homepageRoot, "https://www.mellojoyjapan.com/");
assert.ok(homepageItems.some(item =>
  item.code === "A018" && item.url === "https://www.mellojoyjapan.com/products/sample-item"
), "トップページの商品リンクからSKUと商品URLを収集できること");
console.log("トップページ商品リンク抽出テスト: PASS");

