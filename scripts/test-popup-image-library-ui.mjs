import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

class Element {
  constructor(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.listeners = {};
    this.textContent = "";
    this.className = "";
    this.src = "";
    this.alt = "";
    this.value = "";
    this.selected = false;
    this.disabled = false;
  }
  replaceChildren() { this.children = []; }
  append(...items) { this.children.push(...items); }
  addEventListener(type, callback) { this.listeners[type] = callback; }
  async click() { await this.listeners.click?.(); }
}
class DocumentFixture {
  constructor() {
    this.elements = {
      "#imageLibraryList": new Element("section"),
      "#imageLibraryCount": new Element("span")
    };
  }
  querySelector(selector) { return this.elements[selector] || null; }
  createElement(tagName) { return new Element(tagName); }
}
const source = fs.readFileSync("extension/popup-image-library-ui.js", "utf8");
const ui = vm.runInNewContext(source + "\nglobalThis.MellojoyPopupImageLibraryUI");
const document = new DocumentFixture();
const alerts = [];
const assignments = [];
const dialogs = { alert: message => alerts.push(message) };
const candidates = [
  { code: "A001-1", name: "商品A", manualImageUrl: "https://cdn.example/a.png" },
  { code: "A002-1", name: "商品B" }
];
const images = [
  { url: "https://cdn.example/a.png", title: "画像A", sourceCode: "A001-1", source: "公式" },
  { url: "https://cdn.example/b.png", alt: "画像B", sourceCode: "A002-1" },
  { url: "https://example.invalid/c.png", title: "非公式画像" }
];
ui.renderImageLibrary({
  document, dialogs, images, candidates,
  isOfficialImageUrl: url => url.startsWith("https://cdn.example/"),
  onAssign: async (image, code) => assignments.push([image.url, code])
});
assert.equal(String(document.elements["#imageLibraryCount"].textContent), "3");
const cards = document.elements["#imageLibraryList"].children;
assert.equal(cards.length, 3);
assert.equal(cards[0].children[0].src, images[0].url);
assert.equal(cards[0].children[1].children[0].textContent, "画像A");
assert.equal(cards[0].children[2].children[1].selected, true);
assert.equal(cards[2].children[3].disabled, true, "非公式画像は割当不可");
assert.equal(cards[2].children[0].src, "", "非公式画像のプレビューは読み込まない");
assert.equal(cards[2].children[0].hidden, true, "非公式画像のプレビューを非表示にする");
await cards[0].children[3].click();
assert.equal(alerts.length, 1, "割当先未選択時は警告する");
cards[0].children[2].value = "A001-1";
await cards[0].children[3].click();
assert.deepEqual(assignments, [[images[0].url, "A001-1"]]);
await cards[2].children[3].click();
assert.equal(assignments.length, 1, "非公式画像の割当callbackを実行しない");

ui.renderImageLibrary({
  document, dialogs, images: [], candidates,
  isOfficialImageUrl: () => true,
  onAssign: async () => {}
});
assert.equal(String(document.elements["#imageLibraryCount"].textContent), "0");
assert.equal(document.elements["#imageLibraryList"].children.length, 1);
assert.match(document.elements["#imageLibraryList"].children[0].textContent, /No images yet/);
console.log("Popup image library UI test: PASS");
