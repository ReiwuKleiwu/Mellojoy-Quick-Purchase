import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

function parseCsv(source) {
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') { field += '"'; index += 1; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") { row.push(field); field = ""; }
    else if (char === "\n") { row.push(field); if (row.some(value => value !== "")) rows.push(row); row = []; field = ""; }
    else if (char !== "\r") field += char;
  }
  if (quoted) throw new Error("CSV contains an unterminated quoted field");
  if (field !== "" || row.length) { row.push(field); if (row.some(value => value !== "")) rows.push(row); }
  const headers = rows.shift()?.map((value, index) => index === 0 ? value.replace(/^\uFEFF/, "") : value) || [];
  return rows.map(values => Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ""])));
}

const paths = process.argv.slice(2);
const inputs = paths.length ? paths : fs.readdirSync("review-upload")
  .filter(name => /^mellojoy-performance-.*\.csv$/i.test(name))
  .map(name => path.join("review-upload", name));
if (!inputs.length) {
  console.error("No Performance CSV files found. Pass one or more CSV paths.");
  process.exitCode = 2;
} else {
  const records = inputs.flatMap(file => parseCsv(fs.readFileSync(file, "utf8")));
  const sandbox = { globalThis: {} };
  vm.runInNewContext(fs.readFileSync("extension/purchase-flow-kpi-summary-utils.js", "utf8"), sandbox);
  const report = sandbox.globalThis.MellojoyPurchaseFlowKpiSummaryUtils.summarizeCheckoutArrivalRows(records);
  console.log(JSON.stringify({ files: inputs, ...report }, null, 2));
}
