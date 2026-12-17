import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

class Element {
  constructor(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.textContent = "";
    this.className = "";
  }
  replaceChildren() { this.children = []; }
  append(...items) { this.children.push(...items); }
}
class DocumentFixture {
  constructor() {
    this.elements = {
      "#communicationLog": new Element("section"),
      "#communicationSummary": new Element("p")
    };
  }
  querySelector(selector) { return this.elements[selector] || null; }
  createElement(tagName) { return new Element(tagName); }
}
const source = fs.readFileSync("extension/popup-communication-ui.js", "utf8");
const ui = vm.runInNewContext(source + "\nglobalThis.MellojoyPopupCommunicationUI");
const document = new DocumentFixture();
ui.renderCommunication({ document, logs: [] });
assert.equal(document.elements["#communicationSummary"].textContent, "Waiting for communication");
assert.equal(document.elements["#communicationLog"].children.length, 1);
assert.equal(document.elements["#communicationLog"].children[0].textContent,
  "Send/receive logs will appear here once monitoring starts.");

const entries = Array.from({ length: 35 }, (_, index) => ({
  at: 1760000000000 + index * 1000,
  direction: index % 2 ? "Response" : "要求",
  ms: index % 2 ? index * 10 : undefined,
  message: "fixture-" + index
}));
ui.renderCommunication({ document, logs: entries });
const panel = document.elements["#communicationLog"];
assert.equal(panel.children.length, 30, "最新30件だけを表示する");
assert.equal(panel.children[0].children[2].textContent, "fixture-34", "最新ログを先頭に表示する");
assert.equal(panel.children[29].children[2].textContent, "fixture-5", "30件より古いログを表示しない");
assert.ok(document.elements["#communicationSummary"].textContent.includes("recent average response"));
assert.equal(panel.children[0].className, "communication-entry request");
assert.equal(panel.children[1].className, "communication-entry response");
console.log("Popup communication UI test: PASS");
