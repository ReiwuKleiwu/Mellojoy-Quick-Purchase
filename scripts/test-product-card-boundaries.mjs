import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const source = fs.readFileSync("extension/dom-product-collector.js", "utf8");
const context = vm.createContext({ URL, Map, Set, WeakMap });
vm.runInContext(source, context);
const collector = context.MellojoyDomProductCollector;
assert.ok(collector && typeof collector.collect === "function", "本番DOM collectorを読み込める");

const selector = '[data-product-card], product-card, .product-card, .card-wrapper, .product-grid__item, .grid__item, .card, li, article';
function makeCard({ paths, text, title = "商品タイトル", recognized = true, image = "https://cdn.shopify.com/s/files/test.jpg" }) {
  const anchors = paths.map(path => makeLink(path));
  const img = { src: image, currentSrc: image, getAttribute: name => name === "alt" ? title : name === "data-src" ? image : null };
  const titleNode = { innerText: title, textContent: title };
  let queryCount = 0;
  const card = {
    parentElement: null, innerText: text, textContent: text,
    matches: value => recognized && value === selector,
    querySelectorAll: value => {
      if (value.includes('a[href*="/products/"]')) {
        queryCount += 1;
        return anchors;
      }
      return [];
    },
    querySelector: value => value === "img" ? img : titleNode,
    get queryCount() { return queryCount; }
  };
  for (const anchor of anchors) anchor.parentElement = card;
  return { card, anchors };
}
function makeLink(path) {
  return {
    href: new URL(path, "https://www.mellojoyjapan.com").href,
    getAttribute: name => name === "href" ? path : null,
    innerText: "商品タイトル",
    textContent: "商品タイトル",
    parentElement: null
  };
}
function makeRoot(links) {
  return {
    title: "",
    querySelectorAll: () => links,
    querySelector: () => null
  };
}
const options = {
  codeRegex: /\b(?:A|B|D|Z)\d{3}(?:-\d{1,2})?\b/g,
  soldOutRegex: /売り切れ|在庫切れ|sold\s*out|out\s*of\s*stock/i,
  addLabelRegex: /カートに追加|add\s*to\s*cart|購入する/i,
  visible: () => true,
  buttonText: element => String(element.innerText || element.value || element.getAttribute("aria-label") || "").trim(),
  officialImageUrl: image => image?.src || "",
  expectedOrigin: "https://www.mellojoyjapan.com",
  documentRef: null,
  cssEscape: value => value
};

const cardA = makeCard({ paths: ["/products/a", "/products/a"], text: "A001 商品A 在庫あり", title: "商品A" });
const cardBirthstone = makeCard({ paths: ["/products/b002"], text: "B002 誕生石ぬいぐるみマスコットシリーズ 在庫あり", title: "誕生石ぬいぐるみマスコットシリーズ" });
const cardB = makeCard({ paths: ["/products/b"], text: "A002 商品B 売り切れ", title: "商品B" });
const root = makeRoot([...cardA.anchors, ...cardB.anchors, ...cardBirthstone.anchors]);
options.documentRef = root;
const metrics = {};
const items = collector.collect(root, "https://www.mellojoyjapan.com/collections/all", metrics, options);
assert.equal(items.length, 3, "隣接する3商品を別々に抽出する");
assert.equal(items.find(item => item.code === "B002")?.state, "available", "Bシリーズの商品コードをDOM collectorで認識する");
assert.equal(items.find(item => item.code === "A001")?.state, "available", "在庫あり表示を維持する");
assert.equal(items.find(item => item.code === "A002")?.state, "sold-out", "売り切れ表示を維持する");
assert.equal(items.find(item => item.code === "A001")?.productTitle, "商品A", "商品タイトルを抽出する");
assert.equal(items.find(item => item.code === "A001")?.imageUrl, "https://cdn.shopify.com/s/files/test.jpg", "公式画像URLを抽出する");
assert.equal(cardA.card.queryCount, 1, "同一カードのリンク解析を1回に抑える");
assert.equal(metrics.cardLinkAnalysisCount, 3, "商品カードごとにリンク解析を1回行う");

const ambiguous = makeCard({ paths: ["/products/a", "/products/b"], text: "A003 商品A 商品B" });
const ambiguousRoot = makeRoot(ambiguous.anchors);
options.documentRef = ambiguousRoot;
assert.equal(collector.collect(ambiguousRoot, "https://www.mellojoyjapan.com/collections/all", {}, options).length, 0,
  "複数商品URLを含む曖昧なカードを除外する");

const unsupported = makeCard({ paths: ["/products/a"], text: "A004 商品A", recognized: false });
const unsupportedRoot = makeRoot(unsupported.anchors);
options.documentRef = unsupportedRoot;
assert.equal(collector.collect(unsupportedRoot, "https://www.mellojoyjapan.com/collections/all", {}, options).length, 0,
  "対応外のDOM構造を推測で採用しない");

const variantCard = makeCard({ paths: ["/products/variant-product", "/?variant=49705257763056"], text: "A005 Variant商品" });
const variantRoot = makeRoot(variantCard.anchors);
options.documentRef = variantRoot;
const variantItems = collector.collect(variantRoot, "https://www.mellojoyjapan.com/", {}, options);
assert.equal(variantItems.find(item => item.code === "A005")?.variantId, 49705257763056,
  "トップページ形式のVariant IDを商品URLへ結び付ける");

const external = makeCard({ paths: ["https://example.com/products/a"], text: "A006 外部商品" });
const externalRoot = makeRoot(external.anchors);
options.documentRef = externalRoot;
assert.equal(collector.collect(externalRoot, "https://www.mellojoyjapan.com/collections/all", {}, options).length, 0,
  "外部ドメインの商品リンクを除外する");

const repeated = makeCard({ paths: ["/products/repeated", "/products/repeated", "/products/repeated"], text: "A007 重複リンク" });
const repeatedRoot = makeRoot(repeated.anchors);
options.documentRef = repeatedRoot;
const repeatedMetrics = {};
collector.collect(repeatedRoot, "https://www.mellojoyjapan.com/collections/all", repeatedMetrics, options);
assert.equal(repeated.card.queryCount, 1, "同一カード内の重複リンクをキャッシュする");
assert.equal(repeatedMetrics.cardLinkAnalysisCount, 1, "同一カードのリンク構造解析は初回だけ実行する");
assert.equal(repeatedMetrics.cardLinkCacheHits, 2, "同一カード内の2回の再参照をcache hitとして計測する");
assert.equal(repeatedMetrics.cardMetadataBuildCount, 1, "同一カードのmetadata生成は初回だけ実行する");
assert.equal(repeatedMetrics.cardMetadataCacheHits, 2, "同一カード内の2回のmetadata再利用をcache hitとして計測する");

console.log("DOM商品収集テスト: PASS（隣接商品・重複リンク・曖昧カード・商品名・在庫・画像・Variant ID・外部URL）");
console.log("オフライン実行: 公式ショップ・カート・注文・決済には接続していません。");
