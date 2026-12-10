import { execFileSync, spawnSync } from "node:child_process";
import assert from "node:assert/strict";

const tracked = execFileSync("git", ["ls-files", "-z"], { encoding: "buffer" })
  .toString("utf8")
  .split("\0")
  .filter(Boolean);
const sources = tracked.filter(file => /\.(?:js|mjs)$/i.test(file) &&
  !file.startsWith("node_modules/") && !file.startsWith(".git/"));
assert.ok(sources.length > 0, "Git管理下のJavaScript / MJSファイルが見つかること");

const failures = [];
for (const file of sources) {
  const result = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
  if (result.error || result.status !== 0) {
    failures.push({ file, error: result.error?.message || result.stderr || result.stdout || "node --check failed" });
  }
}
if (failures.length) {
  for (const failure of failures) {
    process.stderr.write(`[syntax] ${failure.file}\n${failure.error}\n`);
  }
  process.exitCode = 1;
} else {
  process.stdout.write(`JavaScript syntax OK: ${sources.length} tracked .js/.mjs files\n`);
}
