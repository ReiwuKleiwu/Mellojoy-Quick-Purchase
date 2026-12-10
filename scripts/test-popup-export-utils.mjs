import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync("extension/popup-export-utils.js", "utf8");
const sandbox = {};
vm.runInNewContext(source, sandbox);
const utils = sandbox.MellojoyPopupExportUtils;
assert.ok(utils, "Popup export utility is exposed");
assert.equal(utils.quoteCsvCell('a,"b"'), '"a,""b"""');
assert.equal(utils.quoteCsvCell(null), '""');

const performanceCsv = utils.buildPerformanceCsv([{
  at: 0,
  metrics: { source: "page,comparison", status: "ready", reason: 'say "hello"', cartQuantity: 2,
    checkoutNavigationDispatchMs: 0, checkoutRequestToArrivalMs: null, queueWaitMs: 0, navigationTtfbMs: 0 }
}]);
assert.ok(performanceCsv.startsWith("\uFEFF"));
const performanceRows = performanceCsv.slice(1).split("\r\n");
assert.ok(performanceRows[0].startsWith("at,timestamp,source,status,"));
assert.ok(performanceRows[0].includes("checkoutNavigationDispatchMs") && performanceRows[0].includes("checkoutRequestToArrivalMs") && performanceRows[0].includes("queueWaitMs") && performanceRows[0].includes("navigationTtfbMs"), "Checkout計測値をCSVへ出力する");
const checkoutColumns = performanceRows[0].split(",");
const checkoutValues = performanceRows[1].split(",");
assert.equal(checkoutValues[checkoutColumns.indexOf("checkoutNavigationDispatchMs")], '"0"', "実測0msをCSVに出力する");
assert.equal(checkoutValues[checkoutColumns.indexOf("checkoutRequestToArrivalMs")], '""', "未計測nullをCSVの空欄にする");
assert.equal(checkoutValues[checkoutColumns.indexOf("queueWaitMs")], '"0"', "実測待機0msをCSVに出力する");
assert.equal(checkoutValues[checkoutColumns.indexOf("navigationTtfbMs")], '"0"', "実測TTFB 0msをCSVに出力する");
assert.ok(performanceRows[1].startsWith('"1970-01-01T00:00:00.000Z","0","page,comparison","ready",'));
assert.ok(performanceRows[1].includes('"say ""hello"""'));
assert.ok(performanceRows[1].includes(',"2",'));
assert.equal(utils.buildPerformanceCsv([]), "\uFEFF" + performanceRows[0]);

const auditCsv = utils.buildProductJsonAuditCsv([{
  code: "A001", name: "Name, with comma", classification: "proceedable",
  reason: 'reason "quoted"', availability: "available", matchMode: "variant-id",
  productTitle: "Product", handle: "product-handle", variantId: 123, sku: "A001", variantTitle: "Blue"
}, { code: "A002" }]);
assert.ok(auditCsv.startsWith("\uFEFF"));
const auditRows = auditCsv.slice(1).split("\r\n");
assert.equal(auditRows[0], "code,name,classification,reason,availability,matchMode,productTitle,handle,variantId,sku,variantTitle");
assert.equal(auditRows[1], '"A001","Name, with comma","proceedable","reason ""quoted""","available","variant-id","Product","product-handle","123","A001","Blue"');
assert.equal(auditRows[2], '"A002","","","","","","","","","",""');
assert.equal(utils.buildProductJsonAuditCsv([]), "\uFEFF" + auditRows[0]);
process.stdout.write("Popup CSV export utility tests passed\n");
