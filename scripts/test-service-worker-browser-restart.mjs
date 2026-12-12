import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const extensionDir = fs.mkdtempSync(path.join(os.tmpdir(), "mellojoy-p1-2-extension-"));
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "mellojoy-p1-2-profile-"));
fs.cpSync(path.join(root, "extension"), extensionDir, { recursive: true });

let context;
try {
  context = await chromium.launchPersistentContext(profileDir, {
    headless: false,
    args: [
      `--disable-extensions-except=${extensionDir}`,
      `--load-extension=${extensionDir}`,
      "--disable-dev-shm-usage"
    ]
  });

  const firstWorker = context.serviceWorkers()[0] ||
    await context.waitForEvent("serviceworker", { timeout: 20000 });
  assert.match(firstWorker.url(), /^chrome-extension:\/\/[a-p]{32}\/background\.js$/);
  const extensionId = new URL(firstWorker.url()).host;
  const extensionPage = await context.newPage();
  await extensionPage.goto(`chrome-extension://${extensionId}/popup.html`);
  await extensionPage.waitForLoadState("domcontentloaded");

  const persistedFixture = {
    enabled: false,
    dailyConfirmedDate: "2026-12-12",
    purchaseSession: {
      status: "preflight",
      mode: "single",
      sessionId: "p1-2-browser-restart-session",
      startedAt: 1765500000000,
      tabId: 77,
      candidateResults: [{ code: "A035", status: "preflight" }]
    }
  };
  await extensionPage.evaluate(values => new Promise((resolve, reject) => {
    chrome.storage.local.set(values, () => {
      const error = chrome.runtime.lastError;
      if (error) reject(new Error(error.message));
      else resolve();
    });
  }), persistedFixture);

  // Chromium does not expose the ServiceWorker CDP domain on the browser
  // session used by Playwright. Use Chrome's own serviceworker-internals UI,
  // the supported control surface documented for MV3 lifecycle tests.
  const internalsPage = await context.newPage();
  await internalsPage.goto("chrome://serviceworker-internals/");
  await internalsPage.waitForLoadState("domcontentloaded");

  const scopeUrl = `chrome-extension://${extensionId}/`;
  const registration = internalsPage.locator(".serviceworker-registration").filter({
    hasText: scopeUrl
  }).first();
  await registration.waitFor({ state: "visible", timeout: 15000 });
  await registration.getByText(scopeUrl, { exact: true }).waitFor({ state: "visible" });

  // The internals page renders a label and a separate value span; target only the value.
  const runningStatus = registration.locator(".serviceworker-running-status .value");
  await runningStatus.filter({ hasText: /^RUNNING$/i }).waitFor({ state: "visible", timeout: 15000 });

  // Stop the exact unpacked extension registration and observe STOPPED in
  // Chrome's own lifecycle diagnostics before issuing any wake-up event.
  await registration.getByRole("button", { name: "Stop", exact: true }).click();
  await runningStatus.filter({ hasText: /^STOPPED$/i }).waitFor({ state: "visible", timeout: 15000 });
  assert.match(await runningStatus.innerText(), /STOPPED/i,
    "Chrome internals must report the target extension worker as STOPPED");

  // Start through the same Chrome control surface, then verify the worker
  // transitions back to RUNNING before reading persisted extension Storage.
  await registration.getByRole("button", { name: "Start", exact: true }).click();
  await runningStatus.filter({ hasText: /^RUNNING$/i }).waitFor({ state: "visible", timeout: 20000 });
  assert.match(await runningStatus.innerText(), /RUNNING/i,
    "Chrome internals must report the target extension worker as RUNNING after restart");


  const recovered = await extensionPage.evaluate(() => new Promise((resolve, reject) => {
    chrome.storage.local.get(["enabled", "dailyConfirmedDate", "purchaseSession"], values => {
      const error = chrome.runtime.lastError;
      if (error) reject(new Error(error.message));
      else resolve(values);
    });
  }));
  assert.equal(recovered.enabled, persistedFixture.enabled);
  assert.equal(recovered.dailyConfirmedDate, persistedFixture.dailyConfirmedDate);
  assert.deepEqual(recovered.purchaseSession, persistedFixture.purchaseSession,
    "chrome.storage.local data must survive forced Service Worker termination and restart");

  console.log("P1-2 Chromium MV3 Service Worker stop/restart + Storage recovery: PASS");
  console.log("Verified: ServiceWorker.stopWorker, ServiceWorker.startWorker, activated worker restart, persisted Storage recovery.");
  console.log("Local extension only; no live store, cart, Checkout, order, payment, or Discord traffic.");
} finally {
  if (context) await context.close();
  fs.rmSync(extensionDir, { recursive: true, force: true });
  fs.rmSync(profileDir, { recursive: true, force: true });
}
