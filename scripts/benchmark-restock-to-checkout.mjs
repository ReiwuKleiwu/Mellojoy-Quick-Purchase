// Measures the time from a product appearing in the (fixture) shop to the checkout request, with the answer
// times seen in the real shop on 2026-12-27. Fixture shop only; no host name resolves.
// DATA_LIST_LAG=<ms> lets the product data list show the restock later than the page.
// EXTENSION_DIR compares another version, DIRECT_BUY=1 switches direct buy on, ROUNDS sets the repetitions.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";

const SHOP = "https://www.mellojoyjapan.com";
const LATENCY = { home: 460, collection: 480, dataList: 213, product: 213, cart: 205, add: 690 };
const extension = path.resolve(process.env.EXTENSION_DIR || "extension");
const rounds = Number(process.env.ROUNDS) || 8;
const root = fs.mkdtempSync(path.join(os.tmpdir(), "mellojoy-benchmark-"));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const VARIANT = 700001, TITLE = "Mellojoy - クリーミークリーム - 贅沢スフレ【Z001】", PRODUCT_PATH = "/products/fixture-z001";
const card = (href, title) => `<li class="grid__item"><div class="card-wrapper product-card-wrapper"><div class="card"><h3 class="card__heading"><a href="${href}">${title}</a></h3><div class="price">¥2,399</div></div></div></li>`;
const filler = "<!--" + "x".repeat(700000) + "-->";
let context;
try {
  context = await chromium.launchPersistentContext(path.join(root, "profile"), {
    channel: process.env.PLAYWRIGHT_CHANNEL || "chromium", headless: process.env.HEADED !== "1",
    args: ["--disable-extensions-except=" + extension, "--load-extension=" + extension,
      "--disable-dev-shm-usage", "--host-resolver-rules=MAP * ~NOTFOUND"]
  });
  let restockedAt = 0, cart = [], checkoutAt = 0, listRequests = 0, firstSeenAt = 0;
  await context.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.protocol === "chrome-extension:") return route.continue();
    if (url.origin !== SHOP) return route.abort();
    const json = async (body, ms, status = 200) => { await wait(ms); return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body()) }).catch(() => {}); };
    const listed = () => restockedAt && Date.now() >= restockedAt;
    const page = body => route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: "<!doctype html><title>Shop</title><main><ul>" + body + "</ul></main>" }).catch(() => {});
    if (url.pathname === PRODUCT_PATH + ".js") return json(() => ({ id: 1, handle: "fixture-z001", title: TITLE, available: true,
      variants: [{ id: VARIANT, sku: "", title: "【Z001-1】贅沢スフレ-クリーミークリーム", options: ["【Z001-1】贅沢スフレ-クリーミークリーム"], available: true }] }), LATENCY.product);
    if (url.pathname === "/cart/add.js") return json(() => {
      cart = [{ sku: "", product_title: TITLE, title: TITLE, variant_title: "【Z001-1】贅沢スフレ-クリーミークリーム", variant_id: VARIANT, quantity: 1 }];
      return { items: cart };
    }, LATENCY.add);
    if (url.pathname === "/cart.js") return json(() => ({ item_count: cart.length, items: cart }), LATENCY.cart);
    if (url.pathname === "/checkout" || url.pathname === "/cart/" + VARIANT + ":1") {
      checkoutAt ||= Date.now();
      return page("<form><input type=email name=email></form>");
    }
    if (url.pathname === "/collections/all/products.json") {
      const product = (handle, title, available) => ({ handle, title, images: [], variants: [{ id: VARIANT, available }] });
      await wait(LATENCY.dataList / 2);
      const visible = listed() && Date.now() >= restockedAt + (Number(process.env.DATA_LIST_LAG) || 0);
      if (visible) firstSeenAt ||= Date.now();
      return json(() => ({ products: [product("fixture-a001", "Mellojoy - 別の商品【A001】", false), ...(visible ? [product("fixture-z001", TITLE, true)] : [])] }), LATENCY.dataList / 2);
    }
    if (url.pathname === "/collections/all") {
      listRequests += 1;
      // The shop builds the page in the middle of the answer time.
      await wait(LATENCY.collection / 2);
      const visible = listed();
      if (visible) firstSeenAt ||= Date.now();
      await wait(LATENCY.collection / 2);
      return page(card("/products/fixture-a001", "Mellojoy - 別の商品【A001】") + (visible ? card(PRODUCT_PATH + "?variant=" + VARIANT, TITLE) : "") + filler);
    }
    if (url.pathname === "/") { await wait(LATENCY.home); return page(card("/products/fixture-a001", "Mellojoy - 別の商品【A001】")); }
    return route.fulfill({ status: 404, body: "" }).catch(() => {});
  });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker", { timeout: 20000 });
  const shop = await context.newPage();
  const results = [];
  let failed = null;
  for (let round = 0; round < rounds; round += 1) {
    restockedAt = 0; cart = []; checkoutAt = 0; firstSeenAt = 0;
    // Disarm and open the page before arming; otherwise the watchdog reloads the tab while it opens.
    await worker.evaluate(() => chrome.storage.local.set({ enabled: false, purchaseSession: { status: "idle" } }));
    await shop.goto(SHOP + "/", { waitUntil: "load" });
    // The faster polling lasts one minute from a full minute on, so a round must not cross its end.
    if (Date.now() % 60000 > 50000) await wait(60000 - Date.now() % 60000 + 50);
    await worker.evaluate(async ({ directBuy, shopUrl, variant, title, productPath }) => {
      await chrome.storage.session.set({ monitorWatchdog: { graceUntil: Date.now() + 15000 } });
      await stopWakeAlarm("benchmark");
      await chrome.storage.local.remove(["cartAddAttemptLock", "lastDetections"]);
      const clock = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
      const at = minutes => clock.format(new Date(Date.now() + minutes * 60000));
      const url = shopUrl + productPath + "?variant=" + variant;
      const candidate = { code: "Z001-1", parentCode: "Z001", name: "贅沢スフレ", parentName: "贅沢スフレ", officialTitle: title, productTitleAliases: [title],
        variantName: "〖Z001-1〗贅沢スフレ-クリーミークリーム", variantId: variant, url, productUrl: url, registeredProductUrl: url, enabledForPurchase: true, status: "要確認" };
      // A log of the size that a real run has at the restock.
      const filler = Array.from({ length: 900 }, (_, i) => ({ at: Date.now(), metrics: { source: "poll-html", status: 200, fetchMs: i, note: "x".repeat(900) } }));
      await chrome.storage.local.set({ enabled: true, dailyConfirmedDate: japanDate(), lastAutoStartDate: japanDate(),
        monitorStart: at(-5), replenishTime: at(0), monitorEnd: at(20), purchaseSession: { status: "idle" },
        candidates: [candidate], prioritySlots: [{ groupCode: "Z001", variantCode: "Z001-1" }], directBuyEnabled: directBuy, performanceMetrics: filler, detectionOnlyMode: false });
    }, { directBuy: process.env.DIRECT_BUY === "1", shopUrl: SHOP, variant: VARIANT, title: TITLE, productPath: PRODUCT_PATH });
    await worker.evaluate(async shopUrl => {
      const [tab] = await chrome.tabs.query({ url: shopUrl + "/" });
      await chrome.storage.local.set({ monitorOwnerTabId: tab.id });
      await chrome.tabs.sendMessage(tab.id, { type: "MONITOR_OWNER_CHANGED", isOwner: true });
    }, SHOP);
    // Spread the restock evenly over the polling cycle.
    await wait(2600 + (round * 1000) / rounds);
    const before = listRequests, startedAt = Date.now();
    restockedAt = startedAt;
    for (let i = 0; i < 200 && !checkoutAt; i += 1) await wait(25);
    if (!checkoutAt) {
      failed = await worker.evaluate(async () => {
        const state = await chrome.storage.local.get(["purchaseSession", "performanceMetrics", "criticalPerformanceMetrics", "enabled", "dailyConfirmedDate"]);
        return { session: state.purchaseSession, enabled: state.enabled, date: state.dailyConfirmedDate,
          audit: [...(state.performanceMetrics || []), ...(state.criticalPerformanceMetrics || [])]
            .map(item => item.metrics).filter(item => item?.source === "detection-decision-audit").slice(-2) };
      });
      break;
    }
    results.push({ total: checkoutAt - startedAt, untilListed: firstSeenAt - startedAt, afterListed: checkoutAt - firstSeenAt, requests: listRequests - before });
    await wait(300);
  }
  if (failed) throw new Error("No checkout request: " + JSON.stringify(failed).slice(0, 1500));
  const mean = key => Math.round(results.reduce((sum, item) => sum + item[key], 0) / results.length);
  console.log(JSON.stringify({ extension: process.env.EXTENSION_DIR || "extension", directBuy: process.env.DIRECT_BUY === "1", rounds: results.length,
    meanMs: mean("total"), minMs: Math.min(...results.map(item => item.total)), maxMs: Math.max(...results.map(item => item.total)),
    meanUntilListedMs: mean("untilListed"), meanAfterListedMs: mean("afterListed") }));
} finally {
  await context?.close();
  fs.rmSync(root, { recursive: true, force: true });
}
