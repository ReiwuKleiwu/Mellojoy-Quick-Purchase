// Browser E2E: the alarm rings before the cart add is answered, and "Take over" on the shop page stops
// the alarm and the bot at every stage. Fixture shop only; no host name resolves.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";

const SHOP = "https://www.mellojoyjapan.com";
const root = fs.mkdtempSync(path.join(os.tmpdir(), "mellojoy-take-over-"));
let context;
try {
  context = await chromium.launchPersistentContext(path.join(root, "profile"), {
    channel: process.env.PLAYWRIGHT_CHANNEL || "chromium", headless: process.env.HEADED !== "1", viewport: { width: 1000, height: 700 },
    args: ["--disable-extensions-except=" + path.resolve("extension"), "--load-extension=" + path.resolve("extension"),
      "--disable-dev-shm-usage", "--host-resolver-rules=MAP * ~NOTFOUND"]
  });
  let hold = "", release = () => {}, cart = [];
  const calls = { product: 0, add: 0, checkout: 0 };
  const pause = async name => { if (hold === name) await new Promise(resolve => { release = resolve; }); };
  await context.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.protocol === "chrome-extension:") return route.continue();
    if (url.origin !== SHOP) return route.abort();
    const json = body => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) }).catch(() => {});
    if (url.pathname === "/products/fixture-z999.js") {
      calls.product += 1;
      await pause("product");
      return json({ id: 1, handle: "fixture-z999", title: "Mellojoy - Fixture 【Z999-1】", available: true,
        variants: [{ id: 700001, sku: "Z999-1", title: "Blue", available: true }] });
    }
    if (url.pathname === "/cart/add.js") {
      calls.add += 1;
      await pause("add");
      cart = [{ sku: "Z999-1", product_title: "Mellojoy - Fixture 【Z999-1】", title: "Blue", variant_title: "Blue", variant_id: 700001, quantity: 1 }];
      return json({ items: cart });
    }
    if (url.pathname === "/cart.js") return json({ item_count: cart.length, items: cart });
    if (url.pathname === "/checkout") {
      calls.checkout += 1;
      await pause("checkout");
      return route.fulfill({ status: 204 }).catch(() => {});
    }
    return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: "<!doctype html><title>Shop</title><main>Fixture shop</main>" }).catch(() => {});
  });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker", { timeout: 20000 });
  const shop = await context.newPage();
  const read = key => worker.evaluate(async name => (await chrome.storage.local.get(name))[name], key);
  const until = async (check, what) => {
    for (let i = 0; i < 100; i += 1) { if (await check()) return; await wait(80); }
    assert.fail(what + ": " + JSON.stringify([await read("purchaseSession"), await read("wakeAlarmState"), calls]).slice(0, 1500));
  };
  const playing = () => worker.evaluate(async () => {
    if (!(await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] })).length) return false;
    return (await chrome.runtime.sendMessage({ target: "wake-alarm-offscreen", type: "STATUS" })).playing === true;
  });
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const shot = name => process.env.SCREENSHOT_DIR &&
    shop.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, name + ".png"), timeout: 2000 }).catch(() => {});
  async function pressTakeOver(name) {
    await shot(name);
    // The badge is in a closed shadow root, fixed 12 px from the bottom left: clicked by position like a user
    // would. Playwright's locators would wait for the checkout page that is still loading.
    await shop.mouse.click(70, 700 - 12 - 20);
    await until(async () => Number((await read("purchaseSession"))?.userTookOverAt) > 0, name + ": the click must take over");
    await until(async () => !(await playing()), name + ": the alarm must stop");
    await wait(300);
    await shot(name + "-after");
  }
  async function begin(stage) {
    release(); hold = ""; cart = [];
    await worker.evaluate(async () => {
      await stopWakeAlarm("test");
      await chrome.storage.local.remove(["cartAddAttemptLock", "wakeAlarmState"]);
      await chrome.storage.local.set({ purchaseSession: { status: "idle" } });
    });
    await shop.goto(SHOP + "/", { waitUntil: "load" });
    await wait(700);
    Object.assign(calls, { product: 0, add: 0, checkout: 0 });
    hold = stage;
    return worker.evaluate(async shopUrl => {
      const [tab] = await chrome.tabs.query({ url: shopUrl + "/" });
      const productUrl = shopUrl + "/products/fixture-z999", startedAt = Date.now();
      const candidate = { code: "Z999-1", name: "Mellojoy - Fixture", variantName: "Blue", variantId: 700001, sku: "Z999-1",
        inventoryDetectedAt: startedAt, url: productUrl, productUrl, registeredProductUrl: productUrl };
      const sessionId = crypto.randomUUID();
      await chrome.storage.local.set({ candidates: [candidate], monitorOwnerTabId: tab.id, purchaseSession: { sessionId, status: "adding-to-cart",
        mode: "batch", code: candidate.code, batchCandidates: [candidate], batchSize: 1, tabId: tab.id, startedAt } });
      await chrome.tabs.sendMessage(tab.id, { type: "START_BATCH_PURCHASE", candidates: [candidate], sessionStartedAt: startedAt, sessionId,
        detectionTiming: { detectionObservedAt: startedAt } });
      return tab.id;
    }, SHOP);
  }

  // 1. While the product is still being checked: nothing is ever sent to the cart.
  await begin("product");
  await until(() => calls.product > 0, "the product check starts");
  assert.equal(await playing(), false, "no alarm before the stock is confirmed");
  await pressTakeOver("1-product-check");
  release();
  await wait(800);
  assert.equal((await read("purchaseSession")).status, "stopped");
  assert.equal(calls.add + calls.checkout, 0, "after a take-over the bot adds nothing");
  assert.equal(await playing(), false, "and does not ring again");

  // 2. The alarm rings while the shop has not even answered the cart add.
  await begin("add");
  await until(() => calls.add === 1, "the cart add is sent");
  await until(playing, "the alarm rings before the cart add is answered");
  assert.match((await read("wakeAlarmState")).key, /^purchase\|/);
  await pressTakeOver("2-cart-add");
  release();
  await wait(800);
  let session = await read("purchaseSession");
  assert.equal(session.status, "stopped");
  assert.match(session.reason, /check the shop's cart/);
  assert.ok(await read("cartAddAttemptLock"), "an unconfirmed cart add stays locked");
  assert.equal(calls.add, 1);
  assert.equal(calls.checkout, 0, "the bot does not go on to checkout");

  // 3. Checkout is loading: taking over silences the alarm and leaves checkout alone.
  const tabId = await begin("checkout");
  await until(() => calls.checkout === 1, "checkout is requested");
  await until(playing, "the alarm rings");
  await pressTakeOver("3-checkout");
  assert.equal((await read("purchaseSession")).status, "checkout-opening", "the loading checkout is not cancelled");
  await worker.evaluate(() => checkCheckoutNavigation());
  await worker.evaluate(() => triggerWakeAlarm("needsYou", "needs-you", "Stopped", ""));
  assert.equal(await playing(), false, "no further alarm after a take-over");
  assert.equal(await worker.evaluate(() => recoverMonitorTab()), "opened");
  assert.notEqual(await read("monitorOwnerTabId"), tabId, "monitoring moves to another tab");
  assert.equal(calls.checkout, 1);

  // 4. During the window without a purchase: the bot is blocked until the user unlocks it.
  await begin("product");
  await worker.evaluate(async () => {
    await chrome.storage.local.set({ purchaseSession: { status: "idle" }, enabled: true, dailyConfirmedDate: japanDate(), monitorStart: "00:00", monitorEnd: "24:00" });
  });
  await wait(400);
  await pressTakeOver("4-monitoring");
  session = await read("purchaseSession");
  assert.equal(session.mode + session.status, "take-overstopped");

  // Only the shop page's button may send it, not another extension page.
  const control = await context.newPage();
  await control.goto("chrome-extension://" + new URL(worker.url()).host + "/control.html");
  assert.equal((await control.evaluate(() => chrome.runtime.sendMessage({ type: "TAKE_OVER_PURCHASE" }))).ok, false);
  console.log("Immediate alarm and take-over E2E passed (fixture shop only).");
} finally {
  await context?.close();
  fs.rmSync(root, { recursive: true, force: true });
}
