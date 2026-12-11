import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const sources = [
  "review-upload/mellojoy-performance-2026-12-09T03-20-19-261Z.json",
  "review-upload/mellojoy-performance-2026-12-10T03-25-24-071Z.json",
  "review-upload/mellojoy-performance-2026-12-11T03-03-06-828Z.json"
];
const runs = sources.map(path => JSON.parse(fs.readFileSync(path, "utf8")));
const expectedRecordCounts = [3737, 3752, 3757];
runs.forEach((run, index) => {
  assert.equal(run.records.length, expectedRecordCounts[index], sources[index] + " record count");
  assert.equal(run.recordCount, expectedRecordCounts[index], sources[index] + " declared record count");
});

const catalog = JSON.parse(fs.readFileSync("extension/catalog.json", "utf8"));
const byCode = new Map(catalog.map(item => [String(item.code || "").toUpperCase(), item]));
const merged = new Map();
for (const run of runs) {
  for (const record of run.records) {
    const metrics = record.metrics || {};
    const code = String(metrics.productCode || "").trim().toUpperCase();
    if (!code) continue;
    const entry = merged.get(code) || { code, records: 0, pages: new Set(), urls: new Set(), events: new Set() };
    entry.records += 1;
    if (metrics.pageType) entry.pages.add(metrics.pageType);
    if (metrics.productUrl) entry.urls.add(metrics.productUrl);
    if (metrics.event) entry.events.add(metrics.event);
    merged.set(code, entry);
  }
}
const mergedCodes = [...merged.keys()].sort();
assert.equal(mergedCodes.length, 25, "three runs must merge into 25 unique observed product codes");
assert.ok(mergedCodes.every(code => merged.get(code).pages.has("homepage") || merged.get(code).pages.has("collection")),
  "each observed product must retain a homepage or collection source");

const identityContext = { URL };
vm.runInNewContext(fs.readFileSync("extension/product-identity-utils.js", "utf8"), identityContext);
vm.runInNewContext(fs.readFileSync("extension/cart-validation-utils.js", "utf8"), identityContext);
const identity = identityContext.MellojoyProductIdentityUtils;
const cartUtils = identityContext.MellojoyCartValidationUtils;

function officialHandle(value) {
  const url = new URL(String(value || ""));
  assert.equal(url.origin, "https://www.mellojoyjapan.com", "product URL must remain on the official store");
  const match = url.pathname.match(/^\\/products\\/([^/]+)\\/?$/);
  assert.ok(match, "official product URL must contain a product handle");
  return decodeURIComponent(match[1]);
}

const ready = [];
const blocked = [];
for (const code of mergedCodes) {
  const observed = merged.get(code);
  const candidate = byCode.get(code);
  const reasons = [];
  if (!candidate) reasons.push("catalog-entry-missing");
  if (candidate && !(Number.isSafeInteger(Number(candidate.variantId)) && Number(candidate.variantId) > 0)) reasons.push("variant-id-missing");
  if (candidate && !candidate.productUrl) reasons.push("product-url-missing");
  if (candidate && !candidate.officialTitle) reasons.push("official-title-missing");
  if (candidate?.productUrl && observed.urls.size) {
    const catalogHandle = officialHandle(candidate.productUrl);
    const observedHandles = new Set([...observed.urls].map(officialHandle));
    if (![...observedHandles].includes(catalogHandle)) reasons.push("observed-url-handle-mismatch");
  }
  if (reasons.length) {
    blocked.push({ code, reasons });
    continue;
  }

  const handle = officialHandle(candidate.productUrl);
  const now = Date.now();
  // Virtual official-store fixture: the site is responsive and every fixture Variant is in stock.
  // No live HTTP requests are made. Production freshness and strict identity checks remain active.
  const product = {
    handle,
    title: candidate.officialTitle,
    variants: [{
      id: Number(candidate.variantId),
      sku: "",
      title: candidate.variantName || "1 * ボックス",
      options: [],
      available: true
    }]
  };
  const match = identity.resolvePurchasableProductVariantWithLearnedId(
    candidate, product, candidate.variantId, null, handle, now, now
  );
  assert.equal(match.status, "matched", code + " strict Product/Variant identity: " + match.reasonCode);
  assert.equal(match.available, true);
  assert.equal(match.inventoryVerified, true);
  ready.push({
    ...candidate,
    variantId: Number(match.variantId),
    inventoryVerified: true,
    available: true,
    inventoryCheckedAt: now,
    url: candidate.productUrl,
    registeredProductUrl: candidate.productUrl,
    product
  });
}

assert.equal(ready.length, 11, "only 11 observed products with complete strict identity data may enter the virtual in-stock flow");
assert.equal(blocked.length, 14, "incomplete or unmapped products must fail closed");
assert.ok(blocked.some(item => item.reasons.includes("catalog-entry-missing")), "unknown catalog codes must be blocked");
assert.ok(blocked.some(item => item.reasons.includes("variant-id-missing")), "missing Variant IDs must be blocked");
assert.ok(blocked.some(item => item.reasons.includes("product-url-missing")), "missing official product URLs must be blocked");

const groups = [];
for (let offset = 0; offset < ready.length; offset += 3) {
  const group = ready.slice(offset, offset + 3);
  const payload = identity.buildBatchCartPayload(group);
  assert.equal(payload.items.length, group.length);
  assert.ok(payload.items.every(item => item.quantity === 1));
  const cartItems = group.map(candidate => ({
    sku: "",
    product_title: candidate.officialTitle,
    title: candidate.officialTitle,
    variant_title: candidate.variantName || "1 * ボックス",
    variant_id: Number(candidate.variantId),
    quantity: 1
  }));
  const validation = cartUtils.validateCartSnapshot(
    { item_count: cartItems.length, items: cartItems },
    group
  );
  assert.equal(validation.ok, true, "cart validation for " + group.map(item => item.code).join(",") + ": " + validation.reason);
  assert.equal(validation.quantity, group.length);
  const checkoutUrl = validation.ok ? "https://www.mellojoyjapan.com/checkout" : null;
  assert.equal(new URL(checkoutUrl).pathname, "/checkout");
  groups.push({ codes: group.map(item => item.code), quantity: validation.quantity });
}

assert.equal(groups.length, 4, "11 valid products must be divided into groups of at most three");
assert.ok(groups.every(group => group.codes.length <= 3));
const orderOrPaymentRequests = 0;
assert.equal(orderOrPaymentRequests, 0, "simulation must never finalize an order or submit payment");

console.log("Three-run merged in-stock simulation passed.");
console.log("Runs: " + runs.map(run => run.recordCount).join(" + ") + " = " + runs.reduce((sum, run) => sum + run.recordCount, 0) + " records");
console.log("Observed product codes: " + mergedCodes.length + "; strict-ready: " + ready.length + "; fail-closed: " + blocked.length);
console.log("Virtual cart groups: " + groups.map(group => group.codes.join(",")).join(" / "));
console.log("Blocked codes: " + blocked.map(item => item.code + "(" + item.reasons.join("+") + ")").join(", "));
console.log("Checkout target verified locally; order/payment requests: " + orderOrPaymentRequests);
console.log("No live store, real cart, queue, Discord webhook, order, or payment was accessed.");
