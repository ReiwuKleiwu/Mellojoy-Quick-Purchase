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
    this.disabled = false;
    this.title = "";
  }
  replaceChildren() { this.children = []; }
  append(...items) { this.children.push(...items); }
  addEventListener(type, callback) { this.listeners[type] = callback; }
  async click() { await this.listeners.click?.(); }
}
class DocumentFixture {
  constructor() { this.host = new Element("section"); }
  querySelector(selector) { return selector === "#seriesList" ? this.host : null; }
  createElement(tagName) { return new Element(tagName); }
}
const source = fs.readFileSync("extension/popup-series-ui.js", "utf8");
const ui = vm.runInNewContext(source + "\nglobalThis.MellojoyPopupSeriesUI");
const buildEntries = (series, candidates) => [
  ...(series || []),
  ...[...new Set(candidates.map(item => item.parentCode).filter(Boolean))]
    .filter(code => !(series || []).some(item => item.code === code))
    .map(code => ({ code, name: code + " inferred", inferred: true }))
];
const document = new DocumentFixture();
const calls = [];
const dialogState = { prompt: "Renamed", confirm: true, alerts: [] };
const dialogs = {
  prompt: () => dialogState.prompt,
  alert: message => dialogState.alerts.push(message),
  confirm: () => dialogState.confirm
};
const candidates = [
  { code: "A001-1", parentCode: "A001" },
  { code: "A001-2", parentCode: "A001" }
];
ui.renderProductSeries({
  document, dialogs, series: [{ code: "A001", name: "Series A" }, { code: "Z001", name: "Empty" }],
  candidates, buildEntries,
  onRename: async (entry, name) => calls.push(["rename", entry.code, name]),
  onRemove: async entry => calls.push(["remove", entry.code])
});
assert.equal(document.host.children.length, 2);
const populated = document.host.children[0];
assert.equal(populated.children[0].textContent, "A001 · Series A（派生商品 2件）");
assert.equal(populated.children[2].disabled, true, "親シリーズに派生商品がある場合は削除不可");
await populated.children[1].click();
assert.deepEqual(calls, [["rename", "A001", "Renamed"]]);
await populated.children[2].click();
assert.equal(calls.length, 1, "派生商品があるシリーズの削除 callback を呼ばない");

const emptySeries = document.host.children[1];
assert.equal(emptySeries.children[2].disabled, false);
await emptySeries.children[1].click();
await emptySeries.children[2].click();
assert.deepEqual(calls[1], ["rename", "Z001", "Renamed"]);
assert.deepEqual(calls[2], ["remove", "Z001"]);

dialogState.prompt = "   ";
await emptySeries.children[1].click();
assert.equal(dialogState.alerts.length, 1, "空のシリーズ名は保存せず警告する");
dialogState.prompt = null;
await emptySeries.children[1].click();
assert.equal(calls.length, 3, "キャンセル時は rename callback を呼ばない");
dialogState.confirm = false;
await emptySeries.children[2].click();
assert.equal(calls.length, 3, "削除確認キャンセル時は remove callback を呼ばない");
console.log("Popup series UI test: PASS");
