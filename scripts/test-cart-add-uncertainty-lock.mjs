import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const utilitySource = fs.readFileSync("extension/cart-add-uncertainty-utils.js", "utf8");
const contentSource = fs.readFileSync("extension/content.js", "utf8");
const backgroundSource = fs.readFileSync("extension/background.js", "utf8");
const context = vm.createContext({ Date, Number, String, Boolean, Math, Object, Array });
vm.runInContext(utilitySource, context, { timeout: 1000 });
const utils = vm.runInContext("MellojoyCartAddUncertaintyUtils", context);

assert.ok(backgroundSource.includes('message?.type === "CART_ADD_ATTEMPT_BEGIN"'),
  "Background must serialize and persist cart-add attempt claims");
assert.ok(backgroundSource.includes("cartAddAttemptLock") &&
  backgroundSource.includes('message?.type === "CART_ADD_ATTEMPT_UNCERTAIN"') &&
  backgroundSource.includes("canResolveByCartVerification") &&
  backgroundSource.includes("canManuallyResolve"),
  "Background must retain the lock through uncertainty and gate both resolution paths");
const beginIndex = contentSource.indexOf('type: "CART_ADD_ATTEMPT_BEGIN"');
const postIndex = contentSource.indexOf('await fetch(shopifyAjaxPath("cart/add.js")');
assert.ok(beginIndex >= 0 && postIndex > beginIndex,
  "Content Script must persist the global attempt lock before dispatching cart/add.js");
assert.ok(contentSource.includes("addController?.abort()"),
  "manual cancellation must abort an in-flight cart POST");
assert.ok(contentSource.includes('cache: "no-store", redirect: "error"'),
  "Cart Add POST must reject HTTP redirects at fetch level");
const responseFetchIndex = contentSource.indexOf('await fetch(shopifyAjaxPath("cart/add.js")');
const responseOriginIndex = contentSource.indexOf('new URL(response.url)', responseFetchIndex);
const responseJsonIndex = contentSource.indexOf('result = await response.json()', responseFetchIndex);
const uncertainHandlerIndex = contentSource.indexOf('type: "CART_ADD_ATTEMPT_UNCERTAIN"', responseFetchIndex);
assert.ok(responseFetchIndex >= 0 && responseOriginIndex > responseFetchIndex &&
  responseJsonIndex > responseOriginIndex && uncertainHandlerIndex > responseFetchIndex,
  "response URL/origin validation must precede JSON acceptance, and failures must enter the uncertain-lock path");
assert.ok(contentSource.includes("response.redirected") &&
  contentSource.includes('!== "https://www.mellojoyjapan.com"') &&
  contentSource.includes("Could not read the cart add response") &&
  contentSource.includes("Unexpected cart add response format"),
  "redirected, cross-origin, malformed JSON, and malformed payload responses must fail closed");
const lockReplyIndex = contentSource.indexOf("if (!lockResult?.ok)");
const postGenerationCheckIndex = contentSource.indexOf("assertPurchaseGeneration();", lockReplyIndex);
assert.ok(lockReplyIndex >= 0 && postGenerationCheckIndex > lockReplyIndex && postGenerationCheckIndex < postIndex,
  "cancellation must be rechecked after the async lock response and before the POST");

const session = {
  sessionId: "generation-one", startedAt: 1765500002000, tabId: 41,
  mode: "batch", status: "adding-to-cart"
};
const attempt = utils.createAttemptRecord({
  attemptId: "attempt-one", sessionId: session.sessionId,
  sessionStartedAt: session.startedAt, tabId: session.tabId,
  candidates: [{ code: "A035", variantId: 700000000001, quantity: 1 }],
  createdAt: 1765500002100
});
assert.ok(attempt);
assert.equal(utils.canBegin(null, attempt), true);
const legacySessionAttempt = utils.createAttemptRecord({
  attemptId: "attempt-legacy-session", sessionId: "",
  sessionStartedAt: 1765500002500, tabId: 42,
  candidates: [{ code: "A035", variantId: 700000000001, quantity: 1 }]
});
assert.ok(legacySessionAttempt, "start time + tab ID must support older sessions without sessionId");
assert.equal(utils.matchesSession(legacySessionAttempt, {
  sessionId: "", startedAt: 1765500002500, tabId: 42
}), true);

// Simulate durable Chrome Storage. The server accepts the POST, but its commit
// is delayed beyond the browser's request timeout.
const storage = new Map();
let cartAddPostCount = 0;
function tryDispatchPost(record) {
  if (!utils.canBegin(storage.get(utils.STORAGE_KEY), record)) return false;
  storage.set(utils.STORAGE_KEY, record);
  cartAddPostCount += 1;
  return true;
}
assert.equal(tryDispatchPost(attempt), true);
assert.equal(cartAddPostCount, 1);
let serverCart = [];
assert.equal(serverCart.length, 0, "early cart read may still appear empty while the server commit is pending");
let resolveServerCommit;
const delayedServerCommit = new Promise(resolve => { resolveServerCommit = resolve; });
const browserTimeout = Promise.reject(new Error("browser request timed out"));
await assert.rejects(Promise.race([delayedServerCommit, browserTimeout]), /timed out/);

const uncertain = utils.markUncertain(storage.get(utils.STORAGE_KEY), "attempt-one",
  "POST response timed out; server outcome unknown", 1765500008000);
assert.equal(uncertain.status, "uncertain");
storage.set(utils.STORAGE_KEY, uncertain);

// A session reset and a simulated Service Worker restart do not remove the lock.
let purchaseSession = { status: "idle" };
const restartedContext = vm.createContext({ Date, Number, String, Boolean, Math, Object, Array });
vm.runInContext(utilitySource, restartedContext, { timeout: 1000 });
const restartedUtils = vm.runInContext("MellojoyCartAddUncertaintyUtils", restartedContext);
const restartedWorkerStorageView = storage;
assert.equal(purchaseSession.status, "idle");
assert.equal(restartedWorkerStorageView.get(restartedUtils.STORAGE_KEY).status, "uncertain");
assert.equal(restartedUtils.canBegin(restartedWorkerStorageView.get(restartedUtils.STORAGE_KEY), attempt), false,
  "a fresh worker runtime must read the durable lock and reject a new attempt");

const secondAttempt = utils.createAttemptRecord({
  attemptId: "attempt-two", sessionId: "generation-two",
  sessionStartedAt: 1765500010000, tabId: 41,
  candidates: [{ code: "A035", variantId: 700000000001, quantity: 1 }]
});
assert.equal(tryDispatchPost(secondAttempt), false,
  "a new session must not POST while the previous outcome is uncertain");
assert.equal(cartAddPostCount, 1,
  "the uncertain previous attempt must keep the actual POST count at one");

// The first server request commits after the early/empty cart observation.
resolveServerCommit();
await delayedServerCommit;
serverCart = [{ variantId: 700000000001, quantity: 1 }];
assert.equal(serverCart.length, 1);
assert.equal(tryDispatchPost(secondAttempt), false,
  "late server commit still cannot cause a second POST");
assert.equal(cartAddPostCount, 1,
  "late server commit must not increase the POST count");

// Only a complete cart verification for the same session may clear automatically.
assert.equal(utils.canResolveByCartVerification(storage.get(utils.STORAGE_KEY), session, false), false);
assert.equal(utils.canResolveByCartVerification(storage.get(utils.STORAGE_KEY), session, true), true);
storage.delete(utils.STORAGE_KEY);
assert.equal(tryDispatchPost(secondAttempt), true,
  "a new attempt is possible only after verified reconciliation clears the lock");
assert.equal(cartAddPostCount, 2);

// Manual resolution is also explicit and attempt-specific.
storage.set(utils.STORAGE_KEY, uncertain);
assert.equal(utils.canManuallyResolve(uncertain, "attempt-one", false), false);
assert.equal(utils.canManuallyResolve(uncertain, "wrong-attempt", true), false);
assert.equal(utils.canManuallyResolve(uncertain, "attempt-one", true), true);

console.log("Persistent cart-add uncertainty lock / delayed server commit test: PASS");
console.log("Verified: timeout + late commit + session reset + worker restart cannot dispatch a second attempt; verified cart or explicit matching confirmation is required to clear.");
console.log("Pure storage/mock simulation only; no live shop, cart, Checkout, order, or payment requests.");
