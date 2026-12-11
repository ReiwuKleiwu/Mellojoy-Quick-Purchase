import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

class FakeElement {
  constructor(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.dataset = {};
  }
  append(...children) {
    this.children.push(...children);
  }
}
const document = { createElement: tagName => new FakeElement(tagName) };
const context = { Object, Array, String, globalThis: null };
context.globalThis = context;
vm.runInNewContext(fs.readFileSync("extension/popup-discovery-card-ui.js", "utf8"), context);
const api = context.MellojoyPopupDiscoveryCardUI;
assert.ok(api, "Popup discovery card UI utility is exposed");

const item = {
  imageUrl: "https://cdn.shopify.com/s/files/1/discovery.jpg",
  url: "https://www.mellojoyjapan.com/products/discovery"
};
const viewModel = {
  linkText: "Z099 · 新しい商品",
  detailText: "在庫あり表示を検知 ／ 登録前の照合候補",
  evidenceText: "商品コード取得済み ／ 日本公式商品URL確認済み",
  evidenceRisk: "new"
};
const header = api.createDiscoveryCardHeader(document, item, viewModel);
assert.equal(header.row.tagName, "article");
assert.equal(header.row.className, "candidate discovery-card");
assert.equal(header.thumb.tagName, "img");
assert.equal(header.thumb.className, "candidate-thumb");
assert.equal(header.thumb.alt, "");
assert.equal(header.thumb.loading, "lazy");
assert.equal(header.thumb.src, item.imageUrl);
assert.equal(header.thumb.hidden, false);
assert.equal(header.body.className, "discovery-body");
assert.equal(header.link.tagName, "a");
assert.equal(header.link.className, "discovery-link");
assert.equal(header.link.href, item.url);
assert.equal(header.link.target, "_blank");
assert.equal(header.link.rel, "noopener noreferrer");
assert.equal(header.link.textContent, viewModel.linkText);
assert.equal(header.detail.className, "discovery-state");
assert.equal(header.detail.textContent, viewModel.detailText);
assert.equal(header.evidence.className, "discovery-state");
assert.equal(header.evidence.textContent, viewModel.evidenceText);
assert.equal(header.evidence.dataset.risk, "new");
assert.deepEqual(header.row.children, [header.thumb, header.body]);
assert.deepEqual(header.body.children, [header.link, header.detail, header.evidence]);

const withoutImage = api.createDiscoveryCardHeader(document, { url: item.url }, viewModel);
assert.equal(withoutImage.thumb.src, "");
assert.equal(withoutImage.thumb.hidden, true);
process.stdout.write("Popup discovery card header DOM tests passed.\n");
