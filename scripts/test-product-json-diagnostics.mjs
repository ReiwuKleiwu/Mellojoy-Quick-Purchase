import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const source = fs.readFileSync("extension/product-json-diagnostics.js", "utf8");
const context = { URL, TextDecoder, TextEncoder, globalThis: null };
context.globalThis = context;
vm.runInNewContext(source, context);
const api = context.MellojoyProductJsonDiagnostics;
assert.ok(api, "診断ユーティリティが公開される");

const secretWebhook = "https://discord.com/api/webhooks/123456789012345678/secret-webhook-token";
const secretCookie = "sessionid=private-session-cookie";
const secretBearer = "Authorization: Bearer private-access-token";
const secretEmail = "person@example.invalid";
const body = "<html> Product not found " + secretWebhook + " " + secretCookie + " " + secretBearer + " " + secretEmail + " </html>";
const responseUrl = "https://www.mellojoyjapan.com/products/mellojoy-a035.js?token=private-query-token#private-fragment";
const response = {
  ok: false,
  status: 404,
  url: responseUrl,
  headers: { get: name => name.toLowerCase() === "content-type" ? "text/html; charset=utf-8" : null },
  clone() { return { text: async () => body }; }
};
const metric = await api.createFailureMetric({
  productCode: "A035",
  handle: "mellojoy-a035",
  requestUrl: responseUrl,
  response,
  error: Object.assign(new Error("HTTP 404 " + secretCookie), { name: "HttpError" }),
  elapsedMs: 12.5
});
assert.equal(metric.source, "product-json-fetch");
assert.equal(metric.productCode, "A035");
assert.equal(metric.productHandle, "mellojoy-a035");
assert.equal(metric.requestHostClass, "official");
assert.equal(metric.requestRouteClass, "product-json");
assert.equal(metric.responseHostClass, "official");
assert.equal(metric.responseRouteClass, "product-json");
assert.equal(metric.status, 404);
assert.equal(metric.contentType, "text/html");
assert.equal(metric.responseBodyClass, "not-found");
assert.equal(metric.responseBodyLength, body.length);
assert.equal(metric.responseBodyTruncated, false);
assert.equal(metric.error, true);
assert.equal(metric.errorClass, "http-error");
assert.equal(metric.elapsedMs, 12.5);
assert.equal(metric.requestUrl, undefined, "生の要求URLを保存しない");
assert.equal(metric.responseUrl, undefined, "生の応答URLを保存しない");
assert.equal(metric.responseBodyPreview, undefined, "応答本文プレビューを保存しない");
assert.equal(metric.errorMessage, undefined, "生の例外メッセージを保存しない");
assert.ok(!JSON.stringify(metric).includes("private"), "URL query/fragment、本文、例外に含まれる秘密値を保存しない");
assert.ok(!JSON.stringify(metric).includes("secret-webhook-token"), "Webhook URLを保存しない");
assert.ok(!JSON.stringify(metric).includes(secretEmail), "本文に含まれるメールアドレスを保存しない");

const external = await api.createFailureMetric({
  productCode: "A035",
  requestUrl: "https://evil.example/products/a035.js?token=external-secret",
  response: { ...response, url: "https://evil.example/products/a035.js?token=external-secret" }
});
assert.equal(external.requestHostClass, "external");
assert.equal(external.requestRouteClass, "other");
assert.equal(external.responseHostClass, "external");
assert.equal(external.responseRouteClass, "other");
assert.ok(!JSON.stringify(external).includes("external-secret"));

const longBody = "x".repeat(api.MAX_BODY_CLASSIFY_CHARS + 100);
const truncated = await api.createFailureMetric({
  productCode: "A035",
  requestUrl: response.url,
  response: { ...response, clone: () => ({ text: async () => longBody }) }
});
assert.equal(truncated.responseBodyLength, longBody.length);
assert.equal(truncated.responseBodyClass, "text");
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
assert.equal(streamed.responseBodyLength, 2048);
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
assert.equal(networkFailure.responseBodyClass, "empty");
assert.equal(networkFailure.errorClass, "network-error");
assert.ok(!JSON.stringify(networkFailure).includes("Failed to fetch"));

assert.equal(api.classifyResponseBody(""), "empty");
assert.equal(api.classifyResponseBody('{"errors":"bad request"}'), "json-error");
assert.equal(api.classifyResponseBody("429 Too Many Requests"), "rate-limited");
assert.equal(api.classifyResponseBody("403 Access denied"), "access-denied");
assert.equal(api.classifyResponseBody("captcha verification"), "access-challenge");
assert.equal(api.classifyResponseBody("502 internal server error"), "server-error");
assert.equal(api.classifyProductJsonUrl("https://www.mellojoyjapan.com/products/a035.js?key=secret").routeClass, "product-json");
assert.equal(api.classifyProductJsonUrl("http://www.mellojoyjapan.com/products/a035.js").hostClass, "external");
assert.equal(api.classifyProductJsonUrl("https://www.mellojoyjapan.com.evil.invalid/products/a035.js").hostClass, "external");

console.log("Product JSON failure diagnostics privacy tests: PASS");
console.log("HTTP status / safe URL classification / response classification / bounded read / secret exclusion: PASS");
console.log("実ショップ通信・カート追加・購入処理: 未実行");
