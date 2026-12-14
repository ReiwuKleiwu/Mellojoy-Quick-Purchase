import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const utility = fs.readFileSync("extension/polling-http-cache-utils.js", "utf8");
const content = fs.readFileSync("extension/content.js", "utf8");
const manifest = JSON.parse(fs.readFileSync("extension/manifest.json", "utf8"));
const context = vm.createContext({ Map, Object, Number, String, Boolean });
vm.runInContext(utility, context, { timeout: 1000 });
const cache = context.MellojoyPollingHttpCacheUtils.createValidatorCache();
const url = "https://www.mellojoyjapan.com/collections/all";
const first = cache.buildRequest(url, "text/html");
assert.equal(first.validatorHeaderSent, false, "初回pollはvalidatorを持たない");
assert.equal(first.headers.Accept, "text/html");
assert.equal(first.headers["If-None-Match"], undefined);

const response = headers => ({
  status: 200,
  headers: { get(name) { return headers[String(name).toLowerCase()] || null; } }
});
assert.equal(cache.rememberResponse(url, response({
  etag: '"fixture-v1"',
  "last-modified": "Fri, 12 Dec 2026 03:00:00 GMT"
})), true, "ETag/Last-Modifiedを保存");
const next = cache.buildRequest(url, "text/html");
assert.equal(next.validatorHeaderSent, true);
assert.equal(next.headers["If-None-Match"], '"fixture-v1"');
assert.equal(next.headers["If-Modified-Since"], "Fri, 12 Dec 2026 03:00:00 GMT");

const notModified = {
  status: 304,
  headers: { get(name) {
    const values = { etag: '"fixture-v1"', "content-length": "0", "content-encoding": "br", "cache-control": "no-cache" };
    return values[String(name).toLowerCase()] || null;
  } }
};
assert.equal(cache.rememberResponse(url, notModified), true, "304では既存validatorを保持");
const metrics = cache.responseMetrics(notModified, next.validatorHeaderSent, 0);
assert.equal(metrics.responseNotModified, true);
assert.equal(metrics.decodedResponseBytes, 0);
assert.equal(metrics.responseBytesMeasurement, "not-modified");
assert.equal(metrics.responseContentEncodingClass, "br");
assert.equal(metrics.responseCacheControlClass, "no-cache");
assert.equal(metrics.responseContentLengthHeaderBytes, 0);
assert.equal(metrics.validatorHeaderSent, true);

assert.equal(cache.rememberResponse(url, response({ "cache-control": "no-store" })), false,
  "新しい200にvalidatorがなければ古いvalidatorを破棄");
assert.equal(cache.buildRequest(url, "text/html").validatorHeaderSent, false,
  "validatorのない200後は条件付きheaderを送らない");

const scripts = manifest.content_scripts.find(item => item.js?.includes("content.js"))?.js || [];
assert.ok(scripts.indexOf("polling-http-cache-utils.js") >= 0 &&
  scripts.indexOf("polling-http-cache-utils.js") < scripts.indexOf("content.js"),
  "conditional poll utilityをcontent.jsより先に読み込む");
assert.ok(content.includes("pollingHttpCache.buildRequest(pollUrl") &&
  content.includes("pollingHttpCache.buildRequest(collectionUrl"),
  "homepageとcollectionの両pollにURL別validatorを適用");
assert.ok((content.match(/response.status === 304/g) || []).length >= 2 &&
  content.includes("pollState.onSuccess(requestStartedAtEpoch)") &&
  content.includes("collectionPollState.onSuccess(startedAtEpoch)"),
  "304を失敗扱いせずpoll成功として処理");
assert.ok(utility.includes("responseBytesMeasurement") &&
  utility.includes("responseContentLengthHeaderBytes") &&
  utility.includes("responseContentEncodingClass"),
  "decoded body bytesとserver Content-Length/encodingを区別して計測");
assert.ok(content.includes('cache: "no-store"') && content.includes("pollItemsByUrl.set(pollUrl, items)") &&
  content.includes("pollItemsByUrl.set(collectionUrl, items)") &&
  content.includes("dispatchCollectionDetections(cachedItems") &&
  content.includes("dispatchDetections(cachedItems"),
  "HTTP 304では保存済みitemsの観測時刻を更新し、browser cacheに依存せず手動validatorだけで再検証する");
console.log("Conditional HTML polling cache tests: PASS");
console.log("ETag / Last-Modified / 304 / decoded-byte diagnostics verified offline.");

const homepagePollStart = content.indexOf("async function pollOfficialPage()");
const collectionPollStart = content.indexOf("async function pollComparisonCollection()");
const collectionPollEnd = content.indexOf('chrome.storage.local.get(["enabled"', collectionPollStart);
assert.ok(homepagePollStart >= 0 && collectionPollStart > homepagePollStart && collectionPollEnd > collectionPollStart,
  "homepage / collection polling blocks can be isolated");
const homepagePollSource = content.slice(homepagePollStart, collectionPollStart);
const collectionPollSource = content.slice(collectionPollStart, collectionPollEnd);
for (const [label, source] of [["homepage", homepagePollSource], ["collection", collectionPollSource]]) {
  assert.equal((source.match(/new TextEncoder\(\)\.encode\(html\)\.byteLength/g) || []).length, 1,
    label + " HTML body byte length is encoded once per 200 response");
  assert.ok(source.includes("responseBytes: decodedResponseBytes"),
    label + " reuses the measured decoded body byte count in diagnostics");
}
assert.ok(collectionPollSource.includes("const cacheMetrics = pollingHttpCache.responseMetrics") &&
  (collectionPollSource.match(/\.\.\.cacheMetrics/g) || []).length >= 2,
  "collection poll reuses one validator metrics object for dispatch and performance logging");

const strongEtagUrl = "https://www.mellojoyjapan.com/collections/strong-etag-fixture";
assert.equal(cache.rememberResponse(strongEtagUrl, response({ etag: '"fixture-strong-v1"' })), true);
assert.equal(cache.isSameStrongEtag(strongEtagUrl, response({ etag: '"fixture-strong-v1"' })), true,
  "同じstrong ETagなら同一表現と判定");
assert.equal(cache.isSameStrongEtag(strongEtagUrl, response({ etag: '"fixture-strong-v2"' })), false,
  "異なるstrong ETagでは再解析する");
assert.equal(cache.isSameStrongEtag(strongEtagUrl, response({ etag: 'W/"fixture-strong-v1"' })), false,
  "weak ETagでは再解析する");
assert.equal(cache.isSameStrongEtag(strongEtagUrl, response({})), false,
  "ETagがない場合は再解析する");
const weakEtagUrl = "https://www.mellojoyjapan.com/collections/weak-etag-fixture";
cache.rememberResponse(weakEtagUrl, response({ etag: 'W/"weak-v1"' }));
assert.equal(cache.isSameStrongEtag(weakEtagUrl, response({ etag: 'W/"weak-v1"' })), false,
  "保存済みETagがweakの場合も再解析する");

const homepagePollStart = content.indexOf("async function pollOfficialPage()");
const collectionPollStart = content.indexOf("async function pollComparisonCollection()");
const collectionPollEnd = content.indexOf('chrome.storage.local.get(["enabled"', collectionPollStart);
const homepagePollSource = content.slice(homepagePollStart, collectionPollStart);
const collectionPollSource = content.slice(collectionPollStart, collectionPollEnd);
for (const [label, source] of [["homepage", homepagePollSource], ["collection", collectionPollSource]]) {
  assert.ok(source.includes("pollingHttpCache.isSameStrongEtag") &&
    source.includes("Array.isArray(cachedItems)"),
    label + " only skips parsing when a strong ETag and parsed cache both exist");
  assert.ok(source.includes("unchangedRepresentation,"),
    label + " records whether parsing was skipped");
}
assert.ok(homepagePollSource.includes("items = cachedItems;") &&
  collectionPollSource.includes("items = cachedItems;"),
  "both poll sources reuse cached parsed items only for an unchanged strong representation");
