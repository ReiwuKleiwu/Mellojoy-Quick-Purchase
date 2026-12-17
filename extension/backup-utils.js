(() => {
  "use strict";
  const BACKUP_FORMAT = "mellojoy-quick-purchase-backup";
  const BACKUP_VERSION = 1;
  const ARRAY_LIMITS = { communicationLogs: 100, performanceMetrics: 20000, criticalPerformanceMetrics: 5000, detectionTestRuns: 100 };
  const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
  const clone = value => JSON.parse(JSON.stringify(value));
  function sanitizeCheckoutProgressDiagnostics(entries) {
    if (!Array.isArray(entries)) return [];
    const traceUtils = globalThis.MellojoyCheckoutNavigationTraceUtils;
    return entries.map(entry => {
      if (!isObject(entry)) return entry;
      const safe = clone(entry);
      const rawRoute = [safe.senderRoute, safe.senderPageUrl, safe.pageUrl, safe.checkoutUrl, safe.url]
        .find(value => typeof value === "string" && value.trim());
      for (const field of [
        "senderRoute", "senderPageUrl", "pageUrl", "checkoutUrl", "url",
        "requestUrl", "responseUrl", "sessionId", "sessionIdentifier",
        "token", "accessToken", "checkoutToken"
      ]) delete safe[field];
      if (rawRoute && traceUtils?.classifyNavigationUrl) {
        const location = traceUtils.classifyNavigationUrl(rawRoute);
        safe.senderHostClass = location.hostClass;
        safe.senderRouteClass = location.routeClass;
      }
      return safe;
    });
  }
  function sanitizePerformanceMetrics(data) {
    const logUtils = globalThis.MellojoyPerformanceLogUtils;
    if (!logUtils?.sanitizeMetricEntries) return data;
    data.performanceMetrics = logUtils.sanitizeMetricEntries(data.performanceMetrics);
    data.criticalPerformanceMetrics = logUtils.sanitizeMetricEntries(data.criticalPerformanceMetrics);
    data.communicationLogs = logUtils.sanitizeDiagnosticRecords(data.communicationLogs);
    return data;
  }
  function createBackupEnvelope(storage, exportedAt = new Date().toISOString()) {
    if (!isObject(storage)) throw new Error("Cannot read the saved data.");
    const data = clone(storage);
    delete data.discordWebhookUrl;
    data.checkoutProgressDiagnostics = sanitizeCheckoutProgressDiagnostics(data.checkoutProgressDiagnostics);
    const thumbnailUtils = globalThis.MellojoyThumbnailUtils;
    if (thumbnailUtils) data.imageLibrary = thumbnailUtils.pruneAssignedImages(data.imageLibrary, data.candidates);
    const logUtils = globalThis.MellojoyPerformanceLogUtils;
    if (logUtils) Object.assign(data, logUtils.partitionLegacyMetrics(
      data.performanceMetrics, data.criticalPerformanceMetrics
    ));
    sanitizePerformanceMetrics(data);
    data.enabled = false;
    data.dailyConfirmedDate = "";
    data.monitorOwnerTabId = null;
    data.purchaseSession = { status: "idle" };
    data.status = "Restored from backup (monitoring stopped)";
    return {
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_VERSION,
      exportedAt,
      extension: "Mellojoy Quick Purchase",
      data
    };
  }
  function validateBackupEnvelope(value) {
    if (!isObject(value) || value.format !== BACKUP_FORMAT) throw new Error("This is not a Quick Purchase backup.");
    if (value.schemaVersion !== BACKUP_VERSION) throw new Error("Unsupported backup format. Supported: " + BACKUP_VERSION);
    if (!isObject(value.data)) throw new Error("The backup's data is invalid.");
    if (JSON.stringify(value).length > 8 * 1024 * 1024) throw new Error("The backup is too large (over 8 MB).");
    const data = clone(value.data);
    delete data.discordWebhookUrl;
    data.checkoutProgressDiagnostics = sanitizeCheckoutProgressDiagnostics(data.checkoutProgressDiagnostics);
    sanitizePerformanceMetrics(data);
    return data;
  }
  function itemKey(key, item) {
    if (!isObject(item)) return JSON.stringify(item);
    if (item.code) return "code:" + String(item.code).toUpperCase();
    if ((key === "productJsonSnapshots" || key === "productPageHtmlSnapshots") && item.handle) return "handle:" + String(item.handle);
    if (item.id) return "id:" + String(item.id);
    if (key === "variantMappings") return [item.sku, item.handle, item.title].join("|");
    if (item.url) return "url:" + item.url;
    if (item.at || item.timestamp) return "time:" + String(item.at || item.timestamp) + ":" + JSON.stringify(item);
    return JSON.stringify(item);
  }
  function mergeArray(key, current, incoming) {
    if (key === "productPageHtmlSnapshots") {
      const byHandle = new Map();
      for (const item of [...(Array.isArray(incoming) ? incoming : []), ...(Array.isArray(current) ? current : [])]) {
        if (!isObject(item) || !item.handle) continue;
        const previous = byHandle.get(String(item.handle));
        if (!previous || Number(item.fetchedAt || 0) >= Number(previous.fetchedAt || 0)) {
          byHandle.set(String(item.handle), clone(item));
        }
      }
      return [...byHandle.values()].sort((a, b) => Number(b.fetchedAt || 0) - Number(a.fetchedAt || 0)).slice(0, 100);
    }
    if (key === "productJsonSnapshots") {
      const byHandle = new Map();
      for (const item of [...(Array.isArray(incoming) ? incoming : []), ...(Array.isArray(current) ? current : [])]) {
        if (!isObject(item) || !item.handle || !Array.isArray(item.versions)) continue;
        const previous = byHandle.get(String(item.handle));
        const versions = new Map();
        for (const version of [...(previous?.versions || []), ...item.versions]) {
          if (isObject(version) && version.fingerprint) versions.set(String(version.fingerprint), clone(version));
        }
        const mergedVersions = [...versions.values()].sort((a, b) => Number(a.fetchedAt || 0) - Number(b.fetchedAt || 0)).slice(-3);
        byHandle.set(String(item.handle), { ...clone(previous || {}), ...clone(item), versions: mergedVersions });
      }
      return [...byHandle.values()].sort((a, b) => Math.max(...(b.versions || []).map(v => Number(v.fetchedAt) || 0)) - Math.max(...(a.versions || []).map(v => Number(v.fetchedAt) || 0))).slice(0, 120);
    }
    const map = new Map();
    for (const item of Array.isArray(incoming) ? incoming : []) map.set(itemKey(key, item), clone(item));
    for (const item of Array.isArray(current) ? current : []) {
      const id = itemKey(key, item), old = map.get(id);
      map.set(id, isObject(old) && isObject(item) ? { ...clone(item), ...clone(old) } : clone(item));
    }
    const values = [...map.values()];
    const limit = ARRAY_LIMITS[key];
    return limit ? values.slice(-limit) : values;
  }
  function mergeBackupData(current, incoming) {
    if (!isObject(current) || !isObject(incoming)) throw new Error("The restore data has an invalid format.");
    const merged = { ...clone(incoming), ...clone(current) };
    if (current.discordWebhookUrl === undefined) delete merged.discordWebhookUrl;
    else merged.discordWebhookUrl = current.discordWebhookUrl;
    for (const [key, value] of Object.entries(incoming)) {
      if (key === "discordWebhookUrl") continue;
      if (key === "prioritySlots" && (Array.isArray(value) || Array.isArray(current[key]))) {
        const hasSlots = slots => Array.isArray(slots) && slots.some(slot =>
          typeof slot === "string" ? Boolean(slot) : Boolean(slot?.variantCode || slot?.groupCode));
        merged[key] = clone(hasSlots(value) ? value : (current[key] || value));
      } else if (Array.isArray(value) || Array.isArray(current[key])) merged[key] = mergeArray(key, current[key], value);
      else if (isObject(value) && isObject(current[key])) merged[key] = { ...clone(current[key]), ...clone(value) };
      else if (current[key] === undefined) merged[key] = clone(value);
    }
    merged.checkoutProgressDiagnostics = sanitizeCheckoutProgressDiagnostics(merged.checkoutProgressDiagnostics);
    merged.enabled = false;
    merged.dailyConfirmedDate = "";
    merged.monitorOwnerTabId = null;
    merged.purchaseSession = { status: "idle" };
    merged.status = "Restored from backup (monitoring stopped)";
    const thumbnailUtils = globalThis.MellojoyThumbnailUtils;
    if (thumbnailUtils) merged.imageLibrary = thumbnailUtils.pruneAssignedImages(merged.imageLibrary, merged.candidates);
    const logUtils = globalThis.MellojoyPerformanceLogUtils;
    if (logUtils) Object.assign(merged, logUtils.partitionLegacyMetrics(
      merged.performanceMetrics, merged.criticalPerformanceMetrics
    ));
    sanitizePerformanceMetrics(merged);
    return merged;
  }
  function summarizeBackup(data) {
    const count = key => Array.isArray(data[key]) ? data[key].length : 0;
    const logSummary = globalThis.MellojoyPerformanceLogUtils?.summarize(data) || {
      normal: count("performanceMetrics"),
      critical: count("criticalPerformanceMetrics"),
      total: count("performanceMetrics") + count("criticalPerformanceMetrics")
    };
    return {
      candidates: count("candidates"),
      discoveredProducts: count("discoveredProducts"),
      productJsonSnapshots: count("productJsonSnapshots"),
      productPageHtmlSnapshots: count("productPageHtmlSnapshots"),
      productJsonSnapshotVersions: Array.isArray(data.productJsonSnapshots) ? data.productJsonSnapshots.reduce((sum, item) => sum + (Array.isArray(item.versions) ? item.versions.length : 0), 0) : 0,
      imageLibrary: count("imageLibrary"),
      variantMappings: isObject(data.variantMappings) ? Object.keys(data.variantMappings).length : count("variantMappings"),
      prioritySlots: count("prioritySlots"),
      performanceMetrics: logSummary.total,
      normalPerformanceMetrics: logSummary.normal,
      criticalPerformanceMetrics: logSummary.critical
    };
  }
  function buildCatalogProposal(canonicalCatalog, candidates) {
    if (!Array.isArray(canonicalCatalog) || !Array.isArray(candidates)) throw new Error("The catalog has an invalid format.");
    const byCode = new Map(canonicalCatalog.map(item => [String(item.code).toUpperCase(), clone(item)]));
    const added = [];
    for (const candidate of candidates) {
      const code = String(candidate?.code || "").trim().toUpperCase();
      if (!/^(?:A|B|D|Z)\d{3}(?:-\d{1,2})?$/.test(code) || byCode.has(code)) continue;
      const entry = {
        code,
        name: String(candidate.name || candidate.productName || "").trim(),
        texture: String(candidate.texture || "未分類"),
        status: ["未確認", "要確認", "確認済み", "コード不一致"].includes(candidate.status) ? candidate.status : "未確認",
        enabledForPurchase: false,
        ...(candidate.parentCode ? { parentCode: String(candidate.parentCode) } : {}),
        ...(candidate.variantName ? { variantName: String(candidate.variantName) } : {})
      };
      if (!entry.name) continue;
      byCode.set(code, entry);
      added.push(code);
    }
    const catalog = [...byCode.values()].sort((a, b) => a.code.localeCompare(b.code, "en", { numeric: true }));
    const markdown = [
      "# Product catalog (Git update proposal)",
      "",
      "| Code | Name | Texture | Status | Parent |",
      "|---|---|---|---|---|",
      ...catalog.map(item => "| " + [item.code, item.name, item.texture || "未分類", item.status || "未確認", item.parentCode || "—"].map(v => String(v).replace(/\|/g, "/").replace(/\n/g, " ")).join(" | ") + " |"),
      "",
      "Generated from the extension's local data. Compare it with the official catalog before committing."
    ].join("\n");
    return { catalog, addedCodes: added, markdown };
  }
  window.MellojoyBackupUtils = Object.freeze({
    BACKUP_FORMAT, BACKUP_VERSION, createBackupEnvelope, validateBackupEnvelope,
    mergeBackupData, summarizeBackup, buildCatalogProposal, sanitizeCheckoutProgressDiagnostics
  });
})();