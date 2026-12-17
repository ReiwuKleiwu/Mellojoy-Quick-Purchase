import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

class Element {
  constructor(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.listeners = {};
    this.attributes = {};
    this.className = "";
    this.value = "";
    this.hidden = false;
    this.disabled = false;
    this.src = "";
    this.alt = "";
    this.validityMessage = "";
    this.reportValidityCount = 0;
    this._textContent = "";
  }
  set textContent(value) { this._textContent = String(value ?? ""); this.children = []; }
  get textContent() { return this._textContent + this.children.map(child => child.textContent || "").join(""); }
  get options() { return this.children; }
  append(...items) { this.children.push(...items); }
  replaceChildren(...items) { this.children = [...items]; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  addEventListener(type, callback) { this.listeners[type] = callback; }
  dispatchEvent(event) { return this.listeners[event.type]?.(event); }
  querySelector(selector) {
    const className = selector.startsWith(".") ? selector.slice(1) : "";
    const visit = node => {
      for (const child of node.children || []) {
        if (className && String(child.className || "").split(/\s+/).includes(className)) return child;
        const nested = visit(child);
        if (nested) return nested;
      }
      return null;
    };
    return visit(this);
  }
  setCustomValidity(message) { this.validityMessage = String(message || ""); }
  reportValidity() { this.reportValidityCount += 1; return !this.validityMessage; }
  async click() { if (!this.disabled) return this.listeners.click?.({ preventDefault() {} }); }
}
class DocumentFixture {
  constructor() { this.host = new Element("section"); }
  createElement(tagName) { return new Element(tagName); }
}
class FakeEvent {
  constructor(type, options = {}) { this.type = type; this.bubbles = Boolean(options.bubbles); }
}
function findAll(root, predicate) {
  const found = [];
  const visit = node => {
    if (predicate(node)) found.push(node);
    for (const child of node.children || []) visit(child);
  };
  visit(root);
  return found;
}
const source = fs.readFileSync("extension/popup-priority-slots-ui.js", "utf8");
const popupSource = fs.readFileSync("extension/popup.js", "utf8");
const htmlSource = (fs.readFileSync("extension/popup.html", "utf8") + fs.readFileSync("extension/control.html", "utf8"));
assert.ok(!/chrome\.(storage|runtime)/.test(source), "priority slot UI must not access Chrome Storage or Runtime");
assert.ok(popupSource.includes("MellojoyPopupPrioritySlotsUI.renderPrioritySlots") &&
  popupSource.includes("onGroupChange: async") && popupSource.includes("onVariantChange: async"),
  "Popup controller owns Storage writes and supplies UI callbacks");
assert.ok(htmlSource.indexOf('src="popup-priority-slots-ui.js"') < htmlSource.indexOf('src="popup.js"'),
  "priority slot UI module loads before the Popup controller");

const context = { Event: FakeEvent };
context.globalThis = context;
vm.runInNewContext(source, context);
const ui = context.MellojoyPopupPrioritySlotsUI;
assert.ok(ui && typeof ui.renderPrioritySlots === "function", "priority slot UI module is exposed");

const groups = [
  { code: "A001", name: "Series A", variants: [
    { code: "A001-1", name: "Variant 1", texture: "soft" },
    { code: "A001-2", name: "Variant 2", texture: "firm" }
  ] },
  { code: "A002", name: "Series B", variants: [
    { code: "A002-1", name: "Variant B", texture: "cream" }
  ] }
];
const candidates = [
  { code: "A001-1", name: "Variant 1", imageUrl: "https://cdn.example/a001.png" },
  { code: "A001-2", name: "Variant 2" },
  { code: "A002-1", name: "Variant B" }
];
const document = new DocumentFixture();
const groupCalls = [];
let groupResult = { ok: false, message: "duplicate group variant" };
let variantResult = { ok: false, message: "duplicate variant" };
const options = {
  document,
  host: document.host,
  candidates,
  slots: [{ groupCode: "A001", variantCode: "A001-1" }],
  productSeries: [],
  buildProductGroups: () => groups,
  normalizePrioritySlots: value => value,
  productGroupSearchText: item => (item.code + " " + item.name).toLocaleLowerCase("ja"),
  isOfficialImageUrl: url => String(url || "").startsWith("https://cdn.example/"),
  onGroupChange: async value => { groupCalls.push(value); return groupResult; },
  onVariantChange: async value => { groupCalls.push(value); return variantResult; }
};
ui.renderPrioritySlots(options);
assert.equal(document.host.children.length, 1, "one priority slot is rendered");
const search = findAll(document.host, node => node.className === "priority-search")[0];
const suggestions = findAll(document.host, node => node.className === "priority-suggestions")[0];
const groupSelect = findAll(document.host, node => node.className === "priority-group")[0];
const variant = findAll(document.host, node => node.className === "priority-variant")[0];
assert.ok(search && suggestions && groupSelect && variant, "search, group, and variant controls are rendered");
assert.equal(variant.disabled, false, "selected group enables its variant selector");
assert.equal(variant.value, "A001-1", "saved Variant selection is restored");

search.value = "Series B";
search.listeners.input();
assert.equal(suggestions.hidden, false, "matching group suggestions are shown");
assert.ok(suggestions.children.some(node => node.textContent.includes("Series B")));
assert.deepEqual(groupSelect.children.slice(1).map(option => option.value), ["A002"],
  "group options are filtered by the search query");

groupSelect.value = "A002";
await groupSelect.listeners.change();
assert.deepEqual(JSON.parse(JSON.stringify(groupCalls[0])), {
  index: 0, groupCode: "A002", autoVariant: "A002-1", previousGroupCode: "A001"
});
assert.equal(groupSelect.value, "A001", "rejected group selection restores the previous value");
assert.equal(groupSelect.validityMessage, "duplicate group variant");
assert.equal(groupSelect.reportValidityCount, 1);

groupResult = { ok: true };
groupSelect.value = "A002";
await groupSelect.listeners.change();
assert.equal(groupSelect.value, "A002", "accepted group selection remains selected");
assert.equal(groupSelect.validityMessage, "", "successful group selection clears validation");

const variantDocument = new DocumentFixture();
const variantCalls = [];
ui.renderPrioritySlots({
  ...options,
  document: variantDocument,
  host: variantDocument.host,
  slots: [{ groupCode: "A001", variantCode: "A001-1" }],
  onGroupChange: async () => ({ ok: true }),
  onVariantChange: async value => { variantCalls.push(value); return variantResult; }
});
const variantControl = findAll(variantDocument.host, node => node.className === "priority-variant")[0];
variantControl.value = "A001-2";
await variantControl.listeners.change();
assert.equal(variantControl.value, "A001-1", "rejected Variant selection restores the previous value");
assert.equal(variantControl.validityMessage, "duplicate variant");
assert.equal(variantControl.reportValidityCount, 1);
assert.deepEqual(JSON.parse(JSON.stringify(variantCalls.at(-1))), {
  index: 0, groupCode: "A001", variantCode: "A001-2", previousVariantCode: "A001-1"
});

variantResult = { ok: true };
variantControl.value = "A001-2";
await variantControl.listeners.change();
assert.equal(variantControl.value, "A001-2", "accepted Variant selection remains selected");
assert.equal(variantControl.validityMessage, "", "successful Variant selection clears validation");

const unsafeImageDocument = new DocumentFixture();
ui.renderPrioritySlots({
  ...options, document: unsafeImageDocument, host: unsafeImageDocument.host,
  candidates: [{ code: "A001-1", name: "Variant 1", imageUrl: "https://evil.example/track.png" }],
  isOfficialImageUrl: () => false
});
const unsafePreview = findAll(unsafeImageDocument.host, node => node.tagName === "img")[0];
assert.equal(unsafePreview.src, "", "untrusted candidate image is not loaded");
assert.equal(unsafePreview.hidden, true, "untrusted candidate image preview stays hidden");

assert.throws(() => ui.renderPrioritySlots({}), /dependencies are required/,
  "missing UI dependencies are rejected");

console.log("Popup priority slot UI callback-boundary tests passed.");
