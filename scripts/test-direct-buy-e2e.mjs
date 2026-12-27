// Browser E2E for direct buy: switch off = cart flow, switch on = cart permalink, cart page = normal check.
// Fixture shop only; no host name resolves.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";

const SHOP = "https://www.mellojoyjapan.com";
const root = fs.mkdtempSync(path.join(os.tmpdir(), "mellojoy-direct-buy-"));
let context;
try {
  context = await chromium.launchPersistentContext(path.join(root, "profile"), {
    channel: process.env.PLAYWRIGHT_CHANNEL || "chromium", headless: process.env.HEADED !== "1", viewport: { width: 1000, height: 700 },
    args: ["--disable-extensions-except=" + path.resolve("extension"), "--load-extension=" + path.resolve("extension"),
      "--disable-dev-shm-usage", "--host-resolver-rules=MAP * ~NOTFOUND"]
  });
  const line = (id = 700001) => ({ sku: "Z999-1", product_title: "Mellojoy - Fixture 【Z999-1】", title: "Blue", variant_title: "Blue", variant_id: id, quantity: 1 });
  let cart = [], permalinkTarget = "/checkouts/fixture", permalinkCart = [], available = true, calls = [];
  await context.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.protocol === "chrome-extension:") return route.continue();
    if (url.origin !== SHOP) return route.abort();
    const json = body => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) }).catch(() => {});
    const html = body => route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: "<!doctype html><title>Shop</title>" + body }).catch(() => {});
    if (url.pathname === "/products/fixture-z999.js") {
      return json({ id: 1, handle: "fixture-z999", title: "Mellojoy - Fixture 【Z999-1】", available,
        variants: [{ id: 700001, sku: "Z999-1", title: "Blue", available }] });
    }
    if (url.pathname === "/cart/add.js") { calls.push("add"); cart = [line()]; return json({ items: cart }); }
    if (url.pathname === "/cart.js") return json({ item_count: cart.length, items: cart });
    if (url.pathname.startsWith("/cart/")) {
      calls.push(url.pathname);
      cart = permalinkCart;
      return html("<script>location.replace(" + JSON.stringify(permalinkTarget) + ")</script>");
    }
    if (url.pathname === "/checkout") { calls.push("checkout"); return html("<script>location.replace('/checkouts/fixture')</script>"); }
    if (url.pathname.startsWith("/checkouts/")) return html("<main><form><label>Email<input name=email type=email></label></form></main>");
    return html("<main>Fixture shop</main>");
  });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker", { timeout: 20000 });
  const shop = await context.newPage();
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const read = key => worker.evaluate(async name => (await chrome.storage.local.get(name))[name], key);
  const until = async (check, what) => {
    for (let i = 0; i < 100; i += 1) { if (await check()) return; await wait(80); }
    assert.fail(what + ": " + JSON.stringify([await read("purchaseSession"), calls]).slice(0, 1800));
  };
  const statusIs = (...names) => async () => names.includes((await read("purchaseSession"))?.status);
  async function buy() {
    cart = []; calls = [];
    await worker.evaluate(async () => {
      await stopWakeAlarm("test");
      await chrome.storage.local.remove(["cartAddAttemptLock", "wakeAlarmState"]);
      await chrome.storage.local.set({ purchaseSession: { status: "idle" } });
    });
    await shop.goto(SHOP + "/", { waitUntil: "load" });
    await wait(700);
    await worker.evaluate(async shopUrl => {
      const [tab] = await chrome.tabs.query({ url: shopUrl + "/" });
      const productUrl = shopUrl + "/products/fixture-z999", startedAt = Date.now(), sessionId = crypto.randomUUID();
      const candidate = { code: "Z999-1", name: "Mellojoy - Fixture", variantName: "Blue", variantId: 700001, sku: "Z999-1",
        inventoryDetectedAt: startedAt, url: productUrl, productUrl, registeredProductUrl: productUrl };
      await chrome.storage.local.set({ candidates: [candidate], monitorOwnerTabId: tab.id, purchaseSession: { sessionId, status: "adding-to-cart",
        mode: "batch", code: candidate.code, batchCandidates: [candidate], batchSize: 1, tabId: tab.id, startedAt, detectionObservedAt: startedAt } });
      await chrome.tabs.sendMessage(tab.id, { type: "START_BATCH_PURCHASE", candidates: [candidate], sessionStartedAt: startedAt, sessionId,
        detectionTiming: { detectionObservedAt: startedAt } });
    }, SHOP);
  }

  // 1. Off by default: the verified cart flow is used.
  assert.notEqual(await read("directBuyEnabled"), true, "direct buy is off by default");
  await buy();
  await until(statusIs("checkout-ready"), "the normal flow reaches checkout");
  assert.deepEqual(calls, ["add", "checkout"]);

  // 2. Switched on in the Control room: straight to checkout, no cart add.
  const control = await context.newPage();
  await control.setViewportSize({ width: 1200, height: 800 });
  await control.goto("chrome-extension://" + new URL(worker.url()).host + "/control.html#advanced");
  await control.locator("#directBuyEnabled").setChecked(true, { force: true });
  await until(async () => await read("directBuyEnabled") === true, "the switch is saved");
  if (process.env.SCREENSHOT_DIR) await wait(600);
  if (process.env.SCREENSHOT_DIR) await control.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, "direct-buy-setting.png") });
  await shop.bringToFront();
  await buy();
  await until(statusIs("checkout-ready"), "direct buy reaches checkout");
  assert.deepEqual(calls, ["/cart/700001:1"], "one permalink, no cart add and no /checkout");
  let session = await read("purchaseSession");
  assert.equal(session.directBuy, true);
  assert.equal(session.candidateResults[0].status, "checkout-ready");
  assert.equal(await read("cartAddAttemptLock"), undefined);
  assert.equal(await worker.evaluate(async () => (await chrome.storage.session.get(null)).checkoutRecorderState?.trigger ??
    Object.values(await chrome.storage.session.get(null)).find(item => item?.trigger)?.trigger), "direct-buy", "the checkout is recorded");

  // 3. The shop shows the cart instead: it is verified, then checkout opens as usual.
  permalinkTarget = "/cart"; permalinkCart = [line()];
  await buy();
  await until(statusIs("checkout-ready"), "a matching cart continues to checkout");
  assert.deepEqual(calls, ["/cart/700001:1", "checkout"]);

  // 4. The cart holds another variant: safety stop, no checkout, no retry.
  permalinkCart = [line(700002)];
  await buy();
  await until(statusIs("stopped"), "a wrong cart stops the purchase");
  await wait(500);
  assert.deepEqual(calls, ["/cart/700001:1"]);
  assert.notEqual((await read("purchaseSession")).preflightRetryEligible, true);

  // 5. A sold-out variant never opens the permalink.
  available = false;
  await buy();
  await until(statusIs("stopped"), "a sold-out variant stops before direct buy");
  assert.deepEqual(calls, []);

  // 6. The background refuses when the switch was turned off in the meantime or the session does not match.
  const refused = await control.evaluate(() => chrome.runtime.sendMessage({ type: "DIRECT_BUY_BEGIN", sessionId: "x", sessionStartedAt: 1 }));
  assert.equal(refused.ok, false);
  console.log("Direct buy E2E passed (fixture shop only).");
} finally {
  await context?.close();
  fs.rmSync(root, { recursive: true, force: true });
}
