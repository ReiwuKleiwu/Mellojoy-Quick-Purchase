// Browser E2E of the interface languages: the first start follows the browser's language, the user's choice in the
// Control room survives restarts, every open page and the shop badge switch at once, and Japanese pages show no
// leftover English. Fixture shop only.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "mellojoy-i18n-"));
// Chrome takes its own language from the operating system, so a copy of the extension reports the one under test.
// The badge lives in a closed shadow root; the copy opens it so that its text can be read.
function extensionFor(language) {
  const target = path.join(root, "extension");
  fs.rmSync(target, { recursive: true, force: true });
  fs.cpSync("extension", target, { recursive: true });
  const patch = (file, change) => fs.writeFileSync(path.join(target, file), change(fs.readFileSync(path.join(target, file), "utf8")));
  patch("i18n.js", source => "chrome.i18n.getUILanguage = () => " + JSON.stringify(language) + ";\n" + source);
  patch("page-status-indicator.js", source => source.replace('mode: "closed"', 'mode: "open"'));
  return target;
}
async function start(profile, language) {
  const extension = extensionFor(language);
  const context = await chromium.launchPersistentContext(path.join(root, profile), {
    channel: process.env.PLAYWRIGHT_CHANNEL || "chromium", headless: process.env.HEADED !== "1",
    args: ["--disable-extensions-except=" + extension, "--load-extension=" + extension,
      "--disable-dev-shm-usage", "--host-resolver-rules=MAP * ~NOTFOUND"]
  });
  await context.route("**/*", route => route.request().url().startsWith("chrome-extension:") ? route.continue() :
    route.request().url() === "https://www.mellojoyjapan.com/" ? route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Shop</title><main>Shop</main>" }) : route.abort());
  const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker", { timeout: 20000 });
  const read = key => worker.evaluate(async name => (await chrome.storage.local.get(name))[name], key);
  for (let i = 0; i < 100 && !(await read("candidatesSeeded") === true && await read("uiLanguage")); i += 1) {
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  const base = "chrome-extension://" + new URL(worker.url()).host + "/";
  const errors = [];
  const open = async url => {
    const page = await context.newPage();
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(url);
    return page;
  };
  return { context, worker, read, base, open, errors };
}
const badge = page => page.evaluate(() => document.querySelector("#mellojoy-quick-purchase-status").shadowRoot.querySelector(".pill").innerText);
// Visible texts and labels with English words, apart from names, codes and technical terms.
const leftovers = page => page.evaluate(() => {
  const found = new Set();
  const allowed = /Quick Purchase|Mellojoy|Japan|Discord|Webhook|chrome:\/\/extensions|www\.mellojoyjapan\.com|https?:\S+|InPrivate|English|Markdown|HTML|JSON|HTTP|CSV|SKU|URL|Git|API|ID|PC|MB|Edge|HH:MM|\b[ABDZ]\d{3}(?:-\d+)?\b/g;
  const check = text => { if (/[A-Za-z]{2,}/.test(String(text || "").replace(allowed, ""))) found.add(text.trim()); };
  const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let node = walker.currentNode; node; node = walker.nextNode()) {
    if (node.nodeType === Node.ELEMENT_NODE) for (const name of ["title", "placeholder", "aria-label"]) check(node.getAttribute(name));
    // Names and textures of products are data of the shop and stay as they are.
    else if (!node.parentElement.closest("script, style, .candidate, .communication-entry, [data-no-i18n]")) check(node.data);
  }
  return [...found];
});

try {
  // 1. A Japanese browser starts in Japanese.
  let run = await start("japanese", "ja-JP");
  assert.equal(await run.read("uiLanguage"), "ja", "a Japanese browser picks Japanese");
  const now = Date.now();
  await run.worker.evaluate(async at => {
    await chrome.storage.local.set({
      prioritySlots: ["Z095-2", "A043"].map(code => ({ groupCode: code, variantCode: code })),
      runHistory: globalThis.MellojoyRunHistoryUtils.appendRunEvent([], { event: "monitor-alert", title: "Monitoring stalled – no check for 8 s",
        message: "Restarting the shop tab automatically (attempt 1/3).", at })
    });
    globalThis.notes = [];
    chrome.notifications.create = async (...args) => { globalThis.notes.push(args.at(-1)); };
    await notify("Checkout opened", "Check products, quantities, address and payment, then place the order yourself.");
  }, now);
  assert.deepEqual(await run.worker.evaluate(() => globalThis.notes.map(note => [note.title, note.message])),
    [["購入手続きを開きました", "商品、数量、住所、支払い方法を確認し、ご自身で注文を確定してください。"]], "notifications are Japanese");
  const shop = await run.open("https://www.mellojoyjapan.com/");
  await shop.waitForFunction(() => /接続済み/.test(document.querySelector("#mellojoy-quick-purchase-status")?.shadowRoot.textContent));
  assert.doesNotMatch(await badge(shop), /[A-Za-z]{3,}/, "the badge is Japanese");
  const popup = await run.open(run.base + "popup.html");
  await popup.locator('[data-product-code="Z095-2"]').waitFor();
  await popup.waitForTimeout(700);
  assert.equal(await popup.evaluate(() => document.documentElement.lang), "ja");
  assert.deepEqual(await leftovers(popup), [], "popup without leftover English");
  const control = await run.open(run.base + "control.html#runs");
  for (const section of ["runs", "schedule", "products", "notifications", "data", "advanced"]) {
    await control.evaluate(name => { location.hash = name; }, section);
    await control.waitForTimeout(500);
    assert.deepEqual(await leftovers(control), [], section + " without leftover English");
  }
  assert.match(await control.locator("#runDetail, [data-section=runs]").first().textContent(), /監視が停止しました（8秒間確認なし）/, "stored events are shown in Japanese");
  assert.equal((await run.read("runHistory"))[0].events[0].title, "Monitoring stalled – no check for 8 s", "the record itself stays English");

  // 2. The user picks English: every open page and the badge follow without a reload.
  await control.locator('label:has(input[name="uiLanguage"][value="en"])').click();
  await popup.waitForFunction(() => document.documentElement.lang === "en");
  await shop.waitForFunction(() => /Connected/.test(document.querySelector("#mellojoy-quick-purchase-status").shadowRoot.textContent));
  assert.equal(await run.read("uiLanguage"), "en");
  assert.match(await popup.title(), /Today/);
  for (const page of [popup, control]) {
    const text = await page.evaluate(() => [...document.querySelectorAll("h1, h2, h3, button, label, .hero, .nav, .muted, legend")]
      .filter(node => !node.closest("[data-no-i18n], .candidate, .purchase-progress-item, .language-switch, .priority-slot")).map(node => node.textContent).join("\n"));
    assert.doesNotMatch(text, /監視|設定|購入|商品/, "back to English everywhere");
  }
  assert.deepEqual(run.errors, []);
  await run.context.close();

  // 3. Still a Japanese browser: the choice stays English after a restart.
  run = await start("japanese", "ja-JP");
  await new Promise(resolve => setTimeout(resolve, 1000));
  assert.equal(await run.read("uiLanguage"), "en", "a restart does not overwrite the user's choice");
  const again = await run.open(run.base + "control.html");
  await again.waitForTimeout(500);
  assert.equal(await again.evaluate(() => document.documentElement.lang), "en");
  assert.equal(await again.locator('input[name="uiLanguage"][value="en"]').isChecked(), true);
  await run.context.close();

  // 4. Any other browser language starts in English, and Japanese can be chosen.
  run = await start("german", "de");
  assert.equal(await run.read("uiLanguage"), "en", "any other browser language picks English");
  const german = await run.open(run.base + "control.html");
  await german.waitForTimeout(500);
  await german.locator('label:has(input[name="uiLanguage"][value="ja"])').click();
  await german.waitForFunction(() => document.documentElement.lang === "ja" && document.title.endsWith("設定"));
  await run.context.close();
  console.log("i18n E2E: first choice, live switch, restart and Japanese pages OK");
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
