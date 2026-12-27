// Browser E2E: one sample checkout is recorded in a private window with its own cart, while a priority
// purchase goes through unaffected. Playwright cannot intercept private windows, so the shop's host name
// is mapped to a local fixture server; no other host name resolves and nothing can reach the real shop.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";

const SHOP = "https://www.mellojoyjapan.com";
const root = fs.mkdtempSync(path.join(os.tmpdir(), "mellojoy-sample-"));
const key = path.join(root, "key.pem"), cert = path.join(root, "cert.pem");
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "2", "-subj", "/CN=www.mellojoyjapan.com"], { stdio: "ignore" });
// Carts by session cookie, like the shop.
const carts = new Map(), calls = [];
let checkoutStatus = 200;
const products = { "fixture-z999": [700001, "Z999-1"], "sample-a001": [800001, "A001-1"], "sample-b002": [800002, "B002-1"] };
const server = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, async (request, response) => {
  const url = new URL(request.url, SHOP);
  let body = "";
  for await (const chunk of request) body += chunk;
  let session = /session=(\w+)/.exec(request.headers.cookie || "")?.[1];
  const headers = {};
  if (!session) { session = Math.random().toString(36).slice(2); headers["Set-Cookie"] = "session=" + session + "; Path=/; Secure"; }
  calls.push({ method: request.method, path: url.pathname, session });
  const cart = carts.get(session) || [];
  const send = (type, data, status = 200) => { response.writeHead(status, { ...headers, "Content-Type": type + "; charset=utf-8" }); response.end(data); };
  const json = (data, status) => send("application/json", JSON.stringify(data), status);
  const handle = /^\/products\/([\w-]+)\.js$/.exec(url.pathname)?.[1];
  if (products[handle]) return json({ id: 1, handle, title: "Mellojoy - Fixture 【" + products[handle][1] + "】", available: true,
    variants: [{ id: products[handle][0], sku: products[handle][1], title: "Blue", available: true }] });
  if (url.pathname === "/cart/add.js") {
    for (const item of JSON.parse(body).items) {
      const sku = Object.values(products).find(([id]) => id === Number(item.id))[1];
      cart.push({ sku, product_title: "Mellojoy - Fixture 【" + sku + "】", title: "Blue", variant_title: "Blue", variant_id: Number(item.id), quantity: 1 });
    }
    carts.set(session, cart);
    return json({ items: cart });
  }
  if (url.pathname === "/cart.js") return json({ item_count: cart.length, items: cart });
  if (url.pathname === "/checkout") {
    if (checkoutStatus !== 200) return send("text/html", "<h1>Too many requests</h1>", checkoutStatus);
    response.writeHead(302, { ...headers, Location: "/checkouts/cn/abcdefghijklmnopqrstuvwxyz123456" });
    return response.end();
  }
  const name = url.pathname.startsWith("/checkouts/") ? "<h1>Checkout</h1><form method=post><input name=email type=email><button>Pay now</button></form>" : "<main>Fixture " + url.pathname + "</main>";
  return send("text/html", "<!doctype html><html lang=ja><title>Shop</title><body>" + name);
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
let context;
try {
  const launch = () => chromium.launchPersistentContext(path.join(root, "profile"), {
    channel: process.env.PLAYWRIGHT_CHANNEL || "chromium", headless: process.env.HEADED !== "1", ignoreHTTPSErrors: true,
    args: ["--disable-extensions-except=" + path.resolve("extension"), "--load-extension=" + path.resolve("extension"), "--disable-dev-shm-usage",
      "--ignore-certificate-errors", "--host-resolver-rules=MAP www.mellojoyjapan.com:443 127.0.0.1:" + server.address().port + ", MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]
  });
  context = await launch();
  let worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker", { timeout: 20000 });
  const id = new URL(worker.url()).host;
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const read = name => worker.evaluate(async item => (await chrome.storage.local.get(item))[item], name);
  const until = async (check, what, seconds = 40) => {
    for (let i = 0; i < seconds * 5; i += 1) { if (await check()) return; await wait(200); }
    assert.fail(what + ": " + JSON.stringify([await read("checkoutSample"), await read("purchaseSession"), calls.slice(-15)]));
  };
  const windows = () => worker.evaluate(async () => (await chrome.tabs.query({})).filter(tab => tab.incognito).map(tab => tab.url));

  // Armed for a window around now, with one priority product.
  const setUp = () => worker.evaluate(async shop => {
    // Stays within the Japanese day when the test runs around midnight there.
    const [hour, minutes] = japanClock().split(":").map(Number), now = hour * 60 + minutes;
    const minute = offset => { const at = Math.min(1439, Math.max(0, now + offset)); return String(Math.floor(at / 60)).padStart(2, "0") + ":" + String(at % 60).padStart(2, "0"); };
    const keys = globalThis.MellojoyMonitorWindowUtils.STORAGE_KEYS;
    await chrome.storage.local.set({ [keys.start]: minute(-10), [keys.release]: minute(0), [keys.end]: minute(30) });
    const tabs = await chrome.tabs.query({ url: shop + "/" });
    await chrome.storage.local.set({ enabled: true, dailyConfirmedDate: japanDate(), monitorOwnerTabId: tabs[0].id, detectionOnlyMode: false,
      purchaseSession: { status: "idle" }, prioritySlots: [{ variantCode: "Z999-1" }],
      candidates: [{ code: "Z999-1", name: "Mellojoy - Fixture", variantName: "Blue", variantId: 700001, sku: "Z999-1", productUrl: shop + "/products/fixture-z999" }] });
  }, SHOP);
  const offer = () => worker.evaluate(shop => globalThis.MellojoyCheckoutSample.offer([
    { code: "Z999-1", state: "available", url: shop + "/products/fixture-z999" }, { code: "A001-1", state: "available", url: shop + "/products/sample-a001" },
    { code: "B002-1", state: "available", url: shop + "/products/sample-b002" }]), SHOP);

  // Not allowed in private windows: nothing happens, and the Control room says what to do.
  let shop = await context.newPage();
  await shop.goto(SHOP + "/", { waitUntil: "load" });
  await wait(800);
  await setUp();
  await offer();
  await wait(6500);
  assert.equal((await read("checkoutSample"))?.status, undefined);
  let control = await context.newPage();
  await control.goto("chrome-extension://" + id + "/control.html#data");
  await control.waitForFunction(() => /NOT READY/.test(document.querySelector("#checkoutSampleStatus").textContent));
  if (process.env.SCREENSHOT_DIR) await control.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, "sample-control.png"), fullPage: true });

  // The user's switch in chrome://extensions. It reloads the extension, which a test browser only does by restarting.
  const settings = await context.newPage();
  await settings.goto("chrome://extensions/?id=" + id);
  await settings.evaluate(extensionId => chrome.developerPrivate.updateExtensionConfiguration({ extensionId, incognitoAccess: true }), id);
  await wait(1000);
  await context.close();
  context = await launch();
  worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker", { timeout: 20000 });
  assert.equal(await worker.evaluate(() => chrome.extension.isAllowedIncognitoAccess()), true);
  control = await context.newPage();
  await control.goto("chrome-extension://" + id + "/control.html#data");
  shop = await context.newPage();
  await shop.goto(SHOP + "/", { waitUntil: "load" });
  await wait(1000);
  await setUp();
  calls.length = 0;

  // While a priority purchase is starting, the sample waits.
  await worker.evaluate(() => chrome.storage.local.set({ purchaseSession: { status: "adding-to-cart", tabId: -1, startedAt: Date.now() } }));
  await offer();
  await wait(6500);
  assert.equal((await read("checkoutSample"))?.status, undefined, "the priority purchase goes first");
  assert.deepEqual(await windows(), []);
  await worker.evaluate(() => chrome.storage.local.set({ purchaseSession: { status: "idle" } }));

  // The sample starts and goes to checkout in a private window.
  await offer();
  await until(async () => (await read("checkoutSample"))?.status === "running", "the sample must start");
  assert.equal((await read("checkoutSample")).product.handle, "sample-a001", "a priority product is never used");

  // A priority purchase at the same time: its cart is empty and it reaches checkout as usual.
  await until(() => calls.some(call => call.path === "/cart/add.js"), "the sample adds its product");
  await worker.evaluate(async shopUrl => {
    const { monitorOwnerTabId } = await chrome.storage.local.get("monitorOwnerTabId");
    const candidate = { code: "Z999-1", name: "Mellojoy - Fixture", variantName: "Blue", variantId: 700001, sku: "Z999-1", inventoryDetectedAt: Date.now(),
      productUrl: shopUrl + "/products/fixture-z999", url: shopUrl + "/products/fixture-z999",
      registeredProductUrl: shopUrl + "/products/fixture-z999" };
    const startedAt = Date.now();
    await chrome.storage.local.set({ purchaseSession: { sessionId: "priority", status: "adding-to-cart", mode: "batch", code: candidate.code,
      batchCandidates: [candidate], batchSize: 1, tabId: monitorOwnerTabId, startedAt } });
    await chrome.tabs.sendMessage(monitorOwnerTabId, { type: "START_BATCH_PURCHASE", candidates: [candidate], sessionStartedAt: startedAt, sessionId: "priority",
      detectionTiming: { detectionObservedAt: startedAt } });
  }, SHOP);
  await until(async () => (await read("purchaseSession")).status === "checkout-ready", "the priority purchase must reach checkout");
  await until(async () => (await read("checkoutSample")).status === "done", "the sample must reach checkout");
  assert.equal((await read("checkoutSample")).reached, "checkout");
  const adds = calls.filter(call => call.path === "/cart/add.js");
  assert.equal(adds.length, 2);
  assert.notEqual(adds[0].session, adds[1].session, "two separate sessions");
  assert.deepEqual([...carts.values()].map(cart => cart.map(item => item.sku).join()).sort(), ["A001-1", "Z999-1"], "two separate carts");
  assert.deepEqual(calls.filter(call => call.method !== "GET" && call.path !== "/cart/add.js"), [], "nothing is submitted");
  await wait(3000);

  // Both recordings exist, each with its own pages only.
  const recordings = await worker.evaluate(async () => Promise.all((await MellojoyCheckoutRecorderStore.list()).map(item => MellojoyCheckoutRecorderStore.exportRecording(item.id))));
  assert.deepEqual(recordings.map(item => item.recording.trigger).sort(), ["cart-add", "sample"]);
  const sample = recordings.find(item => item.recording.trigger === "sample");
  assert.match(sample.recording.id, /^checkout-sample-\d+$/);
  const urls = sample.pages.map(item => item.url).join(" ");
  for (const part of ["/products/sample-a001", "/cart", "/checkouts/cn/"]) assert.ok(urls.includes(part), "the sample contains " + part + ": " + urls);
  assert.equal(sample.events.find(item => item.kind === "cart-response").items[0].variantId, 800001);
  assert.ok(!sample.events.some(item => item.kind === "purchase-session"), "no state of the priority purchase in the sample");
  assert.equal(recordings.find(item => item !== sample).events.find(item => item.kind === "cart-response").items[0].variantId, 700001);

  // Once only: more stock does not start another one. A new monitoring tab never opens in the private window.
  await offer();
  await wait(6500);
  assert.equal(calls.filter(call => call.path === "/cart/add.js").length, 2, "recorded once");
  const monitorTab = await worker.evaluate(async () => {
    const [hidden] = (await chrome.windows.getAll()).filter(item => item.incognito);
    await chrome.windows.update(hidden.id, { focused: true });
    return createMonitorTab(false);
  });
  assert.equal(monitorTab.incognito, false);

  // "Record another sample": a shop that refuses ends the attempts for the day and the window closes.
  checkoutStatus = 429;
  await worker.evaluate(async () => {
    for (const tab of await chrome.tabs.query({})) if (tab.incognito) await chrome.tabs.remove(tab.id);
    await chrome.storage.local.set({ purchaseSession: { status: "idle" } });
    const [owner] = (await chrome.tabs.query({ url: "https://www.mellojoyjapan.com/" })).filter(tab => !tab.incognito);
    await chrome.storage.local.set({ monitorOwnerTabId: owner.id });
  });
  await control.reload();
  await control.waitForFunction(() => /recorded with A001-1/.test(document.querySelector("#checkoutSampleStatus").textContent));
  await control.click("#repeatCheckoutSample");
  await until(async () => (await read("checkoutSample"))?.status === "failed", "a refused checkout is no sample");
  const failed = await read("checkoutSample");
  assert.match(failed.reason, /429/);
  assert.equal(failed.attempts, 3, "no further attempt today");
  // The window closes right after the result is stored.
  await until(async () => (await windows()).length === 0, "the private window closes");
  const left = await worker.evaluate(async () => (await MellojoyCheckoutRecorderStore.list()).map(item => item.trigger));
  assert.deepEqual(left.sort(), ["cart-add", "sample"], "the earlier recordings stay");
  console.log("Sample checkout E2E passed (local fixture shop only): " + sample.pages.length + " pages, " + sample.events.length + " events.");
} finally {
  await context?.close();
  server.closeAllConnections?.();
  server.close();
  fs.rmSync(root, { recursive: true, force: true });
}
