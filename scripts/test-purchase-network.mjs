import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const source = fs.readFileSync("extension/purchase-network-utils.js", "utf8");
const context = vm.createContext({ AbortController, setTimeout, clearTimeout, Promise, Error, TypeError, Number, Math, Set, Array, Object, String });
vm.runInContext(source, context, { timeout: 1000 });
const link = context.MellojoyPurchaseNetwork.linkAbortController;
const parent = new AbortController();
const child = link(parent.signal);
assert.equal(child.controller.signal.aborted, false, "親が生きていれば子も通信可能");
parent.abort();
assert.equal(child.controller.signal.aborted, true, "親の中断を子リクエストへ伝播する");
child.cleanup();
const alreadyAborted = new AbortController(); alreadyAborted.abort();
const lateChild = link(alreadyAborted.signal);
assert.equal(lateChild.controller.signal.aborted, true, "親が既に中断済みなら子も即時中断");
lateChild.cleanup();
const detachedParent = new AbortController();
const detachedChild = link(detachedParent.signal);
detachedChild.cleanup(); detachedParent.abort();
assert.equal(detachedChild.controller.signal.aborted, false, "cleanup後は親の中断を受け取らない");
console.log("購入通信キャンセルユーティリティ: PASS（親中断・事前中断・listener解除）");
console.log("オフライン実行: 実ショップ・カート・注文・決済には接続していません。");

let retryAttempts = 0;
const retryResult = await context.MellojoyPurchaseNetwork.fetchReadWithRetry(
  async () => ({ status: ++retryAttempts < 3 ? 404 : 200, ok: retryAttempts >= 3,
    url: "https://www.mellojoyjapan.com/products/retry-sample.js",
    body: { cancel: async () => {} }, json: async () => ({ handle: "retry-sample" }) }),
  "https://www.mellojoyjapan.com/products/retry-sample.js",
  { method: "GET" },
  { maxAttempts: 4, retryDelayMs: 1, retryableStatuses: [404] }
);
assert.equal(retryAttempts, 3, "公開直後の404は上限内で再取得し、200で成功できる");
assert.equal(retryResult.retryCount, 2);
assert.equal(retryResult.response.status, 200);
let exhaustedAttempts = 0;
const exhaustedResult = await context.MellojoyPurchaseNetwork.fetchReadWithRetry(
  async () => ({ status: (++exhaustedAttempts, 404), ok: false,
    url: "https://www.mellojoyjapan.com/products/retry-sample.js",
    body: { cancel: async () => {} } }),
  "https://www.mellojoyjapan.com/products/retry-sample.js",
  { method: "GET" },
  { maxAttempts: 4, retryDelayMs: 1, retryableStatuses: [404] }
);
assert.equal(exhaustedAttempts, 4, "404継続時も最大4回で止まり、無限再試行しない");
assert.equal(exhaustedResult.retryCount, 3);
assert.equal(exhaustedResult.response.status, 404);
console.log("Bounded Product JSON 404 retry tests: PASS");
