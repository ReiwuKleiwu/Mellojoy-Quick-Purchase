import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { saveE2EDiagnostics } from "./e2e-diagnostics.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const diagnosticsDir = process.env.PLAYWRIGHT_DIAGNOSTICS_DIR || path.join(os.tmpdir(), "mellojoy-e2e-diagnostics");
let traceStarted = false;
const extensionDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mellojoy-e2e-")), "extension");
const profileDir = path.join(path.dirname(extensionDir), "profile");
fs.cpSync(path.join(root, "extension"), extensionDir, { recursive: true });

let cartPostCount = 0;
let orderSubmissionCount = 0;
let productJsonRequestCount = 0;
let a035ProductJsonRequestCount = 0;
let a035HtmlRequestCount = 0;
let a035HtmlScenario = "valid";
let checkoutQueueScenario = "normal";
let checkoutGetCount = 0;
let cartReadCount = 0;
let cartPageDocumentRequestCount = 0;
let variantMismatchCartReadCount = 0;
const a035Handle = "mellojoy-メロージョイ-ミニランド-a035-開封後のキャンセルができません-ブラインドボックスのおもちゃ-12歳以上対象";
const a035OfficialTitle = "Mellojoy - もちもちもち - メロージョイ ミニランド【A035】【 開封後のキャンセルができません】【ブラインドボックスのおもちゃ】";
const cartAddPayloads = [];
let cartSnapshot = [];
let cartScenario = "valid";
const fixtureHtml = `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><title>Mellojoy E2E fixture</title></head>
<body><main><h1>Mellojoy test fixture</h1><div id="products"></div>
<a id="checkout-link" href="/checkout">ご購入手続きへ</a>
</main></body></html>`;
const checkoutHtml = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>Checkout fixture</title></head>
<body><main><h1>Checkout</h1><form action="/checkouts"><label>連絡先<input type="email" name="email"></label></form></main></body></html>`;
const queueHtml = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>Queue fixture</title></head>
<body><main><h1>順番待ち</h1><p id="queue-message">順番待ちです。順番が来るまでこのページを開いたままお待ちください。</p></main>
<script>setTimeout(() => { document.body.innerHTML = '<main><h1>Checkout</h1><form action="/checkouts"><label>連絡先<input type="email" name="email"></label></form></main>'; }, 1500);</script></body></html>`;
const queueErrorHtml = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>Queue error fixture</title></head>
<body><main><h1>順番待ち</h1><p>順番が来るまでお待ちください。</p></main>
<script>setTimeout(() => { document.body.innerHTML = '<main><h1>エラーが発生しました</h1><p>もう一度お試しください。</p></main>'; }, 500);</script></body></html>`;
const blockedCheckoutHtml = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>Blocked checkout fixture</title></head>
<body><main><a id="checkout-link" href="/checkout" onclick="event.preventDefault()">ご購入手続きへ</a></main></body></html>`;

let context;
let diagnosticPopup;
let diagnosticPage;
try {
  const launchOptions = {
    headless: false,
    args: [
      `--disable-extensions-except=${extensionDir}`,
      `--load-extension=${extensionDir}`,
      "--disable-dev-shm-usage"
    ]
  };
  // The normal CI path uses Playwright's pinned Chromium. The manual Windows
  // runner path can opt into the machine's installed Google Chrome stable.
  if (process.env.PLAYWRIGHT_CHANNEL) launchOptions.channel = process.env.PLAYWRIGHT_CHANNEL;
  context = await chromium.launchPersistentContext(profileDir, launchOptions);

  await context.tracing.start({ screenshots: true, snapshots: true, sources: true });
  traceStarted = true;

  const workers = context.serviceWorkers();
  let serviceWorker;
  try {
    serviceWorker = workers[0] || await context.waitForEvent("serviceworker", { timeout: 20000 });
  } catch (startupError) {
    // A blank about:blank screenshot cannot explain why Chrome did not load the
    // unpacked MV3 extension. Capture Chrome's own extension diagnostics before
    // rethrowing the original startup failure.
    const startupDiagnostics = {
      capturedAt: new Date().toISOString(),
      browserVersion: context.browser()?.version?.() || null,
      serviceWorkers: context.serviceWorkers().map(worker => worker.url()),
      pages: context.pages().map(openPage => openPage.url()),
      extensionDirectory: extensionDir,
      manifest: null,
      chromeExtensionsPage: null,
      originalError: String(startupError?.stack || startupError)
    };
    try {
      startupDiagnostics.manifest = JSON.parse(
        fs.readFileSync(path.join(extensionDir, "manifest.json"), "utf8")
      );
    } catch (manifestError) {
      startupDiagnostics.manifestReadError = String(manifestError?.message || manifestError);
    }
    let extensionsPage;
    try {
      extensionsPage = await context.newPage();
      await extensionsPage.goto("chrome://extensions/", { waitUntil: "domcontentloaded", timeout: 10000 });
      startupDiagnostics.chromeExtensionsPage = await extensionsPage.evaluate(() => {
        const collect = root => {
          if (!root) return "";
          let output = root.textContent || "";
          for (const element of root.querySelectorAll("*")) {
            if (element.shadowRoot) output += "\n" + collect(element.shadowRoot);
          }
          return output.replace(/\s+/g, " ").trim().slice(0, 12000);
        };
        return {
          url: location.href,
          title: document.title,
          bodyText: document.body?.innerText?.slice(0, 4000) || "",
          shadowDomText: collect(document)
        };
      });
    } catch (extensionsPageError) {
      startupDiagnostics.chromeExtensionsPageError =
        String(extensionsPageError?.stack || extensionsPageError);
    } finally {
      if (extensionsPage && !extensionsPage.isClosed()) await extensionsPage.close();
    }
    fs.mkdirSync(diagnosticsDir, { recursive: true });
    const diagnosticPath = path.join(diagnosticsDir, "service-worker-startup.json");
    fs.writeFileSync(diagnosticPath, JSON.stringify(startupDiagnostics, null, 2));
    console.error("Service Worker startup diagnostics saved:", diagnosticPath);
    throw startupError;
  }
  assert.match(serviceWorker.url(), /^chrome-extension:\/\/[a-p]{32}\/background\.js$/, "Manifest V3 service worker must start");
  const extensionId = new URL(serviceWorker.url()).host;

  const popup = diagnosticPopup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  // Backup and restore live in the Control room (options page), not in the popup.
  const controlRoom = await context.newPage();
  await controlRoom.goto(`chrome-extension://${extensionId}/control.html#data`);
  await controlRoom.locator("#exportFullBackup").waitFor({ state: "visible", timeout: 10000 });
  await controlRoom.locator("#importFullBackup").waitFor({ state: "attached" });
  await controlRoom.close();
  await popup.locator("#toggleMonitor").waitFor({ state: "visible" });

  const initialState = await popup.evaluate(() =>
    new Promise(resolve => chrome.storage.local.get(["enabled", "purchaseSession"], resolve))
  );
  assert.notEqual(initialState.enabled, true, "A fresh E2E profile must not start monitoring automatically");
  assert.ok(!initialState.purchaseSession || initialState.purchaseSession.status === "idle",
    "A fresh E2E profile must have no active purchase session");

  // Purchase progress shows only selected wishlist items, in priority order,
  // and immediately removes rows when a slot is cleared.
  const seededCandidates = await popup.evaluate(() =>
    new Promise(resolve => chrome.storage.local.get("candidates", state => resolve(state.candidates || [])))
  );
  const progressCandidates = seededCandidates.slice(0, 3);
  assert.equal(progressCandidates.length, 3, "The seeded catalog must provide three progress-panel fixtures");
  const progressSlots = progressCandidates.map(item => ({
    groupCode: item.parentCode || item.code, variantCode: item.code
  }));
  await popup.evaluate(slots => new Promise(resolve =>
    chrome.storage.local.set({ prioritySlots: slots }, resolve)
  ), progressSlots);
  await popup.waitForFunction(() => document.querySelectorAll("#purchaseProgressList [data-product-code]").length === 3);
  const displayedProgressCodes = await popup.locator("#purchaseProgressList [data-product-code]").evaluateAll(rows =>
    rows.map(row => row.dataset.productCode)
  );
  assert.deepEqual(displayedProgressCodes, progressCandidates.map(item => item.code),
    "The progress panel must contain only wishlist items in their saved priority order");
  await popup.evaluate(slot => new Promise(resolve =>
    chrome.storage.local.set({ prioritySlots: [slot, { groupCode: "", variantCode: "" }, { groupCode: "", variantCode: "" }] }, resolve)
  ), progressSlots[1]);
  await popup.waitForFunction(() => document.querySelectorAll("#purchaseProgressList [data-product-code]").length === 1);
  assert.equal(await popup.locator("#purchaseProgressList [data-product-code]").getAttribute("data-product-code"),
    progressCandidates[1].code, "Clearing wishlist slots must remove their progress rows without touching catalog entries");

  let page = diagnosticPage = await context.newPage();
  await page.addInitScript(() => {
    window.__e2ePageStateSnapshots = [];
    window.addEventListener("message", event => {
      if (event.source === window && event.data?.source === "mellojoy-page-state-bridge") {
        window.__e2ePageStateSnapshots.push(event.data);
      }
    });
  });

  // All store-origin traffic is fulfilled locally. No request reaches the live store.
  const storeRouteHandler = async route => {
    const requestUrl = new URL(route.request().url());
    if (requestUrl.origin !== "https://www.mellojoyjapan.com") return route.abort();
    if (requestUrl.pathname === "/cart" && route.request().method() === "GET") {
      cartPageDocumentRequestCount += 1;
    }
    if (decodeURIComponent(requestUrl.pathname) === `/products/${a035Handle}.js` && route.request().method() === "GET") {
      a035ProductJsonRequestCount += 1;
      return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "Not Found" }) });
    }
    if (decodeURIComponent(requestUrl.pathname) === `/products/${a035Handle}` && route.request().method() === "GET") {
      a035HtmlRequestCount += 1;
      if (a035HtmlScenario === "html-failure") {
        return route.fulfill({ status: 503, contentType: "text/plain; charset=utf-8", body: "fixture unavailable" });
      }
      const title = a035HtmlScenario === "wrong-code"
        ? "Mellojoy - もちもちもち - メロージョイ ミニランド【A036】【 開封後のキャンセルができません】"
        : a035OfficialTitle;
      const variants = a035HtmlScenario === "missing-variant" ? [] : [{
        id: a035HtmlScenario === "wrong-variant" ? 49705257763057 : 49705257763056,
        title: "1 * ボックス",
        sku: "",
        ...(a035HtmlScenario === "availability-unknown" ? {} : { available: a035HtmlScenario !== "sold-out" }),
        options: ["1 * ボックス"]
      }];
      const html = `<!doctype html><html lang="ja"><head><meta charset="utf-8">
        <script type="application/json" id="ProductJson-product-template">${JSON.stringify({
          id: 10300000000035, handle: a035Handle, title, variants, available: true
        })}</script></head><body><h1>${title}</h1></body></html>`;
      return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: html });
    }
    if (requestUrl.pathname === "/products/e2e-initial-product.js" && route.request().method() === "GET") {
      productJsonRequestCount += 1;
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: 800001,
          handle: "e2e-initial-product",
          title: "Mellojoy - E2E Cart Product 【Z999-1】",
          available: true,
          variants: [{ id: 700001, sku: "Z999-1", title: "Blue", available: true }]
        })
      });
    }
    if (requestUrl.pathname === "/cart/add.js" && route.request().method() === "POST") {
      cartPostCount += 1;
      const payload = route.request().postDataJSON();
      cartAddPayloads.push(payload);
      cartSnapshot = (Array.isArray(payload?.items) ? payload.items : []).map(item => {
        const isA035 = Number(item.id) === 49705257763056;
        return {
          sku: isA035 ? "A035" : "Z999-1",
          product_title: isA035 ? a035OfficialTitle : "Mellojoy - E2E Cart Product 【Z999-1】",
          title: isA035 ? "1 * ボックス" : "Blue",
          variant_title: isA035 ? "1 * ボックス" : "Blue",
          variant_id: Number(item.id),
          quantity: Number(item.quantity)
        };
      });
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: cartSnapshot })
      });
    }
    if (requestUrl.pathname === "/checkout" && route.request().method() === "GET") {
      checkoutGetCount += 1;
      const body = checkoutQueueScenario === "queue" ? queueHtml
        : checkoutQueueScenario === "error" ? queueErrorHtml : checkoutHtml;
      return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body });
    }
    if (requestUrl.pathname === "/cart" && requestUrl.searchParams.get("case") === "navigation-failure") {
      return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: blockedCheckoutHtml });
    }
    if (/^\/checkouts?(?:\/|$)/.test(requestUrl.pathname) && route.request().method() === "POST") {
      orderSubmissionCount += 1;
      return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: fixtureHtml });
    }
    if (requestUrl.pathname === "/cart.js") {
      cartReadCount += 1;
      if (cartScenario === "variant-mismatch") variantMismatchCartReadCount += 1;
      const items = cartScenario === "valid"
        ? cartSnapshot
        : [{
            sku: cartScenario === "sku-mismatch" ? "Z999-2" : "Z999-1",
            product_title: "Mellojoy - E2E Cart Product 【Z999-1】",
            title: "Blue",
            variant_title: "Blue",
            variant_id: cartScenario === "variant-mismatch" ? 700002 : 700001,
            quantity: 1
          }];
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ item_count: items.reduce((sum, item) => sum + item.quantity, 0), items })
      });
    }
    return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: fixtureHtml });
  };
  await page.route("**/*", storeRouteHandler);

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

  // Exercise the real Product JSON resolver, cart-add request, background cart validator,
  // and checkout navigation using only locally fulfilled fixtures. No live store request is made.
  let tabId = await popup.evaluate(async () => {
    const tabs = await chrome.tabs.query({ url: "https://www.mellojoyjapan.com/*" });
    return tabs.find(tab => tab.url?.endsWith("/"))?.id ?? null;
  });
  assert.ok(Number.isInteger(tabId), "The homepage fixture tab must be addressable by the extension");
  const expectedCandidate = {
    code: "Z999-1",
    name: "E2E Cart Product",
    variantName: "Blue",
    variantId: null,
    sku: "Z999-1",
    url: "https://www.mellojoyjapan.com/products/e2e-initial-product",
    productUrl: "https://www.mellojoyjapan.com/products/e2e-initial-product",
    registeredProductUrl: "https://www.mellojoyjapan.com/products/e2e-initial-product",
    status: "未確認"
  };
  await popup.evaluate(({ tabId, expectedCandidate }) => new Promise(resolve => {
    chrome.storage.local.set({
      purchaseSession: {
        status: "adding-to-cart",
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
  checkoutQueueScenario = "queue";
  const detectionObservedAt = Date.now();
  await popup.evaluate(({ tabId, expectedCandidate, detectionObservedAt }) =>
    chrome.tabs.sendMessage(tabId, {
      type: "START_BATCH_PURCHASE",
      candidates: [expectedCandidate],
      detectionTiming: { detectionObservedAt }
    }), { tabId, expectedCandidate, detectionObservedAt });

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
    "A Product JSON-verified and cart-verified candidate must navigate to checkout");

  // Verify that the production detection-to-Product-JSON instrumentation is persisted
  // as a critical performance metric for this exact offline fixture flow.
  assert.ok(Number.isFinite(detectionObservedAt) && detectionObservedAt > 0,
    "The fixture detection observation timestamp must be captured before dispatch");
  let purchaseFlowMetric = null;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const metricState = await popup.evaluate(() =>
      new Promise(resolve => chrome.storage.local.get("criticalPerformanceMetrics", resolve))
    );
    purchaseFlowMetric = [...(metricState.criticalPerformanceMetrics || [])].reverse().find(entry =>
      entry?.metrics?.source === "purchase-flow" &&
      Array.isArray(entry.metrics.batchSkus) &&
      entry.metrics.batchSkus.includes("Z999-1")
    ) || null;
    if (purchaseFlowMetric) break;
    await page.waitForTimeout(50);
  }
  assert.ok(purchaseFlowMetric, "The successful offline purchase must persist its critical purchase-flow timing metric");
  const flowMetrics = purchaseFlowMetric.metrics;
  let phaseTimingMetric = null;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const metricState = await popup.evaluate(() =>
      new Promise(resolve => chrome.storage.local.get("criticalPerformanceMetrics", resolve))
    );
    phaseTimingMetric = [...(metricState.criticalPerformanceMetrics || [])].reverse().find(entry =>
      entry?.metrics?.source === "purchase-flow" &&
      entry.metrics.phase === "cart-readback-to-checkout-dispatch" &&
      Number(entry.metrics.purchaseSessionStartedAt) === Number(successfulCheckoutState.purchaseSession.startedAt)
    ) || null;
    if (phaseTimingMetric) break;
    await page.waitForTimeout(50);
  }
  assert.ok(phaseTimingMetric, "Same-tab Cart read-back and Checkout dispatch phase timings must be persisted");
  const phase = phaseTimingMetric.metrics;
  for (const field of [
    "cartAddRequestStartedAt", "cartAddRequestCompletedAt", "cartAddRequestMs",
    "backgroundMessageReceivedAt", "purchaseQueueEnteredAt", "purchaseQueueStartedAt",
    "purchaseQueueWaitMs", "cartReadbackStartedAt", "cartReadbackFetchStartedAt",
    "cartReadbackFetchCompletedAt", "cartReadbackCompletedAt", "backgroundMessageSentAt",
    "backgroundMessageLatencyMs", "cartReadbackFetchMs", "cartReadbackStartDelayMs",
    "cartValidationStartedAt", "cartValidationCompletedAt", "cartValidationMs",
    "sessionStorageReadStartedAt", "sessionStorageReadCompletedAt", "sessionStorageReadMs",
    "sessionStorageWriteStartedAt", "sessionStorageWriteCompletedAt", "sessionStorageWriteMs",
    "checkoutNavigationDispatchStartedAt", "checkoutNavigationDispatchCompletedAt",
    "checkoutNavigationDispatchMs"
  ]) {
    assert.ok(Number.isFinite(phase[field]) && phase[field] >= 0,
      "P0-B phase timing must be finite and non-negative: " + field);
  }
  assert.equal(phase.cartReadbackMode, "same-tab");
  assert.ok(phase.cartAddRequestCompletedAt >= phase.cartAddRequestStartedAt,
    "Actual Cart Add POST response completion must precede same-tab read-back");
  assert.ok(phase.cartReadbackStartedAt >= phase.cartAddRequestCompletedAt,
    "Same-tab Cart read-back must start only after Cart Add POST completes");
  assert.ok(phase.purchaseQueueStartedAt >= phase.purchaseQueueEnteredAt,
    "Queue wait timestamps must be ordered");
  assert.ok(phase.checkoutNavigationDispatchCompletedAt >= phase.checkoutNavigationDispatchStartedAt,
    "Checkout dispatch timestamps must be ordered");
  assert.ok(Number(purchaseFlowMetric.at) >= detectionObservedAt,
    "The persisted purchase-flow metric must be recorded after the fixture detection session starts");
  assert.ok(Number.isFinite(flowMetrics.detectionToJsonStartMs) && flowMetrics.detectionToJsonStartMs >= 0,
    "Detection-to-first-Product-JSON-start latency must be measured, including a valid zero");
  assert.ok(Number.isFinite(flowMetrics.productJsonWallMs) && flowMetrics.productJsonWallMs >= 0,
    "Product JSON wall-clock duration must be measured");
  assert.ok(Number.isFinite(flowMetrics.productJsonTotalMs) && flowMetrics.productJsonTotalMs >= 0,
    "Total Product JSON request duration must be measured");
  assert.ok(Number.isFinite(flowMetrics.productJsonMaxMs) && flowMetrics.productJsonMaxMs >= 0,
    "Maximum Product JSON request duration must be measured");
  assert.equal(flowMetrics.productJsonRequestCount, 1,
    "The fixture must record exactly one Product JSON request");
  assert.equal(flowMetrics.productJsonRetryCount, 0,
    "The successful fixture must not need a Product JSON retry");
  assert.ok(Number.isFinite(flowMetrics.preCartAddReadyMs) && flowMetrics.preCartAddReadyMs >= 0,
    "Time to become ready for cart addition must be measured");
  assert.ok(Number.isFinite(flowMetrics.cartAddRequestMs) && flowMetrics.cartAddRequestMs >= 0,
    "Cart-add request duration must be measured");
  const checkoutTiming = successfulCheckoutState.purchaseSession;
  assert.ok(Number.isFinite(checkoutTiming.checkoutPreparationMs) && checkoutTiming.checkoutPreparationMs >= 0,
    "Checkout前処理時間を記録する");
  assert.ok(Number.isFinite(checkoutTiming.checkoutNavigationRequestedAt), "Checkout遷移要求時刻を記録する");
  assert.ok(Number.isFinite(checkoutTiming.checkoutPageArrivedAt), "Checkout画面の到達時刻を記録する");
  assert.ok(Number.isFinite(checkoutTiming.checkoutRequestToArrivalMs), "遷移要求から画面到達までを測定する");
  assert.ok(Number.isFinite(checkoutTiming.queueStartedAt) && Number.isFinite(checkoutTiming.queuePassedAt),
    "順番待ちの開始・通過時刻を記録する");
  assert.equal(checkoutTiming.queueMeasurementStatus, "complete",
    "待機開始・通過の単調時計計測が揃った場合だけcompleteとする");
  assert.equal(checkoutTiming.queueTimingClock, "performance.now");
  assert.ok(checkoutTiming.queueWaitMs >= 1000, "順番待ち経過時間を独立して測定する");
  assert.ok(Number.isFinite(checkoutTiming.checkoutRequestToReadyMs),
    "Checkout遷移要求から準備完了までの総区間を測定する");
  assert.ok(Number.isFinite(checkoutTiming.checkoutReadyAt) &&
    Number.isFinite(checkoutTiming.checkoutReadyAfterQueueMs) &&
    Number.isFinite(checkoutTiming.cartVerifiedToCheckoutReadyMs),
    "待機通過後のCheckout準備とカート照合からの総時間を測定する");
  const detectionToCheckoutArrivalMs = Number(checkoutTiming.checkoutPageArrivedAt) - detectionObservedAt;
  assert.ok(Number.isFinite(detectionToCheckoutArrivalMs) && detectionToCheckoutArrivalMs >= 0,
    "検知開始からCheckout画面到達までの総時間を測定する");
  console.log("Mock E2E checkout timing (single selected fixture; ms):", JSON.stringify({
    detectionToJsonStartMs: flowMetrics.detectionToJsonStartMs,
    productJsonWallMs: flowMetrics.productJsonWallMs,
    preCartAddReadyMs: flowMetrics.preCartAddReadyMs,
    cartAddRequestMs: flowMetrics.cartAddRequestMs,
    checkoutPreparationMs: checkoutTiming.checkoutPreparationMs,
    checkoutRequestToArrivalMs: checkoutTiming.checkoutRequestToArrivalMs,
    detectionToCheckoutArrivalMs,
    cartVerifiedToCheckoutReadyMs: checkoutTiming.cartVerifiedToCheckoutReadyMs,
    checkoutRequestToReadyMs: checkoutTiming.checkoutRequestToReadyMs,
    queueWaitMs: checkoutTiming.queueWaitMs,
    sameTabCartReadbackFetchMs: phase.cartReadbackFetchMs,
    backgroundQueueWaitMs: phase.purchaseQueueWaitMs,
    cartValidationMs: phase.cartValidationMs,
    sessionStorageWriteMs: phase.sessionStorageWriteMs,
    checkoutNavigationDispatchMs: phase.checkoutNavigationDispatchMs
  }, null, 2));
  await popup.waitForFunction(() => document.querySelector("#checkoutTiming")?.textContent.includes("Queue"));
  checkoutQueueScenario = "normal";
  assert.equal(productJsonRequestCount, 1, "The candidate must be identified from its official Product JSON");
  assert.equal(cartPostCount, 1, "The verified candidate must be added with exactly one cart POST");
  assert.deepEqual(cartAddPayloads[0], { items: [{ id: 700001, quantity: 1 }] },
    "Only the exact resolved Variant ID may be added, with quantity one");
  assert.ok(cartReadCount >= 2, "The flow must read the cart before adding and verify it after adding");
  assert.equal(cartPageDocumentRequestCount, 0,
    "The successful batch flow must verify /cart.js in the active tab without loading the /cart document");
  const cartVerifiedCandidate = { ...expectedCandidate, variantId: 700001 };

  // Use a fresh tab for A035 so the previous checkout scenario cannot leak delayed
  // navigation/cart messages or sessionStorage identity into the A035 regression.
  await page.close();
  page = diagnosticPage = await context.newPage();
  await page.addInitScript(() => {
    window.__e2ePageStateSnapshots = [];
    window.addEventListener("message", event => {
      if (event.source === window && event.data?.source === "mellojoy-page-state-bridge") {
        window.__e2ePageStateSnapshots.push(event.data);
      }
    });
  });
  await page.route("**/*", storeRouteHandler);
  await page.goto("https://www.mellojoyjapan.com/", { waitUntil: "domcontentloaded" });
  tabId = await popup.evaluate(async () => {
    const tabs = await chrome.tabs.query({ url: "https://www.mellojoyjapan.com/*" });
    return tabs.find(tab => tab.url?.endsWith("/"))?.id ?? null;
  });
  assert.ok(Number.isInteger(tabId), "The isolated A035 homepage fixture tab must be addressable by the extension");

  // A035 reproduces the observed HTTP 404 and exercises the real HTML fallback,
  // strict identity/Variant ID resolution, cart validation, and checkout navigation.
  const a035Url = `https://www.mellojoyjapan.com/products/${encodeURIComponent(a035Handle)}`;
  const a035Candidate = {
    code: "A035",
    name: "ミニランド",
    variantName: "1 * ボックス",
    variantId: 49705257763056,
    sku: "",
    url: a035Url,
    productUrl: a035Url,
    registeredProductUrl: a035Url,
    status: "未確認"
  };
  // This test writes sessions past the background's queue. Wait until the previous scenario's last
  // trace writes are done, otherwise one of them can overwrite the new session.
  const waitForStorageIdle = () => popup.evaluate(() => new Promise(resolve => {
    let timer = null;
    const done = () => { chrome.storage.onChanged.removeListener(restart); resolve(); };
    const restart = () => { clearTimeout(timer); timer = setTimeout(done, 500); };
    chrome.storage.onChanged.addListener(restart);
    restart();
  }));
  const runA035Scenario = async scenario => {
    a035HtmlScenario = scenario;
    cartSnapshot = [];
    cartScenario = "valid";
    await page.goto("https://www.mellojoyjapan.com/", { waitUntil: "domcontentloaded" });
    await waitForStorageIdle();
    const scenarioStartedAt = Date.now();
    const scenarioDetectionObservedAt = Date.now();
    const scenarioSessionId = "e2e-a035-" + scenario + "-" + scenarioStartedAt;
    const scenarioTabId = await popup.evaluate(async () => {
      const tabs = await chrome.tabs.query({ url: "https://www.mellojoyjapan.com/*" });
      return tabs.find(tab => tab.url?.endsWith("/"))?.id ?? null;
    });
    assert.equal(scenarioTabId, tabId, "A035 scenarios must reuse the same homepage fixture tab");
    await popup.evaluate(({ tabId, candidate, startedAt, sessionId }) => new Promise(resolve => {
      chrome.storage.local.set({
        purchaseSession: {
          sessionId,
          status: "adding-to-cart", mode: "batch", code: candidate.code,
          batchCandidates: [candidate], batchSize: 1, tabId, startedAt
        },
        candidates: [candidate],
        variantMappings: {}
      }, resolve);
    }), { tabId, candidate: a035Candidate, startedAt: scenarioStartedAt, sessionId: scenarioSessionId });
    await popup.evaluate(({ tabId, candidate, startedAt, sessionId, detectionObservedAt }) => chrome.tabs.sendMessage(tabId, {
      type: "START_BATCH_PURCHASE",
      candidates: [candidate],
      sessionStartedAt: startedAt,
      sessionId,
      detectionTiming: { detectionObservedAt }
    }), { tabId, candidate: a035Candidate, startedAt: scenarioStartedAt, sessionId: scenarioSessionId, detectionObservedAt: scenarioDetectionObservedAt });
    if (scenario === "valid") {
      await popup.waitForFunction(async ({ startedAt, sessionId }) => {
        const state = await new Promise(resolve => chrome.storage.local.get("purchaseSession", resolve));
        const session = state.purchaseSession || {};
        return session.sessionId === sessionId &&
          Number(session.startedAt) >= startedAt &&
          ["stopped", "checkout-opening", "checkout-ready"].includes(session.status);
      }, { startedAt: scenarioStartedAt, sessionId: scenarioSessionId }, { timeout: 10000 });
      const earlyState = await popup.evaluate(() =>
        new Promise(resolve => chrome.storage.local.get("purchaseSession", state => resolve(state.purchaseSession)))
      );
      if (earlyState?.status === "stopped") {
        throw new Error("A035 purchase stopped before Checkout: " + JSON.stringify(earlyState));
      }
      await popup.waitForFunction(async ({ startedAt, sessionId }) => {
        const state = await new Promise(resolve => chrome.storage.local.get("purchaseSession", resolve));
        const session = state.purchaseSession || {};
        return session.sessionId === sessionId &&
          session.status === "checkout-ready" &&
          session.checkoutPageRoute === "checkout" &&
          Number(session.checkoutPageArrivedAt) >= startedAt;
      }, { startedAt: scenarioStartedAt, sessionId: scenarioSessionId }, { timeout: 10000 });
    }
    let state = null;
    for (let attempt = 0; attempt < 100; attempt++) {
      state = await popup.evaluate(() =>
        new Promise(resolve => chrome.storage.local.get("purchaseSession", resolve))
      );
      if (state.purchaseSession?.sessionId === scenarioSessionId &&
          Number(state.purchaseSession?.startedAt) >= scenarioStartedAt &&
          (state.purchaseSession?.status === "stopped" ||
            (scenario === "valid" && state.purchaseSession?.status === "checkout-ready"))) break;
      await page.waitForTimeout(100);
    }
    return { ...state.purchaseSession, testDetectionObservedAt: scenarioDetectionObservedAt };
  };

  const a035PostCountBefore = cartPostCount;
  const a035HtmlCountBefore = a035HtmlRequestCount;
  const a035JsCountBefore = a035ProductJsonRequestCount;
  const a035Success = await runA035Scenario("valid");
  assert.equal(a035Success.status, "checkout-ready",
    "A035 must reach checkout only after its 404-to-HTML fallback verifies the registered Variant ID");
  assert.equal(a035ProductJsonRequestCount - a035JsCountBefore, 4, "A035 Product JSON 404 must receive at most three bounded retries before HTML fallback");
  assert.equal(a035HtmlRequestCount - a035HtmlCountBefore, 1, "A035 HTML fallback must be requested exactly once");
  assert.equal(cartPostCount - a035PostCountBefore, 1, "A035 fallback success must add exactly one cart item");
  assert.deepEqual(cartAddPayloads.at(-1), { items: [{ id: 49705257763056, quantity: 1 }] },
    "A035 must add only the exact catalog Variant ID");
  assert.ok(Number(a035Success.cartVerifiedAt) > 0, "A035 must complete post-add cart verification before checkout");
  assert.equal(a035Success.cartSku, "A035", "A035 checkout must be based on the verified A035 cart item");
  assert.equal(a035Success.cartQuantity, 1, "A035 cart verification must confirm exactly one item");
  assert.ok(a035Success.candidateResults?.some(item => item.code === "A035" && item.status === "checkout-ready"),
    "A035 candidate must reach checkout-ready only after successful cart verification");
  const a035DetectionToCheckoutArrivalMs = Number(a035Success.checkoutPageArrivedAt) - a035Success.testDetectionObservedAt;
  assert.ok(Number.isFinite(a035DetectionToCheckoutArrivalMs) && a035DetectionToCheckoutArrivalMs >= 0,
    "A035 fallback detection-to-Checkout arrival time must be measured");
  console.log("A035 404-to-HTML fallback detection-to-Checkout arrival (ms):", a035DetectionToCheckoutArrivalMs);
  // A visible error while the queue is active must stop the session without a retry.
  checkoutQueueScenario = "error";
  const postsBeforeQueueError = cartPostCount;
  const queueErrorState = await runA035Scenario("valid");
  assert.equal(queueErrorState.status, "stopped", "An explicit queue error must stop checkout safely");
  assert.equal(queueErrorState.checkoutErrorCode, "explicit-error-ja", "The queue error code must be recorded");
  assert.match(queueErrorState.reason, /queue page/);
  assert.equal(new URL(page.url()).pathname, "/checkout", "A queue error must not trigger a new navigation");
  assert.equal(cartPostCount, postsBeforeQueueError + 1, "A queue error must not repeat the cart-add request");
  checkoutQueueScenario = "normal";

  for (const negativeScenario of ["missing-variant", "wrong-variant", "wrong-code", "sold-out", "availability-unknown", "html-failure"]) {
    const postsBefore = cartPostCount;
    const stopped = await runA035Scenario(negativeScenario);
    assert.equal(stopped.status, "stopped", `A035 ${negativeScenario} must stop safely`);
    assert.equal(new URL(page.url()).pathname, "/", `A035 ${negativeScenario} must not navigate to checkout`);
    assert.equal(cartPostCount, postsBefore, `A035 ${negativeScenario} must not issue a cart-add POST`);
  }

  // Sold-out or unknown availability must never reach the cart-add request.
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
  }), { tabId, expectedCandidate: cartVerifiedCandidate });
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

  // Isolate the Variant mismatch fixture in a fresh tab so delayed messages from the
  // preceding SKU-only mismatch / Checkout scenario cannot mutate this session.
  cartScenario = "variant-mismatch";
  const mismatchPage = diagnosticPage = await context.newPage();
  await mismatchPage.route("**/*", async route => {
    const requestUrl = new URL(route.request().url());
    if (requestUrl.origin !== "https://www.mellojoyjapan.com") return route.abort();
    if (requestUrl.pathname === "/cart.js") {
      cartReadCount += 1;
      variantMismatchCartReadCount += 1;
      const items = [{
        sku: "Z999-1",
        product_title: "Mellojoy - E2E Cart Product 【Z999-1】",
        title: "Blue",
        variant_title: "Blue",
        variant_id: 700002,
        quantity: 1
      }];
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ item_count: 1, items })
      });
    }
    return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: fixtureHtml });
  });
  await mismatchPage.goto("https://www.mellojoyjapan.com/pre-cart?case=variant-mismatch", { waitUntil: "domcontentloaded" });
  const mismatchTabId = await popup.evaluate(async () => {
    const tabs = await chrome.tabs.query({ url: "https://www.mellojoyjapan.com/pre-cart?case=variant-mismatch" });
    return tabs[0]?.id ?? null;
  });
  assert.ok(Number.isInteger(mismatchTabId), "The isolated Variant mismatch fixture must have its own tab");
  const mismatchStartedAt = Date.now();
  const mismatchSessionId = "e2e-variant-mismatch-" + mismatchStartedAt;
  const mismatchReadsBefore = variantMismatchCartReadCount;
  await popup.evaluate(({ tabId, expectedCandidate, startedAt, sessionId }) => new Promise(resolve => {
    chrome.storage.local.set({
      purchaseSession: {
        sessionId,
        status: "checking-cart",
        mode: "batch",
        code: expectedCandidate.code,
        batchCandidates: [expectedCandidate],
        batchSize: 1,
        tabId,
        startedAt
      }
    }, resolve);
  }), { tabId: mismatchTabId, expectedCandidate: cartVerifiedCandidate, startedAt: mismatchStartedAt, sessionId: mismatchSessionId });
  await mismatchPage.goto("https://www.mellojoyjapan.com/cart?case=variant-mismatch", { waitUntil: "domcontentloaded" });
  let mismatchState = null;
  for (let attempt = 0; attempt < 50; attempt++) {
    mismatchState = await popup.evaluate(() =>
      new Promise(resolve => chrome.storage.local.get("purchaseSession", resolve))
    );
    const currentSession = mismatchState.purchaseSession;
    if (variantMismatchCartReadCount > mismatchReadsBefore &&
        currentSession?.sessionId === mismatchSessionId &&
        ["stopped", "checkout-ready"].includes(currentSession.status)) break;
    await page.waitForTimeout(100);
  }
  assert.ok(variantMismatchCartReadCount > mismatchReadsBefore,
    "The variant-mismatch fixture must be read from cart.js before asserting its result");
  assert.equal(mismatchState.purchaseSession?.sessionId, mismatchSessionId,
    "The assertion must observe the new mismatch session, not the previous SKU-mismatch session");
  assert.equal(new URL(mismatchPage.url()).pathname, "/cart", "A mismatched variant ID must remain on the cart page");
  assert.equal(mismatchState.purchaseSession.status, "stopped",
    "A mismatched variant ID must stop the purchase flow");
  assert.equal(mismatchState.purchaseSession.cartVerifiedAt, undefined,
    "A mismatched Variant ID must never receive a cart-verified timestamp");
  assert.equal(cartPostCount, 3, "Only the initial, A035 verified, and queue-error fixtures may issue one cart-add POST each");

  // Re-enter the cart route on the original tab; the isolated mismatch fixture must not
  // leave this tab's route state implicit for the duplicate-navigation scenario.
  await page.goto("https://www.mellojoyjapan.com/cart?case=duplicate-navigation", { waitUntil: "domcontentloaded" });
  // A repeated GO_TO_CHECKOUT command for the same request must dispatch only once.
  const duplicateRequestAt = Date.now();
  const checkoutGetsBeforeDuplicate = checkoutGetCount;
  await popup.evaluate(async ({ tabId, requestedAt }) => {
    await new Promise(resolve => chrome.storage.local.set({
      purchaseSession: { status: "checkout-opening", tabId, checkoutNavigationRequestedAt: requestedAt }
    }, resolve));
    await Promise.all([1, 2].map(() => chrome.tabs.sendMessage(tabId, {
      type: "GO_TO_CHECKOUT", requestedAt
    })));
  }, { tabId, requestedAt: duplicateRequestAt });
  await page.waitForURL("**/checkout", { timeout: 10000 });
  let duplicateCheckoutState = null;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    duplicateCheckoutState = await popup.evaluate(() =>
      new Promise(resolve => chrome.storage.local.get("purchaseSession", resolve))
    );
    if (duplicateCheckoutState.purchaseSession?.status === "checkout-ready") break;
    await page.waitForTimeout(50);
  }
  assert.equal(duplicateCheckoutState.purchaseSession?.status, "checkout-ready",
    "The early Checkout observer must report the fixture Checkout as ready before the next scenario");
  assert.equal(checkoutGetCount - checkoutGetsBeforeDuplicate, 1,
    "Duplicate checkout navigation messages for the same request must cause one navigation");

  // If the checkout button does not navigate, the persistent alarm must stop the session.
  cartScenario = "valid";
  cartSnapshot = [{
    sku: "Z999-1", product_title: "Mellojoy - E2E Cart Product 【Z999-1】",
    title: "Blue", variant_title: "Blue", variant_id: 700001, quantity: 1
  }];
  await waitForStorageIdle();
  await popup.evaluate(({ tabId, candidate }) => new Promise(resolve => chrome.storage.local.set({
    purchaseSession: {
      status: "checking-cart", mode: "batch", code: candidate.code,
      batchCandidates: [candidate], batchSize: 1, tabId, startedAt: Date.now()
    }
  }, resolve)), { tabId, candidate: cartVerifiedCandidate });
  await page.goto("https://www.mellojoyjapan.com/cart?case=navigation-failure", { waitUntil: "domcontentloaded" });
  let navigationFailureState = null;
  for (let attempt = 0; attempt < 360; attempt++) {
    navigationFailureState = await popup.evaluate(() =>
      new Promise(resolve => chrome.storage.local.get("purchaseSession", resolve))
    );
    if (navigationFailureState.purchaseSession?.status === "stopped") break;
    await page.waitForTimeout(100);
  }
  assert.equal(navigationFailureState.purchaseSession.status, "stopped",
    "A checkout navigation that never reaches checkout must stop after the alarm timeout");
  assert.equal(navigationFailureState.purchaseSession.checkoutNavigationFailureCode, "arrival-timeout",
    "A checkout arrival timeout must be recorded with a stable failure code");
  assert.equal(new URL(page.url()).pathname, "/cart", "A failed checkout navigation must not force another navigation");
  assert.equal(orderSubmissionCount, 0, "The E2E must never submit an order or payment");

  console.log("Chromium extension E2E: PASS");
  console.log("- Manifest V3 service worker and popup started");
  console.log("- MAIN-world page bridge extracted initial and dynamically inserted product JSON");
  console.log("- Product JSON identity and Variant ID were resolved in the real content script");
  console.log("- A035 Product JSON HTTP 404 fell back to HTML and verified the exact registered Variant ID");
  console.log("- A035 missing/wrong Variant ID, wrong product code, and HTML failure all stopped before cart add");
  console.log("- Initial and A035 cart-add POSTs were verified against the official cart before checkout");
  console.log("- Checkout前処理・遷移時間・模擬順番待ちの開始/通過を計測し、UIへ表示");
  console.log("- 明示的な待機エラーは再試行せず停止し、Checkout二重遷移は1回に抑止");
  console.log("- Checkout遷移未到達はChrome Alarmでタイムアウト停止");
  console.log("- SKU-only mismatch was diagnostic; mismatched Variant ID stopped on cart");
  console.log("- No order submission or payment request was made");
} catch (error) {
  console.error("Chromium extension E2E: FAIL");
  const { classifyE2EFailure } = await import("./e2e-failure-classifier.mjs");
  console.error("E2E failure classification:", JSON.stringify(classifyE2EFailure(error)));
  if (context && traceStarted) {
    const diagnostics = await saveE2EDiagnostics(context, diagnosticsDir);
    traceStarted = false;
    for (const file of diagnostics.files) console.error("E2E diagnostic saved:", file);
    for (const failure of diagnostics.errors) console.error("E2E diagnostic capture warning:", failure);
  }
  console.error("Failure:", String(error?.stack || error));
  if (diagnosticPopup) {
    try {
      const storedDiagnostics = await diagnosticPopup.evaluate(() =>
        new Promise(resolve => chrome.storage.local.get(
          ["checkoutProgressDiagnostics", "purchaseSession"], resolve
        ))
      );
      console.error("Checkout progress background diagnostics:",
        JSON.stringify(storedDiagnostics.checkoutProgressDiagnostics || [], null, 2));
      console.error("Purchase session at failure:",
        JSON.stringify(storedDiagnostics.purchaseSession || null, null, 2));
    } catch (diagnosticError) {
      console.error("Could not read background diagnostics:", String(diagnosticError?.message || diagnosticError));
    }
  }
  if (diagnosticPage) {
    try {
      const pageDiagnostics = await diagnosticPage.evaluate(() => ({
        url: location.origin + location.pathname,
        progress: window.__mellojoyCheckoutProgressDiagnostics || [],
        loaded: Boolean(window.__mellojoyCheckoutProgressLoaded)
      }));
      console.error("Checkout progress page diagnostics:", JSON.stringify(pageDiagnostics, null, 2));
    } catch (diagnosticError) {
      console.error("Could not read page diagnostics:", String(diagnosticError?.message || diagnosticError));
    }
  }
  throw error;
} finally {
  if (context && traceStarted) {
    try { await context.tracing.stop(); } catch (traceError) {
      console.error("Could not stop Playwright trace:", String(traceError?.message || traceError));
    }
  }
  if (context) await context.close();
  fs.rmSync(path.dirname(extensionDir), { recursive: true, force: true });
}
