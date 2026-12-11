import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync("extension/popup-series-storage-utils.js", "utf8");
const context = vm.createContext({});
vm.runInContext(source, context, { timeout: 1000 });
const utils = context.MellojoyPopupSeriesStorageUtils;
const state = {
  productSeries: [
    { code: "A001", name: "旧シリーズ名" },
    { code: "A002", name: "削除対象" }
  ]
};
const writes = [];
let refreshCount = 0;
const storage = {
  async get(key) {
    assert.equal(key, "productSeries");
    return { productSeries: state.productSeries.map(item => ({ ...item })) };
  },
  async set(value) {
    writes.push(value);
    Object.assign(state, value);
  }
};

// Preserve a series added after the popup rendered and before the rename action.
state.productSeries.push({ code: "A003", name: "後から追加されたシリーズ" });
const renamed = await utils.renameSeries({
  storage, entry: { code: "A001" }, name: "新シリーズ名",
  now: () => 123456,
  refreshPopup: async () => { refreshCount += 1; }
});
assert.deepEqual(JSON.parse(JSON.stringify(renamed)), { ok: true, updatedCount: 1 });
assert.equal(state.productSeries.find(item => item.code === "A001").name, "新シリーズ名");
assert.equal(state.productSeries.find(item => item.code === "A001").updatedAt, 123456);
assert.ok(state.productSeries.some(item => item.code === "A003"), "最新の別シリーズを上書きしない");
assert.equal(writes.length, 1);

const removed = await utils.removeSeries({
  storage, entry: { code: "A002" },
  refreshPopup: async () => { refreshCount += 1; }
});
assert.deepEqual(JSON.parse(JSON.stringify(removed)), { ok: true, removedCount: 1 });
assert.deepEqual(state.productSeries.map(item => item.code), ["A001", "A003"]);
assert.equal(writes.length, 2);
assert.equal(refreshCount, 2);

const beforeNoMatch = writes.length;
const noMatch = await utils.removeSeries({ storage, entry: { code: "MISSING" } });
assert.deepEqual(JSON.parse(JSON.stringify(noMatch)), { ok: true, removedCount: 0 });
assert.equal(writes.length, beforeNoMatch, "存在しないシリーズ削除ではStorageを書き換えない");

await Promise.all([
  utils.renameSeries({ storage, entry: { code: "A001" }, name: "同時編集名", now: () => 222 }),
  utils.removeSeries({ storage, entry: { code: "A003" } })
]);
assert.equal(state.productSeries.find(item => item.code === "A001").name, "同時編集名",
  "同時削除がシリーズ名更新を上書きしない");
assert.ok(!state.productSeries.some(item => item.code === "A003"),
  "同時シリーズ削除も反映する");

const popupSource = fs.readFileSync("extension/popup.js", "utf8");
const renderStart = popupSource.indexOf("function renderProductSeries(");
const renderEnd = popupSource.indexOf("async function updateDiscoveryResolution(", renderStart);
assert.ok(renderStart >= 0 && renderEnd > renderStart, "シリーズ描画関数を特定できる");
const renderSource = popupSource.slice(renderStart, renderEnd);
assert.ok(!renderSource.includes("chrome.storage.local.set"), "シリーズ描画callbackに直接Storage writeを置かない");
assert.ok(renderSource.includes("MellojoyPopupSeriesStorageUtils.renameSeries"));
assert.ok(renderSource.includes("MellojoyPopupSeriesStorageUtils.removeSeries"));
console.log("Popup series Storage orchestration test: PASS");
