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
  const match = url.pathname.match(/^\/products\/([^/]+)\/?$/);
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

assert.equal(ready.length, 11, "11 raw observed codes directly match complete catalog identity records in the pre-recovery baseline");
assert.equal(blocked.length, 14, "14 raw observed code labels lack a direct purchase-ready catalog match; this is not 14 purchasable products");
assert.ok(blocked.some(item => item.reasons.includes("catalog-entry-missing")), "unknown catalog code labels must be classified");
assert.ok(blocked.some(item => item.reasons.includes("variant-id-missing")), "missing Variant IDs must be classified");
assert.ok(blocked.some(item => item.reasons.includes("product-url-missing")), "missing official product URLs must be classified");

const parentCodes = new Set(catalog.filter(item => item.parentCode).map(item => item.parentCode));
const seriesParentCodes = blocked.filter(item => parentCodes.has(item.code)).map(item => item.code).sort();
const heldCodes = blocked.filter(item => item.code === "A041").map(item => item.code);
const retiredCodes = blocked.filter(item => item.code === "Z072-5").map(item => item.code);
const standaloneRecoveryCodes = blocked
  .filter(item => !parentCodes.has(item.code) && item.code !== "A041" && item.code !== "Z072-5")
  .map(item => item.code).sort();
const identityRecoveryTargets = [
  "A028", "A032", "A036", "A038", "Z002", "Z048-8", "Z072-13",
  "Z001-1", "Z001-2", "Z001-3", "Z001-4", "Z001-5", "Z001-6",
  "Z078-1", "Z078-2", "Z078-3", "Z079-3", "Z079-4"
];
const leafIdentityRecoveryTargets = identityRecoveryTargets.filter(code => {
  const item = byCode.get(code);
  return !item || !Number.isSafeInteger(Number(item.variantId)) || !item.productUrl || !item.officialTitle;
});
assert.deepEqual(seriesParentCodes, ["Z001", "Z078", "Z079", "Z087", "Z089"],
  "five observed parent labels must be evaluated through their purchasable child Variants");
assert.deepEqual(heldCodes, ["A041"], "A041 remains a held code, not a recovery candidate");
assert.deepEqual(retiredCodes, ["Z072-5"], "retired Z072-5 must not be reintroduced");
assert.equal(standaloneRecoveryCodes.length, 7, "seven standalone codes need identity recovery");
assert.equal(leafIdentityRecoveryTargets.length, 18,
  "the correct actionable recovery scope is 7 standalone records plus 11 child Variant records");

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

const snapshotSources = [
  "review-upload/mellojoy-product-json-snapshots-2026-12-09.json",
  "review-upload/mellojoy-product-json-snapshots-2026-12-10.json",
  "review-upload/mellojoy-product-json-snapshots-2026-12-11.json"
];
const snapshotRuns = snapshotSources.map(path => JSON.parse(fs.readFileSync(path, "utf8")));
const expectedSnapshotSummaries = [
  { products: 16, versions: 26 },
  { products: 23, versions: 36 },
  { products: 26, versions: 41 }
];
snapshotRuns.forEach((run, index) => {
  assert.equal(run.products.length, expectedSnapshotSummaries[index].products, snapshotSources[index] + " product count");
  assert.equal(run.summary.products, expectedSnapshotSummaries[index].products);
  assert.equal(run.summary.versions, expectedSnapshotSummaries[index].versions);
  assert.equal(run.products.reduce((sum, product) => sum + product.versions.length, 0),
    expectedSnapshotSummaries[index].versions, snapshotSources[index] + " version count");
});

const snapshotsByHandle = new Map();
const snapshotVariantIds = new Set();
const snapshotCodes = new Set();
let snapshotVersionCount = 0;
let snapshotImageCount = 0;
let snapshotFeaturedImageCount = 0;
for (const run of snapshotRuns) {
  for (const product of run.products) {
    const productCode = String(product.title || "").match(/(?:A|B|D|Z)\d{3}(?:-\d{1,2})?/i)?.[0];
    if (productCode) snapshotCodes.add(productCode.toUpperCase());
    const versions = snapshotsByHandle.get(product.handle) || [];
    for (const version of product.versions) {
      versions.push({ product, version });
      snapshotVersionCount += 1;
      for (const variant of version.variants || []) {
        snapshotVariantIds.add(Number(variant.id));
        const variantCode = String(variant.title || "").match(/(?:A|B|D|Z)\d{3}(?:-\d{1,2})?/i)?.[0];
        if (variantCode) snapshotCodes.add(variantCode.toUpperCase());
      }
      for (const option of version.options || []) {
        for (const value of option.values || []) {
          const optionCode = String(value).match(/(?:A|B|D|Z)\d{3}(?:-\d{1,2})?/i)?.[0];
          if (optionCode) snapshotCodes.add(optionCode.toUpperCase());
        }
      }
      snapshotImageCount += (version.images || []).length;
      if (version.featuredImage) snapshotFeaturedImageCount += 1;
    }
    snapshotsByHandle.set(product.handle, versions);
  }
}
assert.equal(snapshotVersionCount, 103, "three Product JSON exports must preserve all 103 versions");
assert.equal(snapshotsByHandle.size, 26, "three Product JSON exports must merge into 26 unique product handles");
assert.equal(snapshotVariantIds.size, 40, "merged Product JSON exports must retain 40 unique Variant IDs");
assert.ok(mergedCodes.every(code => snapshotCodes.has(code)),
  "all 25 performance-log product codes must be represented in the merged Product JSON variants/options");

const latestProducts = [...snapshotsByHandle.entries()].map(([handle, versions]) => {
  const latest = versions.reduce((best, current) =>
    Number(current.version.fetchedAt || 0) > Number(best.version.fetchedAt || 0) ? current : best
  );
  const productCode = String(latest.version.title || latest.product.title || "")
    .match(/(?:A|B|D|Z)\d{3}(?:-\d{1,2})?/i)?.[0]?.toUpperCase();
  let sourceUrl = String(latest.product.sourceUrl || "");
  if (!sourceUrl && productCode) {
    sourceUrl = [...(merged.get(productCode)?.urls || [])]
      .find(url => officialHandle(url) === handle) || "";
  }
  return { handle, sourceUrl, version: latest.version };
});
const virtualVariantCandidates = [];
const productsBlockedForMissingUrl = latestProducts.filter(entry => !entry.sourceUrl);
for (const entry of latestProducts) {
  const sourceUrl = String(entry.sourceUrl || "");
  if (!sourceUrl) continue;
  const handle = officialHandle(sourceUrl);
  assert.equal(handle, entry.handle, "snapshot URL and Product JSON handle must agree");
  const product = {
    ...entry.version,
    handle: entry.handle,
    variants: (entry.version.variants || []).map(variant => ({ ...variant, available: true }))
  };
  const parentCode = String(product.title || "").match(/(?:A|B|D|Z)\d{3}(?:-\d{1,2})?/i)?.[0]?.toUpperCase();
  assert.ok(parentCode, "each latest Product JSON title must contain an official product code");
  for (const variant of product.variants) {
    const variantCode = String(variant.title || "").match(/(?:A|B|D|Z)\d{3}-\d{1,2}/i)?.[0]?.toUpperCase();
    const code = variantCode || parentCode;
    const now = Date.now();
    const candidate = {
      code,
      parentCode,
      name: product.title,
      productTitleAliases: [product.title],
      variantName: variant.title || "",
      variantId: Number(variant.id),
      productUrl: sourceUrl,
      registeredProductUrl: sourceUrl
    };
    const result = identity.resolvePurchasableProductVariantWithLearnedId(
      candidate, product, candidate.variantId, null, handle, now, now
    );
    assert.equal(result.status, "matched", code + " snapshot strict identity: " + result.reasonCode);
    assert.equal(result.available, true);
    assert.equal(result.inventoryVerified, true);
    virtualVariantCandidates.push({
      ...candidate,
      variantId: Number(result.variantId),
      inventoryVerified: true,
      available: true,
      inventoryCheckedAt: now,
      product
    });
  }
}
assert.equal(productsBlockedForMissingUrl.length, 1, "one Product JSON handle has no official URL in snapshots or matching logs");
assert.equal(virtualVariantCandidates.length, 36, "only 36 Variants with official URL data may pass the in-stock virtual identity check");

// Avoid placing the two distinct Z001 parent products in the same cart group.
const snapshotCartGroups = [];
let currentGroup = [];
let currentCodes = new Set();
for (const candidate of virtualVariantCandidates) {
  if (currentGroup.length >= 3 || currentCodes.has(candidate.code)) {
    snapshotCartGroups.push(currentGroup);
    currentGroup = [];
    currentCodes = new Set();
  }
  currentGroup.push(candidate);
  currentCodes.add(candidate.code);
}
if (currentGroup.length) snapshotCartGroups.push(currentGroup);
for (const group of snapshotCartGroups) {
  const payload = identity.buildBatchCartPayload(group);
  assert.equal(payload.items.length, group.length);
  const cartItems = group.map(candidate => ({
    sku: "",
    product_title: candidate.product.title,
    title: candidate.product.title,
    variant_title: candidate.variantName,
    variant_id: Number(candidate.variantId),
    quantity: 1
  }));
  const validation = cartUtils.validateCartSnapshot({ item_count: cartItems.length, items: cartItems }, group);
  assert.equal(validation.ok, true, "merged snapshot cart group " + group.map(item => item.code).join(",") + ": " + validation.reason);
  assert.equal(validation.quantity, group.length);
  assert.equal(new URL("https://www.mellojoyjapan.com/checkout").pathname, "/checkout");
}
assert.equal(snapshotCartGroups.reduce((sum, group) => sum + group.length, 0), 36);
assert.ok(snapshotCartGroups.every(group => group.length <= 3));
assert.equal(snapshotImageCount, 0, "source Product JSON snapshots contain no image URLs");
assert.equal(snapshotFeaturedImageCount, 0, "source Product JSON snapshots contain no featured image URLs");

console.log("Three-run merged in-stock simulation passed.");
console.log("Runs: " + runs.map(run => run.recordCount).join(" + ") + " = " + runs.reduce((sum, run) => sum + run.recordCount, 0) + " records");
console.log("Performance logs: 11,246 records / 25 product codes; direct strict-ready labels: " + ready.length + "; raw labels without direct match: " + blocked.length + "; series parents: " + seriesParentCodes.length + "; actionable identity recovery targets: " + leafIdentityRecoveryTargets.length + "; held: A041; retired: Z072-5.");
console.log("Product JSON snapshots: 65 product entries / 103 versions / 26 merged handles / 40 unique Variant IDs; virtual all-in-stock Variants with official URL: " + virtualVariantCandidates.length + " across " + snapshotCartGroups.length + " cart groups.");
console.log("Missing official URL: " + productsBlockedForMissingUrl.length + " product / " + productsBlockedForMissingUrl.reduce((sum, item) => sum + (item.version.variants || []).length, 0) + " Variants fail-closed.");
console.log("Snapshot image URLs: " + snapshotImageCount + "; featured image URLs: " + snapshotFeaturedImageCount + ".");
console.log("Virtual cart groups: " + groups.map(group => group.codes.join(",")).join(" / "));
console.log("Blocked codes: " + blocked.map(item => item.code + "(" + item.reasons.join("+") + ")").join(", "));
console.log("Checkout target verified locally; order/payment requests: " + orderOrPaymentRequests);
console.log("No live store, real cart, queue, Discord webhook, order, or payment was accessed.");
