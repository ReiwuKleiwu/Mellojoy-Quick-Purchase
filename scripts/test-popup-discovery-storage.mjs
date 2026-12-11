import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync("extension/popup-discovery-storage-utils.js", "utf8");
const context = vm.createContext({});
vm.runInContext(source, context, { timeout: 1000 });
const utils = context.MellojoyPopupDiscoveryStorageUtils;
const target = { code: "A001", url: "https://www.mellojoyjapan.com/products/a001" };
const other = { code: "A002", url: "https://www.mellojoyjapan.com/products/a002" };
const state = {
  discoveredProducts: [target, other],
  deletedDiscoveries: ["OLD|https://www.mellojoyjapan.com/products/old"]
};
const writes = [];
const storage = {
  async get(keys) {
    return {
      discoveredProducts: state.discoveredProducts.map(item => ({ ...item })),
      deletedDiscoveries: [...state.deletedDiscoveries]
    };
  },
  async set(value) {
    writes.push(value);
    Object.assign(state, value);
  }
};

// A new discovery can arrive after the popup was rendered. The storage utility must read and preserve it.
const late = { code: "A003", url: "https://www.mellojoyjapan.com/products/a003" };
state.discoveredProducts.push(late);
const removed = await utils.removeDiscovery({ storage, item: target });
assert.deepEqual(JSON.parse(JSON.stringify(removed)), { ok: true, removedCount: 1 });
assert.deepEqual(state.discoveredProducts.map(item => item.code), ["A002", "A003"]);
assert.ok(state.deletedDiscoveries.includes(utils.discoveryKey(target)));
assert.equal(writes.length, 1, "削除と再検出抑止tombstoneを1回のStorage writeで保存する");

// The resolution update also reads the current list, preserving candidates added after an earlier render.
const later = { code: "A004", url: "https://www.mellojoyjapan.com/products/a004" };
state.discoveredProducts.push(later);
const updated = await utils.updateResolution({
  storage, item: other, resolution: "hold", now: () => 123456
});
assert.deepEqual(JSON.parse(JSON.stringify(updated)), { ok: true, updatedCount: 1 });
assert.equal(state.discoveredProducts.find(item => item.code === "A002").resolution, "hold");
assert.equal(state.discoveredProducts.find(item => item.code === "A002").resolvedAt, 123456);
assert.ok(state.discoveredProducts.some(item => item.code === "A003"), "別の最新候補を維持する");
assert.ok(state.discoveredProducts.some(item => item.code === "A004"), "更新直前に追加された候補を維持する");
assert.equal(writes.length, 2);

const beforeNoMatch = writes.length;
const noMatch = await utils.updateResolution({
  storage, item: { code: "MISSING", url: "https://www.mellojoyjapan.com/products/missing" },
  resolution: "ignored", now: () => 999
});
assert.deepEqual(JSON.parse(JSON.stringify(noMatch)), { ok: true, updatedCount: 0 });
assert.equal(writes.length, beforeNoMatch, "対象候補がなければ不要なStorage writeを行わない");

await Promise.all([
  utils.removeDiscovery({ storage, item: late }),
  utils.updateResolution({ storage, item: later, resolution: "ignored", now: () => 654321 })
]);
assert.ok(state.deletedDiscoveries.includes(utils.discoveryKey(late)),
  "同時候補更新で削除tombstoneを失わない");
assert.equal(state.discoveredProducts.find(item => item.code === "A004").resolution, "ignored",
  "同時候補削除で別候補のresolution更新を失わない");
assert.equal(state.discoveredProducts.find(item => item.code === "A004").resolvedAt, 654321);

const popupSource = fs.readFileSync("extension/popup.js", "utf8");
assert.ok(popupSource.includes("MellojoyPopupDiscoveryStorageUtils.removeDiscovery"),
  "削除・登録済み処理をStorage utilityへ委譲する");
assert.ok(popupSource.includes("MellojoyPopupDiscoveryStorageUtils.updateResolution"),
  "保留状態更新をStorage utilityへ委譲する");
console.log("Popup discovery Storage orchestration test: PASS");
