import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { saveE2EDiagnostics } from "./e2e-diagnostics.mjs";

// Exercise the real Playwright Trace and screenshot APIs with a local-only page.
const realDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "mellojoy-e2e-real-trace-test-"));
let browser;
try {
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  await context.tracing.start({ screenshots: true, snapshots: true, sources: true });
  const page = await context.newPage();
  await page.setContent("<!doctype html><html><body><main>Local E2E diagnostic fixture</main></body></html>");
  const result = await saveE2EDiagnostics(context, realDirectory);
  const screenshotPath = result.files.find(file => file.endsWith(".png"));
  const tracePath = result.files.find(file => file.endsWith(".zip"));
  assert.ok(screenshotPath && fs.statSync(screenshotPath).size > 8, "real Playwright screenshot is saved");
  assert.deepEqual([...fs.readFileSync(screenshotPath).subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], "screenshot is a valid PNG");
  assert.ok(tracePath && fs.statSync(tracePath).size > 100, "real Playwright Trace archive is saved");
  assert.deepEqual([...fs.readFileSync(tracePath).subarray(0, 2)], [80, 75], "Trace output is a ZIP archive");
  assert.equal(result.errors.length, 0, "real Playwright diagnostics complete without capture errors");
  await context.close();
  console.log("Playwright real screenshot and Trace archive: PASS");
} finally { if (browser) await browser.close(); fs.rmSync(realDirectory, { recursive: true, force: true }); }

// Verify that one screenshot failure does not prevent other screenshots or Trace saving.
const directory = fs.mkdtempSync(path.join(os.tmpdir(), "mellojoy-e2e-diagnostics-test-"));
const screenshots = [];
let tracePath = "";
let touchedBeyondLimit = false;
const pages = Array.from({ length: 10 }, (_, index) => ({
  isClosed: () => index === 2,
  async screenshot(options) {
    if (index >= 8) touchedBeyondLimit = true;
    if (index === 1) throw new Error("fixture screenshot failure");
    screenshots.push(options.path); fs.writeFileSync(options.path, "fixture screenshot");
  }
}));
const fakeContext = { pages: () => pages, tracing: { async stop(options) { tracePath = options.path; fs.writeFileSync(options.path, "fixture trace"); } } };
try {
  const result = await saveE2EDiagnostics(fakeContext, directory);
  assert.equal(screenshots.length, 6, "capture continues after one page fails and skips closed pages");
  assert.equal(touchedBeyondLimit, false, "screenshot capture is capped at eight pages");
  assert.equal(result.files.length, 7, "six screenshots and the trace are saved");
  assert.ok(fs.existsSync(tracePath), "trace saving continues after screenshot failure");
  assert.equal(path.basename(tracePath), "trace.zip");
  assert.equal(result.errors.length, 1, "screenshot failure is reported without hiding Trace capture");
  assert.match(result.errors[0], /fixture screenshot failure/);
  console.log("Playwright E2E diagnostics failure-isolation fixture: PASS");
} finally { fs.rmSync(directory, { recursive: true, force: true }); }
