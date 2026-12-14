import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { performance } from "node:perf_hooks";
import { chromium } from "playwright";

const root = process.cwd();
const catalog = JSON.parse(fs.readFileSync(path.join(root, "extension/catalog.json"), "utf8"));
const snapshotPath = path.resolve(process.env.FULL_CATALOG_SNAPSHOT_PATH ||
  path.join(root, "review-upload/mellojoy-product-json-snapshots-2026-12-12.json"));
const snapshotExport = JSON.parse(fs.readFileSync(snapshotPath, "utf8"));
const context = { URL };
for (const file of ["product-identity-utils.js", "cart-validation-utils.js", "product-json-collection-utils.js"]) {
  vm.runInNewContext(fs.readFileSync(path.join(root, "extension", file), "utf8"), context);
}
const identity = context.MellojoyProductIdentityUtils;
const cartUtils = context.MellojoyCartValidationUtils;
const collectionUtils = context.MellojoyProductJsonCollectionUtils;
const officialOrigin = "https://www.mellojoyjapan.com";
const outputDir = path.resolve(process.env.FULL_CATALOG_REPORT_DIR || "artifacts/full-catalog-checkout-114");
const suiteStartedAt = performance.now();
const parentCodes = new Set(catalog.map(item => String(item.parentCode || "").trim().toUpperCase()).filter(Boolean));
const leaves = catalog.filter(item => /^(?:A|B|D|Z)\d{3}(?:-\d{1,2})?$/.test(String(item.code || "").toUpperCase()) &&
  !parentCodes.has(String(item.code || "").toUpperCase()));
const byCode = new Map(catalog.map(item => [String(item.code || "").toUpperCase(), item]));
assert.equal(catalog.length, 114, "canonical catalog must contain exactly 114 records");
assert.equal(leaves.length, 103, "103 leaf records should be individually cart-testable");
assert.equal(catalog.length - leaves.length, 11, "parent/series records must be retained as explicit non-cartable rows");

const snapshotNow = Date.parse(snapshotExport.exportedAt);
assert.ok(Number.isFinite(snapshotNow), "snapshot export timestamp must be valid");
const preparedSnapshots = collectionUtils.prepareAuditProducts(snapshotExport.products, {
  now: snapshotNow, maxAgeMs: 5 * 60 * 1000
});
const audit = collectionUtils.auditCatalog(
  catalog, preparedSnapshots, snapshotExport.summary.products, {}, { collectionComplete: false }
);
const auditByCode = new Map((audit.results || []).map(item => [String(item.code || "").toUpperCase(), item]));
const rows = [];
let orderSubmissionAttempts = 0;
let paymentRequestAttempts = 0;
let cartAddRequests = 0;
let cartReadRequests = 0;
let checkoutGetRequests = 0;
let activeFixture = null;
let activeCart = [];

const browser = await chromium.launch({ headless: true });
try {
  const contextBrowser = await browser.newContext();
  await contextBrowser.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method().toUpperCase();
    if (method === "POST" && /\/(?:orders?|checkouts?)(?:\/|$)/i.test(url.pathname)) {
      orderSubmissionAttempts += 1;
      await route.abort("blockedbyclient");
      return;
    }
    if (method === "POST" && /\/(?:payments?|payment_sessions?)(?:\/|$)/i.test(url.pathname)) {
      paymentRequestAttempts += 1;
      await route.abort("blockedbyclient");
      return;
    }
    if (url.pathname.endsWith("/cart/add.js") && method === "POST") {
      cartAddRequests += 1;
      const payload = request.postDataJSON();
      if (!activeFixture || Number(payload?.id) !== activeFixture.variantId || Number(payload?.quantity) !== 1) {
        await route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "unexpected cart payload" }) });
        return;
      }
      const variant = activeFixture.product.variants[0];
      activeCart = [{
        sku: variant.sku,
        product_title: activeFixture.product.title,
        title: activeFixture.product.title,
        variant_title: variant.title,
        variant_id: variant.id,
        quantity: 1
      }];
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: variant.id, quantity: 1 }) });
      return;
    }
    if (url.pathname.endsWith("/cart.js") && method === "GET") {
      cartReadRequests += 1;
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
        item_count: activeCart.reduce((sum, item) => sum + item.quantity, 0), items: activeCart
      }) });
      return;
    }
    if (url.pathname === "/checkout" && method === "GET") {
      checkoutGetRequests += 1;
      await route.fulfill({ status: 200, contentType: "text/html", body:
        "<!doctype html><html><head><title>Mock Checkout</title></head><body><main id='checkout-ready'>Checkout ready</main></body></html>" });
      return;
    }
    if (url.pathname.startsWith("/products/") && method === "GET") {
      await route.fulfill({ status: 200, contentType: "text/html", body:
        "<!doctype html><html><head><title>Mock product</title></head><body><main id='product-ready'>Product ready</main></body></html>" });
      return;
    }
    await route.fulfill({ status: 200, contentType: "text/plain", body: "offline fixture" });
  });
  const page = await contextBrowser.newPage();
  page.on("request", request => {
    if (request.method() !== "POST") return;
    const pathname = new URL(request.url()).pathname;
    if (/\/(?:orders?|checkouts?)(?:\/|$)/i.test(pathname)) orderSubmissionAttempts += 1;
    if (/\/(?:payments?|payment_sessions?)(?:\/|$)/i.test(pathname)) paymentRequestAttempts += 1;
  });

  for (let index = 0; index < catalog.length; index += 1) {
    const source = catalog[index];
    const code = String(source.code || "").trim().toUpperCase();
    const startedAt = performance.now();
    const row = {
      index: index + 1, code, catalogName: String(source.name || ""), recordType: "",
      officialEvidence: "", officialEvidenceReason: "", officialMatchReason: "",
      testProductDataSource: "synthetic-offline-fixture", virtualInventory: "not-applicable",
      identityStatus: "not-run", identityReason: "", cartAddStatus: "not-run",
      cartValidationStatus: "not-run", checkoutStatus: "not-run",
      purchaseStartedAt: "", cartAddStartedAt: "", cartVerifiedAt: "",
      checkoutRequestedAt: "", checkoutReadyAt: "",
      purchaseStartedMs: null, cartAddStartedMs: null, cartVerifiedMs: null,
      checkoutRequestedMs: null, checkoutReadyMs: null,
      purchaseProcessingMs: null, cartProcessingMs: null, checkoutNavigationMs: null,
      orderSubmissionAttempts: 0, paymentRequestAttempts: 0
    };
    const auditItem = auditByCode.get(code);
    row.officialEvidence = auditItem ? String(auditItem.classification || auditItem.status || "audited") : "not-in-audit";
    row.officialEvidenceReason = auditItem ? String(auditItem.reason || "") : "公式Product JSONの監査結果なし";
    row.officialMatchReason = auditItem ? String(auditItem.matchReason || "") : "";
    if (parentCodes.has(code) || !/^(?:A|B|D|Z)\d{3}(?:-\d{1,2})?$/.test(code)) {
      row.recordType = "parent-series";
      row.identityStatus = "not-purchasable";
      row.identityReason = "親シリーズ・親商品レコードのため、単独Variantとしてカート投入しない";
      row.cartAddStatus = "skipped";
      row.cartValidationStatus = "skipped";
      row.checkoutStatus = "skipped";
      row.purchaseProcessingMs = Number((performance.now() - startedAt).toFixed(3));
      rows.push(row);
      continue;
    }
    row.recordType = "purchasable-leaf";
    row.purchaseStartedMs = performance.now();
    row.purchaseStartedAt = new Date().toISOString();
    const parent = source.parentCode ? byCode.get(String(source.parentCode).toUpperCase()) : null;
    const parentName = String(source.parentName || parent?.name || "");
    const officialFixtureName = [String(source.name || "Catalog item"), parentName].filter(Boolean).join(" ");
    const variantId = Number(source.variantId) || (9_000_000_000_000 + index);
    const handle = "offline-114-" + code.toLowerCase() + "-" + index;
    const productUrl = officialOrigin + "/products/" + handle;
    const optionName = String(source.variantName || source.texture || "1 * ボックス");
    const fixtureTitle = String(source.officialTitle ||
      ("Mellojoy - " + officialFixtureName + " 【" + String(source.parentCode || code) + "】"));
    const product = {
      handle,
      title: fixtureTitle,
      variants: [{ id: variantId, sku: code, title: optionName, options: [optionName], available: true, price: 1 }]
    };
    const candidate = {
      ...source,
      code,
      parentName,
      name: String(source.name || ""),
      variantName: optionName,
      variantId,
      registeredProductUrl: productUrl,
      productUrl
    };
    row.virtualInventory = product.variants.every(variant => variant.available === true) ? "all-variants-available" : "failed";
    const inventoryCheckedAt = Date.now();
    const identityResult = identity.resolvePurchasableProductVariantWithLearnedId(
      candidate, product, variantId, null, handle, inventoryCheckedAt, inventoryCheckedAt
    );
    if (code === "Z002") {
      assert.equal(identityResult.status, "matched", "Z002 must match using the saved official title, registered Variant ID, and official product code");
    }
    if (code === "Z002-1" || code === "Z019-2") {
      assert.equal(identityResult.reasonCode, "product-title-mismatch", code + " must remain fail-closed while only a short registered name is available");
    }
    row.identityStatus = identityResult.status;
    row.identityReason = identityResult.reasonCode || "";
    if (identityResult.status !== "matched") {
      row.cartAddStatus = "blocked-identity";
      row.cartValidationStatus = "blocked-identity";
      row.checkoutStatus = "blocked-identity";
      row.purchaseProcessingMs = Number((performance.now() - row.purchaseStartedMs).toFixed(3));
      rows.push(row);
      continue;
    }
    assert.equal(identityResult.inventoryVerified, true, code + " inventory must be verified");
    assert.equal(identityResult.available, true, code + " virtual Variant must be available");
    row.identityStatus = "matched";
    const verifiedCandidate = {
      ...candidate, variantId: Number(identityResult.variantId),
      inventoryVerified: true, available: true, inventoryDetectedAt: identityResult.inventoryDetectedAt,
      inventoryCheckedAt: identityResult.inventoryCheckedAt
    };
    const payload = identity.buildBatchCartPayload([verifiedCandidate], Date.now());
    assert.equal(payload.items.length, 1);
    assert.equal(payload.items[0].quantity, 1);

    activeFixture = { product, variantId };
    activeCart = [];
    const productResponse = await page.goto(productUrl, { waitUntil: "domcontentloaded" });
    assert.equal(productResponse.status(), 200);
    const cartAddStarted = performance.now();
    row.cartAddStartedMs = cartAddStarted;
    row.cartAddStartedAt = new Date().toISOString();
    const addResult = await page.evaluate(async item => {
      const response = await fetch("/cart/add.js", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(item)
      });
      return { ok: response.ok, status: response.status };
    }, payload.items[0]);
    assert.equal(addResult.ok, true, code + " mock cart add must succeed");
    row.cartAddStatus = "success";
    const cart = await page.evaluate(async () => {
      const response = await fetch("/cart.js");
      return response.json();
    });
    const cartValidation = cartUtils.validateCartSnapshot(cart, [verifiedCandidate]);
    assert.equal(cartValidation.ok, true, code + " cart must match expected Variant and quantity: " + cartValidation.reason);
    row.cartValidationStatus = "success";
    row.cartVerifiedMs = performance.now();
    row.cartVerifiedAt = new Date().toISOString();
    row.cartProcessingMs = Number((row.cartVerifiedMs - row.cartAddStartedMs).toFixed(3));

    const checkoutRequested = performance.now();
    row.checkoutRequestedMs = checkoutRequested;
    row.checkoutRequestedAt = new Date().toISOString();
    const checkoutResponse = await page.goto(officialOrigin + "/checkout", { waitUntil: "domcontentloaded" });
    assert.equal(checkoutResponse.status(), 200);
    await page.locator("#checkout-ready").waitFor({ state: "visible" });
    row.checkoutReadyMs = performance.now();
    row.checkoutReadyAt = new Date().toISOString();
    row.checkoutStatus = "ready";
    row.checkoutNavigationMs = Number((row.checkoutReadyMs - row.checkoutRequestedMs).toFixed(3));
    row.purchaseProcessingMs = Number((row.checkoutReadyMs - row.purchaseStartedMs).toFixed(3));
    rows.push(row);
  }
  await page.close();
  await contextBrowser.close();
} finally {
  await browser.close();
}

assert.equal(rows.length, 114);
assert.equal(rows.filter(row => row.recordType === "purchasable-leaf").length, 103);
assert.equal(rows.filter(row => row.recordType === "parent-series").length, 11);
const identityMatchedCount = rows.filter(row => row.recordType === "purchasable-leaf" && row.identityStatus === "matched").length;
assert.ok(rows.filter(row => row.recordType === "purchasable-leaf" && row.identityStatus === "matched").every(row =>
  row.cartAddStatus === "success" && row.cartValidationStatus === "success" && row.checkoutStatus === "ready"),
  "every identity-approved item must pass cart and Checkout stages");
assert.equal(orderSubmissionAttempts, 0, "order submission must never be attempted");
assert.equal(paymentRequestAttempts, 0, "payment requests must never be attempted");
assert.equal(cartAddRequests, identityMatchedCount);
assert.equal(cartReadRequests, identityMatchedCount);
assert.equal(checkoutGetRequests, identityMatchedCount);

const successful = rows.filter(row => row.checkoutStatus === "ready");
const times = successful.map(row => row.purchaseProcessingMs).sort((a, b) => a - b);
const median = times.length ? (times.length % 2 ? times[(times.length - 1) / 2] :
  (times[times.length / 2 - 1] + times[times.length / 2]) / 2) : null;
const totalElapsedMs = rows.reduce((sum, row) => sum + (row.purchaseProcessingMs || 0), 0);
const suiteWallClockMs = performance.now() - suiteStartedAt;
const csvEscape = value => '"' + String(value ?? "").replace(/"/g, '""') + '"';
const columns = Object.keys(rows[0]);
const csv = [columns.join(","), ...rows.map(row => columns.map(key => csvEscape(row[key])).join(","))].join("\n") + "\n";
const report = {
  generatedAt: new Date().toISOString(),
  mode: "offline-playwright-virtual-inventory",
  catalogRecords: rows.length,
  purchasableLeafRecords: 103,
  parentSeriesRecords: 11,
  successfulCheckoutRecords: successful.length,
  informationInsufficientStops: audit.results.filter(item => item.classification !== "進行可能").length,
  virtualIdentityStops: rows.filter(row => row.identityStatus !== "matched" && row.recordType === "purchasable-leaf").length,
  otherFailures: rows.filter(row => row.recordType === "purchasable-leaf" && row.checkoutStatus !== "ready" && row.identityStatus === "matched").length,
  virtualInventoryAvailableTrue: rows.filter(row => row.recordType === "purchasable-leaf").length,
  cartAddRequests, cartReadRequests, checkoutGetRequests,
  orderSubmissionAttempts, paymentRequestAttempts,
  timingMs: {
    fastestPurchaseProcessing: times.length ? times[0] : null,
    slowestPurchaseProcessing: times.length ? times[times.length - 1] : null,
    medianPurchaseProcessing: median,
    sumOfPerProductProcessing: Number(totalElapsedMs.toFixed(3)),
    suiteWallClock: Number(suiteWallClockMs.toFixed(3))
  },
  timingDefinition: {
    purchaseProcessing: "identity-ready/purchase-start to checkout DOM ready",
    cartProcessing: "cart add request start to cart snapshot validation complete",
    checkoutNavigation: "checkout GET request start to checkout DOM ready",
    note: "Offline Playwright browser timings against intercepted local fixtures; not live Mellojoy network/server/queue timings."
  },
  realOfficialSnapshotAudit: {
    exportedAt: snapshotExport.exportedAt,
    products: snapshotExport.summary.products,
    candidateCount: audit.summary.candidateCount,
    publishedProductCount: audit.summary.publishedProductCount,
    proceedable: audit.summary.proceedable,
    review: audit.summary.review,
    stopped: audit.summary.stopped,
    unresolved: Number(audit.summary.review || 0) + Number(audit.summary.stopped || 0)
  },
  rows
};
fs.mkdirSync(outputDir, { recursive: true });
fs.writeFileSync(path.join(outputDir, "114-product-results.csv"), csv);
fs.writeFileSync(path.join(outputDir, "114-product-diagnostics.json"), JSON.stringify(report, null, 2) + "\n");
const markdown = [
  "# 114-record catalog checkout verification",
  "",
  "- Mode: offline Playwright with fully intercepted fixture endpoints.",
  "- Catalog records: " + rows.length + " (103 purchasable leaf records; 11 parent/series records).",
  "- Checkout-ready: " + successful.length + "/103 leaf records.",
  "- Actual saved-snapshot audit not proceedable (要確認 + 停止): " + report.informationInsufficientStops,
  "- Synthetic-fixture identity stops: " + report.virtualIdentityStops,
  "- Other failures: " + report.otherFailures,
  "- Virtual Variant availability: available=true for all 103 leaf fixtures.",
  "- Cart add/read/checkout GET requests: " + cartAddRequests + "/" + cartReadRequests + "/" + checkoutGetRequests,
  "- Order submission attempts: " + orderSubmissionAttempts,
  "- Payment request attempts: " + paymentRequestAttempts,
  "",
  "## Purchase processing timing (ms)",
  "",
  "| Metric | Result |",
  "|---|---:|",
  "| Fastest | " + (times[0] ?? "N/A") + " |",
  "| Slowest | " + (times.at(-1) ?? "N/A") + " |",
  "| Median | " + (median ?? "N/A") + " |",
  "| Sum of per-product durations | " + totalElapsedMs.toFixed(3) + " |",
  "| Overall suite wall-clock | " + suiteWallClockMs.toFixed(3) + " |",
  "",
  "## Timing boundary",
  "",
  "These are offline Playwright timings against intercepted mock endpoints. They exclude live Shopify network, production Checkout rendering, queue wait, server processing, order submission and payment.",
  "",
  "The 11 parent/series catalog rows are explicitly retained as non-purchasable records and are not incorrectly treated as Variant products.",
  ""
].join("\n");
fs.writeFileSync(path.join(outputDir, "114-product-timing-report.md"), markdown);
console.log("114-record offline Playwright checkout verification: PASS");
console.log(JSON.stringify({
  catalogRecords: rows.length, purchasableLeafRecords: 103, parentSeriesRecords: 11,
  checkoutReady: successful.length, informationInsufficientStops: report.informationInsufficientStops,
  fastestMs: times[0] ?? null, slowestMs: times.at(-1) ?? null, medianMs: median,
  orderSubmissionAttempts, paymentRequestAttempts, outputDir
}, null, 2));
