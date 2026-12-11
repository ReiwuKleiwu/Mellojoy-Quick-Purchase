import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

class Element {
  constructor(tagName) {
    this.tagName = tagName; this.children = []; this.listeners = []; this._textContent = "";
    this._innerHTML = ""; this.className = ""; this.dataset = {}; this.disabled = false;
    this.hidden = false; this.value = ""; this.checked = false;
    this.classList = { add: value => { this.className = (this.className + " " + value).trim(); } };
  }
  set textContent(value) { this._textContent = String(value ?? ""); this.children = []; }
  get textContent() { return this._textContent + this.children.map(child => child.textContent || "").join(""); }
  set innerHTML(value) { this._innerHTML = String(value); const first = this._innerHTML.match(/<option\s+value="([^"]*)"/); if (first) this.value = first[1]; }
  get innerHTML() { return this._innerHTML; }
  get options() { return this.children; }
  append(...items) { this.children.push(...items); }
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
vm.runInNewContext(fs.readFileSync("extension/popup-discovery-view-utils.js", "utf8"), context);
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
  viewUtils: context.MellojoyPopupDiscoveryViewUtils,
  thumbnailUtils: { isOfficialImageUrl: url => String(url || "").startsWith("https://cdn.example/") },
  dialogs,
  onHold: async value => calls.push(["hold", value.code]),
  onIgnore: async value => calls.push(["ignore", value.code]),
  onDelete: async value => calls.push(["delete", value.code]),
  onLink: async value => calls.push(["link", value.item.code, value.selectedTarget, value.applyImage]),
  onRegister: async value => calls.push(["register", value.item.code, value.code, value.name, value.kind, value.selectedParent])
});
assert.equal(document.host.children.length, 2, "priority summary is rendered before the discovery card");
assert.equal(document.host.children[0].className, "discovery-priority-summary");
assert.match(document.host.children[0].textContent, /表示順のみで、登録・購入可否は変わりません/);
assert.equal(document.host.children[1].className, "candidate discovery-card");
assert.ok(findAll(document.host, node => node.className === "discovery-priority").some(node => node.textContent === "既存一致候補なし"));
assert.ok(findButton(document.host, "新規登録"));
assert.ok(findButton(document.host, "保留"));
assert.ok(findButton(document.host, "対象外"));
assert.ok(!calls.some(call => call[0] === "register" || call[0] === "link"), "rendering never triggers write callbacks");
await findButton(document.host, "保留").click();
assert.deepEqual(calls.at(-1), ["hold", "X001"]);
confirmResult = false;
await findButton(document.host, "対象外").click();
assert.equal(calls.some(call => call[0] === "ignore"), false, "cancel prevents ignore callback");
confirmResult = true;
await findButton(document.host, "対象外").click();
assert.deepEqual(calls.at(-1), ["ignore", "X001"]);
await findButton(document.host, "履歴から削除").click();
assert.deepEqual(calls.at(-1), ["delete", "X001"]);
await findButton(document.host, "新規登録").click();
assert.deepEqual(calls.at(-1), ["register", "X001", "X001", "New product", "single", ""]);
await findButton(document.host, "既存商品を選択").click();
const choice = findAll(document.host, node => node.className === "discovery-choice").find(node => node.textContent.includes("A001 · Existing product"));
assert.ok(choice, "existing candidate choice is rendered");
await choice.click();
const linkButton = findButton(document.host, "選択した既存商品に統合");
assert.equal(linkButton.disabled, false, "link is enabled only after explicit target selection");
await linkButton.click();
assert.deepEqual(calls.at(-1), ["link", "X001", "A001", true]);
ui.renderDiscoveredProducts({ document, host: document.host, discoveries: [], candidates, series: [], preparationUtils: {}, discoveryUtils: {}, viewUtils: {}, thumbnailUtils: {}, dialogs,
  onHold: async () => {}, onIgnore: async () => {}, onDelete: async () => {}, onLink: async () => {}, onRegister: async () => {} });
assert.equal(document.host.children.length, 0, "empty discoveries clear the host");
console.log("Popup discovery UI callback-boundary tests passed.");
