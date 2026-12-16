import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../extension/purchase-preflight-handoff-utils.js", import.meta.url), "utf8");
const context = { console, Date, Set, Map, Object, Number, String, Array, Boolean };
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
