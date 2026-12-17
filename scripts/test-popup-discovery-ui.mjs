import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

class Element {
  constructor(tagName) {
    this.tagName = tagName; this.children = []; this.listeners = []; this._textContent = "";
    this._innerHTML = ""; this.className = ""; this.dataset = {}; this.disabled = false;
    this.attributes = {}; this.href = ""; this.tabIndex = 0; this.src = "";
    this.hidden = false; this.value = ""; this.checked = false;
    this.classList = { add: value => { this.className = (this.className + " " + value).trim(); } };
  }
  set textContent(value) { this._textContent = String(value ?? ""); this.children = []; }
  get textContent() { return this._textContent + this.children.map(child => child.textContent || "").join(""); }
  set innerHTML(value) { this._innerHTML = String(value); const first = this._innerHTML.match(/<option\s+value="([^"]*)"/); if (first) this.value = first[1]; }
  get innerHTML() { return this._innerHTML; }
  get options() { return this.children; }
  append(...items) { this.children.push(...items); }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  removeAttribute(name) { delete this.attributes[name]; if (name === "href") this.href = ""; }
  replaceChildren(...items) { this.children = [...items]; }
  addEventListener(type, callback) { this.listeners[type] = callback; }
  async click() { if (!this.disabled) await this.listeners.click?.(); }
}
class DocumentFixture {
  constructor() { this.host = new Element("section"); }
  querySelector(selector) { return selector === "#discoveredList" ? this.host : null; }
  createElement(tagName) { return new Element(tagName); }
  createTextNode(text) { return { textContent: String(text) }; }
}
function findAll(root, predicate) {
  const found = [];
  const visit = node => { if (predicate(node)) found.push(node); for (const child of node.children || []) visit(child); };
  visit(root); return found;
}
function findButton(root, text) { return findAll(root, node => node.tagName === "button" && node.textContent === text)[0]; }
const source = fs.readFileSync("extension/popup-discovery-ui.js", "utf8");
assert.ok(!/chrome\.(storage|runtime)/.test(source), "UI module must not access Storage or Runtime");
const context = { URL }; context.globalThis = context;
vm.runInNewContext(source, context);
const ui = context.MellojoyPopupDiscoveryUI;
assert.ok(ui, "Popup discovery UI module is exposed");
const document = new DocumentFixture(), calls = [];
let confirmResult = false;
const dialogs = { alert: message => calls.push(["alert", message]), confirm: () => confirmResult };
const item = { code: "X001", name: "New product", state: "available", url: "https://www.mellojoyjapan.com/products/new-product", imageUrl: "https://cdn.example/new.png" };
const candidates = [{ code: "A001", name: "Existing product", productUrl: "https://www.mellojoyjapan.com/products/existing", imageUrl: "https://cdn.example/existing.png" }];
ui.renderDiscoveredProducts({
  document, host: document.host, discoveries: [item], candidates, series: [{ code: "A001", name: "Parent A" }],
  preparationUtils: {
    buildSeriesEntries: (candidateList, seriesList) => new Map((seriesList || []).map(entry => [entry.code, entry])),
    resolveSeriesImage: () => "",
    buildBranchOptions: () => ({ options: [1, 2], usedNumbers: [], currentSuffix: 0, selectedValue: "" }),
    findCandidateMatches: () => []
  },
  discoveryUtils: {
    normalizeKeyword: value => String(value || "").toLowerCase(),
    normalizeName: value => String(value || "").toLowerCase(),
    normalizeProductUrl: value => String(value || "").startsWith("https://www.mellojoyjapan.com/products/") ? value : "",
    assessCatalogCandidate: () => ({ codeConflicts: [], nameMatches: [] })
  },
  viewUtils: { buildDiscoveryCardViewModel: () => ({ linkText: "X001 · New product", detailText: "在庫あり表示を検知 ／ 登録前の照合候補", evidenceText: "商品コード取得済み ／ 日本公式商品URL確認済み", evidenceRisk: "new" }) },
  thumbnailUtils: { isOfficialImageUrl: url => String(url || "").startsWith("https://cdn.example/") },
  dialogs,
  onHold: async value => calls.push(["hold", value.code]),
  onIgnore: async value => calls.push(["ignore", value.code]),
  onDelete: async value => calls.push(["delete", value.code]),
  onLink: async value => calls.push(["link", value.item.code, value.selectedTarget, value.applyImage]),
  onRegister: async value => calls.push(["register", value.item.code, value.code, value.name, value.kind, value.selectedParent])
});
assert.equal(document.host.children.length, 1);
assert.equal(document.host.children[0].className, "candidate discovery-card");
const discoveryLink = findAll(document.host, node => node.tagName === "a")[0];
assert.equal(discoveryLink.href, item.url, "official product links are normalized and clickable");
assert.ok(findButton(document.host, "Register as new"));
assert.ok(findButton(document.host, "Hold"));
assert.ok(findButton(document.host, "Exclude"));
assert.ok(!calls.some(call => call[0] === "register" || call[0] === "link"), "rendering never triggers write callbacks");
await findButton(document.host, "Hold").click();
assert.deepEqual(calls.at(-1), ["hold", "X001"]);
confirmResult = false;
await findButton(document.host, "Exclude").click();
assert.equal(calls.some(call => call[0] === "ignore"), false, "cancel prevents ignore callback");
confirmResult = true;
await findButton(document.host, "Exclude").click();
assert.deepEqual(calls.at(-1), ["ignore", "X001"]);
await findButton(document.host, "Delete from history").click();
assert.deepEqual(calls.at(-1), ["delete", "X001"]);
await findButton(document.host, "Register as new").click();
assert.deepEqual(calls.at(-1), ["register", "X001", "X001", "New product", "single", ""]);
await findButton(document.host, "Select existing product").click();
const choice = findAll(document.host, node => node.className === "discovery-choice").find(node => node.textContent.includes("A001 · Existing product"));
assert.ok(choice, "existing candidate choice is rendered");
await choice.click();
const linkButton = findButton(document.host, "Merge into selected existing product");
assert.equal(linkButton.disabled, false, "link is enabled only after explicit target selection");
await linkButton.click();
assert.deepEqual(calls.at(-1), ["link", "X001", "A001", true]);
ui.renderDiscoveredProducts({ document, host: document.host, discoveries: [], candidates, series: [], preparationUtils: {}, discoveryUtils: {}, viewUtils: {}, thumbnailUtils: {}, dialogs,
  onHold: async () => {}, onIgnore: async () => {}, onDelete: async () => {}, onLink: async () => {}, onRegister: async () => {} });
assert.equal(document.host.children.length, 0, "empty discoveries clear the host");
const unsafeDocument = new DocumentFixture();
const unsafeItem = { ...item, url: "https://evil.example/products/phishing", imageUrl: "https://evil.example/track.png" };
ui.renderDiscoveredProducts({
  document: unsafeDocument, host: unsafeDocument.host, discoveries: [unsafeItem], candidates, series: [],
  preparationUtils: {
    buildSeriesEntries: () => new Map(), resolveSeriesImage: () => "", buildBranchOptions: () => ({ options: [], usedNumbers: [], selectedValue: "" }),
    findCandidateMatches: () => []
  },
  discoveryUtils: { normalizeProductUrl: value => value.startsWith("https://www.mellojoyjapan.com/") ? value : "" },
  viewUtils: { buildDiscoveryCardViewModel: () => ({ linkText: "unsafe", detailText: "", evidenceText: "", evidenceRisk: "new" }) },
  thumbnailUtils: { isOfficialImageUrl: url => url.startsWith("https://cdn.shopify.com/") },
  dialogs, onHold: async () => {}, onIgnore: async () => {}, onDelete: async () => {}, onLink: async () => {}, onRegister: async () => {}
});
const unsafeLink = findAll(unsafeDocument.host, node => node.tagName === "a")[0];
const unsafeThumb = findAll(unsafeDocument.host, node => node.tagName === "img")[0];
assert.equal(unsafeLink.href, "", "external product links are not rendered as clickable links");
assert.equal(unsafeLink.attributes["aria-disabled"], "true");
assert.equal(unsafeThumb.src, "", "external image URLs are not loaded");
assert.equal(unsafeThumb.hidden, true);
console.log("Popup discovery UI callback-boundary tests passed.");
