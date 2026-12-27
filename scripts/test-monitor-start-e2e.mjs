// Browser E2E: reproduces the nightly start path (shop tab already open, monitoring window
// opens, Background takes ownership and reloads the tab) against a local fixture shop.
// The extension copy gets a Date shim so its JST clock reads 11:55:30; no request reaches
// the real shop (every non-fixture request is aborted).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "mellojoy-monitor-start-"));
const extensionDir = path.join(workDir, "extension");
const profileDir = path.join(workDir, "profile");
fs.cpSync(path.join(root, "extension"), extensionDir, { recursive: true });

// Shift the extension's clock to today 11:55:30 JST (02:55:30 UTC), keeping time running.
const now = Date.now();
const target = new Date(now);
target.setUTCHours(2, 55, 30, 0);
const offsetMs = target.getTime() - now;
const dateShim = `;(() => {
  if (globalThis.__mellojoyTestClock) return;
  const RealDate = Date, realNow = RealDate.now.bind(RealDate), offset = ${offsetMs};
  class ShiftedDate extends RealDate {
    constructor(...args) { if (args.length) super(...args); else super(realNow() + offset); }
    static now() { return realNow() + offset; }
  }
  globalThis.Date = ShiftedDate;
  globalThis.__mellojoyTestClock = true;
})();\n`;
const manifest = JSON.parse(fs.readFileSync(path.join(extensionDir, "manifest.json"), "utf8"));
const shimTargets = new Set(["background.js", ...manifest.content_scripts
  .filter(entry => entry.world !== "MAIN").map(entry => entry.js[0])]);
for (const file of shimTargets) {
  const full = path.join(extensionDir, file);
  fs.writeFileSync(full, dateShim + fs.readFileSync(full, "utf8"));
}

const card = (code, slug, soldOut) => `<a href="/products/${slug}" class="mj-card mj-card--grid">
  <div class="mj-card__media"><img src="https://www.mellojoyjapan.com/cdn/shop/files/${slug}.jpg" alt="Mellojoy ${code}">
  <div class="mj-tags">${soldOut ? '<span class="mj-tag mj-tag--sold-out">売り切れ</span>' : ""}</div></div>
  <div class="mj-card__body"><div class="mj-card__meta"><p class="mj-card__title">Mellojoy - fixture【${code}】</p></div>
  <div class="mj-card__price"><span class="price">¥2,799 JPY</span></div></div></a>`;
let restocked = false;
const homepage = () => `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>Fixture shop</title></head>
<body><nav><ul><li class="menu-drawer__featured-content-list-item"><a href="/products/fixture-a043">Mellojoy - fixture【A043】</a></li>
<li class="menu-drawer__featured-content-list-item"><a href="/products/fixture-b002">Mellojoy - fixture【B002】</a></li></ul></nav>
<main><div class="mj-hot__grid">
${card("A043", "fixture-a043", true)}
${card("B002", "fixture-b002", !restocked)}
${card("Z085", "fixture-z085", false)}
${card("D002", "fixture-d002", false)}
</div></main></body></html>`;

const requests = { document: 0, pollFetch: 0, collectionFetch: 0, discord: [] };
let context;
try {
  // New headless Chromium ("chromium" channel) supports MV3 extensions without a display.
  context = await chromium.launchPersistentContext(profileDir, {
    channel: process.env.PLAYWRIGHT_CHANNEL || "chromium",
    headless: process.env.HEADED !== "1",
    args: [`--disable-extensions-except=${extensionDir}`, `--load-extension=${extensionDir}`, "--disable-dev-shm-usage"]
  });
  await context.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.hostname === "discord.com") {
      requests.discord.push(request.postDataJSON());
      return route.fulfill({ status: 204, body: "" });
    }
    if (url.origin !== "https://www.mellojoyjapan.com") return route.abort();
    if (url.pathname === "/" && request.resourceType() === "document") requests.document += 1;
    else if (url.pathname === "/") requests.pollFetch += 1;
    if (url.pathname.startsWith("/collections/")) requests.collectionFetch += 1;
    // Public Product JSON: D002 is listed without a sold-out tag but the JSON says unavailable.
    const productJson = url.pathname.match(/^\/products\/(fixture-[a-z0-9]+)\.js$/);
    if (productJson) {
      requests.productJson = (requests.productJson || 0) + 1;
      const available = productJson[1] === "fixture-z085" || (productJson[1] === "fixture-b002" && restocked);
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
        handle: productJson[1], available,
        variants: [{ id: 1, title: "Default Title", available }, { id: 2, title: "Secret", available: false }]
      }) });
    }
    if (url.pathname === "/" || url.pathname.startsWith("/collections/")) {
      return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: homepage() });
    }
    if (url.pathname.startsWith("/cart") || url.pathname.startsWith("/checkout")) {
      requests.forbidden = [...(requests.forbidden || []), request.method() + " " + url.pathname + " type=" + request.resourceType() + " frame=" + (request.frame()?.url?.() || "?")];
      return route.abort();
    }
    return route.fulfill({ status: 404, body: "" });
  });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker", { timeout: 20000 });
  const extensionId = new URL(worker.url()).host;
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);

  const shop = await context.newPage();
  await shop.goto("https://www.mellojoyjapan.com/", { waitUntil: "domcontentloaded" });
  await shop.bringToFront();
  const documentsBeforeStart = requests.document;

  // The first install writes the default settings (disarmed); arming before that would be overwritten.
  for (let i = 0; i < 100 && !await worker.evaluate(async () => (await chrome.storage.local.get("candidatesSeeded")).candidatesSeeded === true); i += 1) {
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  // Same storage state as a confirmed night run; then trigger the in-window start path.
  const started = await worker.evaluate(async () => {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    await chrome.storage.local.set({
      enabled: true, dailyConfirmedDate: today, monitorStart: "11:55", detectionOnlyMode: true,
      discordWebhookUrl: "https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMN"
    });
    await scheduleDailyStart(true);
    return (await chrome.storage.local.get(["monitorOwnerTabId", "status"]));
  });
  assert.ok(Number.isInteger(started.monitorOwnerTabId), "monitoring start must assign an owner tab");

  // Let the reloaded page settle, then measure whether polling actually continues.
  await shop.waitForTimeout(4000);
  const pollsAfterSettle = requests.pollFetch;
  await shop.waitForTimeout(5000);
  const pollsInWindow = requests.pollFetch - pollsAfterSettle;

  const metrics = await worker.evaluate(async () => (await chrome.storage.local.get("performanceMetrics")).performanceMetrics || []);
  const pollFailures = metrics.filter(record => record.metrics?.source === "poll-html" && record.metrics?.error);
  console.log(JSON.stringify({
    documentsBeforeStart, documentsTotal: requests.document, pollFetches: requests.pollFetch,
    pollsInLast5s: pollsInWindow, collectionFetches: requests.collectionFetch,
    pollFailures: pollFailures.map(record => record.metrics.error), discordMessages: requests.discord.length
  }));
  assert.ok(pollsInWindow >= 3, "the owner tab must keep polling about once per second after the start reload");
  assert.equal(pollFailures.length, 0, "starting the monitor must not abort its own first poll");

  // Stock alert: products without a sold-out tag count as in stock; a restock is reported once.
  const stockMessages = () => requests.discord.map(body => body.content).filter(text => text.includes("[In stock]"));
  assert.ok(stockMessages().some(text => text.includes("Z085")), "an unmarked (not sold out) product must be reported as in stock");
  assert.ok(!stockMessages().some(text => text.includes("A043")), "sold-out products must not be reported");
  assert.ok(stockMessages().some(text => text.includes("✓ verified in stock: Default Title")), "the alert carries the Product JSON result");
  assert.ok(!stockMessages().some(text => text.includes("D002")), "listed without a tag but unavailable in the Product JSON: no alert");
  restocked = true;
  for (let waited = 0; waited < 10000 && !stockMessages().some(text => text.includes("B002")); waited += 250) {
    await shop.waitForTimeout(250);
  }
  assert.ok(stockMessages().some(text => text.includes("B002")), "a product whose sold-out tag disappears must be reported");
  assert.equal(stockMessages().filter(text => text.includes("Z085")).length, 1, "a product that stays in stock is reported only once");
  assert.ok(requests.productJson <= 6, "Product JSON is fetched only on changes, not on every poll: " + requests.productJson);

  // Watchdog: the owner tab goes silent (frozen page, like the night of 2026-12-17). Background
  // must warn on Discord within seconds and reload the tab; polling must resume afterwards.
  // The tab is reloaded in place (no new tab), so every request stays on the fixture routes.
  const documentsBeforeStall = requests.document;
  const stallStartedAt = Date.now();
  await shop.evaluate(() => setTimeout(() => { const end = Date.now() + 10000; while (Date.now() < end) {} }, 0));
  let warned = false;
  while (Date.now() - stallStartedAt < 20000) {
    await popup.waitForTimeout(250);
    if (requests.discord.some(body => /Monitoring stalled/.test(body.content))) { warned = true; break; }
  }
  const warnedAfterMs = Date.now() - stallStartedAt;
  assert.ok(warned, "a stalled monitor must trigger a Discord warning");
  assert.ok(warnedAfterMs < 12000, "the stall warning must arrive well before 15 s");
  let resumed = false;
  for (let waited = 0; waited < 20000 && !resumed; waited += 250) {
    await popup.waitForTimeout(250);
    resumed = requests.discord.some(body => /Monitoring recovered/.test(body.content));
  }
  assert.ok(resumed, "recovery must be reported once the tab polls again");
  assert.ok(requests.document > documentsBeforeStall, "the watchdog reloads the silent tab");
  const pollsAfterRecovery = requests.pollFetch;
  await popup.waitForTimeout(4000);
  assert.ok(requests.pollFetch - pollsAfterRecovery >= 3, "polling continues after recovery");
  assert.ok(!(requests.forbidden || []).length, "no cart or checkout requests: " + (requests.forbidden || []).join(", "));
  console.log(JSON.stringify({ stallWarningAfterMs: warnedAfterMs,
    discord: requests.discord.map(body => body.content.split("\n").slice(0, 2).join(" ")) }));
  console.log("Monitor start E2E passed (fixture shop only; no real shop, cart, checkout or payment requests).");
} finally {
  await context?.close();
  fs.rmSync(workDir, { recursive: true, force: true });
}
