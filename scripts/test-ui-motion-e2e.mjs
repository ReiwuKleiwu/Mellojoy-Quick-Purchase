// Browser E2E: the popup animates what changed and nothing else, although its lists are rebuilt on every storage
// change; the badge on the shop page opens and closes in motion; with "reduce motion" nothing moves. Fixture shop only.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "mellojoy-motion-"));
let context;
try {
  context = await chromium.launchPersistentContext(path.join(root, "profile"), {
    channel: process.env.PLAYWRIGHT_CHANNEL || "chromium", headless: process.env.HEADED !== "1",
    args: ["--disable-extensions-except=" + path.resolve("extension"), "--load-extension=" + path.resolve("extension"),
      "--disable-dev-shm-usage", "--host-resolver-rules=MAP * ~NOTFOUND"]
  });
  await context.route("**/*", route => route.request().url().startsWith("chrome-extension:") ? route.continue() :
    route.request().url() === "https://www.mellojoyjapan.com/" ? route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Shop</title><main>Shop</main>" }) : route.abort());
  const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker", { timeout: 20000 });
  const id = new URL(worker.url()).host;
  const session = (first, extra = {}) => worker.evaluate(value => chrome.storage.local.set({ purchaseSession: value }), {
    status: "adding-to-cart", mode: "batch", sessionId: "demo", startedAt: Date.now(), tabId: 1, batchSize: 2,
    batchCandidates: [{ code: "Z095-2" }, { code: "A043" }],
    candidateResults: [{ code: "Z095-2", status: first }, { code: "A043", status: "verifying" }], ...extra });
  // The first install writes the default settings; anything saved before that would be overwritten.
  for (let i = 0; i < 100 && !await worker.evaluate(async () => (await chrome.storage.local.get("candidatesSeeded")).candidatesSeeded === true); i += 1) {
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  await worker.evaluate(() => chrome.storage.local.set({
    prioritySlots: ["Z095-2", "A043"].map(code => ({ groupCode: code, variantCode: code })) }));
  await session("verifying");

  const popup = await context.newPage();
  const errors = [];
  popup.on("pageerror", error => errors.push(error.message));
  await popup.addInitScript(() => {
    globalThis.played = [];
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      globalThis.played.push(this.closest("[data-product-code]")?.dataset.productCode || this.className);
      return animate.apply(this, args);
    };
  });
  const open = async () => {
    await popup.goto("chrome-extension://" + id + "/popup.html");
    await popup.locator('[data-product-code="Z095-2"]').waitFor();
    await popup.waitForTimeout(1500);
  };
  const played = () => popup.evaluate(() => globalThis.played.splice(0));
  const rebuilt = async change => {
    await popup.evaluate(() => { document.querySelector("#purchaseProgressList").firstElementChild.dataset.old = "1"; });
    await change();
    await popup.waitForFunction(() => !document.querySelector("#purchaseProgressList [data-old]"));
    await popup.waitForTimeout(100);
  };

  await open();
  assert.deepEqual(await played(), [], "opening the popup is no news");
  await rebuilt(() => session("verifying", { note: 1 }));
  assert.deepEqual(await played(), [], "a rebuilt list without news stays still");
  await rebuilt(() => session("cart-verified"));
  const news = await played();
  assert.ok(news.includes("Z095-2") && !news.includes("A043"), "only the product that moved on: " + news.join(", "));

  await popup.emulateMedia({ reducedMotion: "reduce" });
  await open();
  await rebuilt(() => session("verifying"));
  assert.deepEqual(await played(), [], "reduce motion: nothing is played");
  assert.equal(await popup.evaluate(() => document.getAnimations().length), 0, "reduce motion: no CSS animation either");
  assert.deepEqual(errors, []);

  // The badge sits in a closed shadow root, which only the browser's inspector can measure.
  await worker.evaluate(() => chrome.storage.local.set({ purchaseSession: { status: "idle" } }));
  const shop = await context.newPage();
  await shop.goto("https://www.mellojoyjapan.com/");
  await shop.waitForTimeout(1200);
  const inspector = await context.newCDPSession(shop);
  const { root: tree } = await inspector.send("DOM.getDocument", { depth: -1, pierce: true });
  const find = node => /(^| )pill( |$)/.test((node.attributes || [])[1] || "") ? node :
    [...(node.shadowRoots || []), ...(node.children || [])].map(find).find(Boolean);
  const { nodeId } = find(tree);
  const box = async () => {
    const { model } = await inspector.send("DOM.getBoxModel", { nodeId });
    return { width: model.width, x: (model.border[0] + model.border[2]) / 2, y: (model.border[1] + model.border[5]) / 2 };
  };
  const toggle = async () => {
    const { x, y } = await box();
    await shop.mouse.click(x, y);
    const widths = [];
    for (const until = Date.now() + 900; Date.now() < until;) { widths.push((await box()).width); await shop.waitForTimeout(15); }
    return { between: widths.filter(width => width > 60 && width < 255).length, end: widths.at(-1) };
  };
  const closing = await toggle(), opening = await toggle();
  assert.ok(closing.end === 56 && closing.between >= 2, "closing shrinks step by step: " + JSON.stringify(closing));
  assert.ok(opening.end === 264 && opening.between >= 2, "opening grows step by step: " + JSON.stringify(opening));
  await shop.emulateMedia({ reducedMotion: "reduce" });
  assert.deepEqual(await toggle(), { between: 0, end: 56 }, "reduce motion: closed at once");
  console.log("UI motion E2E passed.");
} finally {
  await context?.close();
  fs.rmSync(root, { recursive: true, force: true });
}
