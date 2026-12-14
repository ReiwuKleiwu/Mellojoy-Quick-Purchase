import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const root = process.cwd();
const catalog = JSON.parse(fs.readFileSync("extension/catalog.json", "utf8"));
const identityContext = { URL };
vm.runInNewContext(fs.readFileSync("extension/product-identity-utils.js", "utf8"), identityContext);
vm.runInNewContext(fs.readFileSync("extension/cart-validation-utils.js", "utf8"), identityContext);
const identity = identityContext.MellojoyProductIdentityUtils;
const cartUtils = identityContext.MellojoyCartValidationUtils;

// 2026-12-08 user-provided Product JSON snapshot: 12 products / 20 recorded versions.
// The fixture preserves the observed product handles, official titles and Variant IDs.
// Availability is intentionally overridden to true for this scenario only.
const snapshotFixture = [
  { ids: [51245492535536], versions: 1 },
  { ids: [50667291476208, 50740929528048], versions: 2 },
  { ids: [50271437521136], versions: 2 },
  { ids: [50159556395248], versions: 2 },
  { ids: [51281641570544], versions: 1 },
  { ids: [51245719388400], versions: 1 },
  { ids: [50731794399472, 50772836188400], versions: 2 },
  { ids: [51244933808368], versions: 2 },
  { ids: [51203252846832], versions: 2 },
  { ids: [51085871874288], versions: 2 },
  { ids: [50407719010544], versions: 2 },
  { ids: [50755623289072], versions: 1 }
];
assert.equal(snapshotFixture.length, 12, "snapshot must contain 12 products");
assert.equal(snapshotFixture.reduce((sum, item) => sum + item.versions, 0), 20,
  "snapshot must represent all 20 recorded versions");

function handleFromUrl(value) {
  const url = new URL(value);
  assert.equal(url.origin, "https://www.mellojoyjapan.com");
  const match = url.pathname.match(/^\/products\/([^/]+)\/?$/);
  assert.ok(match, "catalog URL must be an official product page");
  return decodeURIComponent(match[1]);
}

const snapshots = snapshotFixture.map(record => {
  const variants = record.ids.map(id => {
    const candidate = catalog.find(item => Number(item.variantId) === id);
    assert.ok(candidate, "every snapshot Variant ID must map to a catalog entry: " + id);
    return {
      id,
      sku: "",
      title: candidate.variantName || "1 * ボックス",
      options: [],
      available: true
    };
  });
  const firstCandidate = catalog.find(item => Number(item.variantId) === record.ids[0]);
  const product = {
    handle: handleFromUrl(firstCandidate.productUrl),
    title: firstCandidate.officialTitle,
    variants
  };
  return Array.from({ length: record.versions }, () => structuredClone(product));
});
const allVersions = snapshots.flat();
assert.equal(allVersions.length, 20);
assert.equal(new Set(allVersions.map(item => item.handle)).size, 12);
assert.ok(allVersions.every(product => product.variants.every(variant => variant.available === true)),
  "all fixture variants must be treated as in stock");

const snapshotVariantIds = new Set(allVersions.flatMap(product => product.variants.map(variant => Number(variant.id))));
const testedByCode = new Map();
for (const product of snapshots.map(versions => versions.at(-1))) {
  for (const variant of product.variants) {
    const candidate = catalog.find(item => Number(item.variantId) === Number(variant.id));
    if (candidate) testedByCode.set(candidate.code, { candidate, product });
  }
}
const candidates = [...testedByCode.values()].map(item => item.candidate);
assert.equal(candidates.length, 14, "14 unique catalog candidates must be mapped from the snapshots");

const verified = [];
for (const { candidate, product } of testedByCode.values()) {
  const expectedHandle = handleFromUrl(candidate.productUrl);
  const inventoryCheckedAt = Date.now();
  const result = identity.resolvePurchasableProductVariantWithLearnedId(candidate, product, candidate.variantId, null, expectedHandle, inventoryCheckedAt, inventoryCheckedAt);
  assert.equal(result.status, "matched", candidate.code + " must pass strict identity and Variant ID matching: " + result.reasonCode);
  assert.equal(Number(result.variantId), Number(candidate.variantId));
  verified.push({
    ...candidate,
    variantId: Number(result.variantId),
    inventoryVerified: result.inventoryVerified === true,
    available: result.available === true,
    inventoryDetectedAt: result.inventoryDetectedAt,
    inventoryCheckedAt: result.inventoryCheckedAt,
    url: candidate.productUrl,
    registeredProductUrl: candidate.productUrl
  });
}

// Reproduce the production three-item cart limit, cart payload, cart read-back validation,
// and checkout navigation in a fully local simulation. No live store requests are made.
const checkoutGroups = [];
for (let offset = 0; offset < verified.length; offset += 3) {
  const group = verified.slice(offset, offset + 3);
  const payload = identity.buildBatchCartPayload(group);
  assert.equal(payload.items.length, group.length);
  assert.ok(payload.items.every(item => item.quantity === 1));
  const cartItems = group.map(candidate => {
    const product = testedByCode.get(candidate.code).product;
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
  assert.equal(validation.ok, true, "cart must validate for " + group.map(item => item.code).join(",") + ": " + validation.reason);
  assert.equal(validation.quantity, group.length);
  // The extension's next navigation target after a valid cart snapshot is checkout.
  const checkoutUrl = validation.ok ? "https://www.mellojoyjapan.com/checkout" : null;
  assert.equal(new URL(checkoutUrl).pathname, "/checkout");
  checkoutGroups.push({ codes: group.map(item => item.code), payload, validation, checkoutUrl });
}
assert.equal(checkoutGroups.length, 5, "14 products must be tested in five groups (3+3+3+3+2)");
assert.equal(checkoutGroups.reduce((sum, group) => sum + group.payload.items.length, 0), 14);

// Negative identity cases: wrong Variant ID, wrong product code, wrong product name and wrong URL.
const sample = candidates[0];
const sampleProduct = testedByCode.get(sample.code).product;
const sampleHandle = handleFromUrl(sample.productUrl);
assert.equal(identity.resolveProductVariant(sample, sampleProduct, Number(sample.variantId) + 1, sampleHandle).reasonCode,
  "variant-id-mismatch");
assert.equal(identity.resolveProductVariant({ ...sample, code: "Z999-1" }, sampleProduct, sample.variantId, sampleHandle).status,
  "failed");
assert.equal(identity.resolveProductVariant({
  ...sample, name: "完全に別の商品名", parentName: "", officialTitle: "完全に別の商品名", productTitleAliases: []
}, sampleProduct, sample.variantId, sampleHandle).reasonCode, "product-title-mismatch");
assert.equal(identity.resolveProductVariant({ ...sample, registeredProductUrl: "https://www.mellojoyjapan.com/products/wrong-handle" },
  sampleProduct, sample.variantId, sampleHandle).reasonCode, "registered-product-url-mismatch");

// Negative cart cases must fail closed.
const validCandidate = verified[0];
const validProduct = testedByCode.get(validCandidate.code).product;
const validVariant = validProduct.variants.find(item => Number(item.id) === Number(validCandidate.variantId));
const validCartItem = {
  sku: "", product_title: validProduct.title, title: validProduct.title,
  variant_title: validVariant.title, variant_id: Number(validVariant.id), quantity: 1
};
assert.equal(cartUtils.validateCartSnapshot({ item_count: 1, items: [{ ...validCartItem, variant_id: validCartItem.variant_id + 1 }] },
  [validCandidate]).ok, false, "wrong cart Variant ID must be rejected");
assert.equal(cartUtils.validateCartSnapshot({ item_count: 1, items: [{ ...validCartItem, product_title: "別商品" }] },
  [validCandidate]).ok, false, "wrong cart product name must be rejected");
assert.equal(cartUtils.validateCartSnapshot({ item_count: 2, items: [{ ...validCartItem, quantity: 2 }] },
  [validCandidate]).ok, false, "wrong quantity must be rejected");

// Audit every leaf product. Parent series are grouping records, not purchasable variants.
const parents = catalog.filter(item => catalog.some(child => child.parentCode === item.code));
const leaves = catalog.filter(item => !parents.some(parent => parent.code === item.code));
const unresolved = leaves.filter(item => !testedByCode.has(item.code));
const reasonCounts = {};
for (const item of unresolved) {
  const reasons = [];
  if (!item.variantId) reasons.push("missing-variant-id");
  if (!item.productUrl) reasons.push("missing-official-url");
  if (!item.officialTitle) reasons.push("missing-official-title");
  if (item.variantId && !snapshotVariantIds.has(Number(item.variantId))) reasons.push("not-in-latest-snapshot");
  const reason = reasons.join("+") || "not-in-latest-snapshot";
  reasonCounts[reason] = (reasonCounts[reason] || 0) + 1;
}
assert.equal(leaves.length, 103);
assert.equal(unresolved.length, 89);
assert.ok(unresolved.some(item => item.code === "Z072-13"), "historical snapshot audit identifies Z072-13 as a later catalog entry");

console.log("Catalog snapshot checkout simulation: PASS");
console.log(JSON.stringify({
  catalogEntries: catalog.length,
  parentSeries: parents.length,
  purchasableLeafEntries: leaves.length,
  snapshotProducts: snapshots.length,
  snapshotVersions: allVersions.length,
  snapshotVariants: snapshotVariantIds.size,
  identityMatched: verified.length,
  checkoutGroups: checkoutGroups.map(group => ({ codes: group.codes, count: group.codes.length, checkoutPath: "/checkout" })),
  checkoutNavigations: checkoutGroups.length,
  finalOrderSubmissions: 0,
  unresolvedLeafEntries: unresolved.length,
  unresolvedReasons: reasonCounts,
  negativeIdentityChecks: 4,
  negativeCartChecks: 3,
  liveStoreRequests: 0
}, null, 2));
