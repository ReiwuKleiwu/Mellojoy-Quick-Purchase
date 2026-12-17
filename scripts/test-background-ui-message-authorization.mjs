import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const background = fs.readFileSync("extension/background.js", "utf8");
const helperStart = background.indexOf("function isExtensionUiSender(sender) {");
const helperEnd = background.indexOf("\n}", helperStart) + 2;
assert.ok(helperStart >= 0 && helperEnd > helperStart, "Popup sender authorization helper exists");
const helperSource = background.slice(helperStart, helperEnd);
const context = {
  chrome: { runtime: { getURL: () => "chrome-extension://test-extension/" } }
};
vm.runInNewContext(helperSource + "\nglobalThis.__check = isExtensionUiSender;", context);
const isExtensionUiSender = context.__check;

assert.equal(isExtensionUiSender({ url: "chrome-extension://test-extension/popup.html" }), true);
assert.equal(isExtensionUiSender({ url: "chrome-extension://test-extension/options.html" }), true);
assert.equal(isExtensionUiSender({ url: "https://www.mellojoyjapan.com/checkout" }), false);
assert.equal(isExtensionUiSender({ url: "https://evil.example/" }), false);
assert.equal(isExtensionUiSender({ url: "chrome-extension://other-extension/popup.html" }), false);
assert.equal(isExtensionUiSender({ url: "chrome-extension://test-extension/popup.html", tab: { id: 4 } }), false);
assert.equal(isExtensionUiSender({}), false);

const guardedTypes = [
  "CONFIRM_DAILY_RUN", "CANCEL_DAILY_RUN", "SCHEDULE_DAILY_START", "CANCEL_PURCHASE",
  "GET_STATE", "SCHEDULE_PRODUCT_JSON_COLLECTION", "CANCEL_PRODUCT_JSON_COLLECTION",
  "RECORD_PURCHASE_OUTCOME", "RESET_PURCHASE_SESSION"
];
for (const type of guardedTypes) {
  const marker = `if (message?.type === "${type}")`;
  const start = background.indexOf(marker);
  assert.ok(start >= 0, type + " handler exists");
  const next = background.indexOf("\n  if (message?.type", start + marker.length);
  const branch = background.slice(start, next >= 0 ? next : background.length);
  assert.ok(branch.includes("isExtensionUiSender(sender)"), type + " handler must reject non-Popup senders");
}
const webhookGuard = background.indexOf(
  'if (message?.type === "SAVE_DISCORD_WEBHOOK" || message?.type === "TEST_DISCORD_WEBHOOK")'
);
assert.ok(webhookGuard >= 0 && background.slice(webhookGuard, webhookGuard + 350).includes("isExtensionUiSender(sender)"),
  "Webhook save/test must use the shared Popup sender guard");

console.log("Background UI message authorization tests passed.");
