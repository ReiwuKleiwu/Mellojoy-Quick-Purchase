import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const context = { URL, Date, JSON, Array, Object, String, Number, RegExp, Math, Map, Set, Error, TextEncoder, globalThis: null };
context.globalThis = context;
vm.runInNewContext(fs.readFileSync("extension/product-page-html-utils.js", "utf8"), context);
const api = context.MellojoyProductPageHtmlUtils;
const url = "https://www.mellojoyjapan.com/products/mellojoy-a040";
const html = "<html><head><meta property=\"og:title\" content=\"A040\"><script type=\"application/ld+json\">{\"@type\":\"Product\",\"name\":\"JSON-LD title\",\"offers\":{\"sku\":\"A040\",\"url\":\"https://www.mellojoyjapan.com/products/mellojoy-a040?variant=50159556395248\",\"availability\":\"https://schema.org/InStock\"}}</script><script type=\"application/json\" id=\"ProductJson-product-template\">{\"id\":12345,\"handle\":\"mellojoy-a040\",\"title\":\"もこもこ山の野菜＆フルーツパーティー A040\",\"variants\":[{\"id\":50159556395248,\"title\":\"ムースクリーム\",\"sku\":\"A040\",\"available\":true,\"options\":[\"ムースクリーム\"]}]}</script></head></html>";
const parsed = api.parseProductPageHtml(html, url, 123);
assert.equal(parsed.handle, "mellojoy-a040");
assert.equal(parsed.productId, 12345);
assert.equal(parsed.variants[0].id, 50159556395248);
assert.equal(parsed.variants[0].sku, "A040");
assert.equal(parsed.variants[0].available, true);
const ldOnly = api.parseProductPageHtml("<html><script type=\"application/ld+json\">{\"@type\":\"Product\",\"name\":\"LD product\",\"offers\":{\"sku\":\"A040\",\"url\":\"https://www.mellojoyjapan.com/products/mellojoy-a040?variant=50159556395248\",\"availability\":\"https://schema.org/InStock\"}}</script></html>", url);
assert.equal(ldOnly.variants[0].id, 50159556395248, "JSON-LDのVariant URLからVariant IDを抽出する");
const assigned = api.parseProductPageHtml('<html><script>window.ShopifyAnalytics.meta.product = {"id":77,"handle":"mellojoy-a040","title":"A040 embedded","variants":[{"id":50159556395248,"sku":"A040"}]};</script></html>', url);
assert.equal(assigned.productId, 77, "ShopifyAnalytics.meta.productの埋め込みデータを解析する");
assert.equal(assigned.variants[0].id, 50159556395248);
const sanitized = api.sanitizeSnapshot(parsed);
assert.equal(sanitized.sourceType, "product-page-html");
assert.equal(sanitized.identityEvidence.variantsWithId, 1);
assert.throws(() => api.sanitizeSnapshot({ ...parsed, sourceUrl: "https://evil.example/products/mellojoy-a040" }), /Handle・URL/);
assert.equal(api.parseProductPageHtml("<html><head><title>Product title</title></head></html>", url).variants.length, 0, "商品名だけのHTMLではVariant IDを捏造しない");
assert.throws(() => api.parseProductPageHtml(html, "https://evil.example/products/mellojoy-a040"), /日本公式/);
assert.throws(() => api.parseProductPageHtml("x".repeat(5*1024*1024+1), url), /サイズ上限/);
const comparison = api.compareProductSources([
 { handle:"mellojoy-a040", versions:[{handle:"mellojoy-a040",productId:12345,title:"A040",variants:[{id:50159556395248}]}] },
 { handle:"bulk-only", versions:[{handle:"bulk-only",productId:2,title:"Bulk",variants:[]}] }
], [
 { handle:"mellojoy-a040",productId:12345,title:"A040",variants:[{id:50159556395248}] },
 { handle:"html-only",productId:3,title:"HTML",variants:[] }
]);
assert.equal(comparison.summary.both, 1);
assert.equal(comparison.summary.bulkOnly, 1);
assert.equal(comparison.results.find(item => item.handle === "bulk-only").status, "HTML未取得（JSONのみ記録）");
assert.equal(comparison.summary.htmlOnly, 1);
assert.equal(comparison.summary.conflicts, 0);
const conflict = api.compareProductSources(
 [{handle:"same",versions:[{handle:"same",productId:1,title:"Old",variants:[{id:10}]}]}],
 [{handle:"same",productId:2,title:"New",variants:[{id:11}]}]
);
assert.equal(conflict.results[0].status, "内容不一致");
console.log("Product page HTML parser and source comparison tests passed: 19 assertions.");