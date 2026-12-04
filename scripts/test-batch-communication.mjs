import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const source = fs.readFileSync("extension/content.js", "utf8");
const start = source.indexOf("function buildBatchCartPayload(");
const end = source.indexOf("\n  chrome.runtime.onMessage.addListener", start);
assert.ok(start >= 0 && end > start, "一括購入関数群を本番コードから抽出できる");
const executable = "let purchaseBusy = false;\n" + source.slice(start, end) + "\nglobalThis.__runBatch = startBatchPurchase;";

const candidates = [
  { code: "Z071-6", name: "Sakura Series", variantName: "Sakura", url: "https://www.mellojoyjapan.com/products/sakura-a" },
  { code: "A041", name: "Donut Series", variantName: "Cream", url: "https://www.mellojoyjapan.com/products/donut-b" }
];

function makeProduct(candidate, index) {
  return {
    title: candidate.name,
    variants: [{
      id: 9000 + index,
      sku: candidate.code,
      available: true,
      title: candidate.variantName,
      options: [candidate.variantName]
    }]
  };
}

async function runScenario(name, options = {}) {
  const calls = [];
  const messages = [];
  const navigationCalls = [];
  let currentHref = "https://www.mellojoyjapan.com" + (options.pathname || "/");
  const mockLocation = {
    origin: "https://www.mellojoyjapan.com",
    pathname: options.pathname || "/",
    assign: url => navigationCalls.push({ method: "assign", url }),
    replace: url => navigationCalls.push({ method: "replace", url })
  };
  Object.defineProperty(mockLocation, "href", {
    get: () => currentHref,
    set: url => { navigationCalls.push({ method: "href", url }); currentHref = url; }
  });
  let activeProducts = 0;
  let maxActiveProducts = 0;
  let postCount = 0;

  const context = vm.createContext({
    stateCache: { detectionOnlyMode: false },
    window: { Shopify: { routes: { root: "/" } } },
    location: mockLocation,
    performance: { now: () => Date.now() },
    AbortController,
    URL,
    JSON,
    String,
    Number,
    Set,
    Map,
    Array,
    Error,
    Promise,
    Date,
    setTimeout,
    clearTimeout,
    fetch: async (input, init = {}) => {
      const url = String(input);
      calls.push({ url, method: init.method || "GET", body: init.body });
      if (url.endsWith("/cart.js") && (init.method || "GET") === "GET") {
        const cart = options.baselineCart || { item_count: 0, items: [] };
        return {
          ok: true, status: 200, url: new URL(url, "https://www.mellojoyjapan.com/").href,
          json: async () => cart
        };
      }
      if (url.includes("/products/") && url.endsWith(".js")) {
        activeProducts++;
        maxActiveProducts = Math.max(maxActiveProducts, activeProducts);
        await new Promise(resolve => setTimeout(resolve, 12));
        activeProducts--;
        const candidate = candidates.find(item => url.includes(item.url.split("/").pop()));
        const index = candidates.indexOf(candidate);
        if (!candidate) throw new Error("unexpected product URL: " + url);
        if (options.productFailureFor === candidate.code) throw new Error("mock product API failure");
        const product = makeProduct(candidate, index);
        if (options.unavailableAll || options.unavailableFor === candidate.code) {
          product.variants[0].available = false;
        }
        return {
          ok: true, status: 200, url: new URL(url, "https://www.mellojoyjapan.com/").href,
          json: async () => product
        };
      }
      if (url.endsWith("/cart/add.js") && init.method === "POST") {
        postCount++;
        if (options.postFailure === "timeout") throw new Error("mock network timeout");
        if (options.postFailure === "422") {
          return {
            ok: false, status: 422, url: new URL(url, "https://www.mellojoyjapan.com/").href,
            json: async () => ({ description: "Insufficient inventory" })
          };
        }
        const payload = JSON.parse(init.body);
        if (options.postFailure === "partial") {
          return {
            ok: true, status: 200, url: new URL(url, "https://www.mellojoyjapan.com/").href,
            json: async () => ({ items: payload.items.slice(0, 1) })
          };
        }
        if (options.postFailure === "malformed") {
          return {
            ok: true, status: 200, url: new URL(url, "https://www.mellojoyjapan.com/").href,
            json: async () => ({ unexpected: true })
          };
        }
        return {
          ok: true, status: 200, url: new URL(url, "https://www.mellojoyjapan.com/").href,
          json: async () => ({ items: payload.items })
        };
      }
      throw new Error("unexpected request: " + init.method + " " + url);
    },
    chrome: {
      runtime: {
        sendMessage: message => {
          messages.push(message);
          return Promise.resolve({ ok: true });
        },
        onMessage: { addListener() {} }
      },
      tabs: {
        update: async (tabId, properties) => navigationCalls.push({ method: "tabs.update", tabId, properties }),
        create: async properties => navigationCalls.push({ method: "tabs.create", properties })
      }
    }
  });
  vm.runInContext(executable, context, { timeout: 2000 });

  if (options.concurrentStart) {
    await Promise.all([
      context.__runBatch(candidates),
      context.__runBatch(candidates)
    ]);
  } else {
    await context.__runBatch(candidates);
  }

  const result = messages.find(message => message.type === "PURCHASE_RESULT");
  assert.ok(result, name + ": PURCHASE_RESULTを通知する");
  return { calls, messages, result, postCount, maxActiveProducts, navigationCalls };
}

const success = await runScenario("success");
assert.equal(success.postCount, 1, "成功時は一括追加POSTを1回だけ送る: " + JSON.stringify(success.result) + " calls=" + JSON.stringify(success.calls));
assert.equal(success.maxActiveProducts, 2, "商品JSONを並列取得する");
const addCall = success.calls.find(call => call.url.endsWith("/cart/add.js"));
assert.ok(addCall, "一括追加APIを呼び出す");
assert.deepEqual(JSON.parse(addCall.body), {
  items: [{ id: 9000, quantity: 1 }, { id: 9001, quantity: 1 }]
}, "複数商品を1回のPOSTにまとめ、数量1に固定する");
assert.equal(success.result.status, "cart-added", "追加後はカート照合へ進める");
assert.equal(success.result.metrics.cartAddStatus, 200, "成功HTTPステータスを記録する");
assert.equal(success.navigationCalls.length, 0, "商品ページへの遷移・タブ作成・URL変更を一切行わない");
assert.deepEqual(
  success.calls.filter(call => call.url.includes("/products/") && call.url.endsWith(".js")).map(call => new URL(call.url, "https://www.mellojoyjapan.com").pathname),
  ["/products/sakura-a.js", "/products/donut-b.js"],
  "商品ページHTMLではなくProduct JSONだけを取得する"
);
assert.equal(success.calls.some(call => call.url.includes("/products/") && !call.url.endsWith(".js")),
  false, "商品ページ本体へのGETを行わない");
assert.equal(success.calls[0].url.endsWith("/cart.js"), true, "商品JSON取得より先に既存カートを確認する");

const nonHomepage = await runScenario("non-homepage source", { pathname: "/products/sakura-a" });
assert.equal(nonHomepage.result.status, "stopped", "商品ページ上からの一括API購入開始を拒否する");
assert.equal(nonHomepage.calls.length, 0, "トップページ以外ではカート・商品APIへ通信しない");
assert.equal(nonHomepage.postCount, 0, "トップページ以外ではカート追加しない");
assert.equal(nonHomepage.navigationCalls.length, 0, "不正な開始元でもページ遷移しない");

const rejected = await runScenario("HTTP 422", { postFailure: "422" });
assert.equal(rejected.postCount, 1, "422でもPOSTを再送しない");
assert.equal(rejected.result.status, "cart-added", "422後も実カート照合へ進める");
assert.equal(rejected.result.metrics.cartAddStatus, 422, "422を記録する");
assert.match(rejected.result.metrics.cartAddError, /Insufficient inventory/, "422の理由を記録する");

const timeout = await runScenario("POST timeout", { postFailure: "timeout" });
assert.equal(timeout.postCount, 1, "応答不明のタイムアウト後にPOSTを再送しない");
assert.equal(timeout.result.status, "cart-added", "タイムアウト後もカート照合へ進める");
assert.equal(timeout.result.metrics.cartAddStatus, 0, "応答不明のHTTPステータスは0として記録する");
assert.match(timeout.result.metrics.cartAddError, /mock network timeout/, "タイムアウト理由を記録する");

const concurrent = await runScenario("concurrent start", { concurrentStart: true });
assert.equal(concurrent.postCount, 1, "同時に開始要求が来てもPOSTは1回だけ");
assert.equal(concurrent.result.status, "cart-added", "同時開始でも処理を完了する");


const occupiedCart = await runScenario("occupied baseline cart", {
  baselineCart: { item_count: 1, items: [{ sku: "OTHER", quantity: 1 }] }
});
assert.equal(occupiedCart.result.status, "stopped", "購入前カートに商品があれば停止する");
assert.equal(occupiedCart.postCount, 0, "既存カートがある場合は追加POSTしない");
assert.equal(occupiedCart.calls.some(call => call.url.includes("/products/")), false, "既存カート検出後は商品APIも呼ばない");

const unavailable = await runScenario("all products unavailable", { unavailableAll: true });
assert.equal(unavailable.result.status, "stopped", "全商品が在庫なしなら停止する");
assert.equal(unavailable.postCount, 0, "在庫なし商品を追加POSTしない");

const partialProductFailure = await runScenario("one product API failure", {
  productFailureFor: candidates[0].code
});
assert.equal(partialProductFailure.postCount, 1, "一部の商品API失敗後も確認済み商品だけを1回POSTする");
const partialPayload = JSON.parse(partialProductFailure.calls.find(call => call.url.endsWith("/cart/add.js")).body);
assert.deepEqual(partialPayload, { items: [{ id: 9001, quantity: 1 }] }, "API取得に失敗した商品を一括payloadから除外する");
assert.equal(partialProductFailure.result.metrics.skippedCandidates.length, 1, "除外商品と理由を記録する");

const partialAdd = await runScenario("partial add response", { postFailure: "partial" });
assert.equal(partialAdd.postCount, 1, "部分追加応答後にPOSTを再送しない");
assert.equal(partialAdd.result.metrics.cartAddResponseItems, 1, "部分追加応答の商品数を記録する");
assert.equal(partialAdd.result.status, "cart-added", "部分応答後も実カート照合へ進める");

const malformedAdd = await runScenario("malformed add response", { postFailure: "malformed" });
assert.equal(malformedAdd.postCount, 1, "不正形式の応答後にPOSTを再送しない");
assert.equal(malformedAdd.result.metrics.cartAddResponseItems, 0, "不正形式の応答を成功商品数0として記録する");
assert.equal(malformedAdd.result.status, "cart-added", "不正形式の応答後も実カート照合へ進める");

console.log("通信モック統合テスト: PASS");
console.log("成功: トップページ起点・商品ページ遷移なし・Product JSON並列取得・複数商品1回POST・数量1固定");
console.log("開始元ガード: 商品ページ上からのAPI購入開始を拒否");
console.log("HTTP 422: 応答記録・再送なし・カート照合へ移行");
console.log("POST timeout: 応答不明を記録・再送なし・カート照合へ移行");
console.log("同時開始: purchaseBusyにより二重POSTを防止");
console.log("すべてモック通信。実ショップ・実カート・チェックアウト・注文・決済には接続していません。");
