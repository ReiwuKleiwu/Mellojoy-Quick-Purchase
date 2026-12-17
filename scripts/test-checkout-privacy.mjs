import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const traceSource = fs.readFileSync("extension/checkout-navigation-trace-utils.js", "utf8");
const backupSource = fs.readFileSync("extension/backup-utils.js", "utf8");
const background = fs.readFileSync("extension/background.js", "utf8").replace(/\r\n/g, "\n");
const progress = fs.readFileSync("extension/checkout-progress.js", "utf8");
const popupHtml = (fs.readFileSync("extension/popup.html", "utf8") + fs.readFileSync("extension/control.html", "utf8"));

const route = "https://www.mellojoyjapan.com/checkouts/cn/secret-checkout-id?key=secret-query#secret-fragment";
const legacyEntry = {
  eventId: 7, state: "checkout-ready", result: "saved", reason: "",
  senderRoute: "https://www.mellojoyjapan.com/checkouts/cn/secret-checkout-id",
  sessionId: "secret-session-id", token: "secret-token", senderTabId: 9
};

const context = { window: {}, URL, Date, JSON, Map, Set, Array, Object, String, Number, RegExp, Error };
vm.runInNewContext(traceSource, context);
const traceUtils = context.MellojoyCheckoutNavigationTraceUtils;
assert.ok(traceUtils, "navigation trace utility is available");
const sanitized = traceUtils.sanitizeCheckoutProgressDiagnostics([legacyEntry]);
assert.equal(sanitized[0].senderHostClass, "official");
assert.equal(sanitized[0].senderRouteClass, "checkout");
assert.equal(sanitized[0].senderTabId, 9, "non-sensitive diagnostic fields are preserved");
for (const key of ["senderRoute", "sessionId", "token", "pageUrl", "url", "requestUrl", "responseUrl"]) {
  assert.equal(sanitized[0][key], undefined, key + " is removed");
}
assert.ok(!JSON.stringify(sanitized).includes("secret"), "sanitized diagnostic does not contain path/query/session secrets");

vm.runInNewContext(backupSource, context);
const backupUtils = context.window.MellojoyBackupUtils;
const envelope = backupUtils.createBackupEnvelope({
  enabled: false,
  checkoutProgressDiagnostics: [legacyEntry],
  purchaseSession: { status: "checkout-opening", sessionId: "another-secret-session" }
});
assert.equal(envelope.data.checkoutProgressDiagnostics[0].senderRouteClass, "checkout");
assert.ok(!JSON.stringify(envelope).includes("secret"), "full backup excludes legacy Checkout URL and session fields");
assert.equal(envelope.data.purchaseSession.status, "idle", "backup resets active purchase session");

const legacyEnvelope = {
  format: "mellojoy-quick-purchase-backup",
  schemaVersion: 1,
  data: { checkoutProgressDiagnostics: [{ ...legacyEntry, senderRoute: route }] }
};
const validated = backupUtils.validateBackupEnvelope(legacyEnvelope);
assert.equal(validated.checkoutProgressDiagnostics[0].senderRouteClass, "checkout");
assert.ok(!JSON.stringify(validated).includes("secret"), "legacy backup import is sanitized");

const merged = backupUtils.mergeBackupData({}, { checkoutProgressDiagnostics: [{ ...legacyEntry, senderRoute: route }] });
assert.equal(merged.checkoutProgressDiagnostics[0].senderRouteClass, "checkout");
assert.ok(!JSON.stringify(merged).includes("secret"), "backup merge does not restore raw Checkout URL or session fields");

assert.ok(background.includes("checkoutTraceUtils.sanitizeCheckoutProgressDiagnostics(checkoutProgressDiagnostics)"));
assert.ok(background.includes("senderHostClass: senderLocation.hostClass"));
assert.ok(background.includes("senderRouteClass: senderLocation.routeClass"));
assert.ok(!background.includes("return url.origin + url.pathname"), "diagnostics no longer persist raw origin/path");
assert.ok(background.includes("await sanitizeStoredCheckoutProgressDiagnostics();"), "legacy local diagnostics are redacted on install/update and startup");
assert.ok(background.includes('chrome.runtime.onInstalled.addListener(async () => {\n  await sanitizeStoredCheckoutProgressDiagnostics();'));
assert.ok(background.includes('chrome.runtime.onStartup.addListener(async () => {\n  await ensurePerformanceMetricDay();\n  await sanitizeStoredCheckoutProgressDiagnostics();'));
const migrationStart = background.indexOf("async function sanitizeStoredCheckoutProgressDiagnostics()");
const migrationEnd = background.indexOf("\n}\n\nregisterCheckoutTraceListener", migrationStart) + 2;
assert.ok(migrationStart >= 0 && migrationEnd > migrationStart, "local diagnostic migration function is extractable");
const migrationSource = background.slice(migrationStart, migrationEnd);
const migrationContext = {
  chrome: { storage: { local: {
    get: async () => ({ checkoutProgressDiagnostics: [legacyEntry] }),
    set: async value => { migrationContext.saved = value; }
  } } },
  checkoutTraceUtils: traceUtils, JSON, Array, Object, String, Number
};
await vm.runInNewContext(migrationSource + "\nsanitizeStoredCheckoutProgressDiagnostics()", migrationContext);
assert.equal(migrationContext.saved.checkoutProgressDiagnostics[0].senderRouteClass, "checkout");
assert.equal(migrationContext.saved.checkoutProgressDiagnostics[0].senderRoute, undefined);
assert.ok(!JSON.stringify(migrationContext.saved).includes("secret"), "startup migration redacts legacy local storage while retaining the diagnostic");
assert.ok(!progress.includes("pageUrl: location.href"), "Checkout content script no longer sends its full URL");
assert.ok(popupHtml.indexOf("checkout-navigation-trace-utils.js") < popupHtml.indexOf("backup-utils.js"), "backup loads the sanitizer before use");

console.log("Checkout log privacy tests: PASS");
console.log("検証: sender route redaction, local diagnostic migration, backup export/import/merge sanitization, full URL送信の除去");
console.log("テストにはfixture上のダミー文字列のみを使用し、実ショップ通信は行いません。");
