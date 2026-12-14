import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { performance } from "node:perf_hooks";

const catalog = JSON.parse(fs.readFileSync("extension/catalog.json", "utf8"));
const snapshotExport = JSON.parse(fs.readFileSync(
  "review-upload/mellojoy-product-json-snapshots-2026-12-12.json", "utf8"
));
const identityContext = { URL };
vm.runInNewContext(fs.readFileSync("extension/product-identity-utils.js", "utf8"), identityContext);
vm.runInNewContext(fs.readFileSync("extension/cart-validation-utils.js", "utf8"), identityContext);
vm.runInNewContext(fs.readFileSync("extension/product-json-collection-utils.js", "utf8"), identityContext);
const identity = identityContext.MellojoyProductIdentityUtils;
const cartUtils = identityContext.MellojoyCartValidationUtils;
const collectionUtils = identityContext.MellojoyProductJsonCollectionUtils;
const BATCH_SIZE = 3;
const totalStartedAt = performance.now();

// First, exercise the real audit path against the latest checked-in snapshots.
// The export timestamp is used as the audit clock so the fixture tests the
// snapshot merge/matching behavior without pretending old data is fresh today.
const snapshotAuditStartedAt = performance.now();
const snapshotNow = Date.parse(snapshotExport.exportedAt);
assert.ok(Number.isFinite(snapshotNow), "snapshot export timestamp must be valid");
const preparedSnapshots = collectionUtils.prepareAuditProducts(snapshotExport.products, {
  now: snapshotNow,
  maxAgeMs: 5 * 60 * 1000
});
const snapshotAudit = collectionUtils.auditCatalog(
  catalog,
  preparedSnapshots,
  snapshotExport.summary.products,
  {},
  { collectionComplete: false }
);
const snapshotAuditMs = performance.now() - snapshotAuditStartedAt;
assert.equal(snapshotAudit.summary.catalogCount, 114);
assert.equal(snapshotAudit.summary.candidateCount, 103);
assert.equal(snapshotAudit.summary.publishedProductCount, 9);
assert.ok(snapshotAudit.results.some(item => item.matchReason === "registered-variant-id"),
  "the saved snapshots must contribute real registered-Variant-ID matches");
assert.ok(snapshotAudit.results.some(item => item.matchReason === "not-found"),
  "uncollected products must remain explicitly unresolved");

// Second, construct an all-in-stock, complete-identity virtual fixture for every
// leaf catalog entry. Synthetic IDs and URLs exist only in this test process;
// they are never written to catalog.json, Storage, or official product mappings.
const candidateStartedAt = performance.now();
const parentCodes = new Set(catalog.map(item => String(item.parentCode || "").trim().toUpperCase()).filter(Boolean));
const byCode = new Map(catalog.map(item => [String(item.code || "").toUpperCase(), item]));
const candidates = catalog.filter(item => {
  const code = String(item.code || "").toUpperCase();
  return /^(?:A|B|D|Z)\d{3}(?:-\d{1,2})?$/.test(code) && !parentCodes.has(code);
});
assert.equal(candidates.length, 103, "all 103 purchasable leaf catalog entries must be included");
const candidateSelectionMs = performance.now() - candidateStartedAt;

const fixtureStartedAt = performance.now();
const fixtures = candidates.map((candidate, index) => {
  const code = String(candidate.code).trim().toUpperCase();
  const parent = candidate.parentCode ? byCode.get(String(candidate.parentCode).toUpperCase()) : null;
  const parentName = candidate.parentName || parent?.name || "";
  const variantId = Number(candidate.variantId) || (9_000_000_000_000 + index);
  const handle = "offline-fixture-" + code.toLowerCase() + "-" + index;
  const productUrl = "https://www.mellojoyjapan.com/products/" + handle;
  const syntheticProductName = "Offline fixture " + code + " " + String(candidate.name || "product");
  const officialTitle = "Mellojoy - " + syntheticProductName + " 【" + code + "】";
  const variantTitle = code + " " + String(candidate.variantName || candidate.name || "fixture variant");
  const product = {
    handle,
    title: officialTitle,
    variants: [{
      id: variantId,
      sku: code,
      title: variantTitle,
      options: [variantTitle],
      available: true,
      price: 1
    }]
  };
  return {
    candidate: {
      ...candidate,
      parentName,
      productTitleAliases: [...(Array.isArray(candidate.productTitleAliases) ? candidate.productTitleAliases : []), syntheticProductName],
      officialTitle,
      variantId,
      productUrl,
      registeredProductUrl: productUrl
    },
    product,
    handle,
    productUrl,
    variantId
  };
});
assert.equal(fixtures.length, 103);
assert.ok(fixtures.every(item => item.product.variants[0].available === true),
  "every virtual fixture Variant must be in stock");
const fixtureBuildMs = performance.now() - fixtureStartedAt;

// Run the production identity resolver. Every synthetic identity must still pass
// the same strict product-code, product-name, Handle, Variant-ID and inventory gates.
const identityStartedAt = performance.now();
const inventoryCheckedAt = Date.now();
const verified = fixtures.map(({ candidate, product, handle, productUrl, variantId }) => {
  const result = identity.resolvePurchasableProductVariantWithLearnedId(
    candidate, product, variantId, null, handle, inventoryCheckedAt, inventoryCheckedAt
  );
  assert.equal(result.status, "matched",
    candidate.code + " synthetic identity must pass strict matching: " + result.reasonCode);
  assert.equal(Number(result.variantId), variantId);
  assert.equal(result.inventoryVerified, true);
  assert.equal(result.available, true);
  return {
    ...candidate,
    variantId: Number(result.variantId),
    inventoryVerified: true,
    available: true,
    inventoryDetectedAt: result.inventoryDetectedAt,
    inventoryCheckedAt: result.inventoryCheckedAt,
    url: productUrl,
    registeredProductUrl: productUrl,
    fixtureProduct: product
  };
});
const identityMatchMs = performance.now() - identityStartedAt;
assert.equal(verified.length, 103);

// Reproduce the production three-item grouping, cart payload, read-back validation,
// and Checkout destination for all 103 candidates (35 independent virtual carts).
const cartPayloadStartedAt = performance.now();
const groups = [];
for (let offset = 0; offset < verified.length; offset += BATCH_SIZE) {
  const group = verified.slice(offset, offset + BATCH_SIZE);
  const payload = identity.buildBatchCartPayload(group);
  assert.equal(payload.items.length, group.length);
  assert.ok(payload.items.every(item => item.quantity === 1));
  groups.push({ group, payload });
}
const cartPayloadBuildMs = performance.now() - cartPayloadStartedAt;
assert.equal(groups.length, 35);
assert.equal(groups.reduce((sum, item) => sum + item.payload.items.length, 0), 103);

const cartValidationStartedAt = performance.now();
const validatedGroups = groups.map(({ group, payload }) => {
  const cartItems = group.map(candidate => {
    const product = candidate.fixtureProduct;
    const variant = product.variants.find(item => Number(item.id) === Number(candidate.variantId));
    return {
      sku: variant.sku,
      product_title: product.title,
      title: product.title,
      variant_title: variant.title,
      variant_id: Number(variant.id),
      quantity: 1
    };
  });
  const cart = { item_count: cartItems.length, items: cartItems };
  const validation = cartUtils.validateCartSnapshot(cart, group);
  assert.equal(validation.ok, true,
    "cart must validate for " + group.map(item => item.code).join(",") + ": " + validation.reason);
  assert.equal(validation.quantity, group.length);
  assert.equal(validation.items.length, group.length);
  return { codes: group.map(item => item.code), payload, validation };
});
const cartValidationMs = performance.now() - cartValidationStartedAt;
assert.equal(validatedGroups.length, 35);

// The simulated browser navigation is represented by the exact next route after a
// successful cart validation. No browser, live store, real cart, or order endpoint is used.
const checkoutStartedAt = performance.now();
const checkoutGroups = validatedGroups.map(group => {
  const checkoutUrl = group.validation.ok ? "https://www.mellojoyjapan.com/checkout" : null;
  assert.equal(new URL(checkoutUrl).pathname, "/checkout");
  return { ...group, checkoutUrl };
});
const checkoutNavigationLogicMs = performance.now() - checkoutStartedAt;
const totalElapsedMs = performance.now() - totalStartedAt;

// Fail-closed regression checks: mismatched identity and cart contents must never reach Checkout.
const sample = verified[0];
const sampleProduct = sample.fixtureProduct;
assert.equal(identity.resolveProductVariant(
  sample, sampleProduct, Number(sample.variantId) + 1, sample.fixtureProduct.handle
).reasonCode, "variant-id-mismatch");
const sampleVariant = sampleProduct.variants[0];
const badCart = {
  item_count: 1,
  items: [{
    sku: sampleVariant.sku,
    product_title: sampleProduct.title,
    title: sampleProduct.title,
    variant_title: sampleVariant.title,
    variant_id: Number(sample.variantId) + 1,
    quantity: 1
  }]
};
assert.equal(cartUtils.validateCartSnapshot(badCart, [sample]).ok, false);
assert.equal(cartUtils.validateCartSnapshot({
  item_count: 2,
  items: [{ ...badCart.items[0], variant_id: Number(sample.variantId), quantity: 2 }]
}, [sample]).ok, false);

console.log("Full catalog all-in-stock Checkout simulation: PASS");
console.log(JSON.stringify({
  mode: "offline-synthetic-identity-fixture",
  catalogEntries: catalog.length,
  parentSeries: catalog.length - candidates.length,
  purchasableLeafEntries: candidates.length,
  savedSnapshotProducts: snapshotExport.summary.products,
  savedSnapshotVersions: snapshotExport.summary.versions,
  realSnapshotAudit: {
    candidateCount: snapshotAudit.summary.candidateCount,
    publishedProductCount: snapshotAudit.summary.publishedProductCount,
    matchedByRegisteredVariantId: snapshotAudit.results.filter(item => item.matchReason === "registered-variant-id").length,
    unresolved: snapshotAudit.summary.review + snapshotAudit.summary.stopped
  },
  virtualFixtureProducts: fixtures.length,
  virtualVariantsAllAvailable: true,
  syntheticIdsPersisted: false,
  identityMatched: verified.length,
  checkoutGroups: checkoutGroups.length,
  checkoutNavigations: checkoutGroups.length,
  checkoutItemsValidated: checkoutGroups.reduce((sum, group) => sum + group.validation.quantity, 0),
  maxItemsPerCart: BATCH_SIZE,
  finalOrderSubmissions: 0,
  liveStoreRequests: 0,
  measured: {
    snapshotAuditMs,
    candidateSelectionMs,
    fixtureBuildMs,
    identityMatchMs,
    cartPayloadBuildMs,
    cartValidationMs,
    checkoutNavigationLogicMs,
    totalElapsedMs,
    totalSeconds: Number((totalElapsedMs / 1000).toFixed(6))
  },
  timingScope: "Node offline logic-only elapsed time; excludes network, browser rendering, Shopify queue, and server-side Checkout processing",
  negativeIdentityChecks: 1,
  negativeCartChecks: 2
}, null, 2));
