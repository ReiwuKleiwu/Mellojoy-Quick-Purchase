import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync("extension/detection-product-json-prefetch-utils.js", "utf8");
const context = vm.createContext({ Map, Set, Object, Number, String, Array, Boolean, RegExp });
vm.runInContext(source, context, { timeout: 1000 });
const utils = context.MellojoyDetectionProductJsonPrefetchUtils;
const parseHandle = value => {
  const url = new URL(value);
  if (url.origin !== "https://www.mellojoyjapan.com") return "";
  const match = url.pathname.match(/^\/products\/([^/]+)\/?$/);
  return match?.[1] || "";
};
const items = [
  { code: "Z071-1", url: "https://www.mellojoyjapan.com/products/series-z071", state: "available", available: true },
  { code: "Z071-2", url: "https://www.mellojoyjapan.com/products/series-z071", state: "available", available: true },
  { code: "A041", url: "https://www.mellojoyjapan.com/products/a041", state: "available", available: true },
  { code: "Z072-1", url: "https://www.mellojoyjapan.com/products/z072", state: "sold-out", available: false },
  { code: "Z072-2", url: "https://www.mellojoyjapan.com/products/z072", state: "unknown", available: false },
  { code: "A042", url: "https://evil.example/products/a042", state: "available", available: true },
  { code: "Z079-1", url: "https://www.mellojoyjapan.com/products/z079", state: "available", available: true, isProductPage: true }
];
const slots = [{ variantCode: "Z071-1" }, { variantCode: "Z071-2" }, { variantCode: "A041" }];
const tasks = utils.selectPostDetectionPrefetchTasks(items, slots, 1000, parseHandle);
assert.equal(tasks.length, 2, "最大3優先枠から公式URL・available=trueの候補だけを選ぶ");
assert.deepEqual(JSON.parse(JSON.stringify(tasks.map(item => item.code))), ["Z071-1", "A041"], "優先枠順を維持し、同一HandleのGETをdedupeする");
assert.ok(tasks.every(item => item.detectedAt === 1000), "検知時刻をタスクへ保持する");
assert.equal(utils.selectPostDetectionPrefetchTasks(items, slots, 0, parseHandle).length, 0,
  "検知時刻がない場合はprefetchしない");
assert.equal(utils.selectPostDetectionPrefetchTasks(items, slots, 1000, () => "").length, 0,
  "公式Handleを解決できない場合はprefetchしない");

const pending = { handle: "series-z071", detectedAt: 1000, startedAt: 1000, state: "pending" };
const complete = { ...pending, state: "completed" };
assert.equal(utils.canReusePostDetectionPrefetch(pending, "series-z071", 1000), true,
  "検知時刻以降に開始したpending requestだけhandoff可能");
assert.equal(utils.canReusePostDetectionPrefetch(complete, "series-z071", 1000), true,
  "検知後に取得完了したJSONはsession開始後も再利用可能");
assert.equal(utils.canReusePostDetectionPrefetch({ ...pending, startedAt: 999 }, "series-z071", 1000), false,
  "検知前に開始したGETはhandoffしない");
assert.equal(utils.canReusePostDetectionPrefetch({ ...pending, detectedAt: 900 }, "series-z071", 1000), false,
  "古い在庫検知に紐づくGETはhandoffしない");
assert.equal(utils.canReusePostDetectionPrefetch({ ...pending, handle: "other" }, "series-z071", 1000), false,
  "Handle不一致はhandoffしない");
assert.equal(utils.canReusePostDetectionPrefetch({
  handle: "series-z071", detectedAt: 1000, startedAt: 1200, state: "completed"
}, "series-z071", 1100), true,
  "同一Handleの別Variantも、その候補検知後に開始したrequestなら共有できる");
assert.equal(utils.canReusePostDetectionPrefetch({
  handle: "series-z071", detectedAt: 1000, startedAt: 1200, state: "completed"
}, "series-z071", 1300), false,
  "別Variantの検知後に開始していないrequestは共有しない");
assert.equal(utils.canReusePostDetectionPrefetch({ ...pending, state: "aborted" }, "series-z071", 1000), false,
  "aborted requestはhandoffしない");

console.log("Detection Product JSON prefetch tests: PASS");
console.log("selected priority-only / exact available state / official Handle / same-Handle dedupe / post-detection-only handoff verified offline.");
console.log("実ショップ通信・Cart・Checkout・注文・決済なし。");
