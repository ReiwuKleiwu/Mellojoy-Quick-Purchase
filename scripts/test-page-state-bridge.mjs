import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync("extension/page-bridge.js", "utf8");
const messages = [], observers = [], windowListeners = {};
let clock = 10, parseCalls = 0;
const jsonApi = {
  parse(raw) { parseCalls++; return JSON.parse(raw); },
  stringify: JSON.stringify
};
const scripts = [{
  textContent: JSON.stringify({ product: { handle: "mellojoy-souffle", title: "メロジョイ贅沢スフレ",
    variants: [{ id: 12345, sku: "Z072-8", title: "いちご", available: true }] } }),
  nodeType: 1, matches: () => true, querySelector: () => null
}];
const document = { documentElement: {}, querySelectorAll: () => scripts, addEventListener: () => {} };
class MockMutationObserver {
  constructor(callback) { this.callback = callback; observers.push(this); }
  observe() {}
}
const window = {
  __mellojoyPageStateBridgeLoaded: false,
  ShopifyAnalytics: { meta: { product: { handle: "mellojoy-souffle", title: "メロジョイ贅沢スフレ",
    variants: [{ id: 12345, sku: "Z072-8", title: "いちご", available: true }] } } },
  meta: {},
  addEventListener: (name, callback) => { windowListeners[name] = callback; },
  postMessage: (message, targetOrigin) => messages.push({ message, targetOrigin })
};
vm.runInNewContext(source, {
  window, document, location: { origin: "https://www.mellojoyjapan.com" },
  MutationObserver: MockMutationObserver, requestAnimationFrame: callback => callback(),
  performance: { now: () => (clock += 0.25) }, Date, JSON: jsonApi,
  Array, Object, String, Number, Set, Map, WeakMap, TextEncoder
});

assert.equal(messages.length, 1, "初期状態を1回通知する");
assert.equal(messages[0].targetOrigin, "https://www.mellojoyjapan.com", "同一オリジンに限定して通知する");
assert.equal(messages[0].message.products.length, 1, "globalとJSON scriptの同一商品を重複排除する");
assert.equal(messages[0].message.products[0].variants[0].sku, "Z072-8", "Shopify SKUを抽出する");
assert.equal(messages[0].message.products[0].variants[0].available, true, "在庫値は参考データとして抽出する");
assert.equal(messages[0].message.metrics.jsonScriptParsedCount, 1, "初回はJSON scriptを1回parseする");
assert.ok(messages[0].message.metrics.jsonScriptBytes > 0, "JSON scriptのUTF-8サイズを記録する");
assert.ok(messages[0].message.metrics.jsonScriptParseMs >= 0, "JSON.parse所要時間を記録する");
assert.equal(observers.length, 1, "JSON script追加の監視を開始する");

windowListeners.message({ source: window, origin: "https://www.mellojoyjapan.com",
  data: { source: "mellojoy-content-script", type: "request-page-state" } });
assert.equal(messages.length, 2, "Content Scriptのhandshakeに同一snapshotを再送する");
assert.equal(messages[1].message.reason, "content-script-request", "handshakeによる再送理由を記録する");
assert.equal(parseCalls, 1, "handshake時に同一JSONを再parseしない");
assert.equal(messages[1].message.metrics.jsonScriptParsedCount, 0, "cache hit時のparse回数は0");
assert.equal(messages[1].message.metrics.jsonScriptCacheHits, 1, "handshakeでJSON parse cache hitを記録する");

scripts.push({
  textContent: JSON.stringify({ product: { handle: "mellojoy-donut", title: "Mellojoy ドーナツ",
    variants: [{ id: 54321, sku: "A041", title: "ブラインド", available: false }] } }),
  nodeType: 1, matches: () => true, querySelector: () => null
});
observers[0].callback([{ type: "childList", target: scripts[1], addedNodes: [] }]);
assert.equal(messages.length, 3, "JSON script追加後に新しいsnapshotを通知する");
assert.equal(messages[2].message.products.length, 2, "追加された商品情報を含める");
assert.equal(messages[2].message.reason, "json-script-added", "更新理由を記録する");
assert.equal(messages[2].message.metrics.jsonScriptParsedCount, 1, "追加scriptだけをparseする");
assert.equal(messages[2].message.metrics.jsonScriptCacheHits, 1, "既存scriptはcacheから再利用する");

scripts[1].textContent = JSON.stringify({ products: [
  { handle: "mellojoy-donut", title: "Mellojoy ドーナツ",
    variants: [{ id: 54321, sku: "A041", title: "ブラインド", available: false }] },
  { handle: "mellojoy-cake", title: "Mellojoy Cake",
    variants: [{ id: 99999, sku: "Z048-10", title: "ケーキ", available: true }] }
] });
observers[0].callback([{ type: "childList", target: scripts[1], addedNodes: [] }]);
assert.equal(messages.length, 4, "既存JSON scriptの内容変更も検知する");
assert.equal(messages[3].message.products.length, 3, "更新されたJSON scriptの内容を再取得する");
assert.equal(messages[3].message.metrics.jsonScriptParsedCount, 1, "変更されたscriptだけをparseする");
assert.equal(messages[3].message.metrics.jsonScriptCacheHits, 1, "変更されていないscriptは再利用する");
assert.equal(parseCalls, 3, "初回・追加・変更の3回だけJSON.parseする");

const beforeUnrelatedMutation = messages.length;
observers[0].callback([{ type: "attributes", target: document.documentElement, addedNodes: [] }]);
assert.equal(messages.length, beforeUnrelatedMutation, "JSON scriptと無関係なDOM mutationでは再収集しない");

clock = 2500;
for (let i = 0; i < 100; i++) {
  observers[0].callback([{ type: "childList", target: scripts[1], addedNodes: [] }]);
}
assert.equal(parseCalls, 3, "同一JSONへの大量mutationでJSON.parseを繰り返さない");
clock = 4000;
observers[0].callback([{ type: "childList", target: scripts[1], addedNodes: [] }]);
const metricsMessages = messages.filter(entry => entry.message.type === "metrics");
assert.ok(metricsMessages.length >= 1, "snapshotに変化がない場合も集約した解析メトリクスを送信する");
assert.ok(metricsMessages.at(-1).message.metrics.jsonScriptCacheHits >= 100,
  "大量mutation時のparse cache hit数を集約して記録する");

const oversized = { textContent: "x".repeat(262145), nodeType: 1,
  matches: () => true, querySelector: () => null };
scripts.push(oversized);
clock = 6000;
observers[0].callback([{ type: "childList", target: oversized, addedNodes: [] }]);
assert.equal(parseCalls, 3, "256KB超のJSON scriptはparseしない");
const lastMetrics = messages.filter(entry => entry.message.type === "metrics").at(-1).message.metrics;
assert.ok(lastMetrics.jsonScriptOversizeCount >= 1, "上限超過script数を記録する");
assert.ok(lastMetrics.jsonScriptBytes > 262144, "上限超過scriptも対象サイズとして計測する");

console.log("Page state bridge tests passed: unchanged JSON parse cache, 100-mutation stress, size/time metrics, and detection-preserving snapshots.");
