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

  const browserSession = await context.browser().newBrowserCDPSession();
  await browserSession.send("Target.setDiscoverTargets", { discover: true });
  const targetsBefore = await browserSession.send("Target.getTargets");
  const workerTarget = targetsBefore.targetInfos.find(target =>
    target.type === "service_worker" && target.url === firstWorker.url()
  );
  assert.ok(workerTarget, "Chrome DevTools must expose the MV3 Service Worker target");

  const waitForTarget = (eventName, predicate, timeoutMs = 20000) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      browserSession.off(eventName, listener);
      reject(new Error(`Timed out waiting for CDP ${eventName}`));
    }, timeoutMs);
    const listener = event => {
      if (!predicate(event)) return;
      clearTimeout(timer);
      browserSession.off(eventName, listener);
      resolve(event);
    };
    browserSession.on(eventName, listener);
  });

  const destroyedPromise = waitForTarget("Target.targetDestroyed", event =>
    event.targetId === workerTarget.targetId
  );
  const closed = await browserSession.send("Target.closeTarget", { targetId: workerTarget.targetId });
  assert.equal(closed.success, true, "the MV3 Service Worker target must be explicitly stopped");
  await destroyedPromise;

  const restartedTargetPromise = waitForTarget("Target.targetCreated", event =>
    event.targetInfo?.type === "service_worker" && event.targetInfo?.url === firstWorker.url()
  );
  await extensionPage.evaluate(() => {
    chrome.runtime.sendMessage({ type: "P1_2_WAKE_AFTER_RESTART" }).catch(() => {});
  });
  const restartedTarget = await restartedTargetPromise;
  assert.notEqual(restartedTarget.targetInfo.targetId, workerTarget.targetId,
    "restart must create a new Chrome Service Worker target");
  assert.equal(restartedTarget.targetInfo.url, firstWorker.url(),
    "the same extension worker entrypoint must restart");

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
  console.log("Verified: explicit Target.closeTarget, runtime-message wake, new worker instance, persisted Storage recovery.");
  console.log("Local extension only; no live store, cart, Checkout, order, payment, or Discord traffic.");
} finally {
  if (context) await context.close();
  fs.rmSync(extensionDir, { recursive: true, force: true });
  fs.rmSync(profileDir, { recursive: true, force: true });
}
