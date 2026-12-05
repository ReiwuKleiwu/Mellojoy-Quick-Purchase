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
const fixtureHtml = `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><title>Mellojoy E2E fixture</title></head>
<body><main><h1>Mellojoy test fixture</h1><div id="products"></div></main></body></html>`;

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

  assert.equal(cartPostCount, 0, "The browser smoke test must never add items to a cart");
  console.log("Chromium extension E2E: PASS");
  console.log("- Manifest V3 service worker started");
  console.log("- Popup and backup controls rendered");
  console.log("- Fresh profile remained monitoring-disabled and purchase-idle");
  console.log("- MAIN-world page bridge extracted initial and dynamically inserted Shopify-like JSON");
  console.log("- No cart POST or checkout request was made");
} finally {
  if (context) await context.close();
  fs.rmSync(path.dirname(extensionDir), { recursive: true, force: true });
}
