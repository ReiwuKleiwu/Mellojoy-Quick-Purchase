// The redesigned pages in a real browser: slots by picture search, catalog search, arming from the
// Control room and the in-page questions. All network requests are blocked.
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { chromium } from "playwright";
const work = fs.mkdtempSync(path.join(os.tmpdir(), "mqp-usability-"));
const extension = path.resolve("extension");
const context = await chromium.launchPersistentContext(work, { channel: "chromium", headless: true,
  args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
try {
  await context.route("**/*", route => /^chrome-extension:/.test(route.request().url()) ? route.continue() : route.abort());
  const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
  const base = `chrome-extension://${new URL(worker.url()).host}/`;
  const read = key => worker.evaluate(async name => (await chrome.storage.local.get(name))[name], key);
  const slots = async () => (await read("prioritySlots") || []).map(slot => slot.variantCode);
  const until = async (check, what) => {
    for (let i = 0; i < 60; i++) { if (await check()) return; await new Promise(resolve => setTimeout(resolve, 100)); }
    assert.fail(what);
  };
  const shot = (page, name) => process.env.SCREENSHOT_DIR && page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, name + ".png") });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(String(error)));
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(base + "control.html#products");
  await page.waitForFunction(() => document.querySelectorAll("#candidateList .candidate").length > 100);

  // A slot is filled by searching and pressing Enter; Escape or leaving the search changes nothing.
  const search = page.locator(".priority-search").first();
  await search.click();
  assert.ok(await page.locator(".priority-suggestions").first().isVisible(), "the search opens the full list at once");
  await shot(page, "slot-search");
  await search.press("Escape");
  await search.fill("A043");
  await search.press("Enter");
  await until(async () => (await slots())[0] === "A043", "Enter picks the marked product");

  // Catalog: search, then use a product as the next free choice.
  await page.fill("#catalogSearch", "Z095-2");
  assert.equal(await page.locator("#candidateList .candidate:visible").count(), 1);
  await page.locator("#candidateList .candidate:visible .choose").click();
  await until(async () => (await slots())[1] === "Z095-2", "the catalog button fills choice 2");
  await page.fill("#catalogSearch", "no such product");
  assert.ok(await page.locator("#catalogEmpty").isVisible());
  await page.fill("#catalogSearch", "");
  await page.selectOption("#catalogFilter", "chosen");
  await page.waitForFunction(() => [...document.querySelectorAll("#candidateList .candidate")].filter(row => !row.hidden).length === 2);
  await page.getByRole("button", { name: "Move choice 2 up" }).click();
  await until(async () => (await slots()).slice(0, 2).join() === "Z095-2,A043", "the order can be changed");

  // Deleting asks first, names the action, and "Cancel" keeps the product.
  const count = (await read("candidates")).length;
  await page.locator("#candidateList .candidate:visible .remove").first().click();
  await page.locator("dialog.ask").waitFor();
  await shot(page, "question");
  await page.locator("dialog.ask").getByRole("button", { name: "Cancel" }).click();
  await page.locator("dialog.ask").waitFor({ state: "detached" });
  assert.equal((await read("candidates")).length, count);
  await page.locator("#candidateList .candidate:visible .remove").first().click();
  await page.keyboard.press("Escape");
  await page.locator("dialog.ask").waitFor({ state: "detached" });
  assert.equal((await read("candidates")).length, count, "Escape counts as no");

  // Arm and disarm from the Control room. The late window keeps this independent of the time of day,
  // except for the last minutes before midnight in Japan.
  const clock = new Date().toLocaleTimeString("en-GB", { timeZone: "Asia/Tokyo" });
  assert.ok(clock > "00:01" && clock < "23:50", "run this test outside 23:50–00:01 JST (now " + clock + ")");
  await worker.evaluate(() => chrome.storage.local.set({ monitorStart: "23:57", replenishTime: "23:58", monitorEnd: "23:59" }));
  await page.reload();
  const action = page.locator("#controlRoomAction");
  await page.waitForFunction(() => document.querySelector("#controlRoomAction").dataset.action === "arm");
  await action.click();
  await until(async () => await read("enabled") === true, "armed from the Control room");
  await page.waitForFunction(() => document.body.dataset.look === "armed");
  await action.click();
  await until(async () => await read("enabled") === false, "disarmed from the Control room");

  // A stopped purchase stays saved after the run and must not block the exports.
  await worker.evaluate(() => chrome.storage.local.set({ purchaseSession: { status: "stopped", mode: "batch", startedAt: Date.now() } }));
  await page.goto(base + "control.html#data");
  for (const id of ["exportProductJsonSnapshots", "exportFullBackup", "exportCatalogJson"]) {
    const [download] = await Promise.all([page.waitForEvent("download", { timeout: 5000 }), page.click("#" + id)]);
    assert.match(download.suggestedFilename(), /\.json$/, id);
  }

  // Popup: the ready check counts the choices; the phone-wide Control room does not scroll sideways.
  const popup = await context.newPage();
  await popup.setViewportSize({ width: 400, height: 600 });
  await popup.goto(base + "popup.html");
  await popup.waitForFunction(() => /2 of 3/.test(document.querySelector('[data-ready="products"]').textContent));
  assert.equal(await popup.locator('[data-ready="products"]').evaluate(node => node.className), "ok");
  assert.equal(await popup.locator('[data-ready="tab"]').evaluate(node => node.className), "missing");
  for (const width of [420, 760]) {
    await page.setViewportSize({ width, height: 860 });
    for (const section of ["runs", "schedule", "products", "notifications", "data", "advanced"]) {
      await page.goto(base + "control.html#" + section);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), section + " fits " + width + " px");
    }
  }
  await shot(page, "narrow");
  assert.deepEqual(errors, []);
  console.log("Control room usability E2E passed (no network).");
} finally {
  await context.close();
  fs.rmSync(work, { recursive: true, force: true });
}
