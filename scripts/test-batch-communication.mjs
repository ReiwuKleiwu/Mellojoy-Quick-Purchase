import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const source = fs.readFileSync("extension/content.js", "utf8");
const shopifyUrlUtils = fs.readFileSync("extension/shopify-url-utils.js", "utf8");
const cartAddAttemptGuardUtils = fs.readFileSync("extension/cart-add-attempt-guard-utils.js", "utf8");
const identityUtils = fs.readFileSync("extension/product-identity-utils.js", "utf8");
const purchaseDecisionUtils = fs.readFileSync("extension/purchase-decision-utils.js", "utf8");
const networkUtils = fs.readFileSync("extension/purchase-network-utils.js", "utf8");
const htmlUtils = fs.readFileSync("extension/product-page-html-utils.js", "utf8");
const diagnostics = fs.readFileSync("extension/product-json-diagnostics.js", "utf8");
const preflightUtils = fs.readFileSync("extension/batch-purchase-preflight-utils.js", "utf8");
const domCollector = fs.readFileSync("extension/dom-product-collector.js", "utf8");
const parserStart = source.indexOf("const parseOfficialProductHandle =");
const parserEnd = source.indexOf("\n  const domProductCollector =", parserStart);
assert.ok(parserStart >= 0 && parserEnd > parserStart, "商品ハンドルURL utility wrapperを本番コードから抽出できる");
const start = source.indexOf("const shopifyAjaxPath =");
const end = source.indexOf("\n  chrome.runtime.onMessage.addListener", start);
assert.ok(start >= 0 && end > start, "Shopify通信・一括購入関数群を本番コードから抽出できる");
const identityBindings = "let earlyCartCheck = null;\nconst { buildBatchCartPayload, INVENTORY_FRESHNESS_WINDOW_MS, normalizeBatchText, extractOfficialProductIdentity, resolveProductVariant, buildVariantFailureDiagnostic, buildRejectedCandidateRecord, resolveProductVariantWithLearnedId, resolvePurchasableProductVariantWithLearnedId } = globalThis.MellojoyProductIdentityUtils;\nconst { selectPriorityCandidates } = globalThis.MellojoyPurchaseDecisionUtils;";
const cancelStart = source.indexOf("  function cancelActiveBatchPurchase(message)");
const cancelEnd = source.indexOf("\n  const shopifyAjaxPath", cancelStart);
assert.ok(cancelStart >= 0 && cancelEnd > cancelStart, "手動キャンセル関数を本番コードから抽出できる");
const cancellationHelper = source.slice(cancelStart, cancelEnd).trim();
const handoffCancelStart = source.indexOf("  function cancelProductJsonHandoffs(");
const handoffCancelEnd = source.indexOf("\n  function visible(", handoffCancelStart);
assert.ok(handoffCancelStart >= 0 && handoffCancelEnd > handoffCancelStart,
  "Product JSON handoff cancellation helperを本番コードから抽出できる");
const handoffCancellationHelper = source.slice(handoffCancelStart, handoffCancelEnd).trim();
const executable = identityUtils + "\n" + purchaseDecisionUtils + "\n" + identityBindings + "\n" + networkUtils + "\n" + htmlUtils + "\n" + diagnostics + "\n" + preflightUtils + "\n" + domCollector + "\n" + shopifyUrlUtils + "\n" + cartAddAttemptGuardUtils + "\nlet purchaseBusy = false;\nlet activeBatchPurchase = null;\nconst detectionProductJsonPrefetchByHandle = new Map();\nconst cartAddAttemptGuard = globalThis.MellojoyCartAddAttemptGuardUtils.createCartAddAttemptGuard();\n" + source.slice(parserStart, parserEnd) + "\nconst domProductCollector = globalThis.MellojoyDomProductCollector;\nfunction parseOfficialVariantId(rawUrl, expectedOrigin = location.origin) { return domProductCollector.parseOfficialVariantId(rawUrl, expectedOrigin); }\n" + handoffCancellationHelper + "\n" + cancellationHelper + "\n" + source.slice(start, end) + "\nglobalThis.__cancelActiveBatchPurchase = cancelActiveBatchPurchase;\nglobalThis.__runBatch = startBatchPurchase;";

const candidates = [
  { code: "Z071-6", name: "Sakura Series", variantName: "Sakura", url: "https://www.mellojoyjapan.com/products/sakura-a" },
  { code: "A035", name: "A035 Product", variantName: "Mini", variantId: 49705257763056, url: "https://www.mellojoyjapan.com/products/mellojoy-qqq-12%E6%AD%B3%E4%BB%A5%E4%B8%8A%E5%AF%BE%E8%B1%A1?variant=49705257763056" }
];

function optionsVariantId(candidate, index) { return candidate.variantId || 9000 + index; }

function makeProduct(candidate, index) {
  return {
    handle: decodeURIComponent(new URL(candidate.url).pathname.split("/").filter(Boolean).pop()),
    title: candidate.name,
    available: true,
    variants: [{
      id: optionsVariantId(candidate, index),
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
  let htmlFallbackCount = 0;
  let productAbortCount = 0;
  let cartResolvedAt = null;
  let firstProductStartedAt = null;
  let productsResolved = 0;
  let postStartedAt = null;
  let manualCancelAccepted = null;
  let resolveManualProductRequests;
  const manualProductRequestsReady = new Promise(resolve => { resolveManualProductRequests = resolve; });
  const manualProductResolvers = [];
  const clockStart = Date.now();
  const baseCandidates = options.includeA041 ? [...candidates, {
    code: "A041",
    name: "Mellojoy - ムースクリーム - オー！ドーナツー【A041】",
    variantName: "ムースクリーム",
    url: "https://www.mellojoyjapan.com/products/mellojoy-a041"
  }] : candidates;
  const scenarioCandidates = baseCandidates.map(candidate =>
    options.learnedVariantMismatchFor === candidate.code
      ? { ...candidate, learnedVariantId: Number(options.learnedVariantId) || 999 }
      : candidate
  );

  const monitorState = { detectionOnlyMode: false, purchaseSession: { status: "idle" } };
  const context = vm.createContext({
    monitorControl: { getState: () => monitorState },
    recentProductJsonByHandle: new Map(),
    inFlightProductJsonByHandle: new Map(),
    monitorRequestGate: {
      getGeneration: () => 1,
      begin: expectedGeneration => ({
        generation: expectedGeneration,
        controller: new AbortController(),
        isCurrent: () => true,
        finish() {}
      })
    },
    window: { Shopify: { routes: { root: "/" } } },
    location: mockLocation,
    performance: { now: () => Date.now() - clockStart },
    AbortController,
    TextEncoder,
    crypto: { randomUUID: () => "mock-cart-add-attempt-id" },
    console,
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
      calls.push({ url, method: init.method || "GET", body: init.body, at: Date.now() - clockStart });
      if (url.endsWith("/cart.js") && (init.method || "GET") === "GET") {
        if (options.baselineFailure) {
          await new Promise(resolve => setTimeout(resolve, 5));
          return { ok: false, status: 503, url: new URL(url, "https://www.mellojoyjapan.com/").href, json: async () => ({}) };
        }
        await new Promise(resolve => setTimeout(resolve, 25));
        cartResolvedAt = Date.now() - clockStart;
        const cart = options.baselineCart || { item_count: 0, items: [] };
        return {
          ok: true, status: 200, url: new URL(url, "https://www.mellojoyjapan.com/").href,
          json: async () => cart
        };
      }
      if (url.includes("/products/") && !url.endsWith(".js")) {
        htmlFallbackCount++;
        const candidate = scenarioCandidates.find(item => new URL(item.url).pathname === new URL(url, "https://www.mellojoyjapan.com").pathname);
        if (!candidate) throw new Error("unexpected HTML fallback URL: " + url);
        const htmlUrl = new URL(url, "https://www.mellojoyjapan.com").href;
        if (options.htmlFailureFor === candidate.code || options.htmlFailureFor === "ALL") {
          return { ok: false, status: 404, url: htmlUrl, text: async () => "not found" };
        }
        const index = scenarioCandidates.indexOf(candidate);
        const product = makeProduct(candidate, index);
        const html = '<html><script type="application/json" id="ProductJson">' + JSON.stringify(product) + '</script></html>';
        return { ok: true, status: 200, url: htmlUrl, text: async () => html };
      }
      if (url.includes("/products/") && url.endsWith(".js")) {
        if (firstProductStartedAt === null) firstProductStartedAt = Date.now() - clockStart;
        activeProducts++;
        maxActiveProducts = Math.max(maxActiveProducts, activeProducts);
        if (options.waitProductForAbort) {
          await new Promise((resolve, reject) => {
            const abort = () => { productAbortCount++; activeProducts--; reject(new Error("mock AbortError")); };
            if (init.signal?.aborted) return abort();
            init.signal?.addEventListener("abort", abort, { once: true });
          });
        }
        if (!options.deferProductUntilManualCancel) await new Promise(resolve => setTimeout(resolve, 12));
        const candidate = scenarioCandidates.find(item => url.includes(new URL(item.url).pathname.split('/').pop()));
        const index = scenarioCandidates.indexOf(candidate);
        if (!candidate) throw new Error("unexpected product URL: " + url);
        if (options.productFailureFor === candidate.code || options.productFailureFor === "ALL") {
          return { ok: false, status: 404, url: new URL(url, "https://www.mellojoyjapan.com/").href,
            body: { cancel: async () => {} }, json: async () => ({}) };
        }
        const product = makeProduct(candidate, index);
        if (options.variantMismatchFor === candidate.code || options.variantMismatchFor === "ALL") product.variants[0].id += 1;
        if (options.unavailableAll || options.unavailableFor === candidate.code) {
          product.variants[0].available = false;
        }
        const productResponse = {
          ok: true, status: 200, url: new URL(url, "https://www.mellojoyjapan.com/").href,
          json: async () => product
        };
        if (options.deferProductUntilManualCancel) {
          return await new Promise(resolve => {
            manualProductResolvers.push(() => {
              activeProducts--;
              productsResolved++;
              resolve(productResponse);
            });
            if (manualProductResolvers.length === candidates.length) resolveManualProductRequests();
          });
        }
        activeProducts--;
        productsResolved++;
        return productResponse;
      }
      if (url.endsWith("/cart/add.js") && init.method === "POST") {
        postStartedAt = Date.now() - clockStart;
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
      },
      storage: { local: {
        get: async () => ({ productJsonSnapshots: options.productJsonSnapshots || [] })
      } }
    }
  });
  vm.runInContext(executable, context, { timeout: 2000 });
  for (const code of options.prefetchedCodes || []) {
    const candidate = scenarioCandidates.find(item => item.code === code);
    if (!candidate) throw new Error("unknown prefetched test candidate: " + code);
    const product = makeProduct(candidate, scenarioCandidates.indexOf(candidate));
    context.recentProductJsonByHandle.set(decodeURIComponent(new URL(candidate.url).pathname.split("/").filter(Boolean).pop()), {
      product, generation: 1, startedAt: Date.now() - 40, fetchedAt: Date.now() - 10, durationMs: 12
    });
  }

  const detectionTiming = options.detectionTiming || {
    detectionObservedAt: Date.now() - 120,
    sentAt: Date.now() - 60,
    backgroundReceivedAt: Date.now() - 45,
    backgroundHandlingStartedAt: Date.now() - 35,
    candidateMatchedAt: Date.now() - 20
  };
  let inFlightSessionStartedAt = null;
  let inFlightSessionId = "";
  for (const code of options.inFlightCodes || []) {
    const candidate = scenarioCandidates.find(item => item.code === code);
    if (!candidate) throw new Error("unknown in-flight test candidate: " + code);
    inFlightSessionStartedAt = inFlightSessionStartedAt || Date.now();
    inFlightSessionId = inFlightSessionId || "batch-inflight-handoff-test";
    const handle = decodeURIComponent(new URL(candidate.url).pathname.split("/").filter(Boolean).pop());
    const request = context.monitorRequestGate.begin(1);
    context.inFlightProductJsonByHandle.set(handle, {
      handle, state: "pending", handoffRequested: true,
      handoffSessionId: inFlightSessionId,
      handoffSessionStartedAt: inFlightSessionStartedAt,
      request,
      promise: Promise.resolve({
        product: makeProduct(candidate, scenarioCandidates.indexOf(candidate)),
        fetchedAt: Date.now() - 5, startedAt: Date.now() - 20, durationMs: 15
      })
    });
  }
  const defaultSessionStartedAt = Date.now();
  const defaultSessionId = "batch-test-" + name;
  if (options.concurrentStart) {
    await Promise.all([
      context.__runBatch(scenarioCandidates, detectionTiming, defaultSessionStartedAt, defaultSessionId),
      context.__runBatch(scenarioCandidates, detectionTiming, defaultSessionStartedAt, defaultSessionId)
    ]);
  } else if (options.manualCancelDuringBatch) {
    const sessionStartedAt = Date.now();
    const sessionId = "batch-manual-cancel-test";
    const runningBatch = context.__runBatch(candidates, detectionTiming, sessionStartedAt, sessionId);
    await manualProductRequestsReady;
    manualCancelAccepted = context.__cancelActiveBatchPurchase({ sessionStartedAt, sessionId });
    for (const resolveProduct of manualProductResolvers) resolveProduct();
    await runningBatch;
  } else if (options.inFlightCodes?.length) {
    await context.__runBatch(scenarioCandidates, detectionTiming, inFlightSessionStartedAt, inFlightSessionId);
  } else {
    await context.__runBatch(scenarioCandidates, detectionTiming, defaultSessionStartedAt, defaultSessionId);
  }

  const result = messages.find(message => message.type === "PURCHASE_RESULT");
  assert.ok(result, name + ": PURCHASE_RESULTを通知する");
  return { calls, messages, result, postCount, htmlFallbackCount, productAbortCount, maxActiveProducts, cartResolvedAt, firstProductStartedAt, productsResolved, postStartedAt, navigationCalls, manualCancelAccepted };
}

const prefetchedSuccess = await runScenario("prefetch is not reused for purchase", { prefetchedCodes: ["Z071-6", "A035"] });
assert.equal(prefetchedSuccess.postCount, 1, "検知後の最新取得完了時だけ一括追加POSTを1回送る");
assert.equal(prefetchedSuccess.productsResolved, 2, "先読み済みでも購入判断用Product JSONを2商品とも再取得する");
assert.equal(prefetchedSuccess.calls.filter(call => call.url.includes("/products/") && call.url.endsWith(".js")).length, 2, "先読みcacheを購入判断に再利用しない");
assert.equal(prefetchedSuccess.result.metrics.productJsonPrefetchHitCount, 0, "購入判断で先読みcacheをヒット扱いしない");

const inFlightSuccess = await runScenario("pre-detection in-flight Product JSON is not reused", { inFlightCodes: ["Z071-6"] });
assert.equal(inFlightSuccess.postCount, 1, "検知後の最新取得完了時だけPOSTを1回送る");
assert.equal(inFlightSuccess.calls.filter(call => call.url.includes("/products/") && call.url.endsWith(".js")).length, 2,
  "検知前in-flight応答を再利用せず、候補2商品をそれぞれ再取得する");
assert.equal(inFlightSuccess.result.metrics.productJsonInFlightHandoffCount, 0,
  "購入判断で検知前in-flight handoffを行わない");
assert.equal(inFlightSuccess.result.metrics.productJsonPrefetchHitCount, 0,
  "検知前in-flightをProduct JSON再利用件数に含めない");

const manualCancel = await runScenario("manual cancellation during two pending Product JSON requests", {
  manualCancelDuringBatch: true, deferProductUntilManualCancel: true
});
assert.equal(manualCancel.manualCancelAccepted, true, "実行中バッチの手動キャンセル要求を受け入れる");
assert.equal(manualCancel.maxActiveProducts, 2, "2商品の通信処理が並行中にキャンセルする");
assert.equal(manualCancel.productsResolved, 2, "キャンセル後も開始済みのProduct JSON応答を遅れて完了させる");
assert.equal(manualCancel.postCount, 0, "遅延したProduct JSON完了後も新しいカート追加POSTを発生させない");
assert.equal(manualCancel.result.status, "stopped", "手動キャンセル後の購入結果を停止として報告する");
assert.match(manualCancel.result.reason, /Manual cancel/, "通信・事前確認失敗と区別できる手動キャンセル理由を報告する");
assert.equal(manualCancel.navigationCalls.length, 0, "キャンセル後にカート遷移しない");

const success = await runScenario("success");
assert.equal(success.postCount, 1, "成功時は一括追加POSTを1回だけ送る: " + JSON.stringify(success.result) + " calls=" + JSON.stringify(success.calls));
assert.equal(success.maxActiveProducts, 2, "商品JSONを並列取得する");
assert.ok(success.firstProductStartedAt < success.cartResolvedAt, "商品JSON取得はカート事前確認の完了を待たずに開始する");
assert.equal(success.productsResolved, 2, "商品JSON照合がすべて完了している");
assert.ok(success.postStartedAt >= success.cartResolvedAt, "カート事前確認の完了前にPOSTしない");
assert.equal(success.postStartedAt >= success.cartResolvedAt && success.productsResolved === 2, true, "カート確認と全商品照合の両方が完了してからPOSTする");
const addCall = success.calls.find(call => call.url.endsWith("/cart/add.js"));
assert.ok(addCall, "一括追加APIを呼び出す");
assert.deepEqual(JSON.parse(addCall.body), {
  items: [{ id: 9000, quantity: 1 }, { id: 49705257763056, quantity: 1 }]
}, "複数商品を1回のPOSTにまとめ、数量1に固定する");
assert.equal(success.result.status, "cart-added", "追加後はカート照合へ進める: " + JSON.stringify(success.result));
assert.equal(success.result.candidateResults.length, 2, "商品ごとの処理結果を個別に返す");
assert.ok(success.result.candidateResults.every(item => item.status === "cart-added" && item.variantId && item.inventoryCheckedAt),
  "成功商品ごとにVariant ID・在庫確認時刻・取得元を保持する");
assert.deepEqual(JSON.parse(JSON.stringify(success.result.batchCandidates.map(item => item.variantId))), [9000, 49705257763056], "商品JSONで確定したvariant IDを背景側のカート照合へ渡す");
assert.equal(success.result.metrics.cartAddStatus, 200, "成功HTTPステータスを記録する");
assert.deepEqual(JSON.parse(JSON.stringify(success.result.metrics.batchVariantIds)), [9000, 49705257763056], "variant IDをSKUと照合したうえで計測に記録する");
assert.ok(Number.isFinite(success.result.metrics.detectionToJsonStartMs) &&
  success.result.metrics.detectionToJsonStartMs >= 0,
  "検知観測から最初のProduct JSON fetchまでの遅延を記録する");
assert.ok(Number.isFinite(success.result.metrics.mergeDispatchToJsonStartMs) &&
  success.result.metrics.mergeDispatchToJsonStartMs >= 0,
  "候補送信から最初のProduct JSON fetchまでの遅延を記録する");
assert.ok(Number.isFinite(success.result.metrics.backgroundQueueMs) &&
  success.result.metrics.backgroundQueueMs >= 0,
  "バックグラウンドキュー待ち時間を記録する");
assert.ok(Number.isFinite(success.result.metrics.backgroundHandlingMs) &&
  success.result.metrics.backgroundHandlingMs >= 0,
  "バックグラウンド候補処理時間を記録する");
assert.equal(success.navigationCalls.length, 0, "商品ページへの遷移・タブ作成・URL変更を一切行わない");
assert.deepEqual(
  success.calls.filter(call => call.url.includes("/products/") && call.url.endsWith(".js"))
    .map(call => new URL(call.url, "https://www.mellojoyjapan.com").pathname),
  ["/products/sakura-a.js", "/products/mellojoy-qqq-12%E6%AD%B3%E4%BB%A5%E4%B8%8A%E5%AF%BE%E8%B1%A1.js"],
  "商品ページHTMLではなくProduct JSONだけを取得する"
);
assert.equal(success.calls.some(call => call.url.includes("/products/") && !call.url.endsWith(".js")),
  false, "商品ページ本体へのGETを行わない");
assert.equal(success.calls[0].url.endsWith("/cart.js"), true, "購入前に既存カートを確認する");


const variantMismatch = await runScenario("variant ID mismatch", { variantMismatchFor: "A035" });
assert.equal(variantMismatch.result.status, "stopped", "Variant ID不一致があれば一括処理全体を停止する");
assert.equal(variantMismatch.postCount, 0, "Variant ID不一致時は他候補を含めて追加POSTしない");
assert.equal(variantMismatch.result.candidateResults.every(item => item.status === "stopped"), true,
  "一括停止時はすべての商品を停止状態にする");
assert.match(variantMismatch.result.reason, /registered or URL Variant ID is not in the product data/, "Variant ID不一致を停止理由に含める");

// A041: learned Variant ID is stale while Product JSON has one available Variant and an exact SKU.
// The mismatch must stop the real batch path before any cart-add POST.
const a041LearnedMismatch = await runScenario("A041 learned Variant ID mismatch", {
  includeA041: true,
  learnedVariantMismatchFor: "A041",
  learnedVariantId: 999
});
assert.equal(a041LearnedMismatch.result.status, "stopped", "A041の学習済みVariant ID不一致は単一Variant・SKU一致でも一括処理を停止する");
assert.equal(a041LearnedMismatch.postCount, 0, "A041の学習済みVariant ID不一致時はカート追加POSTを一切発生させない");
assert.equal(a041LearnedMismatch.calls.some(call => call.url.endsWith("/cart/add.js") && call.method === "POST"), false,
  "A041の停止前にcart/add.jsへのPOST通信が存在しない");
const a041StoppedCandidate = a041LearnedMismatch.result.candidateResults.find(item => item.code === "A041");
assert.equal(a041StoppedCandidate?.status, "stopped", "A041の商品別結果も停止として記録する");
assert.match(a041StoppedCandidate?.reason || a041LearnedMismatch.result.reason,
  /registered or URL Variant ID is not in the product data/,
  "A041の停止理由に学習済みVariant ID不一致を含める");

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
assert.equal(occupiedCart.calls.some(call => call.url.endsWith("/cart.js")), true, "既存カートを確認する");
assert.equal(occupiedCart.calls.some(call => call.url.includes("/products/")), true, "カート事前確認と並行して商品情報GETを開始してよい");

const baselineFailure = await runScenario("cart baseline failure cancels product reads", {
  baselineFailure: true, waitProductForAbort: true
});
assert.equal(baselineFailure.result.status, "stopped", "カート事前確認失敗時は購入前に停止する");
assert.doesNotMatch(baselineFailure.result.reason, /Manual cancel/, "事前確認失敗を手動キャンセルとして記録しない");
assert.equal(baselineFailure.postCount, 0, "カート事前確認失敗時は追加POSTしない");
assert.equal(baselineFailure.productAbortCount, 2, "カート事前確認失敗時は並行中の商品JSON取得をすべて中断する");
assert.ok(baselineFailure.result.candidateResults.every(item => item.status === "stopped"),
  "事前確認失敗時は各商品に停止理由を保持する");

const unavailable = await runScenario("all products report unavailable", { unavailableAll: true });
assert.equal(unavailable.result.status, "stopped", "全商品がavailable=falseならカート追加前に停止する");
assert.equal(unavailable.postCount, 0, "在庫なしVariantでは追加POSTしない");
assert.equal(unavailable.result.metrics.batchCount, 0, "在庫なし商品は購入候補から除外する");
const oneUnavailable = await runScenario("one product reports unavailable", { unavailableFor: "A035" });
assert.equal(oneUnavailable.result.status, "cart-added", "一部が売り切れでも別の在庫あり候補は継続する");
assert.equal(oneUnavailable.postCount, 1, "在庫あり候補だけを1回POSTする");
assert.deepEqual(JSON.parse(oneUnavailable.calls.find(call => call.url.endsWith("/cart/add.js")).body),
  { items: [{ id: 9000, quantity: 1 }] }, "売り切れA035を除外して在庫あり候補だけ追加する");
assert.equal(oneUnavailable.result.candidateResults.find(item => item.code === "A035").status, "stopped",
  "売り切れ商品だけを商品別に停止表示する");
assert.equal(oneUnavailable.result.candidateResults.find(item => item.code === "Z071-6").status, "cart-added",
  "別の在庫あり商品は個別にカート追加処理済みと表示する");
assert.equal(oneUnavailable.result.metrics.skippedCandidates.length, 1, "売り切れ候補の除外理由を記録する");
assert.match(oneUnavailable.result.metrics.skippedCandidates[0].reason, /sold out/i);
assert.ok(oneUnavailable.result.metrics.variantRejectedCandidates?.length || oneUnavailable.result.metrics.skippedCandidates.length,
  "売り切れ候補の診断を残す");

const partialProductFailure = await runScenario("one product API failure", {
  productFailureFor: candidates[0].code
});
assert.equal(partialProductFailure.postCount, 1, ".js API失敗後にHTML代替取得できた商品も一括POSTへ進める");
assert.equal(partialProductFailure.htmlFallbackCount, 1, "失敗した商品だけ通常HTMLを1回取得する");
const partialPayload = JSON.parse(partialProductFailure.calls.find(call => call.url.endsWith("/cart/add.js")).body);
assert.deepEqual(partialPayload, { items: [{ id: 9000, quantity: 1 }, { id: 49705257763056, quantity: 1 }] }, "HTMLから厳格に取得できたVariant IDを一括payloadへ含める: " + JSON.stringify({ htmlFallbackCount: partialProductFailure.htmlFallbackCount, result: partialProductFailure.result, messages: partialProductFailure.messages }));
assert.equal(partialProductFailure.result.metrics.skippedCandidates.length, 0, "HTML代替取得に成功した商品は除外しない");

const htmlFallbackFailure = await runScenario("HTML fallback unavailable", {
  productFailureFor: candidates[0].code, htmlFailureFor: candidates[0].code
});
assert.equal(htmlFallbackFailure.result.status, "cart-added", "HTML代替取得不能の商品だけを除外し、独立して確認できた候補は継続する");
assert.equal(htmlFallbackFailure.postCount, 1, "HTML代替取得不能の商品を除外した残りのverified候補だけを1回POSTする");
assert.equal(htmlFallbackFailure.htmlFallbackCount, 1);
assert.deepEqual(JSON.parse(htmlFallbackFailure.calls.find(call => call.url.endsWith("/cart/add.js")).body),
  { items: [{ id: 49705257763056, quantity: 1 }] }, "HTML代替取得不能の商品を除外して他候補のみ投入する");
assert.equal(htmlFallbackFailure.result.candidateResults.find(item => item.code === candidates[0].code).status, "stopped",
  "取得不能候補は商品単位で停止表示する");
assert.equal(htmlFallbackFailure.result.candidateResults.find(item => item.code === "A035").status, "cart-added",
  "独立してverifiedな後続候補は処理を継続する");
assert.equal(htmlFallbackFailure.result.metrics.skippedCandidates.length, 1,
  "取得不能候補の除外理由を記録する");
assert.match(htmlFallbackFailure.result.metrics.skippedCandidates[0].reason, /Product data failed|page fallback failed/);

const allDataUnavailable = await runScenario("all selected product data unavailable", {
  productFailureFor: "ALL", htmlFailureFor: "ALL"
});
assert.equal(allDataUnavailable.result.status, "stopped", "全候補のProduct JSON / HTMLが取得不能ならCart Add前に停止する");
assert.equal(allDataUnavailable.postCount, 0, "全候補が取得不能ならCart Add POSTは0回");
const unavailableResultMessage = allDataUnavailable.messages.find(item =>
  item.type === "PURCHASE_RESULT" && item.status === "stopped");
assert.equal(unavailableResultMessage?.cartAddAttempted, false);
assert.equal(unavailableResultMessage?.preflightRetryEligible, true,
  "全候補がtransient data unavailableなら後続priority候補の再評価を許可する");
assert.deepEqual(unavailableResultMessage?.preflightFailureKinds?.map(item => item.failureKind),
  ["product-data-unavailable", "product-data-unavailable"]);

const allIdentityMismatch = await runScenario("all selected candidate identity mismatches", {
  variantMismatchFor: "ALL"
});
assert.equal(allIdentityMismatch.result.status, "stopped");
assert.equal(allIdentityMismatch.postCount, 0);
const identityResultMessage = allIdentityMismatch.messages.find(item =>
  item.type === "PURCHASE_RESULT" && item.status === "stopped");
assert.equal(identityResultMessage?.preflightRetryEligible, false,
  "identity / Variant mismatch must never be downgraded to retry-safe candidate failure");
assert.ok(identityResultMessage?.preflightFailureKinds?.every(item => item.failureKind === "variant-id-mismatch"));

const htmlFallbackConflict = await runScenario("HTML and bulk Product JSON conflict", {
  productFailureFor: candidates[0].code,
  productJsonSnapshots: [{
    handle: "sakura-a",
    versions: [{ handle: "sakura-a", title: "Sakura Series", productId: null, variants: [{ id: 9001 }] }]
  }]
});
assert.equal(htmlFallbackConflict.result.status, "stopped", "HTMLと一括JSONのVariant IDが競合したら一括処理全体を停止する");
assert.equal(htmlFallbackConflict.postCount, 0, "Variant ID競合時は他候補もカート追加しない");
assert.match(htmlFallbackConflict.result.reason, /product page and the collected product data do not match/);

const partialAdd = await runScenario("partial add response", { postFailure: "partial" });
assert.equal(partialAdd.postCount, 1, "部分追加応答後にPOSTを再送しない");
assert.equal(partialAdd.result.metrics.cartAddResponseItems, 1, "部分追加応答の商品数を記録する");
assert.equal(partialAdd.result.status, "cart-added", "部分応答後も実カート照合へ進める");

const malformedAdd = await runScenario("malformed add response", { postFailure: "malformed" });
assert.equal(malformedAdd.postCount, 1, "不正形式の応答後にPOSTを再送しない");
assert.equal(malformedAdd.result.metrics.cartAddResponseItems, 0, "不正形式の応答を成功商品数0として記録する");
assert.equal(malformedAdd.result.status, "cart-added", "不正形式の応答後も実カート照合へ進める");

console.log("通信モック統合テスト: PASS");
console.log("成功: トップページ起点・商品ページ遷移なし・カート事前確認＋Product JSON並列取得・両方の完了後に一括POST");
console.log("開始元ガード: 商品ページ上からのAPI購入開始を拒否");
console.log("並列化検証: 商品JSON開始 " + success.firstProductStartedAt + "ms / カート確認完了 " + success.cartResolvedAt + "ms / POST開始 " + success.postStartedAt + "ms");
console.log("HTTP 422: 応答記録・再送なし・カート照合へ移行");
console.log("POST timeout: 応答不明を記録・再送なし・カート照合へ移行");
console.log("同時開始: purchaseBusyにより二重POSTを防止");
console.log("手動キャンセル: 2商品処理中に要求を受け付け、遅延JSON完了後もPOSTなし・理由を区別");
console.log("すべてモック通信。実ショップ・実カート・チェックアウト・注文・決済には接続していません。");
