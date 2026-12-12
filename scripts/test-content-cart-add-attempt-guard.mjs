import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const contentSource = fs.readFileSync("extension/content.js", "utf8");
const guardSource = fs.readFileSync("extension/cart-add-attempt-guard-utils.js", "utf8");

// Pin the production call order: the current monitor generation is asserted,
// then the session claim is consumed, and only then can the cart POST execute.
const claimMarker = "if (!cartAddAttemptGuard.claim(activeSessionId, activeSessionStartedAt))";
const claimIndex = contentSource.indexOf(claimMarker);
const generationCheckIndex = contentSource.lastIndexOf("assertPurchaseGeneration();", claimIndex);
const postIndex = contentSource.indexOf('await fetch(shopifyAjaxPath("cart/add.js")', claimIndex);
assert.ok(generationCheckIndex >= 0 && claimIndex > generationCheckIndex && postIndex > claimIndex,
  "Content Script must reject stale generations and claim the session before cart/add.js POST");

const duplicateCatchIndex = contentSource.indexOf('if (error?.code === "duplicate-cart-add-attempt") return;');
const stoppedResultIndex = contentSource.indexOf('type: "PURCHASE_RESULT", status: "stopped"', duplicateCatchIndex);
assert.ok(duplicateCatchIndex >= 0 && stoppedResultIndex > duplicateCatchIndex,
  "duplicate invocation must return before emitting a stopped result that could overwrite the first attempt");

const context = vm.createContext({ Set, String, Number, Object, Boolean });
vm.runInContext(guardSource, context, { timeout: 1000 });
const guard = vm.runInContext(
  "MellojoyCartAddAttemptGuardUtils.createCartAddAttemptGuard()",
  context,
  { timeout: 1000 }
);

let cartAddPostCount = 0;
async function dispatchCartAdd({ sessionId, startedAt, generationCurrent, failPost = false }) {
  // Mirrors the exact production ordering checked above.
  if (!generationCurrent) {
    return { sent: false, reason: "stale-generation" };
  }
  if (!guard.claim(sessionId, startedAt)) {
    return { sent: false, reason: "duplicate-cart-add-attempt" };
  }
  cartAddPostCount += 1;
  if (failPost) throw new Error("mock network response lost after POST dispatch");
  return { sent: true };
}

const active = { sessionId: "purchase-generation-2", startedAt: 1765500002000 };
assert.deepEqual(await dispatchCartAdd({ ...active, generationCurrent: true }), { sent: true });
assert.equal(cartAddPostCount, 1);

// Duplicate delivery after a successful response cannot dispatch another POST.
assert.deepEqual(
  await dispatchCartAdd({ ...active, generationCurrent: true }),
  { sent: false, reason: "duplicate-cart-add-attempt" }
);
assert.equal(cartAddPostCount, 1);

// Even if the first POST's response was lost, the session remains claimed.
// A retry is forbidden because the server may already have accepted it.
const ambiguous = { sessionId: "purchase-generation-3", startedAt: 1765500003000 };
await assert.rejects(
  dispatchCartAdd({ ...ambiguous, generationCurrent: true, failPost: true }),
  /mock network response lost/
);
assert.equal(cartAddPostCount, 2);
assert.deepEqual(
  await dispatchCartAdd({ ...ambiguous, generationCurrent: true }),
  { sent: false, reason: "duplicate-cart-add-attempt" }
);
assert.equal(cartAddPostCount, 2);

// An old async generation is rejected before it can claim or POST.
assert.deepEqual(
  await dispatchCartAdd({
    sessionId: "previous-generation-1",
    startedAt: 1765500001000,
    generationCurrent: false
  }),
  { sent: false, reason: "stale-generation" }
);
assert.equal(cartAddPostCount, 2);

// A genuinely new session generation may make its own single POST.
const next = { sessionId: "purchase-generation-4", startedAt: 1765500004000 };
assert.deepEqual(await dispatchCartAdd({ ...next, generationCurrent: true }), { sent: true });
assert.deepEqual(
  await dispatchCartAdd({ ...next, generationCurrent: true }),
  { sent: false, reason: "duplicate-cart-add-attempt" }
);
assert.equal(cartAddPostCount, 3);

assert.equal(guard.hasAttempted(active.sessionId, active.startedAt), true);
assert.equal(guard.hasAttempted("missing-session-id", 0), false);
assert.equal(guard.claim("", 1765500005000), true,
  "legacy sessions without sessionId must still use startedAt as a stable generation key");
assert.equal(guard.claim("", 1765500005000), false,
  "legacy session generation must remain one-shot");
assert.equal(guard.claim("", 0), false, "missing generation identity must fail closed");

console.log("P1-2 Content Script cart-add POST generation/duplicate guard: PASS");
console.log("Verified: generation check precedes POST; one POST per session; duplicate and ambiguous retries blocked; stale generation sends zero POSTs.");
console.log("Mock fetch counter only; no live store, cart, Checkout, order, payment, or Discord traffic.");
