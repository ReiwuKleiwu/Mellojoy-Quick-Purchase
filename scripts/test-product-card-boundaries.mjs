import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
const source = fs.readFileSync("extension/content.js", "utf8");
const parserStart = source.indexOf("function parseOfficialVariantId(");
const parserEnd = source.indexOf("\n  function pollingResponsePolicy", parserStart);
const start = source.indexOf("function findProductCard("), end = source.indexOf("\n  function collect(", start);
assert.ok(parserStart >= 0 && parserEnd > parserStart, "本番のvariant ID解析関数を取得できる");
assert.ok(start >= 0 && end > start, "本番の商品カード判定関数を取得できる");
const findCard = vm.runInNewContext("(() => { " + source.slice(parserStart, parserEnd) + "\nreturn (" + source.slice(start, end).trim() + "); })()", { URL, Set });
const selector = '[data-product-card], product-card, .product-card, .card-wrapper, .product-grid__item, .grid__item, .card, li, article';
function node({ parent = null, paths = [], recognized = true, text = "" } = {}) {
  const links = paths.map(path => ({ href: "https://www.mellojoyjapan.com" + path, getAttribute: () => path }));
  return {
    parentElement: parent, innerText: text, textContent: text,
    matches: value => recognized && value === selector,
    querySelectorAll: value => value.includes('a[href*="/products/"]') ? links : [],
    querySelector: () => null
  };
}
function link(path, parent) { return { href: "https://www.mellojoyjapan.com" + path, getAttribute: () => path, parentElement: parent }; }
const cardA = node({ paths: ["/products/a", "/products/a"], text: "A001 商品A 在庫あり" });
const linkA = link("/products/a", cardA);
assert.equal(findCard(linkA, "https://www.mellojoyjapan.com/collections/all"), cardA, "同一商品への画像・タイトルリンクは1商品として扱う");
const cardB = node({ paths: ["/products/b"], text: "A002 商品B 売り切れ" });
const linkB = link("/products/b", cardB);
assert.equal(findCard(linkB, "https://www.mellojoyjapan.com/collections/all"), cardB, "隣の商品カードは独立して判定する");
const list = node({ paths: ["/products/a", "/products/b"], text: "A001 A002 商品一覧" });
cardA.parentElement = list; cardB.parentElement = list;
assert.equal(findCard(linkA, "https://www.mellojoyjapan.com/collections/all"), cardA, "商品一覧全体ではなく最小の商品カードを選ぶ");
assert.equal(findCard(linkB, "https://www.mellojoyjapan.com/collections/all"), cardB, "2つ目の商品も自身のカードに限定する");
const ambiguous = node({ paths: ["/products/a", "/products/b"], text: "A001 A002" });
const ambiguousLink = link("/products/a", ambiguous);
assert.equal(findCard(ambiguousLink, "https://www.mellojoyjapan.com/collections/all"), null, "複数商品を含む曖昧なカードは採用しない");
const noWrapper = node({ paths: ["/products/a"], recognized: false, text: "A001" });
assert.equal(findCard(link("/products/a", noWrapper), "https://www.mellojoyjapan.com/collections/all"), null, "対応カード構造が見つからない場合は推測しない");
const variantCard = node({ paths: ["/products/variant-product", "/?variant=49705257763056"] });
assert.equal(findCard(link("/?variant=49705257763056", variantCard), "https://www.mellojoyjapan.com/"), variantCard, "トップページ形式のvariantリンクを同一カードの商品URLへ結び付ける");
const ambiguousVariantCard = node({ paths: ["/products/variant-product", "/?variant=49705257763056", "/?variant=47712223985904"] });
assert.equal(findCard(link("/?variant=49705257763056", ambiguousVariantCard), "https://www.mellojoyjapan.com/"), null, "複数variant IDを含む曖昧なカードは採用しない");
const external = node({ paths: ["/products/a"] });
assert.equal(findCard(link("https://example.com/products/a", external), "https://www.mellojoyjapan.com/collections/all"), null, "外部リンクは商品カードとして扱わない");
console.log("商品カード誤認防止テスト: PASS（複数商品・兄弟カード・重複リンク・曖昧構造・外部URL）");
console.log("オフライン実行: 公式サイトには接続していません。");
