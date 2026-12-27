import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../extension/purchase-preflight-handoff-utils.js", import.meta.url), "utf8");
const context = { console, Date, Set, Map, Object, Number, String, Array, Boolean, URL };
vm.runInNewContext(source, context);
const handoff = context.MellojoyPurchasePreflightHandoffUtils;

const slots = [
  { variantCode: "Z072-2", groupCode: "Z072" },
  { variantCode: "Z079-1", groupCode: "Z079" },
  { variantCode: "Z050-1", groupCode: "Z050" }
];
const targets = handoff.selectPriorityDetectionTargets([
  { code: "Z072-2", state: "available", url: "https://www.mellojoyjapan.com/products/butter" },
  { code: "Z072", state: "available", url: "https://www.mellojoyjapan.com/products/butter" },
  { code: "Z079-1", state: "sold-out", url: "https://www.mellojoyjapan.com/products/matcha" },
  { code: "Z099-1", state: "available", url: "https://www.mellojoyjapan.com/products/unselected" },
  { code: "Z079-1", state: "available", isProductPage: true, url: "https://www.mellojoyjapan.com/products/matcha" },
  { code: "Z079-1", state: "unknown", url: "https://www.mellojoyjapan.com/products/matcha" },
  { code: "Z050-1", state: "available", url: "https://www.mellojoyjapan.com/products/fruit" },
  { code: "Z050-2", state: "available", url: "https://www.mellojoyjapan.com/products/fruit-extra" }
], slots, raw => new URL(raw).pathname.split("/").pop());

assert.deepEqual(Array.from(targets, item => item.handle), ["butter", "matcha", "fruit"],
  "available or unknown selected priority targets are returned, duplicate Handles are deduped, and early requests stay capped at three");
assert.equal(handoff.isPriorityItem({ code: "Z072" }, slots), true);
assert.equal(handoff.isPriorityItem({ code: "Z099" }, slots), false);

assert.equal(handoff.shouldStartPostDetectionPreflight(null), true,
  "the first raw detection starts one post-detection Product JSON request");
assert.equal(handoff.shouldStartPostDetectionPreflight({
  state: "pending", requestStartedAt: 1000, controller: { signal: { aborted: false } }
}), false, "repeated 1-second observations reuse the same pending request");
assert.equal(handoff.shouldStartPostDetectionPreflight({
  state: "completed", requestStartedAt: 1000, controller: { signal: { aborted: false } },
  result: { ok: true, fetchedAt: 1200 }
}), false, "repeated observations do not restart even a completed speculative request");
assert.equal(handoff.shouldStartPostDetectionPreflight({
  state: "failed", requestStartedAt: 1000, controller: { signal: { aborted: false } },
  result: { ok: false, failedAt: 1200 }
}), false, "a failed speculative request is handed to the existing fallback path without retry storms");
assert.equal(handoff.shouldStartPostDetectionPreflight({
  state: "pending", requestStartedAt: 1000, controller: { signal: { aborted: true } }
}), true, "an aborted request may be restarted for a later detection");


const parseOfficialHandle = raw => {
  const url = new URL(String(raw));
  if (url.origin !== "https://www.mellojoyjapan.com") return "";
  const match = url.pathname.match(/^\/products\/([^/]+)\/?$/);
  return match?.[1] || "";
};
const transitionSession = {
  status: "adding-to-cart", mode: "batch", sessionId: "session-123", startedAt: 2000,
  tabId: 7, sourceUrl: "https://www.mellojoyjapan.com/",
  batchCandidates: [{ code: "A040", url: "https://www.mellojoyjapan.com/products/a040" }]
};
const transitionEntry = { productCode: "A040", handle: "a040" };
assert.equal(handoff.matchesBatchPurchaseSession(transitionSession, transitionEntry, parseOfficialHandle), true,
  "the matching batch session transition is allowed for the exact selected code and official Handle");
assert.equal(handoff.matchesBatchPurchaseSession({ ...transitionSession, status: "idle" }, transitionEntry, parseOfficialHandle), false,
  "only the adding-to-cart transition can bridge the handoff");
assert.equal(handoff.matchesBatchPurchaseSession({ ...transitionSession, mode: "single" }, transitionEntry, parseOfficialHandle), false,
  "single purchase sessions cannot authorize a batch prefetch");
assert.equal(handoff.matchesBatchPurchaseSession({ ...transitionSession, tabId: null }, transitionEntry, parseOfficialHandle), false,
  "missing tab ownership cannot authorize the transition");
assert.equal(handoff.matchesBatchPurchaseSession({ ...transitionSession, sourceUrl: "https://evil.example/" }, transitionEntry, parseOfficialHandle), false,
  "non-official session origin cannot authorize the transition");
assert.equal(handoff.matchesBatchPurchaseSession({
  ...transitionSession, batchCandidates: [{ code: "A040", url: "https://www.mellojoyjapan.com/products/other" }]
}, transitionEntry, parseOfficialHandle), false,
  "Handle mismatch cannot authorize the transition");
assert.equal(handoff.matchesBatchPurchaseSession({
  ...transitionSession, batchCandidates: [{ code: "A041", url: "https://www.mellojoyjapan.com/products/a040" }]
}, transitionEntry, parseOfficialHandle), false,
  "product code mismatch cannot authorize the transition");
// 2026-12-27: the card showed Z001, the selected variant was Z001-1, and the running request was thrown away.
{
  const url = "https://www.mellojoyjapan.com/products/a040";
  const session = candidate => ({ ...transitionSession, batchCandidates: [{ code: "A040-1", url, ...candidate }] });
  const matches = candidate => handoff.matchesBatchPurchaseSession(session(candidate), transitionEntry, parseOfficialHandle);
  assert.equal(matches({ detectionMatchMode: "parent-code", detectedProductCode: "A040" }), true,
    "a request started from the parent card belongs to the variant matched through that card");
  assert.equal(matches({}), false, "a variant without a recorded parent-card match is refused");
  assert.equal(matches({ detectionMatchMode: "parent-code", detectedProductCode: "A041" }), false, "another parent code is refused");
  assert.equal(matches({ detectionMatchMode: "name", detectedProductCode: "A040" }), false, "only a parent-code match counts");
  assert.equal(matches({ detectionMatchMode: "parent-code", detectedProductCode: "A040", url: url + "-other" }), false,
    "the Handle must still be identical");
}


const stoppedRetrySession = {
  status: "stopped", mode: "batch", sessionId: "session-retry", startedAt: 3000,
  tabId: 7, sourceUrl: "https://www.mellojoyjapan.com/",
  preflightRetryEligible: true, cartAddAttempted: false, preflightRetryCount: 1,
  preflightAttemptedCandidateCodes: ["A040", "A041"],
  batchCandidates: [{ code: "A040", url: "https://www.mellojoyjapan.com/products/a040" }]
};
assert.equal(handoff.canPrefetchForRetryableStoppedSession(
  stoppedRetrySession, { productCode: "Z095-1", handle: "z095-1" }), true,
  "a new priority code may prefetch while a safe stopped session awaits re-evaluation");
assert.equal(handoff.canPrefetchForRetryableStoppedSession(
  stoppedRetrySession, { productCode: "A040", handle: "a040" }), false,
  "previously attempted candidates cannot prefetch again");
assert.equal(handoff.canPrefetchForRetryableStoppedSession(
  { ...stoppedRetrySession, preflightRetryEligible: false },
  { productCode: "Z095-1", handle: "z095-1" }), false,
  "manual or non-retryable stops cannot prefetch");
assert.equal(handoff.canPrefetchForRetryableStoppedSession(
  { ...stoppedRetrySession, cartAddAttempted: true },
  { productCode: "Z095-1", handle: "z095-1" }), false,
  "any Cart Add attempt permanently disables late prefetch");
assert.equal(handoff.canPrefetchForRetryableStoppedSession(
  { ...stoppedRetrySession, preflightRetryCount: 2 },
  { productCode: "Z095-1", handle: "z095-1" }), false,
  "late prefetch obeys the bounded re-evaluation count");
assert.equal(handoff.canPrefetchForRetryableStoppedSession(
  { ...stoppedRetrySession, sourceUrl: "https://evil.example/" },
  { productCode: "Z095-1", handle: "z095-1" }), false,
  "non-official origin cannot authorize late prefetch");

const pending = {
  purchasePreflight: true,
  state: "pending",
  requestStartedAt: 1000,
  controller: { signal: { aborted: false } }
};
assert.equal(handoff.canHandoff(pending, 900, 1200, 5000), true,
  "post-detection in-flight request can be handed off");
assert.equal(handoff.canHandoff(pending, 1100, 1200, 5000), false,
  "request started before detection cannot be handed off");
assert.equal(handoff.canHandoff(pending, 900, 7000, 5000), false,
  "stale in-flight request cannot be handed off");
assert.equal(handoff.canHandoff({
  ...pending, controller: { signal: { aborted: true } }
}, 900, 1200, 5000), false, "aborted request cannot be handed off");

const completed = {
  purchasePreflight: true,
  state: "completed",
  requestStartedAt: 1000,
  controller: { signal: { aborted: false } },
  result: { ok: true, fetchedAt: 1400, product: { id: 1 } }
};
assert.equal(handoff.canHandoff(completed, 900, 1500, 5000), true);
assert.equal(handoff.canUseCompletedResult(completed, 900, 1500, 5000), true);
assert.equal(handoff.canHandoff(completed, 1450, 1500, 5000), false,
  "fetch completed before the candidate's detection timestamp cannot authorize it");
assert.equal(handoff.canHandoff(completed, 900, 7000, 5000), false,
  "expired post-detection result cannot be reused");

const failed404 = {
  purchasePreflight: true,
  state: "failed",
  requestStartedAt: 1000,
  controller: { signal: { aborted: false } },
  result: {
    ok: false, failedAt: 1400,
    error: Object.assign(new Error("not found"), { httpStatus: 404 })
  }
};
assert.equal(handoff.canHandoff(failed404, 900, 1500, 5000), true,
  "fresh 404 can be handed to HTML fallback without repeating the Product JSON GET");
const abortedFailure = {
  ...failed404,
  result: { ok: false, failedAt: 1400, error: Object.assign(new Error("aborted"), { name: "AbortError" }) }
};
assert.equal(handoff.canHandoff(abortedFailure, 900, 1500, 5000), false);

console.log("Post-detection Product JSON handoff guards: PASS");
