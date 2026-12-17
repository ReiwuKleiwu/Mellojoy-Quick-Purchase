import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { performance } from "node:perf_hooks";

const context = { globalThis: null, URL, JSON, Math, Number, String, Array, Object, Map, Set, RegExp, Error };
context.globalThis = context;
vm.runInNewContext(fs.readFileSync("extension/performance-log-utils.js", "utf8"), context);
const api = context.MellojoyPerformanceLogUtils;
context.window = {};
vm.runInNewContext(fs.readFileSync("extension/backup-utils.js", "utf8"), context);
const backupApi = context.window.MellojoyBackupUtils;
const metric = (at, metrics) => ({ at, metrics });

const privacyText = api.sanitizeDiagnosticText(
  "Webhook https://discord.com/api/webhooks/123456789012345678/private-webhook " +
  "Cookie: private-cookie; Path=/ Authorization: Bearer private-bearer " +
  "sessionId=private-session token=private-token person@example.invalid " +
  "https://www.mellojoyjapan.com/checkouts/cn/private-checkout?token=private-query " +
  "https://www.mellojoyjapan.com/products/a035.js?variant=123#private-fragment"
);
assert.ok(privacyText.includes("[redacted-webhook-url]"));
assert.ok(privacyText.includes("Cookie=[redacted]"));
assert.ok(privacyText.includes("Authorization=[redacted]"));
assert.ok(privacyText.includes("sessionId=[redacted]"));
assert.ok(privacyText.includes("token=[redacted]"));
assert.ok(privacyText.includes("[redacted-email]"));
assert.ok(privacyText.includes("https://www.mellojoyjapan.com/checkouts/[redacted]"));
assert.ok(privacyText.includes("https://www.mellojoyjapan.com/products/a035.js"));
assert.ok(!privacyText.includes("private-"));
const edgeCasePrivacyText = api.sanitizeDiagnosticText(
  "Authorization: plain-secret X-Auth: ignored-but-not-classified " +
  "Webhook https://discordapp.com/api/webhooks/987654321/private-legacy-hook"
);
assert.ok(edgeCasePrivacyText.includes("Authorization=[redacted]"),
  "AuthorizationヘッダーはBearer/Basic以外の形式でも値を保存しない");
assert.ok(edgeCasePrivacyText.includes("[redacted-webhook-url]"),
  "旧discordapp.com形式のWebhook URLもredactする");
assert.ok(!edgeCasePrivacyText.includes("plain-secret"));
assert.ok(!edgeCasePrivacyText.includes("private-legacy-hook"));
const bodyFieldPrivacy = api.sanitizeDiagnosticValue({
  responseBody: "private-response-body",
  requestBody: "private-request-body",
  nested: { rawResponse: "private-raw-response" }
});
assert.deepEqual(JSON.parse(JSON.stringify(bodyFieldPrivacy)), { nested: {} },
  "response/request body系の値はログ・backupコピーから除去する");
const privacyObject = api.sanitizeDiagnosticValue({
  discordWebhookUrl: "private-webhook",
  cookie: "private-cookie",
  sessionId: "private-session",
  nested: { responseBodyPreview: "private-body", authorization: "private-auth", message: "token=private-token" }
});
assert.equal(privacyObject.discordWebhookUrl, undefined);
assert.equal(privacyObject.cookie, undefined);
assert.equal(privacyObject.sessionId, undefined);
assert.equal(privacyObject.nested.responseBodyPreview, undefined);
assert.equal(privacyObject.nested.authorization, undefined);
assert.ok(!JSON.stringify(privacyObject).includes("private-"));


assert.equal(api.NORMAL_LIMIT, 20000);
assert.equal(api.CRITICAL_LIMIT, 5000);
assert.equal(api.isCriticalMetric({ source: "product-json-fetch" }), true);
assert.equal(api.isCriticalMetric({ source: "product-page-html-fetch", status: 200 }), true, "HTML代替取得の成功・失敗ログを重要枠に保持する");
assert.equal(api.isCriticalMetric({ source: "cart-validation", cartVerified: true }), true);
assert.equal(api.isCriticalMetric({ source: "purchase-flow", batchSkus: ["A035"] }), true);
assert.equal(api.isCriticalMetric({ source: "ajax-product-json", error: "HTTP 404" }), true);
assert.equal(api.isCriticalMetric({ source: "poll-html", error: "Failed to fetch" }), true);
assert.equal(api.isCriticalMetric({ source: "page-comparison", event: "stock-state-change" }), true);
assert.equal(api.isCriticalMetric({ source: "page-comparison", event: "first-seen" }), false);
assert.equal(api.isCriticalMetric({ source: "poll-html", status: 200 }), false);

const legacy = [
  metric(1, { source: "poll-html", status: 200 }),
  metric(2, { source: "product-json-fetch", status: 404, error: "HTTP 404" }),
  metric(3, { source: "purchase-flow", batchSkus: ["A035"] })
];
const partitioned = api.partitionLegacyMetrics(legacy);
assert.equal(partitioned.performanceMetrics.length, 1, "通常ログは通常枠へ移行する");
assert.equal(partitioned.criticalPerformanceMetrics.length, 2, "重要ログは専用枠へ移行する");
assert.equal(partitioned.performanceMetricsSchemaVersion, 2);

const nextNormal = api.appendMetric(partitioned, metric(4, { source: "poll-html", status: 200 }));
assert.equal(nextNormal.performanceMetrics.length, 2);
assert.equal(nextNormal.criticalPerformanceMetrics.length, 2, "通常ログ追加で重要ログを押し出さない");
const nextCritical = api.appendMetric(nextNormal, metric(5, { source: "cart-validation", cartVerified: false }));
assert.equal(nextCritical.criticalPerformanceMetrics.length, 3);
assert.equal(nextCritical.performanceMetrics.length, 2);

const combined = api.mergeForExport(nextCritical);
assert.deepEqual(Array.from(combined, item => item.at), [1, 2, 3, 4, 5], "JSON/CSV出力用に両枠を時系列統合する");
const legacySecretMetric = metric(6, {
  source: "product-json-fetch", error: "HTTP 404",
  requestUrl: "https://www.mellojoyjapan.com/products/a035.js?token=private-query",
  responseUrl: "https://www.mellojoyjapan.com/products/a035.js?session=private-session",
  responseBodyPreview: "Cookie: private-cookie https://discord.com/api/webhooks/private-webhook",
  errorName: "HttpError", errorMessage: "private-error-message"
});
const safeExport = api.mergeForExport({
  performanceMetricsSchemaVersion: api.SCHEMA_VERSION,
  performanceMetrics: [legacySecretMetric], criticalPerformanceMetrics: []
});
assert.equal(safeExport[0].metrics.requestUrl, undefined, "JSON/CSV export strips legacy raw request URLs");
assert.equal(safeExport[0].metrics.responseUrl, undefined, "JSON/CSV export strips legacy raw response URLs");
assert.equal(safeExport[0].metrics.responseBodyPreview, undefined, "JSON/CSV export strips legacy response body");
assert.equal(safeExport[0].metrics.errorMessage, undefined, "JSON/CSV export strips legacy error messages");
assert.equal(safeExport[0].metrics.diagnosticPrivacyRedacted, true);
assert.ok(!JSON.stringify(safeExport).includes("private"), "legacy export no longer contains query/session/body secrets");
assert.ok(legacySecretMetric.metrics.requestUrl.includes("private-query"), "export sanitization does not mutate the stored source record");

const countFixture = Array.from({ length: api.NORMAL_LIMIT + 1 }, (_, i) => metric(i, { source: "poll-html" }));
const trimmedCount = api.trimBucket(countFixture, api.NORMAL_LIMIT, api.NORMAL_BYTE_LIMIT);
assert.equal(trimmedCount.records.length, api.NORMAL_LIMIT, "通常ログは最大20,000件");
assert.equal(trimmedCount.records[0].at, 1, "上限超過時は古い通常ログから削除する");

const large = metric(10, { source: "poll-html", payload: "x".repeat(1000) });
const trimmedBytes = api.trimBucket([large, large, large], 100, 2500);
assert.ok(trimmedBytes.bytes <= 2500, "件数だけでなく保存バイト数も制限する");
assert.ok(trimmedBytes.records.length < 3, "バイト上限超過時に古いレコードを整理する");

let loadStorage = api.partitionLegacyMetrics([]);
const loadStartedAt = performance.now();
for (let i = 0; i < 1000; i++) {
  loadStorage = api.appendMetric(loadStorage, metric(i, { source: "poll-html", status: 200, fetchMs: i }));
}
const appendDurationMs = performance.now() - loadStartedAt;
assert.equal(loadStorage.performanceMetrics.length, 1000);
assert.ok(appendDurationMs < 3000, "1,000件の保存データ更新を3秒以内に処理する（実測 " + appendDurationMs.toFixed(1) + "ms）");

const backgroundSource = fs.readFileSync("extension/background.js", "utf8");
const metricWriterStart = backgroundSource.indexOf("function addPerformanceMetric(");
const metricWriterEnd = backgroundSource.indexOf("\nchrome.alarms.onAlarm", metricWriterStart);
assert.ok(metricWriterStart >= 0 && metricWriterEnd > metricWriterStart, "本番の計測保存関数を抽出できる");
const mockStore = {};
let mockWrites = 0;
const cloneStorageValue = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
const chrome = { storage: { local: {
  get: async keys => Object.fromEntries(keys.map(key => [key, cloneStorageValue(mockStore[key])])),
  set: async values => { Object.assign(mockStore, cloneStorageValue(values)); mockWrites++; }
} } };
const writerContext = { chrome, Promise, Date, MellojoyPerformanceLogUtils: api, ensurePerformanceMetricDay: async () => mockStore };
vm.runInNewContext(
  "let communicationLogQueue = Promise.resolve();\n" + backgroundSource.slice(metricWriterStart, metricWriterEnd),
  writerContext
);
const storageStartedAt = performance.now();
for (let i = 0; i < 1000; i++) {
  await writerContext.addPerformanceMetric({ source: "poll-html", status: 200, fetchMs: i });
}
const storageDurationMs = performance.now() - storageStartedAt;
assert.equal(mockWrites, 1000, "本番保存関数が1,000件をstorageへ保存する");
assert.equal(mockStore.performanceMetrics.length, 1000);
assert.ok(storageDurationMs < 5000, "モックstorageを使った1,000件の保存を5秒以内に処理する（実測 " + storageDurationMs.toFixed(1) + "ms）");

const privacyStore = {};
const privacyChrome = { storage: { local: {
  get: async keys => {
    const list = Array.isArray(keys) ? keys : [keys];
    return Object.fromEntries(list.map(key => [key, cloneStorageValue(privacyStore[key])]));
  },
  set: async values => { Object.assign(privacyStore, cloneStorageValue(values)); }
} } };
const communicationWriterStart = backgroundSource.indexOf("function addCommunicationLog(");
const communicationWriterEnd = backgroundSource.indexOf("\nfunction addPerformanceMetric(", communicationWriterStart);
assert.ok(communicationWriterStart >= 0 && communicationWriterEnd > communicationWriterStart,
  "本番の通信ログ保存関数を抽出できる");
const communicationWriterContext = {
  chrome: privacyChrome, Promise, Date, URL, MellojoyPerformanceLogUtils: api,
  ensurePerformanceMetricDay: async () => privacyStore
};
vm.runInNewContext(
  "let communicationLogQueue = Promise.resolve();\n" +
    backgroundSource.slice(communicationWriterStart, communicationWriterEnd),
  communicationWriterContext
);
await communicationWriterContext.addCommunicationLog({
  direction: "Collect",
  message: "Webhook https://discord.com/api/webhooks/123456789012345678/private-webhook Cookie: private-cookie person@example.invalid",
  sessionId: "private-session"
});
assert.ok(!JSON.stringify(privacyStore.communicationLogs).includes("private-"),
  "本番の通信ログ保存直前に秘密情報をredactする");

const privacyMetricWriterContext = {
  chrome: privacyChrome, Promise, Date, URL, MellojoyPerformanceLogUtils: api,
  ensurePerformanceMetricDay: async () => privacyStore
};
vm.runInNewContext(
  "let communicationLogQueue = Promise.resolve();\n" +
    backgroundSource.slice(metricWriterStart, metricWriterEnd),
  privacyMetricWriterContext
);
await privacyMetricWriterContext.addPerformanceMetric({
  source: "poll-html",
  message: "Authorization: Bearer private-bearer token=private-token person@example.invalid",
  cookie: "private-cookie"
});
assert.ok(!JSON.stringify(privacyStore.performanceMetrics).includes("private-"),
  "本番の性能ログ保存直前に秘密情報をredactする");

const backupNormal = api.trimBucket(
  Array.from({ length: api.NORMAL_LIMIT }, (_, i) => metric(i, { source: "poll-html", status: 200, fetchMs: 10, parseMs: 2, totalCount: 100 })),
  api.NORMAL_LIMIT, api.NORMAL_BYTE_LIMIT
).records;
const backupCritical = api.trimBucket(
  Array.from({ length: api.CRITICAL_LIMIT }, (_, i) => metric(i, {
    source: "product-json-fetch", productCode: "A035", status: 404,
    requestHostClass: "official", requestRouteClass: "product-json",
    requestUrl: "https://www.mellojoyjapan.com/products/a035.js?token=private-token",
    responseUrl: "https://www.mellojoyjapan.com/products/a035.js?session=private-session",
    responseBodyPreview: "Cookie: private-cookie " + "x".repeat(512), responseBodyTruncated: true,
    errorName: "Error", errorMessage: "private-error-message", errorClass: "http-error"
  })),
  api.CRITICAL_LIMIT, api.CRITICAL_BYTE_LIMIT
).records;
const backupEnvelope = backupApi.createBackupEnvelope({
  candidates: [{ code: "A035", name: "Mini Land" }],
  performanceMetrics: backupNormal,
  criticalPerformanceMetrics: backupCritical,
  communicationLogs: [{
    direction: "Collect",
    message: "Webhook https://discord.com/api/webhooks/123456789012345678/private-webhook Cookie: private-cookie person@example.invalid",
    authorization: "private-auth",
    sessionId: "private-session"
  }]
});
const backupMetric = backupEnvelope.data.criticalPerformanceMetrics[0].metrics;
assert.equal(backupMetric.requestUrl, undefined, "バックアップから既存の生要求URLを除去する");
assert.equal(backupMetric.responseUrl, undefined, "バックアップから既存の生応答URLを除去する");
assert.equal(backupMetric.responseBodyPreview, undefined, "バックアップから既存の本文プレビューを除去する");
assert.equal(backupMetric.errorMessage, undefined, "バックアップから既存の例外メッセージを除去する");
assert.equal(backupMetric.diagnosticPrivacyRedacted, true);
assert.ok(!JSON.stringify(backupEnvelope).includes("private"), "バックアップに旧診断の秘密値を含めない");
assert.ok(!JSON.stringify(backupEnvelope.data.communicationLogs).includes("private-"),
  "バックアップの通信ログからWebhook/Cookie/email/session情報をredactする");
assert.equal(backupEnvelope.data.communicationLogs[0].authorization, undefined);
assert.equal(backupEnvelope.data.communicationLogs[0].sessionId, undefined);
const legacyBackupData = {
  communicationLogs: [{ message: "Cookie: private-cookie https://discord.com/api/webhooks/123456789012345678/private-webhook" }],
  criticalPerformanceMetrics: [{
    at: 7, metrics: {
      source: "product-json-fetch", error: "HTTP 404",
      requestUrl: "https://www.mellojoyjapan.com/products/a035.js?token=private-token",
      responseBodyPreview: "Cookie: private-cookie", errorMessage: "private-message"
    }
  }]
};
const validatedBackup = backupApi.validateBackupEnvelope({
  format: "mellojoy-quick-purchase-backup", schemaVersion: 1, data: legacyBackupData
});
assert.equal(validatedBackup.criticalPerformanceMetrics[0].metrics.requestUrl, undefined,
  "バックアップの検証・復元時も既存URLをredactする");
assert.ok(!JSON.stringify(validatedBackup).includes("private"));
assert.ok(!JSON.stringify(validatedBackup.communicationLogs).includes("private-"),
  "バックアップ検証時も既存通信ログをredactする");
const mergedBackup = backupApi.mergeBackupData({}, legacyBackupData);
assert.equal(mergedBackup.criticalPerformanceMetrics[0].metrics.responseBodyPreview, undefined,
  "バックアップ統合時も既存本文をredactする");
assert.ok(!JSON.stringify(mergedBackup).includes("private"));
assert.ok(!JSON.stringify(mergedBackup.communicationLogs).includes("private-"),
  "バックアップ統合時も既存通信ログをredactする");
const backupBytes = Buffer.byteLength(JSON.stringify(backupEnvelope));
assert.ok(backupBytes < 8 * 1024 * 1024, "上限内のログを含む代表バックアップが既存の8MB制限内に収まる（実測 " + backupBytes + " bytes）");

console.log("Performance log retention tests passed. Helper append 1,000: " + appendDurationMs.toFixed(1) + "ms; mock storage writes 1,000: " + storageDurationMs.toFixed(1) + "ms; representative backup: " + backupBytes + " bytes.");
