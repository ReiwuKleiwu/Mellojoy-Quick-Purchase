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
  const waitForVersion = (predicate, timeoutMs = 20000) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      browserSession.off("ServiceWorker.workerVersionUpdated", listener);
      reject(new Error("Timed out waiting for MV3 Service Worker version update"));
    }, timeoutMs);
    const listener = event => {
      const version = (event.versions || []).find(item =>
        item.scriptURL === firstWorker.url() && predicate(item)
      );
      if (!version) return;
      clearTimeout(timer);
      browserSession.off("ServiceWorker.workerVersionUpdated", listener);
      resolve(version);
    };
    browserSession.on("ServiceWorker.workerVersionUpdated", listener);
  });

  const initialVersionPromise = waitForVersion(version =>
    version.status === "activated" && version.runningStatus === "running"
  );
  await browserSession.send("ServiceWorker.enable");
  const initialVersion = await initialVersionPromise;
  assert.ok(initialVersion.versionId, "Chrome must expose the active MV3 Service Worker version");

  const stoppedVersionPromise = waitForVersion(version => version.runningStatus === "stopped");
  await browserSession.send("ServiceWorker.stopWorker", { versionId: initialVersion.versionId });
  const stoppedVersion = await stoppedVersionPromise;
  assert.equal(stoppedVersion.versionId, initialVersion.versionId,
    "the registered extension worker version must enter the stopped state");

  const restartedVersionPromise = waitForVersion(version =>
    version.versionId === initialVersion.versionId && version.runningStatus === "running"
  );
  await browserSession.send("ServiceWorker.startWorker", { scopeURL: `chrome-extension://${extensionId}/` });
  const restartedVersion = await restartedVersionPromise;
  assert.equal(restartedVersion.scriptURL, firstWorker.url(),
    "the same extension worker entrypoint must restart");
  assert.equal(restartedVersion.status, "activated");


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
