import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const source = fs.readFileSync("extension/page-bridge.js", "utf8"), messages = [], observers = [];
const scripts = [{ textContent: JSON.stringify({ product: { handle: "mellojoy-souffle", title: "メロジョイ贅沢スフレ",
  variants: [{ id: 12345, sku: "Z072-8", title: "いちご", available: true }] } }),
  nodeType: 1, matches: () => true, querySelector: () => null }];
const document = { documentElement: {}, querySelectorAll: () => scripts, addEventListener: () => {} };
class MockMutationObserver { constructor(callback) { this.callback = callback; observers.push(this); } observe() {} }
const windowListeners = {};
const window = { __mellojoyPageStateBridgeLoaded: false,
  ShopifyAnalytics: { meta: { product: { handle: "mellojoy-souffle", title: "メロジョイ贅沢スフレ",
    variants: [{ id: 12345, sku: "Z072-8", title: "いちご", available: true }] } } },
  meta: {}, addEventListener: (name, callback) => { windowListeners[name] = callback; },
  postMessage: (message, targetOrigin) => messages.push({ message, targetOrigin }) };
vm.runInNewContext(source, { window, document, location: { origin: "https://www.mellojoyjapan.com" },
  MutationObserver: MockMutationObserver, requestAnimationFrame: callback => callback(),
  performance: { now: () => 10 }, Date, JSON, Array, Object, String, Number, Set, Map });
assert.equal(messages.length, 1, "初期状態を1回通知する");
assert.equal(messages[0].targetOrigin, "https://www.mellojoyjapan.com", "同一オリジンに限定して通知する");
assert.equal(messages[0].message.products.length, 1, "globalとJSON scriptの同一商品を重複排除する");
assert.equal(messages[0].message.products[0].variants[0].sku, "Z072-8", "Shopify SKUを抽出する");
assert.equal(messages[0].message.products[0].variants[0].available, true, "在庫値は参考データとして抽出する");
assert.equal(observers.length, 1, "JSON script追加の監視を開始する");
windowListeners.message({ source: window, origin: "https://www.mellojoyjapan.com",
  data: { source: "mellojoy-content-script", type: "request-page-state" } });
assert.equal(messages.length, 2, "Content Scriptのhandshakeに同一snapshotを再送する");
assert.equal(messages[1].message.reason, "content-script-request", "handshakeによる再送理由を記録する");
scripts.push({ textContent: JSON.stringify({ product: { handle: "mellojoy-donut", title: "Mellojoy ドーナツ",
  variants: [{ id: 54321, sku: "A041", title: "ブラインド", available: false }] } }),
  nodeType: 1, matches: () => true, querySelector: () => null });
observers[0].callback([{ type: "childList", addedNodes: [scripts[1]] }]);
assert.equal(messages.length, 3, "JSON script追加後に新しいsnapshotを通知する");
assert.equal(messages[2].message.products.length, 2, "追加された商品情報を含める");
assert.equal(messages[2].message.reason, "json-script-added", "更新理由を記録する");
scripts[1].textContent = JSON.stringify({ products: [
  { handle: "mellojoy-donut", title: "Mellojoy ドーナツ",
    variants: [{ id: 54321, sku: "A041", title: "ブラインド", available: false }] },
  { handle: "mellojoy-cake", title: "Mellojoy Cake",
    variants: [{ id: 99999, sku: "Z048-10", title: "ケーキ", available: true }] }
] });
observers[0].callback([{ type: "childList", target: scripts[1], addedNodes: [] }]);
assert.equal(messages.length, 4, "既存JSON scriptの内容変更も検知する");
assert.equal(messages[3].message.products.length, 3, "更新されたJSON scriptの内容を再取得する");
console.log("Page state bridge tests passed: 13 assertions.");