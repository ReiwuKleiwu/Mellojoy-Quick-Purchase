import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const domSource = fs.readFileSync("extension/dom-product-collector.js", "utf8");
const dispatchSource = fs.readFileSync("extension/detection-dispatch-utils.js", "utf8");
const domContext = vm.createContext({ URL, Map, Set, Object, String, Number, Array, RegExp });
vm.runInContext(domSource, domContext, { timeout: 1000 });
const dom = domContext.MellojoyDomProductCollector;

const clone = {
  innerText: "商品A040\n追加済み\n数量 1",
  textContent: "商品A040追加済み数量 1",
  querySelectorAll(selector) {
    assert.ok(selector.includes("button") && selector.includes("[role=\"button\"]"),
      "action UI controlsをcloneから除去する");
    return [{
      remove() {
        clone.innerText = "商品A040";
        clone.textContent = "商品A040";
      }
    }];
  }
};
const scope = {
  innerText: "商品A040\n追加済み\n数量 1",
  textContent: "商品A040追加済み数量 1",
  cloneNode(deep) { assert.equal(deep, true); return clone; }
};
assert.equal(dom.identityTextWithoutActions(scope), "商品A040",
  "商品カードのボタン/操作UI文言を商品identity textから除外する");
assert.equal(dom.stableProductName("商品A040", "商品A040 追加済み"), "商品A040",
  "商品タイトルを優先し、action UIの文言をnameに混入させない");
assert.equal(dom.stableProductName("", "商品A040"),
  "商品A040", "タイトルnodeがない場合はaction UIを除いた本文をfallbackに使う");

const dispatchContext = vm.createContext({ Map, Object, Number, String, Array, Promise, Set });
vm.runInContext(dispatchSource, dispatchContext, { timeout: 1000 });
const signature = dispatchContext.MellojoyDetectionDispatchUtils.getDetectionItemSignature;
const before = signature({
  code: "A040", name: "商品A040 追加", productTitle: "商品A040",
  url: "https://www.mellojoyjapan.com/products/a040", state: "available",
  isProductPage: false, imageUrl: "https://cdn.shopify.com/a040.jpg"
});
const after = signature({
  code: "A040", name: "商品A040 追加済み 数量1", productTitle: "商品A040",
  url: "https://www.mellojoyjapan.com/products/a040", state: "available",
  isProductPage: false, imageUrl: "https://cdn.shopify.com/a040.jpg"
});
assert.equal(after, before,
  "productTitleがある場合、カード操作文言の変化で同一商品のsignatureを変えない");
assert.notEqual(signature({
  code: "A040", name: "商品A040", productTitle: "商品A040",
  url: "https://www.mellojoyjapan.com/products/a040", state: "sold-out",
  isProductPage: false, imageUrl: "https://cdn.shopify.com/a040.jpg"
}), before, "実際の在庫state変化はsignatureに反映する");

const domText = fs.readFileSync("extension/dom-product-collector.js", "utf8");
assert.ok(domText.includes("cardName: stableProductName(productTitle, identityText)") &&
  domText.includes("stock: stockState(card, fullText") &&
  domText.includes("name: stableProductName(heading, identityText)"),
  "identity textと在庫判定用full textを分離する");
console.log("Stable DOM product identity tests: PASS");
