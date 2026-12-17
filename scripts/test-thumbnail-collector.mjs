import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync("extension/official-thumbnail-collector.js", "utf8");
const context = { URL, Intl, Date, Promise, Set, Map, Object, Number, String, Array, Error };
vm.runInNewContext(fs.readFileSync("extension/discovery-utils.js", "utf8"), context);
vm.runInNewContext(source, context);
const collector = context.MellojoyOfficialThumbnailCollector;

function createHarness({ now, enabled = false, dailyConfirmedDate = null, candidates = [], imageLibrary = [], seed = [] }) {
  const button = { disabled: false, textContent: "Fetch images again" };
  const status = { textContent: "" };
  const calls = [];
  const stored = { enabled, dailyConfirmedDate, candidates, imageLibrary };
  let refreshCount = 0;
  const chrome = {
    storage: {
      local: {
        async get(keys) {
          return Object.fromEntries(keys.map(key => [key, stored[key]]));
        },
        async set(value) {
          Object.assign(stored, value);
        }
      }
    },
    runtime: { getURL: file => "chrome-extension://test/" + file }
  };
  const fetch = async url => {
    calls.push(String(url));
    if (String(url).startsWith("chrome-extension://test/catalog.json")) {
      return { ok: true, json: async () => seed };
    }
    if (String(url).includes("/collections/all?page=")) {
      return { ok: true, text: async () => "<html></html>" };
    }
    if (String(url).includes("/products/test-product")) {
      return { ok: true, text: async () => "<html><head></head><body></body></html>" };
    }
    throw new Error("Unexpected URL: " + url);
  };
  class FakeDOMParser {
    parseFromString() {
      return { querySelectorAll: () => [] };
    }
  }
  const thumbnailUtils = {
    assignedImageUrls: () => new Set(),
    pruneAssignedImages: images => images,
    extractProductCodes: () => [],
    isOfficialImageUrl: url => String(url).startsWith("https://cdn.shopify.com/"),
    extractOfficialProductImage: (_doc, url) =>
      String(url).includes("/products/test-product")
        ? "https://cdn.shopify.com/s/files/1/1/1/products/test-product.jpg"
        : null,
    applyAuto: (item, imageUrl) => ({ ...item, imageUrl, autoImageUrl: imageUrl })
  };
  return {
    button,
    status,
    calls,
    stored,
    get refreshCount() { return refreshCount; },
    run() {
      return collector.fetchOfficialThumbnails({
        $: selector => selector === "#fetchThumbnails" ? button : status,
        chrome,
        fetch,
        DOMParser: FakeDOMParser,
        MellojoyThumbnailUtils: thumbnailUtils,
        MellojoyDiscoveryUtils: context.MellojoyDiscoveryUtils,
        refreshPopup: async () => { refreshCount += 1; },
        now: () => now,
        setTimeout: callback => callback()
      });
    }
  };
}

const today = "2026-12-08";
const monitoring = createHarness({
  now: new Date("2026-12-08T12:00:00+09:00").getTime(),
  enabled: true,
  dailyConfirmedDate: today
});
await monitoring.run();
assert.equal(monitoring.calls.length, 0, "監視確定中は公式画像通信を実行しない");
assert.match(monitoring.status.textContent, /paused while today's run is armed/);
assert.equal(monitoring.button.disabled, false);

const candidate = { code: "Z999-1", name: "E2E Thumbnail", productUrl: "https://www.mellojoyjapan.com/products/test-product" };
const outsideWindow = createHarness({
  now: new Date("2026-12-08T11:54:59+09:00").getTime(),
  candidates: [candidate],
  seed: [{ code: "Z999-1", name: "E2E Thumbnail", productUrl: "https://www.mellojoyjapan.com/products/test-product" }]
});
await outsideWindow.run();
assert.equal(outsideWindow.calls.length, 4, "11:55より前でも手動取得を許可し、商品台帳・一覧・登録URLを確認する");
assert.ok(outsideWindow.calls.some(url => url.includes("/products/test-product")), "時間帯外でも公式商品ページの画像を確認する");
assert.equal(outsideWindow.stored.candidates[0].autoImageUrl, "https://cdn.shopify.com/s/files/1/1/1/products/test-product.jpg");

const collection = createHarness({
  now: new Date("2026-12-08T12:00:00+09:00").getTime(),
  candidates: [candidate],
  seed: [{ code: "Z999-1", name: "E2E Thumbnail", productUrl: "https://www.mellojoyjapan.com/products/test-product" }]
});
await collection.run();
assert.equal(collection.calls.length, 4, "商品台帳・一覧2ページ・登録商品ページを確認する");
assert.ok(collection.calls.every(url => url.startsWith("chrome-extension://test/") || url.startsWith("https://www.mellojoyjapan.com/")),
  "取得先を拡張機能内と日本公式ドメインに限定する");
assert.equal(collection.stored.candidates[0].autoImageUrl, "https://cdn.shopify.com/s/files/1/1/1/products/test-product.jpg");
assert.equal(collection.stored.imageLibrary.length, 1, "取得画像をライブラリへ保存する");
assert.ok(collection.stored.thumbnailLastFetchedAt === new Date("2026-12-08T12:00:00+09:00").getTime());
assert.equal(collection.button.disabled, false);
assert.equal(collection.refreshCount, 1);

const maliciousProductUrl = "https://evil.example/products/test-product";
const malicious = createHarness({
  now: new Date("2026-12-08T12:00:00+09:00").getTime(),
  candidates: [{ ...candidate, productUrl: maliciousProductUrl }],
  seed: [{ code: "Z999-1", name: "E2E Thumbnail", productUrl: maliciousProductUrl }]
});
await malicious.run();
assert.equal(malicious.calls.some(url => url.includes("evil.example")), false,
  "外部商品URLを画像取得先としてfetchしない");
assert.equal(malicious.stored.candidates[0].autoImageUrl, undefined,
  "外部商品URLから画像を登録しない");

const manual = createHarness({
  now: new Date("2026-12-08T12:00:00+09:00").getTime(),
  candidates: [{ ...candidate, manualImageUrl: "https://cdn.shopify.com/manual.jpg", imageUrl: "https://cdn.shopify.com/manual.jpg" }],
  seed: [{ code: "Z999-1", name: "E2E Thumbnail", productUrl: "https://www.mellojoyjapan.com/products/test-product" }]
});
await manual.run();
assert.equal(manual.stored.candidates[0].imageUrl, "https://cdn.shopify.com/manual.jpg", "手動割り当て画像は上書きしない");
assert.equal(manual.calls.filter(url => url.includes("/products/test-product")).length, 0,
  "手動画像がある商品ページは画像取得フォールバックを行わない");



const existingAutomatic = createHarness({
  now: new Date("2026-12-08T12:00:00+09:00").getTime(),
  candidates: [{ ...candidate, imageUrl: "https://cdn.shopify.com/existing-auto.jpg", autoImageUrl: "https://cdn.shopify.com/existing-auto.jpg" }],
  seed: [{ code: "Z999-1", name: "E2E Thumbnail", productUrl: "https://www.mellojoyjapan.com/products/test-product",
    imageUrl: "https://cdn.shopify.com/existing-auto.jpg" }]
});
await existingAutomatic.run();
assert.equal(existingAutomatic.calls.filter(url => url.includes("/products/test-product")).length, 0,
  "existing official/automatic image must not trigger product-page refetch");
assert.equal(existingAutomatic.stored.candidates[0].imageUrl, "https://cdn.shopify.com/existing-auto.jpg",
  "existing automatic image URL must not be overwritten");

console.log("Official thumbnail collector: PASS");
console.log("- Monitoring and out-of-window guards prevent network requests");
console.log("- Collection and registered product-page image acquisition use official Japan sources");
console.log("- Manual image assignments are preserved");
