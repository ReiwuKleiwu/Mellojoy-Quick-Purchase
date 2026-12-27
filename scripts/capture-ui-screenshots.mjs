// Usage: node scripts/capture-ui-screenshots.mjs <out-dir> [<UTC time, e.g. 2026-12-17T03:00:04Z>] [idle|armed|live] [control]
// UI_LANGUAGE=ja shows the Japanese interface; SHOP_TAB=1 adds an open shop tab; TZ=Asia/Tokyo sets the local time zone; SECTIONS=runs,schedule,… and THEMES=dark,light choose what is captured; FULL=1 captures whole pages.
// Screenshots of the popup and Control room with seeded demo data (fresh profile, no network; product pictures are placeholders).
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { chromium } from "playwright";
const out = process.argv[2]; const clockUtc = process.argv[3] || ""; // e.g. 2026-12-17T03:00:04Z
const work = fs.mkdtempSync(path.join(os.tmpdir(), "mqp-ui-"));
const ext = path.join(work, "extension");
fs.cpSync("extension", ext, { recursive: true });
if (clockUtc) {
  const shim = `;(()=>{if(globalThis.__clk)return;const R=Date,rn=R.now.bind(R),off=new R("${clockUtc}").getTime()-rn();class S extends R{constructor(...a){if(a.length)super(...a);else super(rn()+off)}static now(){return rn()+off}}globalThis.Date=S;globalThis.__clk=1})();\n`;
  for (const f of ["theme.js", "background.js"]) fs.writeFileSync(path.join(ext, f), shim + fs.readFileSync(path.join(ext, f), "utf8"));
}
const ctx = await chromium.launchPersistentContext(path.join(work, "p"), { channel: "chromium", headless: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
await ctx.route("**/*", r => {
  const url = r.request().url();
  if (/^chrome-extension:/.test(url)) return r.continue();
  // Placeholder for product pictures: a soft blob whose colour depends on the address.
  if (r.request().resourceType() === "image") {
    const hue = [...url].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 360, 7);
    return r.fulfill({ contentType: "image/svg+xml", body: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path fill="hsl(${hue} 60% 92%)" d="M0 0h100v100H0z"/><circle cx="50" cy="54" r="30" fill="hsl(${hue} 65% 74%)"/></svg>` });
  }
  // SHOP_TAB=1: an empty stand-in for the shop's top page, so the ready check finds an open shop tab. Nothing reaches the shop.
  if (process.env.SHOP_TAB === "1" && url === "https://www.mellojoyjapan.com/" && r.request().resourceType() === "document") return r.fulfill({ contentType: "text/html", body: "<!doctype html><title>Shop</title>" });
  return r.abort();
});
const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
const id = new URL(sw.url()).host;
// The first start picks a language; wait for it so that it cannot replace UI_LANGUAGE.
for (let i = 0; i < 100 && !await sw.evaluate(async () => (await chrome.storage.local.get("uiLanguage")).uiLanguage); i += 1) await new Promise(r => setTimeout(r, 50));
const base = new Date(clockUtc || Date.now()).getTime();
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo" }).format(new Date(base));
const ev = (s, event, title, message) => ({ event, title, message, at: base + s * 1000 });
await sw.evaluate(async ({ today, base, scenario, language }) => {
  let history = [];
  const add = (dayOffset, list) => { for (const e of list) history = MellojoyRunHistoryUtils.appendRunEvent(history, { ...e, at: e.at - dayOffset * 86400000 }); };
  // Release is 12:00 JST = 03:00 UTC on the seeded day.
  const day = Date.parse(today + "T03:00:00Z");
  const at = s => day + s * 1000;
  add(3, [{ event: "monitor-start", title: "Monitoring started", at: at(-305) },
    { event: "stock-available", title: "2 products in stock (verified)", message: "A032, D002", at: at(2), increment: 2 },
    { event: "cart-added", title: "Cart add request succeeded", at: at(3) },
    { event: "checkout-reached", title: "Checkout page reached", at: at(5) }]);
  add(2, [{ event: "monitor-start", title: "Monitoring started", at: at(-300) },
    { event: "monitor-alert", title: "Monitoring stalled – no check for 8 s", message: "Restarting the shop tab automatically (attempt 1/3).", at: at(-292) },
    { event: "monitor-alert", title: "Monitoring stalled – could not recover", message: "3 automatic restarts did not help.", at: at(-250) }]);
  add(1, [{ event: "monitor-start", title: "Monitoring started", at: at(-300) },
    { event: "stock-available", title: "1 product in stock (verified)", message: "Z050-1", at: at(1), increment: 1 },
    { event: "purchase-failed", title: "Purchase stopped for safety", message: "Z050-1: The selected variant is sold out", at: at(3) }]);
  if (scenario === "live" || scenario === "departed") add(0, [{ event: "monitor-start", title: "Monitoring started", at: at(-304) },
    { event: "stock-available", title: "3 products in stock (verified)", message: "Z095-2, A043, Z085", at: at(-1), increment: 3 },
    { event: "variant-in-stock", title: "In-stock variant confirmed", message: "Z095-2 / Variant ID 49841091936496", at: at(0) },
    { event: "cart-added", title: "Cart add request succeeded", message: "1 item added. Verifying the whole cart now.", at: at(1) },
    { event: "purchase-failed", title: "Purchase stopped for safety", message: "B002: The selected variant is sold out", at: at(2) }]);
  if (scenario === "departed") add(0, [{ event: "checkout-reached", title: "Checkout page reached", message: "No order was placed and no payment was made. Please review and complete the checkout yourself.", at: at(6) },
    { event: "order-completed", title: "Order completed", message: "Order completion was confirmed manually on the shop.", at: at(240) }]);
  const slots = [{ groupCode: "Z095-2", variantCode: "Z095-2" }, { groupCode: "A043", variantCode: "A043" }, { groupCode: "B002", variantCode: "B002" }];
  const state = { runHistory: history, prioritySlots: slots, candidatesSeeded: false };
  if (scenario === "live") Object.assign(state, { enabled: true, dailyConfirmedDate: today, lastAutoStartDate: today,
    purchaseSession: { status: "adding-to-cart", mode: "batch", sessionId: "demo", startedAt: at(0), tabId: 1, batchSize: 3,
      batchCandidates: [{ code: "Z095-2" }, { code: "A043" }, { code: "B002" }],
      candidateResults: [{ code: "Z095-2", status: "cart-verified", variantId: 49841091936496, inventoryCheckedAt: at(0) },
        { code: "A043", status: "verifying" }, { code: "B002", status: "stopped", reason: "The selected variant is sold out" }] } });
  if (scenario === "armed") Object.assign(state, { enabled: true, dailyConfirmedDate: today });
  if (scenario === "stopped") {
    add(0, [{ event: "monitor-start", title: "Monitoring started", at: at(-300) },
      { event: "purchase-failed", title: "Purchase stopped for safety", message: "The batch add response is unclear. Not resent to avoid duplicates.", at: at(3) }]);
    Object.assign(state, { enabled: true, dailyConfirmedDate: today, lastAutoStartDate: today,
      purchaseSession: { status: "stopped", mode: "batch", sessionId: "demo", startedAt: at(0), tabId: 1, batchSize: 1,
        reason: "The batch add response is unclear. Not resent to avoid duplicates. Check the cart yourself.",
        batchCandidates: [{ code: "Z095-2" }],
        candidateResults: [{ code: "Z095-2", status: "cart-add-uncertain", reason: "Add response unclear, check the cart" }] } });
  }
  if (scenario === "departed") Object.assign(state, { enabled: true, dailyConfirmedDate: today, lastAutoStartDate: today,
    purchaseSession: { status: "completed", mode: "batch", sessionId: "demo", startedAt: at(0), tabId: 1, batchSize: 3,
      batchCandidates: [{ code: "Z095-2" }, { code: "B002" }],
      candidateResults: [{ code: "Z095-2", status: "completed", variantId: 49841091936496, inventoryCheckedAt: at(0) },
        { code: "B002", status: "stopped", reason: "The selected variant is sold out" }] } });
  if (language) state.uiLanguage = language;
  await chrome.storage.local.set(state);
  await chrome.storage.session.set({ monitorWatchdog: { heartbeatAt: Date.now() - 800, attempts: 0, alerted: false } });
}, { today, base, scenario: process.argv[4] || "idle", language: process.env.UI_LANGUAGE || "" });
if (process.env.SHOP_TAB === "1") await (await ctx.newPage()).goto("https://www.mellojoyjapan.com/");
for (const theme of (process.env.THEMES || "dark,light").split(",")) {
  await sw.evaluate(t => chrome.storage.local.set({ uiTheme: t }), theme);
  const popup = await ctx.newPage(); await popup.setViewportSize({ width: 400, height: 600 });
  await popup.goto(`chrome-extension://${id}/popup.html`); await popup.waitForTimeout(1500);
  await popup.screenshot({ path: `${out}/popup-${theme}.png` });
  console.log("popup height", theme, await popup.evaluate(() => document.documentElement.scrollHeight));
  await popup.close();
  if (process.argv[5] === "control") {
    const cr = await ctx.newPage(); await cr.setViewportSize({ width: 1280, height: 860 });
    for (const sec of (process.env.SECTIONS || "runs,products").split(",")) {
      await cr.goto(`chrome-extension://${id}/control.html#${sec}`); await cr.waitForTimeout(1500);
      await cr.screenshot({ path: `${out}/control-${sec}-${theme}.png`, fullPage: process.env.FULL === "1" });
    }
    await cr.close();
  }
}
await ctx.close(); fs.rmSync(work, { recursive: true, force: true });
