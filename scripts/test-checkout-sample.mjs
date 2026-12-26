// Decisions of the sample checkout recording: once, never instead of or beside a starting priority purchase.
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const context = { URL, Map, Set };
for (const file of ["checkout-timing-utils.js", "checkout-sample-utils.js"]) vm.runInNewContext(fs.readFileSync("extension/" + file, "utf8"), context);
const utils = context.MellojoyCheckoutSampleUtils, SHOP = utils.SHOP;
const plain = value => JSON.parse(JSON.stringify(value));

const items = [{ code: "A001", name: "A", state: "available", url: SHOP + "/products/a" }, { code: "B001", name: "B", state: "unknown", url: SHOP + "/products/b?variant=1" },
  { code: "C001", state: "sold-out", url: SHOP + "/products/c" }, { state: "available", url: "https://example.com/products/evil" }];
const pending = utils.mergePending([], items);
assert.deepEqual(plain(pending).map(item => item.handle), ["a", "b"]);
assert.deepEqual(plain(utils.mergePending(pending, [{ ...items[0], state: "sold-out" }])).map(item => item.handle), ["b"]);

const base = { sample: {}, incognitoAllowed: true, today: "2026-12-27", now: 1e9, pending,
  settings: { enabled: true, inWindow: true, dailyConfirmedDate: "2026-12-27", purchaseSession: { status: "idle" }, prioritySlots: [{ variantCode: "A001-1" }],
    candidates: [{ code: "A001-1", productUrl: SHOP + "/products/a" }] } };
const decide = (patch = {}, settings = {}) => utils.decideStart({ ...base, ...patch, settings: { ...base.settings, ...settings } });
assert.deepEqual(plain(decide()).products.map(item => item.handle), ["b"], "a priority product is left to the priority purchase");
assert.equal(decide({}, { prioritySlots: [] }).products.length, 2, "works without priority products");
for (const status of ["opening-product", "adding-to-cart", "checking-cart", "checkout-opening", "checkout-arrived", "queue-waiting"]) {
  assert.equal(decide({}, { purchaseSession: { status } }).action, "wait", status + ": the priority purchase goes first");
}
for (const [reason, patch, settings] of [["done", { sample: { status: "done" } }], ["running", { sample: { status: "running", startedAt: 1e9 - 1000 } }],
  ["switched-off", {}, { checkoutSampleEnabled: false }], ["switched-off", {}, { checkoutRecorderEnabled: false }], ["detection-only", {}, { detectionOnlyMode: true }],
  ["not-armed", {}, { enabled: false }], ["not-armed", {}, { inWindow: false }], ["not-armed", {}, { dailyConfirmedDate: "2026-12-26" }],
  ["incognito-not-allowed", { incognitoAllowed: false }], ["attempts-used", { sample: { status: "failed", day: base.today, attempts: 3 } }],
  ["no-product", { sample: { status: "failed", day: base.today, attempts: 1, tried: ["b"] } }]]) {
  assert.equal(decide(patch, settings).reason, reason);
}
assert.equal(decide({ sample: { status: "failed", day: "2026-12-26", attempts: 3, tried: ["b"] } }).action, "start", "a new day starts over");
assert.equal(decide({ sample: { status: "running", startedAt: 1e9 - 3600e3 } }).action, "start", "a sample cut off by closing the browser does not block");

const product = { handle: "b", variants: [{ id: 1, available: false }, { id: 2, available: true }] };
assert.equal(utils.pickVariant(product, "b"), 2);
assert.equal(utils.pickVariant({ ...product, handle: "other" }, "b"), null, "data of another product is refused");
assert.equal(utils.pickVariant({ ...product, variants: [{ id: 1, available: false }] }, "b"), null);
assert.equal(utils.isEmptyCart({ item_count: 0, items: [] }), true);
assert.equal(utils.isEmptyCart({}), false);
const line = { variant_id: 2, quantity: 1 };
assert.equal(utils.isExpectedCart({ item_count: 1, items: [line] }, 2), true);
for (const cart of [{ item_count: 1, items: [{ ...line, variant_id: 3 }] }, { item_count: 2, items: [{ ...line, quantity: 2 }] }, { item_count: 2, items: [line, line] }, null]) {
  assert.equal(utils.isExpectedCart(cart, 2), false);
}
for (const [url, expected] of [["/checkouts/cn/x", "checkout"], ["/checkout", "checkout"], ["/ja/checkouts/cn/x", "checkout"], ["/throttle/queue", "queue"], ["/cart", ""], ["/", ""],
  ["/account/login", "sign-in or external page"]]) assert.equal(utils.classifyArrival(SHOP + url), expected, url);
assert.equal(utils.classifyArrival("https://shopify.com/1/account"), "sign-in or external page");

// Private windows never take part in monitoring, and the sample script never runs outside them.
for (const file of ["content.js", "checkout-progress.js", "page-status-indicator.js"]) {
  assert.match(fs.readFileSync("extension/" + file, "utf8"), /if \(chrome\.extension\?\.inIncognitoContext === true\) return;/, file);
}
assert.match(fs.readFileSync("extension/checkout-sample.js", "utf8"), /chrome\.extension\?\.inIncognitoContext !== true\) return;/);
assert.doesNotMatch(fs.readFileSync("extension/checkout-sample.js", "utf8"), /\.click\(|\.submit\(|requestSubmit/, "the sample presses nothing");
assert.doesNotMatch(fs.readFileSync("extension/checkout-sample-background.js", "utf8"), /purchaseSessionStore|cartAddAttemptLock|triggerWakeAlarm/, "no shared purchase state, no alarm");
console.log("Sample checkout decisions passed.");
