import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { saveE2EDiagnostics } from "./e2e-diagnostics.mjs";

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "mellojoy-e2e-diagnostics-test-"));
const screenshots = [];
let tracePath = "";
const pages = [
  { isClosed: () => false, async screenshot(options) { screenshots.push(options.path); fs.writeFileSync(options.path, "fixture screenshot"); } },
  { isClosed: () => false, async screenshot() { throw new Error("fixture screenshot failure"); } },
  { isClosed: () => true, async screenshot() { assert.fail("closed page must be skipped"); } }
];
const context = { pages: () => pages, tracing: { async stop(options) { tracePath = options.path; fs.writeFileSync(options.path, "fixture trace"); } } };
try {
  const result = await saveE2EDiagnostics(context, directory);
  assert.equal(screenshots.length, 1, "capture continues after one page screenshot fails");
  assert.equal(result.files.length, 2, "one screenshot and the trace are saved");
  assert.ok(fs.existsSync(screenshots[0]), "screenshot file exists");
  assert.ok(fs.existsSync(tracePath), "trace archive path is created");
  assert.equal(path.basename(tracePath), "trace.zip");
  assert.equal(result.errors.length, 1, "screenshot failure is reported without hiding trace capture");
  assert.match(result.errors[0], /fixture screenshot failure/);
  console.log("Playwright E2E diagnostics helper: PASS");
} finally { fs.rmSync(directory, { recursive: true, force: true }); }
