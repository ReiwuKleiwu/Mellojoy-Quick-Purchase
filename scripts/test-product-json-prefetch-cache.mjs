import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const utility = fs.readFileSync("extension/product-json-prefetch-cache-utils.js", "utf8");
const content = fs.readFileSync("extension/content.js", "utf8");
const preflight = fs.readFileSync("extension/batch-purchase-preflight-utils.js", "utf8");
const context = vm.createContext({ Map, Number, Object });
vm.runInContext(utility, context, { timeout: 1000 });
const retag = context.MellojoyProductJsonPrefetchCacheUtils.retagFreshEntries;
const prioritize = context.MellojoyProductJsonPrefetchCacheUtils.prioritizeSnapshotTasks;
const prioritized = prioritize([
  { productCode: "A035", id: "unselected" },
  { productCode: "Z002-1", id: "third" },
  { productCode: "A032", id: "first" },
  { productCode: "A042", id: "second" },
  { productCode: "A041", id: "unselected-2" }
], ["A032", { groupCode: "A042", variantCode: "A042" }, "Z002-1"]);
assert.deepEqual(JSON.parse(JSON.stringify(prioritized.map(item => [item.id, item.priorityRank]))), [
  ["first", 1], ["second", 2], ["third", 3], ["unselected", null], ["unselected-2", null]
], "希望登録済みの第1〜第3希望を先に先読みし、その他は元の順序を保つ");
assert.deepEqual(JSON.parse(JSON.stringify(prioritize([{ productCode: "A035" }, { productCode: "A032" }], []).map(x => x.productCode))),
  ["A035", "A032"], "希望枠が空なら従来順を維持する");
const product = { handle: "fresh-product", variants: [{ id: 123, available: true }] };
const cache = new Map([
  ["fresh", { product, generation: 7, startedAt: 1000, fetchedAt: 6000, durationMs: 20 }],
  ["stale", { product: { handle: "stale" }, generation: 7, fetchedAt: 1000 }],
  ["wrong-generation", { product: { handle: "old" }, generation: 6, fetchedAt: 6000 }],
  ["future", { product: { handle: "future" }, generation: 7, fetchedAt: 7001 }],
  ["missing-product", { generation: 7, fetchedAt: 6000 }]
]);
const retained = retag(cache, 7, 8, 7000, 5000);
assert.equal(retained, 1, "鮮度5秒以内・同一旧generation・完全な商品JSONだけを保持");
assert.equal(cache.size, 1, "古い・世代不一致・未来時刻・商品欠落entryを削除");
assert.equal(cache.get("fresh").generation, 8, "保持entryを新generationへ引き継ぐ");
assert.equal(cache.get("fresh").product, product, "Product JSON object自体は複製・変更しない");
assert.equal(cache.get("fresh").fetchedAt, 6000, "在庫確認時刻を更新せず保持");

const staleOnly = new Map([["old", { product: {}, generation: 8, fetchedAt: 1000 }]]);
assert.equal(retag(staleOnly, 8, 9, 7000, 5000), 0, "5秒を超えたデータは再利用しない");
assert.equal(staleOnly.size, 0);
const invalidWindow = new Map([["x", { product: {}, generation: 1, fetchedAt: 10 }]]);
assert.equal(retag(invalidWindow, 1, 2, 10, -1), 0, "不正な鮮度windowでは全件破棄");

const invalidateStart = content.indexOf("function invalidateMonitorRequests(options = {})");
const invalidateEnd = content.indexOf("\n  function visible(", invalidateStart);
const invalidateBody = content.slice(invalidateStart, invalidateEnd);
assert.ok(invalidateBody.includes("monitorRequestGate.invalidate({ preserveRequests })"),
  "監視通信の世代無効化を継続する");
assert.ok(!content.includes('if (message?.type === "START_PURCHASE"') &&
  content.includes('if (message?.type === "START_BATCH_PURCHASE"'),
  "旧単品購入経路を持たず、一括購入経路だけを保持する");
const batchStart = content.indexOf('if (message?.type === "START_BATCH_PURCHASE"');
const checkoutStart = content.indexOf('if (message?.type === "GO_TO_CHECKOUT"', batchStart);
assert.ok(batchStart >= 0 && checkoutStart > batchStart &&
  content.slice(batchStart, checkoutStart).includes("preparePostDetectionProductJsonHandoff") &&
  content.slice(batchStart, checkoutStart).includes("invalidateMonitorRequests({ preservePostDetectionProductJsonByHandle: postDetectionHandoff })") &&
  !content.slice(batchStart, checkoutStart).includes("preserveFreshProductJson"),
  "一括購入開始時はfirst-seen cacheを無効化し、専用post-detection requestだけを引き継ぐ");
assert.ok(preflight.includes("postDetectionProductJsonByHandle?.get(handle)") &&
  preflight.includes("requestStartedWallAt >= detectedAt") &&
  preflight.includes("fetchedAt >= detectedAt") &&
  !preflight.includes("recentProductJsonByHandle.get(handle)") &&
  !preflight.includes("inFlightProductJsonByHandle?.get(handle)") &&
  preflight.includes("loadProductJson(handle, code, inventoryDetectedAt)"),
  "購入前照合は検知後に開始した新しいProduct JSONのみを再利用し、検知前cacheは使わない");
const saveAt = content.indexOf('const saved = await chrome.runtime.sendMessage({ type: "PRODUCT_JSON_SNAPSHOT"');
const cacheAt = content.indexOf("recentProductJsonByHandle.set(task.handle");
assert.ok(saveAt >= 0 && cacheAt > saveAt, "snapshot保存確認後にだけ購入再利用cacheへ登録");
assert.ok(content.indexOf("if (!isProductJsonSnapshotRequestCurrent(entry))", saveAt) < cacheAt &&
  content.includes("!request.isInvalidated() && !request.controller.signal.aborted"),
  "所有権を失ったcallbackやAbort後のcallbackはcacheを再登録しない");
console.log("Product JSON prefetch cache handoff tests: PASS");
console.log("freshness / generation / completed-save gate / default invalidation verified offline.");

assert.ok(content.includes("prioritizeSnapshotTasks(events, prioritySlots)") &&
  content.includes("event.priorityRank"), "first-seen Product JSON先読みを希望順位で並べ替える");
assert.ok(content.includes("productJsonPrefetchQueueWaitMs") &&
  content.includes("productJsonPrefetchFirstSeenToStartMs") &&
  content.includes("productJsonPrefetchPriorityRank"), "先読み待ち時間・初回検知から開始まで・優先順位を記録する");

assert.ok(content.includes('chrome.storage.local.get(["enabled", "monitorStart", "monitorEnd", "replenishTime", "purchaseSession", "detectionOnlyMode", "directBuyEnabled", "prioritySlots"])') &&
  content.includes('"detectionOnlyMode", "directBuyEnabled", "prioritySlots"'),
  "Priority slots are refreshed from both the initial storage read and storage change events");
assert.ok(content.includes('else if (key === "prioritySlots") pumpProductJsonSnapshotQueue()') &&
  content.includes("else monitorConfigurationChanged = true"),
  "希望枠の順位変更だけで進行中のProduct JSON先読みをAbortせず、未開始queueだけ再順位付けする");
assert.ok(content.includes("prioritizeSnapshotTasks(snapshotCaptureQueue, monitorControl.getState().prioritySlots || [])"),
  "購入優先枠が変わった場合も未開始の先読みqueueを最新順位で並べ替える");
assert.ok(content.includes('else if (key === "prioritySlots") pumpProductJsonSnapshotQueue()'),
  "優先枠変更時に未開始queueを再順位付けし、空きslotをすぐ利用する");
