// Browser E2E: right after the restock time the product data list is asked twice per second beside the pages and
// reports new stock; the page takes over when the data list fails. An HTTP 429 pauses everything for Retry-After, after which monitoring goes on at the normal pace. Fixture shop only.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";

const SHOP = "https://www.mellojoyjapan.com";
const root = fs.mkdtempSync(path.join(os.tmpdir(), "mellojoy-burst-"));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
let context;
try {
  context = await chromium.launchPersistentContext(path.join(root, "profile"), {
    channel: process.env.PLAYWRIGHT_CHANNEL || "chromium", headless: process.env.HEADED !== "1",
    args: ["--disable-extensions-except=" + path.resolve("extension"), "--load-extension=" + path.resolve("extension"),
      "--disable-dev-shm-usage", "--host-resolver-rules=MAP * ~NOTFOUND"]
  });
  const requests = { home: [], list: [], data: [] };
  let dataListWorks = true, donutInStock = false;
  let limitOnce = false, limitedAt = 0, documents = 0;
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.protocol === "chrome-extension:") return route.continue();
    if (url.origin !== SHOP) return route.abort();
    if (request.isNavigationRequest()) documents += 1;
    else if (url.pathname === "/") requests.home.push(Date.now());
    else if (url.pathname === "/collections/all") requests.list.push(Date.now());
    else if (url.pathname === "/collections/all/products.json") requests.data.push(Date.now());
    if (limitOnce && url.pathname === "/collections/all") {
      limitOnce = false; limitedAt = Date.now();
      return route.fulfill({ status: 429, headers: { "Retry-After": "8" }, body: "" }).catch(() => {});
    }
    if (url.pathname === "/collections/all/products.json") {
      await wait(200);
      return route.fulfill(dataListWorks ? { status: 200, contentType: "application/json", body: JSON.stringify({ products: [
        { handle: "donut", title: "Mellojoy - Donut【A041】", images: [], variants: [{ id: 1, available: donutInStock }] }] }) }
        : { status: 404, body: "" }).catch(() => {});
    }
    await wait(300);
    return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: "<!doctype html><title>Shop</title><main>Shop</main>" }).catch(() => {});
  });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker", { timeout: 20000 });
  const shop = await context.newPage();
  // Opened before arming; otherwise the watchdog reloads the tab while it opens.
  await shop.goto(SHOP + "/", { waitUntil: "load" });
  // The burst lasts one minute from a full minute on.
  if (Date.now() % 60000 > 34000) await wait(60000 - Date.now() % 60000 + 50);
  await worker.evaluate(async () => {
    await chrome.storage.session.set({ monitorWatchdog: { graceUntil: Date.now() + 15000 } });
    const clock = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    const at = minutes => clock.format(new Date(Date.now() + minutes * 60000));
    await chrome.storage.local.set({ enabled: true, dailyConfirmedDate: japanDate(), lastAutoStartDate: japanDate(),
      monitorStart: at(-5), replenishTime: at(0), monitorEnd: at(20), purchaseSession: { status: "idle" } });
  });
  await worker.evaluate(async shopUrl => {
    const [tab] = await chrome.tabs.query({ url: shopUrl + "/" });
    await chrome.storage.local.set({ monitorOwnerTabId: tab.id });
    await chrome.tabs.sendMessage(tab.id, { type: "MONITOR_OWNER_CHANGED", isOwner: true });
  }, SHOP);
  await wait(1500);
  const between = (list, from, to) => list.filter(at => at >= from && at < to).length;
  const from = Date.now();
  await wait(4000);
  donutInStock = true;
  await wait(6000);
  const list = between(requests.list, from, from + 10000), home = between(requests.home, from, from + 10000);
  const data = between(requests.data, from, from + 10000);
  assert.ok(data >= 18 && data <= 21, "about two product data requests per second: " + data + " in 10 s");
  assert.ok(list >= 6 && list <= 8, "the product list page every 1.5 s beside it: " + list + " in 10 s");
  assert.ok(data + list + home <= 31, "about three requests per second together: " + (data + list + home) + " in 10 s");
  const seen = await worker.evaluate(async () => {
    const { lastDetections, performanceMetrics } = await chrome.storage.local.get(["lastDetections", "performanceMetrics"]);
    return { detections: JSON.stringify(lastDetections), race: performanceMetrics.map(item => item.metrics).filter(item => item?.source === "stock-race") };
  });
  assert.match(seen.detections, /A041/, "new stock in the data list alone is detected");
  assert.deepEqual(seen.race.map(item => [item.pageType, item.productCode, item.atFirstLook]), [["collection-json", "A041", false]]);
  assert.ok(home >= 1 && home <= 3, "the home page is asked about every 5 s meanwhile: " + home + " in 10 s");
  assert.equal(documents, 1, "the watchdog does not take the slower home page for a stall");

  // The data list fails: the page takes over its pace, and monitoring goes on.
  dataListWorks = false;
  await wait(3500);
  const fallbackFrom = Date.now();
  await wait(5000);
  assert.equal(between(requests.data, fallbackFrom, Date.now()), 0, "a failing data list is left out");
  const fallback = between(requests.list, fallbackFrom, fallbackFrom + 5000);
  assert.ok(fallback >= 9 && fallback <= 11, "the page is asked twice per second instead: " + fallback + " in 5 s");

  limitOnce = true;
  for (let i = 0; i < 40 && !limitedAt; i += 1) await wait(50);
  assert.ok(limitedAt, "the shop answered HTTP 429");
  const documentsBefore = documents;
  await wait(12500);
  assert.equal(between(requests.list, limitedAt + 100, limitedAt + 7800) + between(requests.home, limitedAt + 100, limitedAt + 7800), 0,
    "nothing is requested during the pause");
  const after = between(requests.list, limitedAt + 7900, limitedAt + 12400);
  assert.ok(after >= 3 && after <= 5, "monitoring goes on at the normal pace: " + after + " in 4.5 s");
  assert.ok(between(requests.home, limitedAt + 7900, limitedAt + 12400) >= 3, "the home page too");
  assert.equal(documents, documentsBefore, "the watchdog does not reload the page during the pause");
  assert.equal(await worker.evaluate(async () => (await chrome.storage.local.get("enabled")).enabled), true, "monitoring stays armed");
  console.log("Restock burst and rate limit E2E passed (fixture shop only).");
} finally {
  await context?.close();
  fs.rmSync(root, { recursive: true, force: true });
}
