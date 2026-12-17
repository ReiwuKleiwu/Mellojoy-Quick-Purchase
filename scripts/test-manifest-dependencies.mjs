import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const extensionDir = path.resolve("extension");
const manifest = JSON.parse(fs.readFileSync(path.join(extensionDir, "manifest.json"), "utf8"));
assert.ok(!manifest.permissions.includes("activeTab"), "未使用のactiveTab権限を要求しないこと");
const backgroundPath = path.join(extensionDir, manifest.background.service_worker);
assert.ok(fs.existsSync(backgroundPath), "ManifestのService Workerが存在すること");
assert.ok(fs.existsSync(path.join(extensionDir, manifest.action.default_popup)), "ManifestのPopupが存在すること");

for (const [index, entry] of (manifest.content_scripts || []).entries()) {
  assert.ok(Array.isArray(entry.js) && entry.js.length > 0, `content_scripts[${index}]にJSファイルがあること`);
  assert.equal(new Set(entry.js).size, entry.js.length, `content_scripts[${index}]に重複JS参照がないこと`);
  for (const file of entry.js) {
    assert.ok(!path.isAbsolute(file) && !file.split(/[\\/]/).includes(".."), `Content Script参照がextension内に限定されること: ${file}`);
    assert.ok(fs.existsSync(path.join(extensionDir, file)), `Content Script参照先が存在すること: ${file}`);
  }
}

const pageBridge = (manifest.content_scripts || []).find(entry => entry.js.includes("page-bridge.js"));
assert.ok(pageBridge && pageBridge.world === "MAIN" && pageBridge.run_at === "document_start",
  "page-bridge.jsはMAIN world / document_startで実行すること");
assert.equal(pageBridge.js.length, 1, "MAIN worldへ他のContent Scriptを混在させないこと");

const checkoutProgress = (manifest.content_scripts || []).find(entry => entry.js.includes("checkout-progress.js"));
assert.ok(checkoutProgress && checkoutProgress.run_at === "document_start" && checkoutProgress.world !== "MAIN",
  "checkout-progress.jsはISOLATED world相当のdocument_startで実行すること");
const purchaseContent = (manifest.content_scripts || []).find(entry => entry.js.includes("content.js"));
assert.ok(purchaseContent && purchaseContent.run_at === "document_idle" && purchaseContent.world !== "MAIN",
  "購入Content ScriptはISOLATED world相当のdocument_idleで実行すること");
assert.notEqual(checkoutProgress, purchaseContent,
  "Checkout progress observer must remain independent from the product-detection Content Script");
const requiredBeforeContent = [
  "shopify-url-utils.js",
  "purchase-network-utils.js",
  "monitor-network-utils.js",
  "dom-product-collector.js",
  "monitor-control-utils.js",
  "page-state-utils.js",
  "page-comparison-utils.js",
  "detection-aggregation-utils.js",
  "detection-dispatch-utils.js",
  "product-json-diagnostics.js",
  "product-json-snapshot-utils.js",
  "product-page-html-utils.js",
  "product-identity-utils.js",
  "purchase-decision-utils.js",
  "batch-purchase-preflight-utils.js"
];
for (const dependency of requiredBeforeContent) {
  const dependencyIndex = purchaseContent.js.indexOf(dependency);
  const contentIndex = purchaseContent.js.indexOf("content.js");
  assert.ok(dependencyIndex >= 0 && dependencyIndex < contentIndex,
    `${dependency}をcontent.jsより先に読み込むこと`);
}


const popupHtml = fs.readFileSync(path.join(extensionDir, manifest.action.default_popup), "utf8");
const controlHtml = fs.readFileSync(path.join(extensionDir, manifest.options_page), "utf8");
assert.equal(manifest.options_page, "control.html", "The Control room is the extension's options page");
assert.ok(controlHtml.includes(">Run check</button>") && !/\b\d{2,} (?:purchase )?candidates/i.test(controlHtml),
  "Product JSON audit button must not hardcode a stale catalog candidate count");
const controlScripts = [...controlHtml.matchAll(/<script\s+src=["']([^"']+)["']/g)].map(match => match[1]);
assert.deepEqual(controlScripts, [...popupHtml.matchAll(/<script\s+src=["']([^"']+)["']/g)].map(match => match[1]),
  "Popup and Control room load the same scripts in the same order");
const popupScripts = [...popupHtml.matchAll(/<script\s+src=["']([^"']+)["']/g)].map(match => match[1]);
assert.ok(popupScripts.includes("popup-state-utils.js") && popupScripts.includes("popup-export-utils.js") &&
  popupScripts.includes("popup-communication-ui.js") && popupScripts.includes("popup-series-ui.js") && popupScripts.includes("popup-image-library-ui.js") &&
  popupScripts.includes("popup-discovery-view-utils.js") && popupScripts.includes("popup-discovery-utils.js") && popupScripts.includes("popup-discovery-ui.js") && popupScripts.includes("popup.js"),
  "Popup状態・CSV出力・通信ログUIユーティリティとpopup.jsを読み込むこと");
assert.ok(popupScripts.indexOf("popup-state-utils.js") < popupScripts.indexOf("popup.js") &&
  popupScripts.indexOf("popup-export-utils.js") < popupScripts.indexOf("popup.js") &&
  popupScripts.indexOf("popup-communication-ui.js") < popupScripts.indexOf("popup.js") &&
  popupScripts.indexOf("popup-series-ui.js") < popupScripts.indexOf("popup.js") &&
  popupScripts.indexOf("popup-image-library-ui.js") < popupScripts.indexOf("popup.js") &&
  popupScripts.indexOf("discovery-utils.js") < popupScripts.indexOf("popup-discovery-view-utils.js") &&
  popupScripts.indexOf("popup-discovery-view-utils.js") < popupScripts.indexOf("popup-discovery-utils.js") &&
  popupScripts.indexOf("popup-discovery-utils.js") < popupScripts.indexOf("popup-discovery-ui.js") &&
  popupScripts.indexOf("popup-discovery-ui.js") < popupScripts.indexOf("popup.js"),
  "Popupユーティリティをpopup.jsより先に読み込むこと");
for (const file of popupScripts) {
  assert.ok(!path.isAbsolute(file) && !file.split(/[\\\\/]/).includes(".."), `Popup script参照がextension内に限定されること: ${file}`);
  assert.ok(fs.existsSync(path.join(extensionDir, file)), `Popup script参照先が存在すること: ${file}`);
}
const background = fs.readFileSync(backgroundPath, "utf8");
const importCalls = [...background.matchAll(/\bimportScripts\s*\(([^)]*)\)\s*;/g)];
assert.ok(importCalls.length > 0, "Service WorkerのimportScripts依存を宣言すること");
const importedFiles = importCalls.flatMap(match =>
  [...match[1].matchAll(/["']([^"']+)["']/g)].map(item => item[1])
);
assert.ok(importedFiles.length > 0, "importScriptsに静的なファイル参照があること");
assert.equal(new Set(importedFiles).size, importedFiles.length, "Service WorkerのimportScripts参照が重複しないこと");
for (const file of importedFiles) {
  assert.ok(!path.isAbsolute(file) && !file.split(/[\\/]/).includes(".."), `importScripts参照がextension内に限定されること: ${file}`);
  assert.ok(fs.existsSync(path.join(extensionDir, file)), `importScripts参照先が存在すること: ${file}`);
}
const requiredImportOrder = [
  "purchase-session-queue-utils.js",
  "performance-log-utils.js",
  "product-json-snapshot-utils.js",
  "discovery-utils.js",
  "background-detection-decision-utils.js",
  "product-json-collection-utils.js",
  "product-page-html-utils.js",
  "cart-validation-utils.js",
  "checkout-navigation-trace-utils.js"
];
let previousIndex = -1;
for (const dependency of requiredImportOrder) {
  const index = importedFiles.indexOf(dependency);
  assert.ok(index > previousIndex, `${dependency}をService Workerの依存順に読み込むこと`);
  previousIndex = index;
}
process.stdout.write(`Manifest / dependency references OK: ${manifest.content_scripts.length} content-script groups, ${importedFiles.length} imported files\n`);
