import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const extensionDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mellojoy-e2e-")), "extension");
const profileDir = path.join(path.dirname(extensionDir), "profile");
fs.cpSync(path.join(root, "extension"), extensionDir, { recursive: true });

let cartPostCount = 0;
let orderSubmissionCount = 0;
let cartScenario = "valid";
const fixtureHtml = `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><title>Mellojoy E2E fixture</title></head>
<body><main><h1>Mellojoy test fixture</h1><div id="products"></div>
<a id="checkout-link" href="/checkout">ご購入手続きへ</a>
</main></body></html>`;

let context;
try {
  context = await chromium.launchPersistentContext(profileDir, {
    headless: false,
    args: [
      `--disable-extensions-except=${extensionDir}`,
      `--load-extension=${extensionDir}`,
      "--disable-dev-shm-usage"
    ]
  });

  const workers = context.serviceWorkers();
  const serviceWorker = workers[0] || await context.waitForEvent("serviceworker", { timeout: 20000 });
  assert.match(serviceWorker.url(), /^chrome-extension:\/\/[a-p]{32}\/background\.js$/, "Manifest V3 service worker must start");
  const extensionId = new URL(serviceWorker.url()).host;

  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await popup.locator("#exportFullBackup").waitFor({ state: "visible", timeout: 10000 });
  await popup.locator("#importFullBackup").waitFor({ state: "attached" });
  await popup.locator("#toggleMonitor").waitFor({ state: "visible" });

  const initialState = await popup.evaluate(() =>
    new Promise(resolve => chrome.storage.local.get(["enabled", "purchaseSession"], resolve))
  );
  assert.notEqual(initialState.enabled, true, "A fresh E2E profile must not start monitoring automatically");
  assert.ok(!initialState.purchaseSession || initialState.purchaseSession.status === "idle",
    "A fresh E2E profile must have no active purchase session");

  const page = await context.newPage();
  await page.addInitScript(() => {
    window.__e2ePageStateSnapshots = [];
    window.addEventListener("message", event => {
      if (event.source === window && event.data?.source === "mellojoy-page-state-bridge") {
        window.__e2ePageStateSnapshots.push(event.data);
      }
    });
  });

  // All store-origin traffic is fulfilled locally. No request reaches the live store.
  await page.route("**/*", async route => {
    const requestUrl = new URL(route.request().url());
    if (requestUrl.origin !== "https://www.mellojoyjapan.com") return route.abort();
    if (requestUrl.pathname === "/cart/add.js" && route.request().method() === "POST") {
      cartPostCount += 1;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [] }) });
    }
    if (/^\/checkouts?(?:\/|$)/.test(requestUrl.pathname) && route.request().method() === "POST") {
      orderSubmissionCount += 1;
      return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: fixtureHtml });
    }
    if (requestUrl.pathname === "/cart.js") {
      const sku = cartScenario === "sku-mismatch" ? "Z999-2" : "Z999-1";
      const variantId = cartScenario === "variant-mismatch" ? 700002 : 700001;
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          item_count: 1,
          items: [{
            sku,
            product_title: "E2E Cart Product",
            title: "Blue",
            variant_title: "Blue",
            variant_id: variantId,
            quantity: 1
          }]
        })
      });
    }
    return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: fixtureHtml });
  });

  await page.goto("https://www.mellojoyjapan.com/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() =>
    window.__mellojoyPageStateBridgeLoaded === true &&
    Array.isArray(window.__e2ePageStateSnapshots)
  );

  const initialScript = await page.evaluate(() => {
    const script = document.createElement("script");
    script.type = "application/json";
    script.dataset.productJson = "true";
    script.textContent = JSON.stringify({
      handle: "e2e-initial-product",
      title: "E2E Initial Product",
      variants: [{ id: 700001, sku: "Z999-1", title: "Default", available: true }]
    });
    document.body.append(script);
    return true;
  });
  assert.equal(initialScript, true);
  await page.waitForFunction(() =>
    window.__e2ePageStateSnapshots.some(snapshot =>
      snapshot.products?.some(product => product.handle === "e2e-initial-product" &&
        product.variants?.some(variant => variant.sku === "Z999-1"))
    )
  );

  await page.evaluate(() => {
    const script = document.createElement("script");
    script.type = "application/json";
    script.dataset.productJson = "true";
    script.textContent = JSON.stringify({
      handle: "e2e-dynamic-product",
      title: "E2E Dynamic Product",
      variants: [{ id: 700002, sku: "A999", title: "Dynamic", available: false }]
    });
    document.body.append(script);
  });
  await page.waitForFunction(() =>
    window.__e2ePageStateSnapshots.some(snapshot =>
      snapshot.reason === "json-script-added" &&
      snapshot.products?.some(product => product.handle === "e2e-dynamic-product" &&
        product.variants?.some(variant => variant.sku === "A999" && variant.available === false))
    )
  );

  // Exercise the real background cart validator and content-script checkout navigation
  // using only locally fulfilled fixtures. No live store request is made.
  await page.goto("https://www.mellojoyjapan.com/pre-cart", { waitUntil: "domcontentloaded" });
  const tabId = await popup.evaluate(async () => {
    const tabs = await chrome.tabs.query({ url: "https://www.mellojoyjapan.com/*" });
    return tabs.find(tab => tab.url?.endsWith("/pre-cart"))?.id ?? null;
  });
  assert.ok(Number.isInteger(tabId), "The fixture tab must be addressable by the extension");
  const expectedCandidate = {
    code: "Z999-1",
    name: "E2E Cart Product",
    variantName: "Blue",
    variantId: 700001,
    sku: "Z999-1"
  };
  await popup.evaluate(({ tabId, expectedCandidate }) => new Promise(resolve => {
    chrome.storage.local.set({
      purchaseSession: {
        status: "checking-cart",
        mode: "batch",
        code: expectedCandidate.code,
        batchCandidates: [expectedCandidate],
        batchSize: 1,
        tabId,
        startedAt: Date.now()
      },
      candidates: [expectedCandidate],
      variantMappings: {}
    }, resolve);
  }), { tabId, expectedCandidate });

  await page.goto("https://www.mellojoyjapan.com/cart", { waitUntil: "domcontentloaded" });
  await page.waitForURL("**/checkout", { timeout: 10000 });
  let successfulCheckoutState = null;
  for (let attempt = 0; attempt < 50; attempt++) {
    successfulCheckoutState = await popup.evaluate(() =>
      new Promise(resolve => chrome.storage.local.get("purchaseSession", resolve))
    );
    if (successfulCheckoutState.purchaseSession?.status === "checkout-ready") break;
    await page.waitForTimeout(100);
  }
  assert.equal(successfulCheckoutState.purchaseSession.status, "checkout-ready",
    "A fully verified cart must navigate to checkout and stop for manual review");

  // A mismatched SKU alone is diagnostic only when the expected variant ID matches.
  cartScenario = "sku-mismatch";
  await page.goto("https://www.mellojoyjapan.com/pre-cart?case=sku-mismatch", { waitUntil: "domcontentloaded" });
  await popup.evaluate(({ tabId, expectedCandidate }) => new Promise(resolve => {
    chrome.storage.local.set({
      purchaseSession: {
        status: "checking-cart",
        mode: "batch",
        code: expectedCandidate.code,
        batchCandidates: [expectedCandidate],
        batchSize: 1,
        tabId,
        startedAt: Date.now()
      }
    }, resolve);
  }), { tabId, expectedCandidate });
  await page.goto("https://www.mellojoyjapan.com/cart?case=sku-mismatch", { waitUntil: "domcontentloaded" });
  await page.waitForURL("**/checkout", { timeout: 10000 });
  let skuMismatchState = null;
  for (let attempt = 0; attempt < 50; attempt++) {
    skuMismatchState = await popup.evaluate(() =>
      new Promise(resolve => chrome.storage.local.get("purchaseSession", resolve))
    );
    if (skuMismatchState.purchaseSession?.status === "checkout-ready") break;
    await page.waitForTimeout(100);
  }
  assert.equal(skuMismatchState.purchaseSession.status, "checkout-ready",
    "An SKU-only mismatch must be recorded but must not block a matching variant ID");

  // A mismatched variant ID must stop on the cart page and must never reach checkout.
  cartScenario = "variant-mismatch";
  await page.goto("https://www.mellojoyjapan.com/pre-cart?case=variant-mismatch", { waitUntil: "domcontentloaded" });
  const mismatchTabId = await popup.evaluate(async () => {
    const tabs = await chrome.tabs.query({ url: "https://www.mellojoyjapan.com/*" });
    return tabs.find(tab => tab.url?.endsWith("/pre-cart?case=variant-mismatch"))?.id ?? null;
  });
  assert.equal(mismatchTabId, tabId, "The same fixture tab must be reused for the mismatch case");
  await popup.evaluate(({ tabId, expectedCandidate }) => new Promise(resolve => {
    chrome.storage.local.set({
      purchaseSession: {
        status: "checking-cart",
        mode: "batch",
        code: expectedCandidate.code,
        batchCandidates: [expectedCandidate],
        batchSize: 1,
        tabId,
        startedAt: Date.now()
      }
    }, resolve);
  }), { tabId, expectedCandidate });
  await page.goto("https://www.mellojoyjapan.com/cart?case=variant-mismatch", { waitUntil: "domcontentloaded" });
  let mismatchState = null;
  for (let attempt = 0; attempt < 50; attempt++) {
    mismatchState = await popup.evaluate(() =>
      new Promise(resolve => chrome.storage.local.get("purchaseSession", resolve))
    );
    if (mismatchState.purchaseSession?.status === "stopped") break;
    await page.waitForTimeout(100);
  }
  assert.equal(new URL(page.url()).pathname, "/cart", "A mismatched variant ID must remain on the cart page");
  assert.equal(mismatchState.purchaseSession.status, "stopped",
    "A mismatched variant ID must stop the purchase flow");
  assert.equal(cartPostCount, 0, "The E2E must not issue cart-add POST requests");
  assert.equal(orderSubmissionCount, 0, "The E2E must never submit an order or payment");

  console.log("Chromium extension E2E: PASS");
  console.log("- Manifest V3 service worker and popup started");
  console.log("- MAIN-world page bridge extracted initial and dynamically inserted product JSON");
  console.log("- Verified cart automatically navigated to checkout");
  console.log("- SKU-only mismatch was accepted; mismatched variant ID stopped on cart");
  console.log("- No cart-add POST, order submission, or payment request was made");
} finally {
  if (context) await context.close();
  fs.rmSync(path.dirname(extensionDir), { recursive: true, force: true });
}
