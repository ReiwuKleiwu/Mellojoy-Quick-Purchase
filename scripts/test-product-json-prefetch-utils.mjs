import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const context = vm.createContext({ Map, Number, Object, Array, String });
vm.runInContext(fs.readFileSync("extension/product-json-prefetch-utils.js", "utf8"), context);
const adopt = context.MellojoyProductJsonPrefetchUtils.adoptFreshCompletedPrefetches;
const product = { handle: "mellojoy-sample", variants: [{ id: 123, available: true }] };
const now = 20_000;
const source = new Map([
  ["fresh", { product, generation: 4, fetchedAt: now - 4_000, startedAt: now - 4_200, durationMs: 200 }],
  ["stale", { product, generation: 4, fetchedAt: now - 5_001, startedAt: now - 5_100, durationMs: 99 }],
  ["future", { product, generation: 4, fetchedAt: now + 1, startedAt: now, durationMs: 1 }],
  ["old-generation", { product, generation: 3, fetchedAt: now - 100, startedAt: now - 120, durationMs: 20 }],
  ["missing-product", { generation: 4, fetchedAt: now - 100 }],
  ["array-product", { product: [], generation: 4, fetchedAt: now - 100 }]
]);
const adopted = adopt(source, 4, 5, now, 5_000);
assert.deepEqual([...adopted.keys()], ["fresh"], "fresh completed record only is adopted");
assert.equal(adopted.get("fresh").generation, 5, "adopted record is scoped to the new batch generation");
assert.equal(adopted.get("fresh").fetchedAt, now - 4_000, "adoption does not refresh inventory timestamp");
assert.equal(adopted.get("fresh").product, product, "the exact official Product JSON object is reused");
assert.equal(source.get("fresh").generation, 4, "source cache is not mutated");
assert.equal(adopt(source, 4, 5, now, 0).size, 0, "zero freshness window rejects older data");
assert.equal(adopt(source, 5, 4, now, 5_000).size, 0, "generation must advance");
assert.equal(adopt([], 4, 5, now, 5_000).size, 0, "invalid cache input safely returns empty map");

const content = fs.readFileSync("extension/content.js", "utf8");
const preflight = fs.readFileSync("extension/batch-purchase-preflight-utils.js", "utf8");
assert.ok(content.includes("monitorRequestGate.invalidate()"), "monitor request gate still invalidates and aborts old requests");
assert.ok(content.includes("adoptFreshCompletedPrefetches("), "batch invalidation adopts only completed fresh prefetches");
assert.ok(content.includes("preserveFreshPrefetches: true"), "only START_BATCH_PURCHASE opts into completed prefetch adoption");
assert.ok(content.includes("cachedPrefetch?.generation === task.generation"), "late old-generation snapshot failure cannot delete an adopted new-generation cache entry");
assert.ok(preflight.includes("prefetched.generation === currentGeneration") &&
  preflight.includes("now - prefetched.fetchedAt <= INVENTORY_FRESHNESS_WINDOW_MS"),
  "purchase preflight reuses only current-generation Product JSON inside the existing freshness window");
console.log("Product JSON prefetch adoption tests passed: freshness / generation / immutable source / production wiring.");
