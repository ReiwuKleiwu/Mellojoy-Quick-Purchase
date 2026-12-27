// Browser E2E for the way to checkout: a slow checkout is not aborted, a queue outside /checkout is
// recognised, and the recorder stores the pages without personal data. Fixture shop only; every other
// request is aborted and nothing reaches the real shop.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";

const SHOP = "https://www.mellojoyjapan.com";
const TOKEN = "Z2NwLWFzaWEtbm9ydGhlYXN0MTowMUtDOEpYNDk4";
const SECRETS = ["Taro", "Yamada", "山田", "太郎", "taro.yamada@example.com", "090-1234-5678", "150-0001", "神宮前", "渋谷区", TOKEN, "sk_live_secret", "4242", "typed-by-user"];
const page = (title, body) => `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;
const checkoutHtml = page("チェックアウト", `<h1>Checkout</h1>
  <meta name="serialized-session-token" content="sk_live_secret">
  <script>window.customer = { email: "taro.yamada@example.com" };</script>
  <script type="application/json">{"buyer":{"email":"taro.yamada@example.com","age":30}}</script>
  <a href="${SHOP}/checkouts/cn/${TOKEN}/information?key=sk_live_secret">Edit</a>
  <section><h2>配送先</h2><div class="saved"><p>山田 太郎</p><p>〒150-0001 東京都渋谷区神宮前1-2-3</p><p>090-1234-5678</p></div></section>
  <form action="/checkouts/cn/${TOKEN}" method="post">
    <label>メールアドレス<input type="email" name="email" autocomplete="email" value="taro.yamada@example.com"></label>
    <label>姓<input name="lastName" autocomplete="family-name" value="Yamada"></label>
    <label>メモ<input name="memo" value=""></label>
    <label><input type="radio" name="payment" value="card" checked> クレジットカード •••• 4242</label>
    <button type="button" id="pay">今すぐ支払う</button></form>
  <p>Hello, Yamada</p><div id="host"></div><iframe title="Card number" src="https://checkout.pci.shopifyinc.com/number?identifier=${TOKEN}"></iframe>
  <script>document.querySelector("#host").attachShadow({ mode: "closed" }).innerHTML = "<button>Shadow pay</button><p>taro.yamada@example.com</p>";</script>`);
const root = fs.mkdtempSync(path.join(os.tmpdir(), "mellojoy-recorder-"));
let context;
try {
  context = await chromium.launchPersistentContext(path.join(root, "profile"), {
    channel: process.env.PLAYWRIGHT_CHANNEL || "chromium", headless: process.env.HEADED !== "1",
    args: ["--disable-extensions-except=" + path.resolve("extension"), "--load-extension=" + path.resolve("extension"), "--disable-dev-shm-usage",
      // Tabs opened by the extension and redirects are not intercepted by Playwright: no host name resolves at all.
      "--host-resolver-rules=MAP * ~NOTFOUND"]
  });
  let releaseCheckout, cart = [], checkoutGets = 0;
  const forbidden = [];
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.protocol === "chrome-extension:") return route.continue();
    if (url.origin !== SHOP) return route.fulfill({ status: 200, contentType: "text/html", body: "<p>frame</p>" }).catch(() => {});
    const html = body => route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body }).catch(() => {});
    const json = body => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    if (url.pathname === "/products/fixture-z999.js") return json({ id: 1, handle: "fixture-z999", title: "Mellojoy - Fixture 【Z999-1】",
      available: true, variants: [{ id: 700001, sku: "Z999-1", title: "Blue", available: true }] });
    if (url.pathname === "/cart/add.js") {
      cart = [{ sku: "Z999-1", product_title: "Mellojoy - Fixture 【Z999-1】", title: "Blue", variant_title: "Blue", variant_id: 700001, quantity: 1 }];
      return json({ items: cart });
    }
    if (url.pathname === "/cart.js") return json({ token: TOKEN, item_count: cart.length, items: cart });
    if (url.pathname === "/checkout") {
      checkoutGets += 1;
      await new Promise(resolve => { releaseCheckout = resolve; });
      return route.fulfill({ status: 204 }).catch(() => {});
    }
    if (url.pathname === "/throttle/queue") return html(page("お待ちください", "<h1>順番待ち</h1><p>推定待ち時間: 5分</p>"));
    if (request.method() !== "GET") { forbidden.push(request.method() + " " + url.pathname); return route.abort(); }
    if (url.pathname.endsWith("/thank-you")) return html(page("ありがとうございます", "<h1>山田さん、ありがとうございます</h1><p>注文番号 #12345678</p><p>Taro Yamada, 神宮前</p>"));
    if (url.pathname.startsWith("/checkouts/")) return html(checkoutHtml);
    return html(page("Shop", "<main>Fixture shop</main>"));
  });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker", { timeout: 20000 });
  const control = await context.newPage();
  await control.goto("chrome-extension://" + new URL(worker.url()).host + "/control.html#data");
  const shop = await context.newPage();
  await shop.goto(SHOP + "/", { waitUntil: "load" });
  await shop.waitForTimeout(1000);
  const session = () => worker.evaluate(async () => (await chrome.storage.local.get("purchaseSession")).purchaseSession);
  const until = async (check, what) => {
    for (let i = 0; i < 100; i += 1) { if (await check()) return; await control.waitForTimeout(100); }
    assert.fail(what + ": " + JSON.stringify(await session()));
  };

  // The bot buys one product and asks for checkout; the shop does not answer yet.
  const tabId = await worker.evaluate(async shopUrl => {
    const [tab] = await chrome.tabs.query({ url: shopUrl + "/" });
    const candidate = { code: "Z999-1", name: "Mellojoy - Fixture", variantName: "Blue", variantId: 700001, sku: "Z999-1", inventoryDetectedAt: Date.now(),
      url: shopUrl + "/products/fixture-z999", productUrl: shopUrl + "/products/fixture-z999", registeredProductUrl: shopUrl + "/products/fixture-z999" };
    const startedAt = Date.now();
    await chrome.storage.local.set({ candidates: [candidate], monitorOwnerTabId: tab.id, purchaseSession: { sessionId: "recorder-e2e", status: "adding-to-cart", mode: "batch",
      code: candidate.code, batchCandidates: [candidate], batchSize: 1, tabId: tab.id, startedAt } });
    await chrome.tabs.sendMessage(tab.id, { type: "START_BATCH_PURCHASE", candidates: [candidate], sessionStartedAt: startedAt, sessionId: "recorder-e2e", detectionTiming: { detectionObservedAt: startedAt } });
    return tab.id;
  }, SHOP);
  await until(() => checkoutGets === 1, "the bot must request checkout");

  // After 30 s (called directly here) a loading checkout is neither stopped nor reloaded.
  await worker.evaluate(() => checkCheckoutNavigation());
  let state = await session();
  assert.equal(state.status, "checkout-opening", "a checkout that is still loading must not be stopped");
  assert.equal(state.checkoutWaitState, "loading");
  await until(async () => /^purchase\|/.test((await worker.evaluate(() => chrome.storage.local.get("wakeAlarmState"))).wakeAlarmState?.rungKeys?.[0]), "the user was woken up when the purchase started, not after 30 s");
  await worker.evaluate(() => stopWakeAlarm("test"));
  // Even a restart of the monitoring leaves the checkout tab alone and uses a second tab.
  assert.equal(await worker.evaluate(() => recoverMonitorTab()), "opened");
  assert.notEqual((await worker.evaluate(() => chrome.storage.local.get("monitorOwnerTabId"))).monitorOwnerTabId, tabId);
  assert.equal((await worker.evaluate(id => chrome.tabs.get(id), tabId)).active, true, "the second tab does not cover the checkout tab");
  assert.equal(checkoutGets, 1, "checkout is requested once");

  // The shop answers with its queue on an address of its own.
  releaseCheckout();
  await shop.goto(SHOP + "/throttle/queue?token=" + TOKEN, { waitUntil: "load" });
  await until(async () => (await session()).status === "queue-waiting", "a queue outside /checkout must be recognised");
  assert.equal((await session()).queueEstimateText, "5分");
  // The real page's wording (2026-12-27): waiting, sold out, and back to waiting.
  const queueText = text => shop.evaluate(value => { document.title = "キュー - Shop";
    (document.querySelector("#queue-text") || document.body.appendChild(Object.assign(document.createElement("p"), { id: "queue-text" }))).textContent = value; }, text);
  const shot = name => process.env.SCREENSHOT_DIR && shop.screenshot({ path: process.env.SCREENSHOT_DIR + "/" + name + ".png" });
  const queueEvents = () => worker.evaluate(async () => (await chrome.storage.local.get("runHistory")).runHistory
    .flatMap(run => run.events).filter(event => event.kind === "queue").map(event => event.title));
  await queueText("まもなくチェックアウトです 92分程お待ちください 数量 1 販売可能");
  await until(async () => (await session()).queueStockState === "available", "the available cart is read");
  assert.equal((await session()).queueEstimateText, "92分");
  await shot("queue-waiting");
  assert.ok(!(await queueEvents()).some(title => /vailable again/.test(title)), "available from the start is no news");
  await queueText("カートの商品は売り切れました ストアに戻る 数量 1 売り切れ");
  await until(async () => (await queueEvents()).some(title => title === "Sold out while in the queue"), "sold out is reported");
  assert.equal((await session()).status, "queue-waiting", "the bot stays in the queue");
  await shot("queue-sold-out");
  await queueText("まもなくチェックアウトです 87分程お待ちください 数量 1 販売可能");
  await until(async () => (await queueEvents()).some(title => title === "Available again in the queue"), "available again is reported");
  assert.equal((await session()).queueStockState, "available");
  await shop.waitForTimeout(1500);

  // The queue leads to checkout; the user types, clicks and finishes by hand.
  await shop.goto(SHOP + "/checkouts/cn/" + TOKEN, { waitUntil: "load" });
  await until(async () => (await session()).status === "checkout-ready", "checkout after the queue must be recognised");
  await shop.fill('input[name="memo"]', "typed-by-user");
  await shop.click("#pay");
  await shop.evaluate(() => { document.body.insertAdjacentHTML("beforeend", "<p>typed-by-user</p>"); });
  await shop.waitForTimeout(4500);
  await shop.goto(SHOP + "/checkouts/cn/" + TOKEN + "/thank-you", { waitUntil: "load" });
  await shop.waitForTimeout(2000);

  // The export has everything needed to understand the pages, and nothing personal.
  await control.reload();
  await control.waitForFunction(() => !document.querySelector("#exportCheckoutRecording").disabled);
  const [download] = await Promise.all([control.waitForEvent("download"), control.click("#exportCheckoutRecording")]);
  const raw = fs.readFileSync(await download.path(), "utf8");
  const data = JSON.parse(raw);
  for (const secret of SECRETS) {
    const at = raw.indexOf(secret);
    assert.equal(at, -1, "must not be recorded: " + secret + " in …" + raw.slice(Math.max(0, at - 200), at + 60));
  }
  const kinds = new Set(data.events.map(event => event.kind));
  for (const kind of ["recording-started", "cart-response", "purchase-session", "navigation-committed", "page-start", "snapshot", "click", "field-changed", "network"]) {
    assert.ok(kinds.has(kind), "the recording must contain " + kind + ": " + [...kinds]);
  }
  const html = part => data.pages.filter(item => item.url.includes(part)).map(item => item.html).join("\n");
  assert.match(html("/throttle/queue"), /順番待ち/, "the queue page is stored");
  const checkout = html("/checkouts/cn/[id]");
  for (const part of ['name="email"', 'autocomplete="family-name"', "今すぐ支払う", "配送先", "Shadow pay", "checkout.pci.shopifyinc.com/number", 'data-recorder-json']) {
    assert.ok(checkout.includes(part), "the checkout page keeps its structure: " + part);
  }
  assert.ok(checkout.includes('value="card"') && !checkout.includes("mellojoy-quick-purchase-status"));
  assert.match(html("/thank-you"), /ありがとうございます/);
  const click = data.events.find(event => event.kind === "click");
  assert.equal(click.element.label, "今すぐ支払う");
  assert.equal(data.events.find(event => event.kind === "cart-response").items[0].variantId, 700001);
  assert.deepEqual(forbidden, [], "the recorder sends nothing to the shop");
  if (process.env.RECORDER_SAMPLE) fs.writeFileSync(process.env.RECORDER_SAMPLE, raw);

  // Switched off: no recording. Delete removes the data.
  await control.click("#deleteCheckoutRecording");
  await control.locator("dialog.ask").getByRole("button", { name: "Delete recording" }).click();
  await control.waitForFunction(() => /No recordings yet/.test(document.querySelector("#checkoutRecorderStatus").textContent) || document.querySelector("#exportCheckoutRecording").disabled);
  await control.uncheck("#checkoutRecorderEnabled");
  await worker.evaluate(async id => {
    await chrome.storage.session.remove("checkoutRecording");
    await chrome.storage.local.remove("cartAddAttemptLock");
    await chrome.storage.local.set({ cartAddAttemptLock: { tabId: id, sessionId: "off" } });
  }, tabId);
  await control.waitForTimeout(500);
  assert.equal((await worker.evaluate(() => chrome.storage.session.get("checkoutRecording"))).checkoutRecording, undefined, "no recording when switched off");
  console.log("Checkout wait, queue page and recorder E2E passed (fixture shop only): " + data.events.length + " events, " + data.pages.length + " pages.");
} finally {
  await context?.close();
  fs.rmSync(root, { recursive: true, force: true });
}
