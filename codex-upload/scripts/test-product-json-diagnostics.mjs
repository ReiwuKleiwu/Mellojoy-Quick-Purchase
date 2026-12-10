import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const source = fs.readFileSync("extension/product-json-diagnostics.js", "utf8");
const context = { URL, TextDecoder, globalThis: null };
context.globalThis = context;
vm.runInNewContext(source, context);
const api = context.MellojoyProductJsonDiagnostics;
assert.ok(api, "診断ユーティリティが公開される");

const body = "<html>  Product not found  </html>";
const response = {
  ok: false,
  status: 404,
  url: "https://www.mellojoyjapan.com/products/mellojoy-a035.js",
  headers: { get: name => name.toLowerCase() === "content-type" ? "text/html; charset=utf-8" : null },
  clone() { return { text: async () => body }; }
};
const metric = await api.createFailureMetric({
  productCode: "A035",
  handle: "mellojoy-a035",
  requestUrl: "https://www.mellojoyjapan.com/products/mellojoy-a035.js",
  response,
  error: Object.assign(new Error("HTTP 404"), { name: "HttpError" }),
  elapsedMs: 12.5
});
assert.equal(metric.source, "product-json-fetch");
assert.equal(metric.productCode, "A035");
assert.equal(metric.productHandle, "mellojoy-a035");
assert.equal(metric.requestUrl, response.url);
assert.equal(metric.responseUrl, response.url);
assert.equal(metric.status, 404);
assert.equal(metric.contentType, "text/html; charset=utf-8");
assert.equal(metric.responseBodyPreview, "<html> Product not found </html>");
assert.equal(metric.responseBodyTruncated, false);
assert.equal(metric.errorName, "HttpError");
assert.equal(metric.errorMessage, "HTTP 404");
assert.equal(metric.error, "HTTP 404");
assert.equal(metric.elapsedMs, 12.5);

const longBody = "x".repeat(api.MAX_BODY_PREVIEW_CHARS + 100);
const truncated = await api.createFailureMetric({
  productCode: "A035",
  requestUrl: response.url,
  response: { ...response, clone: () => ({ text: async () => longBody }) }
});
assert.equal(truncated.responseBodyPreview.length, api.MAX_BODY_PREVIEW_CHARS);
assert.equal(truncated.responseBodyTruncated, true);

let streamCancelled = false;
const streamed = await api.createFailureMetric({
  productCode: "A035",
  response: {
    status: 404,
    url: response.url,
    headers: { get: () => "text/html" },
    clone: () => ({
      body: {
        getReader: () => ({
          async read() { return { value: new TextEncoder().encode("y".repeat(2048)), done: false }; },
          async cancel() { streamCancelled = true; }
        })
      }
    })
  }
});
assert.equal(streamed.responseBodyPreview.length, api.MAX_BODY_PREVIEW_CHARS);
assert.equal(streamed.responseBodyTruncated, true);
assert.equal(streamCancelled, true, "上限到達後はレスポンス本文ストリームをキャンセルする");

const networkFailure = await api.createFailureMetric({
  productCode: "A035",
  handle: "mellojoy-a035",
  requestUrl: response.url,
  error: Object.assign(new Error("Failed to fetch"), { name: "TypeError" }),
  elapsedMs: 5000
});
assert.equal(networkFailure.status, null);
assert.equal(networkFailure.contentType, "");
assert.equal(networkFailure.responseBodyPreview, "");
assert.equal(networkFailure.errorName, "TypeError");
assert.equal(networkFailure.errorMessage, "Failed to fetch");

const normalized = api.normalizePreview(" <html>\n  not found\u0000 </html> ");
assert.equal(normalized.preview, "<html> not found </html>");
assert.equal(normalized.truncated, false);

console.log("Product JSON failure diagnostics: PASS");
console.log("HTTP metadata / bounded response body / network failure / truncation: PASS");
console.log("実ショップ通信・カート追加・購入処理: 未実行");
