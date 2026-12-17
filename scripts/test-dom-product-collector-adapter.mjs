import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const thumbnailSource = fs.readFileSync("extension/thumbnail-utils.js", "utf8");
const source = fs.readFileSync("extension/dom-product-collector-adapter.js", "utf8");
const context = vm.createContext({ URL, Object, TypeError });
vm.runInContext(thumbnailSource, context, { timeout: 1000 });
vm.runInContext(source, context, { timeout: 1000 });
const documentRef = { kind: "document" };
const locationRef = { origin: "https://www.mellojoyjapan.com", href: "https://www.mellojoyjapan.com/" };
const codeRegex = /A001/g, soldOutRegex = /sold out/i, addLabelRegex = /cart/i;
const visible = () => true, buttonText = () => "Add to cart", cssEscape = value => value;
let call;
const collector = { collect(root, pageUrl, metrics, options) { call = { root, pageUrl, metrics, options }; return [{ code: "A001" }]; } };
const adapter = context.MellojoyDomProductCollectorAdapter.createCollector({
  collector, locationRef, documentRef, codeRegex, soldOutRegex, addLabelRegex, visible, buttonText,
  cssEscape, expectedOrigin: locationRef.origin
});
const metrics = {};
const result = adapter.collect(documentRef, "https://www.mellojoyjapan.com/collections/all", metrics);
assert.equal(result[0].code, "A001", "collectorの抽出結果をそのまま返す");
assert.equal(call.root, documentRef, "指定したDOM rootを維持");
assert.equal(call.pageUrl, "https://www.mellojoyjapan.com/collections/all", "ページURLを維持");
assert.equal(call.metrics, metrics, "metrics objectの同一参照を維持");
assert.equal(call.options.codeRegex, codeRegex, "商品コードregexを注入");
assert.equal(call.options.soldOutRegex, soldOutRegex, "売切regexを注入");
assert.equal(call.options.addLabelRegex, addLabelRegex, "カート追加ラベルregexを注入");
assert.equal(call.options.visible, visible, "可視性判定を注入");
assert.equal(call.options.buttonText, buttonText, "ボタン文言抽出を注入");
assert.equal(call.options.expectedOrigin, locationRef.origin, "公式originを注入");
assert.equal(call.options.documentRef, documentRef, "live document参照を注入");
assert.equal(call.options.cssEscape, cssEscape, "CSS.escape adapterを注入");
assert.equal(call.options.officialImageUrl({ src: "https://cdn.shopify.com/s/files/product.jpg" }),
  "https://cdn.shopify.com/s/files/product.jpg", "Shopify CDNのHTTPS画像を許可");
assert.equal(call.options.officialImageUrl({ src: "http://cdn.shopify.com/s/files/product.jpg" }), "", "HTTP画像を拒否");
assert.equal(call.options.officialImageUrl({ src: "https://example.com/product.jpg" }), "", "外部画像hostを拒否");
assert.equal(call.options.officialImageUrl({ src: "https://cdn.shopify.com:8443/s/files/product.jpg" }), "", "非標準portを拒否");
assert.equal(call.options.officialImageUrl({ src: "https://user@cdn.shopify.com/s/files/product.jpg" }), "", "userinfo付き画像URLを拒否");
assert.equal(call.options.officialImageUrl({ src: "https://images.shopify.com/product.jpg" }), "", "Shopifyの別サブドメインを拒否");
assert.equal(call.options.officialImageUrl({ src: "/relative.jpg" }),
  "https://www.mellojoyjapan.com/relative.jpg", "公式origin内の相対画像をHTTPS URLへ正規化");

let defaultCall;
const defaultAdapter = context.MellojoyDomProductCollectorAdapter.createCollector({
  collector: { collect(...args) { defaultCall = args; return []; } }, locationRef, documentRef,
  expectedOrigin: locationRef.origin
});
defaultAdapter.collect();
assert.equal(defaultCall[0], documentRef, "既定rootはdocument");
assert.equal(defaultCall[1], locationRef.href, "既定pageUrlはlocation.href");
assert.throws(() => context.MellojoyDomProductCollectorAdapter.createCollector({ collector: {} }),
  /DOM product collector is required/, "collector未指定時は曖昧な状態で開始しない");

console.log("DOM collector adapter tests: PASS");
console.log("dependency injection / default root / official image allowlist / shared metrics verified offline.");
