import fs from "node:fs";
import path from "node:path";

// Save bounded browser evidence after a failed offline-fixture Chromium extension E2E.
export async function saveE2EDiagnostics(context, directory) {
  const files = [];
  const errors = [];
  fs.mkdirSync(directory, { recursive: true });
  const pages = (context?.pages?.() || []).slice(0, 8);
  for (let index = 0; index < pages.length; index += 1) {
    const page = pages[index];
    if (page.isClosed()) continue;
    const screenshotPath = path.join(directory, "failure-page-" + String(index + 1).padStart(2, "0") + ".png");
    try {
      await page.screenshot({ path: screenshotPath, fullPage: true, animations: "disabled", timeout: 10000 });
      files.push(screenshotPath);
    } catch (error) { errors.push("screenshot page " + (index + 1) + ": " + String(error?.message || error)); }
  }
  const tracePath = path.join(directory, "trace.zip");
  try { await context.tracing.stop({ path: tracePath }); files.push(tracePath); }
  catch (error) { errors.push("trace: " + String(error?.message || error)); }
  return { files, errors };
}
