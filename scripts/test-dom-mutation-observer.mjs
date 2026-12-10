import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const source = fs.readFileSync("extension/dom-mutation-observer.js", "utf8");
let observerCallback, observedTarget, observedOptions, disconnectCalled = false;
class FakeMutationObserver {
  constructor(callback) { observerCallback = callback; }
  observe(target, options) { observedTarget = target; observedOptions = options; }
  disconnect() { disconnectCalled = true; }
}
const context = vm.createContext({ MutationObserver: FakeMutationObserver });
vm.runInContext(source, context);
const api = context.MellojoyDomMutationObserver;
assert.ok(api && typeof api.observe === "function", "本番MutationObserverモジュールを読み込める");

const productLink = { nodeType: 1, matches: selector => selector.includes('a[href*="/products/"]'), querySelector: () => null };
const card = { nodeType: 1, matches: selector => selector.includes('[class*="card"]'), querySelector: () => productLink };
const productTarget = { nodeType: 1, parentElement: null,
  closest: selector => selector.includes('[class*="card"]') ? card : null };
const irrelevantTarget = { nodeType: 1, parentElement: null, closest: () => null };
const addedProduct = { nodeType: 1, matches: () => false, querySelector: selector => selector.includes("/products/") ? productLink : null };
const delivered = [];
const target = {};
const observer = api.observe({ target, locationRef: { pathname: "/" }, onRelevantMutations: records => delivered.push(records) });
assert.equal(observedTarget, target, "documentElement相当のtargetを監視する");
assert.deepEqual(Object.keys(observedOptions), ["childList","subtree","characterData","attributes","attributeFilter"], "監視オプションを固定する");
assert.equal(observedOptions.childList, true);
assert.equal(observedOptions.subtree, true);
assert.equal(observedOptions.characterData, true);
assert.equal(observedOptions.attributes, true);
assert.deepEqual(Array.from(observedOptions.attributeFilter), ["disabled","aria-disabled","class","data-available","data-stock","src","href"]);

observerCallback([{ type: "attributes", target: productTarget, addedNodes: [] }]);
assert.equal(delivered.length, 1, "商品カード配下の変更を通知する");
observerCallback([{ type: "attributes", target: irrelevantTarget, addedNodes: [] }]);
assert.equal(delivered.length, 1, "商品に関係しない変更は通知しない");
observerCallback([{ type: "childList", target: irrelevantTarget, addedNodes: [addedProduct] }]);
assert.equal(delivered.length, 2, "追加ノード内の商品リンクを検知する");
assert.equal(api.isRelevantMutation({ type: "attributes", target: irrelevantTarget, addedNodes: [] }, { pathname: "/products/example" }), false,
  "商品ページでも無関係なDOM変更を除外する");
assert.equal(typeof observer.disconnect, "function", "呼び出し元が監視を停止できる");
observer.disconnect();
assert.equal(disconnectCalled, true, "disconnectを元のObserverへ委譲する");
console.log("DOM MutationObserverテスト: PASS（商品カード変更・追加リンク・無関係DOM除外・監視条件・disconnect）");
