// Sessions that must not block later purchases, re-checks that must not end early or forget a product,
// and the monitoring beat for hidden tabs. Runs the real background.js with a mocked Chrome;
// no requests to the shop.
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const read = file => fs.readFileSync("extension/" + file, "utf8");
const NOW = Date.parse("2026-12-22T03:00:30Z"); // 12:00:30 JST
const YESTERDAY = NOW - 24 * 60 * 60 * 1000;
const HOME = "https://www.mellojoyjapan.com/";
const catalog = [
  { code: "A001", name: "テスト商品アルファ", variantId: 101 },
  { code: "A002", name: "テスト商品ベータ", variantId: 102 }
];
const card = (code, state = "available") => {
  const item = catalog.find(entry => entry.code === code);
  return { code, name: item.name, url: HOME + "products/" + code.toLowerCase(), variantId: item.variantId, state, isProductPage: false };
};
const settle = async () => { for (let i = 0; i < 60; i++) await new Promise(resolve => setImmediate(resolve)); };

function worker(extra = {}, tabs = { 7: { id: 7, index: 0, url: HOME } }) {
  const env = { now: NOW, timers: [], messages: [], tabs, listeners: {}, failSend: false };
  const state = { enabled: true, dailyConfirmedDate: "2026-12-22", lastAutoStartDate: "2026-12-22", monitorOwnerTabId: 7,
    candidates: catalog, prioritySlots: [{ variantCode: "A001" }, { variantCode: "A002" }], purchaseSession: { status: "idle" }, ...extra };
  const session = {};
  const area = store => ({
    get: async keys => structuredClone(keys == null ? store : Object.fromEntries([keys].flat().map(key => [key, store[key]]))),
    set: async values => { Object.assign(store, structuredClone(values)); },
    remove: async keys => { for (const key of [keys].flat()) delete store[key]; }
  });
  const event = name => ({ addListener: listener => { (env.listeners[name] ||= []).push(listener); } });
  class FakeDate extends Date {
    constructor(...args) { super(...(args.length ? args : [env.now])); }
    static now() { return env.now; }
  }
  const context = { console, URL, structuredClone, AbortController, TextEncoder, Intl, Date: FakeDate,
    crypto: { randomUUID: () => "session-" + Math.random() },
    setTimeout: (run, delay) => { env.timers.push({ run, delay }); return env.timers.length; }, clearTimeout() {},
    fetch: async () => { throw new Error("no network in this test"); },
    chrome: {
      runtime: { id: "test", getURL: path => "chrome-extension://test/" + path, getManifest: () => ({ version: "test" }),
        onMessage: event("message"), onInstalled: event("installed"), onStartup: event("startup"), sendMessage: async () => ({ ok: true }) },
      storage: { local: area(state), session: area(session), onChanged: event("changed") },
      alarms: { create: async () => {}, clear: async () => {}, get: async () => null, onAlarm: event("alarm") },
      notifications: { create: async () => "id", clear: async () => true },
      tabs: {
        onRemoved: event("removed"), onUpdated: event("updated"), reload: async id => { env.reload?.(id); }, update: async () => {},
        create: async () => ({ id: 99 }), query: async () => Object.values(env.tabs).filter(tab => tab.url.startsWith(HOME)),
        get: async id => { if (!env.tabs[id]) throw new Error("No tab with id"); return env.tabs[id]; },
        sendMessage: async (id, message) => { if (env.failSend) throw new Error("no receiver"); env.messages.push({ id, ...message }); }
      }
    } };
  context.globalThis = context;
  vm.createContext(context);
  context.importScripts = (...files) => files.forEach(file => vm.runInContext(read(file), context, { filename: file }));
  vm.runInContext(read("background.js"), context, { filename: "background.js" });
  const send = async (message, sender = { id: "test", url: "chrome-extension://test/popup.html" }) => {
    let answer;
    for (const listener of env.listeners.message) listener(message, sender, value => { answer ??= value; });
    await settle();
    return answer;
  };
  const shop = (id = 7) => ({ id: "test", url: HOME, tab: { id, url: HOME } });
  return { env, state, send,
    detect: (items, id = 7) => send({ type: "PRODUCT_DETECTIONS", items, sentAt: env.now, metrics: { source: "test" } }, shop(id)),
    // The shop tab's answer to the last START_BATCH_PURCHASE.
    fail: (failureKind, id = 7) => send({ type: "PURCHASE_RESULT", status: "stopped", reason: failureKind, cartAddAttempted: false,
      sessionId: state.purchaseSession.sessionId, sessionStartedAt: state.purchaseSession.startedAt, preflightRetryEligible: true,
      preflightFailureKinds: state.purchaseSession.batchCandidates.map(item => ({ code: item.code, failureKind })) }, shop(id)),
    starts: () => env.messages.filter(message => message.type === "START_BATCH_PURCHASE").map(message => message.candidates.map(item => item.code).join("+")),
    async runRecheck(ms) { env.now += ms; const pending = env.timers.splice(0); for (const timer of pending) timer.run(); await settle(); },
    run: code => vm.runInContext(code, context),
    async tick() { await vm.runInContext("runMonitorTick()", context).catch(() => {}); await settle(); },
    async close(id) { delete env.tabs[id]; for (const listener of env.listeners.removed) listener(id); await settle(); }
  };
}
const oldSession = status => ({ status, mode: "batch", sessionId: "old", startedAt: YESTERDAY, updatedAt: YESTERDAY, tabId: 3,
  batchCandidates: [{ code: "A001", url: HOME + "products/a001" }] });

// 1. A session from an earlier day never blocks today's run.
for (const status of ["stopped", "error", "completed", "failed", "checkout-ready", "checkout-arrived", "queue-waiting", "adding-to-cart"]) {
  const run = worker({ purchaseSession: oldSession(status), enabled: false, dailyConfirmedDate: "" });
  assert.equal((await run.send({ type: "CONFIRM_DAILY_RUN" })).ok, true);
  assert.equal(run.state.purchaseSession.status, "idle", "arming clears yesterday's session: " + status);
  await run.detect([card("A001")]);
  assert.deepEqual(run.starts(), ["A001"], "today's purchase starts after yesterday's " + status);
}
{
  const lock = { attemptId: "a", sessionId: "old", sessionStartedAt: YESTERDAY, tabId: 3, status: "uncertain", candidates: [] };
  const locked = worker({ purchaseSession: oldSession("stopped"), cartAddAttemptLock: lock });
  await locked.send({ type: "CONFIRM_DAILY_RUN" });
  assert.equal(locked.state.purchaseSession.status, "stopped", "an unconfirmed cart add stays locked on later days");
  assert.ok(locked.state.cartAddAttemptLock, "only the user releases the cart add lock");
  await locked.detect([card("A001")]);
  assert.deepEqual(locked.starts(), []);
  const today = worker({ purchaseSession: { ...oldSession("completed"), startedAt: NOW - 1000, updatedAt: NOW - 1000 } });
  await today.send({ type: "CONFIRM_DAILY_RUN" });
  assert.equal(today.state.purchaseSession.status, "completed", "today's finished purchase still prevents a second one");
}

// 2. An interrupted purchase can be unlocked; a running one cannot.
for (const status of ["adding-to-cart", "checking-cart", "checkout-opening", "checkout-arrived", "queue-waiting"]) {
  const current = { ...oldSession(status), startedAt: NOW - 1000, updatedAt: NOW - 1000, tabId: 7 };
  const running = worker({ purchaseSession: current });
  assert.equal((await running.send({ type: "RESET_PURCHASE_SESSION" })).ok, false, "a running purchase stays locked: " + status);
  const gone = worker({ purchaseSession: { ...current, tabId: 3 } });
  assert.equal((await gone.send({ type: "RESET_PURCHASE_SESSION" })).ok, true, "without its tab it can be unlocked: " + status);
  const closed = worker({ purchaseSession: current });
  await closed.close(7);
  assert.equal(closed.state.purchaseSession.status, "stopped", "closing the tab ends the purchase: " + status);
  assert.match(closed.state.purchaseSession.reason, /tab was closed/);
  assert.deepEqual(closed.starts(), [], "nothing is bought again by itself after that");
}
{
  const queue = { ...oldSession("queue-waiting"), startedAt: NOW - 1800000, updatedAt: NOW - 1800000, tabId: 7 };
  const waiting = worker({ purchaseSession: queue }, { 7: { id: 7, url: HOME + "checkouts/x" } });
  assert.equal((await waiting.send({ type: "RESET_PURCHASE_SESSION" })).ok, false, "a long queue is still a running purchase");
}

// 3. Re-checks survive temporary failures and keep every open product.
{
  const run = worker();
  await run.detect([card("A001")]);
  await run.fail("product-data-unavailable");
  await run.runRecheck(3100);
  assert.deepEqual(run.starts(), ["A001"], "the pause after a data failure is longer than after sold out");
  await run.runRecheck(3100);
  assert.deepEqual(run.starts(), ["A001", "A001"], "a temporary data failure no longer ends the night");

  // A002 appears while A001 is being checked. The shop tab reports it only once.
  await run.detect([card("A002")]);
  await run.fail("sold-out");
  await run.runRecheck(3100);
  assert.equal(run.starts().at(-1), "A001+A002", "a product that appears during a check is not lost");
  await run.fail("sold-out");
  await run.runRecheck(3100);
  assert.equal(run.starts().at(-1), "A001+A002", "and both stay in the re-check");

  await run.fail("sold-out");
  run.env.failSend = true;
  await run.runRecheck(3100);
  assert.equal(run.state.purchaseSession.status, "stopped", "a tab that is just reloading does not end the re-checks");
  run.env.failSend = false;
  await run.runRecheck(3100);
  assert.equal(run.starts().at(-1), "A001+A002");

  // Separately tried product: the first one must not be forgotten.
  const late = worker();
  await late.detect([card("A001")]);
  await late.fail("sold-out");
  await late.detect([card("A002")]);
  assert.deepEqual(late.starts(), ["A001", "A002"], "an untried product is checked at once");
  await late.fail("sold-out");
  await late.runRecheck(3100);
  assert.equal(late.starts().at(-1), "A001+A002", "the next re-check covers both products");

  // The monitoring moves to another tab.
  await late.fail("sold-out");
  late.env.tabs[8] = { id: 8, index: 1, url: HOME };
  await late.close(7);
  assert.equal(late.state.monitorOwnerTabId, 8);
  assert.equal(late.state.purchaseSession.tabId, 8, "the re-check follows the monitoring");
  await late.runRecheck(3100);
  assert.equal(late.env.messages.filter(message => message.type === "START_BATCH_PURCHASE").at(-1).id, 8);
}
{
  const identity = worker();
  await identity.detect([card("A001")]);
  await identity.fail("variant-id-mismatch");
  await identity.runRecheck(60000);
  await identity.detect([card("A001")]);
  assert.deepEqual(identity.starts(), ["A001"], "an identity mismatch stays final");
}

// 4. The worker's beat, and a product check that never reported back.
{
  const run = worker();
  await run.tick();
  assert.deepEqual(run.env.messages.map(message => [message.id, message.type]), [[7, "MONITOR_TICK"]], "the monitoring tab gets the beat");
  await run.detect([card("A001")]);
  run.env.now += 60000;
  await run.tick();
  assert.equal(run.state.purchaseSession.status, "adding-to-cart", "a slow check is left alone");
  run.env.now += 31000;
  await run.tick();
  assert.equal(run.state.purchaseSession.status, "stopped", "a silent check is ended");
  await run.runRecheck(6100);
  assert.deepEqual(run.starts(), ["A001", "A001"], "and the product is checked again");
  const lock = { attemptId: "a", status: "in-flight" };
  const sent = worker({ cartAddAttemptLock: lock, purchaseSession: { ...oldSession("adding-to-cart"), startedAt: NOW - 200000, updatedAt: NOW - 200000, tabId: 7 } });
  await sent.tick();
  assert.equal(sent.state.purchaseSession.status, "adding-to-cart", "never resumed once a cart add may have been sent");
  const outside = worker({ monitorEnd: "12:00", replenishTime: "11:58" });
  await outside.tick();
  assert.equal(outside.env.messages.length, 0, "no beat outside the window");
}
{
  const context = { setInterval: () => 1, clearInterval() {} };
  context.globalThis = context;
  vm.runInNewContext(read("monitor-control-utils.js"), context);
  const control = context.MellojoyMonitorControlUtils.createMonitorControl();
  let ticks = 0;
  assert.equal(control.tickNow(), false, "no beat before polling has started");
  control.startPolling(() => { ticks += 1; });
  assert.equal(control.tickNow(), false, "only the owner tab polls");
  control.setOwner(true);
  assert.equal(control.tickNow(), true);
  assert.equal(ticks, 1);
  assert.match(read("content.js"), /MONITOR_TICK"\) \{\s+if \(document\.hidden\) monitorControl\.tickNow\(\);/, "visible tabs keep their own timer");
}

// 5. The cart pre-check: a server error can be re-checked, a cart with products or a rate limit cannot.
{
  const context = { URL, AbortController, setTimeout, clearTimeout, performance, Date, location: { origin: HOME.slice(0, -1) } };
  context.globalThis = context;
  vm.createContext(context);
  for (const file of ["product-identity-utils.js", "batch-purchase-preflight-utils.js"]) vm.runInContext(read(file), context);
  const preflight = async (status, cart) => {
    context.fetch = async () => ({ ok: status < 400, status, url: HOME + "cart.js", json: async () => cart });
    return context.MellojoyBatchPurchasePreflight.prepare({
      candidates: [], detectionTiming: {}, preflightController: new AbortController(), phaseMetrics: {},
      shopifyAjaxPath: path => "/" + path, assertPurchaseGeneration() {},
      selectPriorityCandidates: () => ({ status: "none", selected: [] })
    }).then(() => null, error => error);
  };
  assert.equal((await preflight(503)).cartCheckUnavailable, true);
  assert.notEqual((await preflight(429)).cartCheckUnavailable, true, "HTTP 429 is not repeated");
  const filled = await preflight(200, { item_count: 1, items: [{}] });
  assert.notEqual(filled.cartCheckUnavailable, true);
  assert.match(filled.message, /already contains products/);
  // The answer of the cart check that started at the detection is used only when it is fresh and successful.
  const withEarly = async (early, cart) => {
    let requests = 0;
    context.fetch = async () => { requests += 1; return { ok: true, status: 200, url: HOME + "cart.js", json: async () => cart }; };
    const error = await context.MellojoyBatchPurchasePreflight.prepare({
      candidates: [], detectionTiming: { detectionObservedAt: Date.now() - 300 }, preflightController: new AbortController(), phaseMetrics: {},
      shopifyAjaxPath: path => "/" + path, assertPurchaseGeneration() {}, earlyCartCheck: early,
      selectPriorityCandidates: () => ({ status: "none", selected: [] })
    }).then(() => null, reason => reason);
    return { requests, message: String(error?.message || "") };
  };
  const empty = { item_count: 0, items: [] }, full = { item_count: 1, items: [{}] };
  const early = (cart, ageMs) => ({ startedAt: Date.now() - ageMs, promise: Promise.resolve(cart && { cart, fetchedAt: Date.now() }) });
  assert.equal((await withEarly(early(empty, 200), full)).requests, 0, "a fresh early answer saves the request");
  assert.match((await withEarly(early(full, 200), empty)).message, /already contains products/);
  assert.equal((await withEarly(early(null, 200), empty)).requests, 1, "a failed early check is repeated");
  assert.match((await withEarly(early(empty, 400), full)).message, /already contains products/, "older than the detection: asked again");
  const kind = httpStatus => context.MellojoyProductIdentityUtils.buildRejectedCandidateRecord({ code: "A001" },
    { reason: Object.assign(new Error("x"), { productDataUnavailable: true, httpStatus }) }).failureKind;
  assert.equal(kind(429), "rate-limited");
  assert.equal(kind(503), "product-data-unavailable");
}

// 6. The way to checkout: wait while something loads or an unknown page is open, stop when nothing happens.
{
  const context = { URL, Intl, Date };
  context.globalThis = context;
  vm.createContext(context);
  for (const file of ["checkout-timing-utils.js", "purchase-session-recovery-utils.js", "checkout-recorder-utils.js"]) vm.runInContext(read(file), context);
  const { decideCheckoutWait, checkoutTabId } = context.MellojoyPurchaseSessionRecoveryUtils;
  const decide = (seconds, tab, extra = {}) => {
    const result = decideCheckoutWait({ checkoutNavigationRequestedAt: NOW - seconds * 1000, ...extra }, tab, NOW);
    return result.action + ":" + (result.state || result.code);
  };
  const home = { url: HOME, status: "complete" }, started = { checkoutNavigationStartedAt: NOW - 1000 };
  assert.equal(decide(30, home), "stop:arrival-timeout", "nothing is loading: stop after 30 s as before");
  assert.equal(decide(30, home, started), "wait:loading", "the shop has not answered yet");
  assert.equal(decide(30, { ...home, status: "loading" }), "wait:loading");
  assert.equal(decide(181, home, started), "stop:arrival-timeout", "but not forever");
  assert.equal(decide(600, { url: HOME + "throttle/queue", status: "complete" }), "wait:waiting-page", "a queue may take long");
  assert.equal(decide(600, { url: HOME + "checkouts/cn/x", status: "complete" }), "wait:waiting-page");
  assert.equal(decide(30, { url: HOME + "cart", status: "complete" }, { ...started, checkoutNavigationCommittedAt: NOW }), "stop:arrival-timeout", "the shop sent the tab back to the cart");
  assert.equal(decide(30, home, { ...started, checkoutNavigationError: "net::ERR_TIMED_OUT" }), "stop:navigation-error");
  assert.equal(decide(30, null), "stop:tab-gone");
  assert.equal(checkoutTabId({ status: "stopped", tabId: 7, checkoutNavigationRequestedAt: NOW }), 7);
  assert.equal(checkoutTabId({ status: "stopped", tabId: 7 }), null, "a stop before checkout does not protect the tab");
  assert.equal(checkoutTabId({ status: "idle", tabId: 7, checkoutNavigationRequestedAt: NOW }), null, "unlocking releases the tab");
  const queueRoute = context.MellojoyCheckoutTimingUtils.isPossibleQueueRoute;
  for (const route of ["/throttle/queue", "/waiting-room", "/challenge"]) assert.equal(queueRoute(route), true, route);
  for (const route of ["/", "/products/a", "/collections/all", "/cart", "/ja/cart", "/checkout", "/checkouts/cn/x", "/checkouts/cn/x/thank-you", "/1/orders/2", "/account"]) {
    assert.equal(queueRoute(route), false, route);
  }
  // The night of 2026-12-23: the purchase stopped at checkout, then the watchdog reloaded that very tab.
  const night = worker({ purchaseSession: { ...oldSession("stopped"), startedAt: NOW - 40000, updatedAt: NOW, tabId: 7, checkoutNavigationRequestedAt: NOW - 30000 } });
  const reloaded = [];
  night.env.reload = id => reloaded.push(id);
  assert.equal(await night.run("recoverMonitorTab()"), "opened");
  assert.deepEqual(reloaded, [], "the checkout tab is never reloaded");
  assert.equal(night.state.monitorOwnerTabId, 99, "monitoring continues in a new tab");

  // "Take over"
  const { buildTakeOver, isTakenOver } = context.MellojoyPurchaseSessionRecoveryUtils;
  const batch = { sessionId: "a", status: "adding-to-cart", mode: "batch", tabId: 7, startedAt: NOW - 5000 };
  let taken = buildTakeOver({ status: "idle" }, { tabId: 7, now: NOW, sessionId: "n" });
  assert.equal(taken.status + taken.tabId + taken.mode, "stopped7take-over", "without a purchase the bot is blocked too");
  assert.equal(isTakenOver(taken), true);
  assert.equal(checkoutTabId(taken), 7, "the tab the user took over is never reloaded");
  taken = buildTakeOver({ ...batch, status: "stopped", preflightRetryEligible: true, soldOutRecheck: true }, { now: NOW });
  assert.equal(taken.preflightRetryEligible || taken.soldOutRecheck, false, "no automatic re-check after a take-over");
  assert.match(buildTakeOver(batch, { now: NOW, cartAddSent: true }).reason, /check the shop's cart/);
  assert.doesNotMatch(buildTakeOver(batch, { now: NOW }).reason, /check the shop's cart/);
  for (const status of ["checkout-opening", "queue-waiting", "checkout-ready"]) {
    assert.equal(buildTakeOver({ ...batch, status }, { now: NOW }).status, status, "checkout keeps being watched: " + status);
  }
  assert.equal(buildTakeOver(taken, { now: NOW }), null, "only once");
  assert.equal(isTakenOver({ status: "idle", userTookOverAt: NOW }), false, "unlocking ends it");

  const { maskText, maskUrl, jsonShape } = context.MellojoyCheckoutRecorderUtils;
  assert.equal(maskText("Mail a.b@example.com, Tel 090-1234-5678, Visa •••• 4242"), "Mail [email], Tel [number], Visa [card end]");
  assert.equal(maskText("〒150-0001 東京都渋谷区1-2"), "[address]");
  assert.equal(maskText("Mellojoy【Z001-1】 ¥2,999 JPY"), "Mellojoy【Z001-1】 ¥2,999 JPY", "product data stays readable");
  assert.equal(maskText("Hallo Nick", ["Nick"]), "Hallo [entered]");
  assert.equal(maskUrl("https://x.example/checkouts/cn/Z2NwLWFzaWEtbm9ydGhl4XN0?key=abc#f"), "https://x.example/checkouts/cn/[id]?key=[value]#");
  assert.equal(JSON.stringify(jsonShape({ email: "a@b.jp", items: [{ price: 1 }] })), '{"email":"string(6)","items":{"array":1,"item":{"price":"number"}}}');
}
// Data tools: a finished purchase stays saved until the next arming and must not block exports or a restore.
{
  const context = { Intl, Date, URL, globalThis: {} };
  vm.runInNewContext(read("purchase-session-recovery-utils.js"), context);
  const { dataToolsBlockReason } = context.globalThis.MellojoyPurchaseSessionRecoveryUtils;
  const blocked = input => dataToolsBlockReason({ now: NOW, ...input }) !== "";
  const session = (status, startedAt = NOW - 1000) => ({ status, startedAt });
  assert.equal(blocked({}), false);
  for (const status of ["stopped", "error", "completed", "failed"]) {
    for (const restoring of [false, true]) assert.equal(blocked({ restoring, session: session(status) }), false, status);
  }
  assert.equal(blocked({ armedToday: true }), false, "armed but before the window: an export only reads");
  assert.equal(blocked({ armedToday: true, inWindow: true }), true, "not while monitoring runs");
  for (const status of ["adding-to-cart", "checking-cart", "checkout-opening", "queue-waiting"]) {
    assert.equal(blocked({ session: session(status) }), true, status);
    assert.equal(blocked({ session: session(status), abandoned: true }), false, status + " without its shop tab");
    assert.equal(blocked({ session: session(status, YESTERDAY), restoring: true }), false, status + " from yesterday");
  }
  assert.equal(blocked({ session: session("checkout-ready") }), false);
  assert.equal(blocked({ session: session("checkout-ready"), restoring: true }), true);
  assert.equal(blocked({ armedToday: true, restoring: true }), true);
  assert.equal(blocked({ cartAddLock: { attemptId: "x" }, restoring: true }), true, "a restore never touches an unconfirmed cart add");
}
console.log("Purchase session recovery tests passed: earlier days, interrupted purchases, lasting re-checks, hidden-tab beat.");
