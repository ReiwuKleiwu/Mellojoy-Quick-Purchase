import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { saveE2EDiagnostics } from "./e2e-diagnostics.mjs";

const configuredDirectory = process.env.PLAYWRIGHT_DIAGNOSTICS_DIR;
const ownsDirectory = !configuredDirectory;
const directory = configuredDirectory || fs.mkdtempSync(path.join(os.tmpdir(), "mellojoy-e2e-artifact-"));
fs.rmSync(directory, { recursive: true, force: true });
fs.mkdirSync(directory, { recursive: true });

let browser;
try {
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  await context.tracing.start({ screenshots: true, snapshots: true, sources: true });
  const page = await context.newPage();
  await page.route("**/*", route => {
    const url = route.request().url();
    if (url.startsWith("about:") || url.startsWith("data:")) return route.continue();
    return route.abort("blockedbyclient");
  });
  await page.setContent("<!doctype html><html><head><meta charset=\"utf-8\"><title>Offline E2E diagnostic fixture</title></head><body><main><h1>Offline E2E diagnostic fixture</h1><p>Artifact upload verification only. No shop or external requests.</p></main></body></html>");

  const result = await saveE2EDiagnostics(context, directory);
  assert.equal(result.errors.length, 0, "diagnostic capture has no errors");
  assert.equal(result.files.length, 2, "one screenshot and one Trace are captured");

  const screenshotPath = result.files.find(file => file.endsWith(".png"));
  const tracePath = result.files.find(file => file.endsWith(".zip"));
  assert.ok(screenshotPath && fs.statSync(screenshotPath).size > 8, "screenshot exists and is non-empty");
  assert.deepEqual([...fs.readFileSync(screenshotPath).subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], "screenshot is a valid PNG");
  assert.ok(tracePath && fs.statSync(tracePath).size > 100, "Trace archive exists and is non-empty");
  assert.deepEqual([...fs.readFileSync(tracePath).subarray(0, 4)], [80, 75, 3, 4], "Trace output is a ZIP archive");

  const files = [screenshotPath, tracePath].map(file => ({
    name: path.basename(file),
    sizeBytes: fs.statSync(file).size,
    sha256: crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex")
  }));
  fs.writeFileSync(path.join(directory, "artifact-manifest.json"), JSON.stringify({
    fixture: "offline-playwright-diagnostics",
    externalRequestsAllowed: false,
    files
  }, null, 2) + "\n");
  console.log("Offline Playwright diagnostic artifact fixture: PASS");
  console.log(JSON.stringify(files));

  if (process.env.E2E_DIAGNOSTICS_FIXTURE_FORCE_FAILURE === "1") {
    console.error("INTENTIONAL ISOLATED FIXTURE FAILURE: exercising failure-only artifact upload; no live E2E was run.");
    process.exitCode = 23;
  }
  await context.close();
} finally {
  if (browser) await browser.close();
  if (ownsDirectory) fs.rmSync(directory, { recursive: true, force: true });
}
