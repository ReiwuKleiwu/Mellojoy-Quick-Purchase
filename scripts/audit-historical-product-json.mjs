import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const root = process.cwd();
const privateInputDir = path.resolve(process.env.PRIVATE_REVIEW_UPLOAD_DIR || "review-upload");
const outputDir = path.resolve(process.env.HISTORICAL_PRODUCT_AUDIT_DIR || "artifacts/historical-product-json-audit");
const snapshotPaths = [
  "review-upload/mellojoy-product-json-snapshots-2026-12-09.json",
  "review-upload/mellojoy-product-json-snapshots-2026-12-10.json",
  "review-upload/mellojoy-product-json-snapshots-2026-12-11.json",
  "review-upload/mellojoy-product-json-snapshots-2026-12-12.json",
  "review-upload/mellojoy-product-json-snapshots-2026-12-13.json"
];
const backupPaths = [
  "review-upload/mellojoy-full-backup-2026-12-12T03-03-27-834Z.json",
  "review-upload/mellojoy-full-backup-2026-12-13T03-58-33-747Z.json"
];
const inputPaths = [...snapshotPaths, ...backupPaths];
const readJson = file => JSON.parse(fs.readFileSync(path.join(privateInputDir, path.basename(file)), "utf8"));
const missingInputs = inputPaths.filter(file => !fs.existsSync(path.join(privateInputDir, path.basename(file))));
if (missingInputs.length) {
  throw new Error("Private historical exports are not present. Set PRIVATE_REVIEW_UPLOAD_DIR to an owner-controlled private directory containing the required exports; raw exports are intentionally not committed to this repository. Missing: " + missingInputs.map(file => path.basename(file)).join(", "));
}
const catalog = readJson("extension/catalog.json");
const snapshotSources = snapshotPaths.map(readJson);
const backups = backupPaths.map(readJson);
for (const backup of backups) {
  assert.equal(backup.format, "mellojoy-quick-purchase-backup");
  assert.ok(Array.isArray(backup.data?.productJsonSnapshots), "Full Backup must contain Product JSON snapshots");
}

function parseFingerprint(version) {
  try {
    const value = JSON.parse(version?.fingerprint || "{}");
    if (value && typeof value === "object") return value;
  } catch {}
  return {};
}
function compactVersion(version, fallback = {}) {
  const fingerprint = parseFingerprint(version);
  const variants = (Array.isArray(fingerprint.variants) ? fingerprint.variants :
    Array.isArray(version?.variants) ? version.variants : []).map(variant => ({
      id: Number(variant.id) || null,
      title: String(variant.title || ""),
      options: Array.isArray(variant.options) ? variant.options.map(String) : [],
      sku: String(variant.sku || ""),
      available: typeof variant.available === "boolean" ? variant.available : null,
      price: variant.price ?? null
    }));
  const handle = String(fingerprint.handle || version?.handle || fallback.handle || "");
  const productId = Number(fingerprint.productId || version?.productId || fallback.productId) || null;
  const title = String(fingerprint.title || version?.title || fallback.title || "");
  const price = fingerprint.price ?? version?.price ?? fallback.price ?? null;
  const available = typeof fingerprint.available === "boolean" ? fingerprint.available :
    typeof version?.available === "boolean" ? version.available :
    variants.some(item => item.available === true) ? true :
    variants.length && variants.every(item => item.available === false) ? false : null;
  return {
    fetchedAt: Number(version?.fetchedAt) || null,
    createdAt: version?.createdAt || null,
    handle, productId, title, price, available, variants,
    options: Array.isArray(fingerprint.options) ? fingerprint.options : [],
    fingerprint: JSON.stringify({ productId, handle, title, price, available, variants })
  };
}

const collected = [];
const sourceExportTimes = [];
for (let index = 0; index < snapshotSources.length; index += 1) {
  const source = snapshotSources[index];
  sourceExportTimes.push(source.exportedAt);
  for (const product of source.products || []) {
    collected.push({
      handle: String(product.handle || ""),
      productId: Number(product.productId) || null,
      title: String(product.title || ""),
      versions: (product.versions || []).map(version => compactVersion(version, product)),
      source: snapshotPaths[index]
    });
  }
}
for (let index = 0; index < backups.length; index += 1) {
  const backup = backups[index];
  sourceExportTimes.push(backup.exportedAt);
  for (const product of backup.data.productJsonSnapshots || []) {
    collected.push({
      handle: String(product.handle || ""),
      productId: Number(product.productId) || null,
      title: String(product.title || ""),
      versions: (product.versions || []).map(version => compactVersion(version, product)),
      source: backupPaths[index]
    });
  }
}

const mergedByHandle = new Map();
for (const entry of collected) {
  if (!entry.handle) continue;
  const current = mergedByHandle.get(entry.handle) || {
    handle: entry.handle, productId: entry.productId, title: entry.title,
    versions: [], sources: [], productIds: new Set(), titles: new Set()
  };
  if (entry.productId) current.productIds.add(entry.productId);
  if (entry.title) current.titles.add(entry.title);
  current.sources.push(entry.source);
  for (const version of entry.versions) {
    const key = JSON.stringify([version.fetchedAt, version.fingerprint]);
    if (!current.versions.some(item => JSON.stringify([item.fetchedAt, item.fingerprint]) === key)) current.versions.push(version);
  }
  current.versions.sort((a, b) => (a.fetchedAt || 0) - (b.fetchedAt || 0));
  const latest = current.versions.at(-1);
  const latestFingerprint = parseFingerprint(latest);
  current.productId = latestFingerprint.productId || current.productId;
  current.title = latestFingerprint.title || current.title;
  mergedByHandle.set(entry.handle, current);
}
const mergedProducts = [...mergedByHandle.values()].map(entry => ({
  handle: entry.handle, productId: entry.productId, title: entry.title, versions: entry.versions, sources: entry.sources
}));
const exportedAt = sourceExportTimes.filter(Boolean).sort().at(-1);
const exportMs = Date.parse(exportedAt);
assert.ok(Number.isFinite(exportMs), "latest source export time must be valid");

const utilityContext = {};
vm.runInNewContext(fs.readFileSync(path.join(root, "extension/product-json-collection-utils.js"), "utf8"), utilityContext);
const utils = utilityContext.MellojoyProductJsonCollectionUtils;
assert.ok(utils?.prepareAuditProducts && utils?.auditCatalog, "production Product JSON audit utilities must load");
const prepared = utils.prepareAuditProducts(mergedProducts, { now: exportMs, maxAgeMs: 5 * 60 * 1000 });
const audit = utils.auditCatalog(catalog, prepared, mergedProducts.length, {}, { collectionComplete: false });
const auditByCode = new Map(audit.results.map(row => [row.code, row]));
const parentCodes = new Set(catalog.map(item => String(item.parentCode || "").toUpperCase()).filter(Boolean));
const leaves = catalog.filter(item => /^(?:A|B|D|Z)\d{3}(?:-\d{1,2})?$/.test(String(item.code || "").toUpperCase()) &&
  !parentCodes.has(String(item.code || "").toUpperCase()));
assert.equal(catalog.length, 114);
assert.equal(leaves.length, 103);

const CODE_RE = /\b(?:A|B|D|Z)\d{3}(?:-\d{1,2})?\b/g;
function productEvidence(product) {
  const latest = product.versions.at(-1);
  const fp = parseFingerprint(latest);
  const latestVariants = Array.isArray(fp.variants) ? fp.variants : [];
  const variantById = new Map();
  for (const version of product.versions) {
    const versionFingerprint = parseFingerprint(version);
    for (const variant of versionFingerprint.variants || []) {
      const id = Number(variant.id) || null;
      if (!id) continue;
      const previous = variantById.get(id);
      if (!previous || (Number(version.fetchedAt) || 0) >= (Number(previous.fetchedAt) || 0)) {
        variantById.set(id, { ...variant, fetchedAt: version.fetchedAt });
      }
    }
  }
  const titleCodes = [...new Set(String(fp.title || product.title).toUpperCase().match(CODE_RE) || [])];
  const variantEvidence = [...variantById.values()].map(variant => ({
    id: Number(variant.id) || null,
    title: String(variant.title || ""),
    sku: String(variant.sku || ""),
    codes: [...new Set([variant.title, variant.sku].join(" ").toUpperCase().match(CODE_RE) || [])],
    availableAtFetch: typeof variant.available === "boolean" ? variant.available : null,
    fetchedAt: variant.fetchedAt
  }));
  const latestVariantEvidence = latestVariants.map(variant => ({
    id: Number(variant.id) || null, title: String(variant.title || ""),
    sku: String(variant.sku || ""), availableAtFetch: typeof variant.available === "boolean" ? variant.available : null
  }));
  return {
    handle: product.handle, productId: product.productId, officialTitle: product.title,
    titleCodes, variants: variantEvidence, latestVariants: latestVariantEvidence,
    latestFetchedAt: latest.fetchedAt, sourceFiles: [...new Set(product.sources || [])]
  };
}
const evidenceProducts = mergedProducts.map(productEvidence);
const evidenceByHandle = new Map(evidenceProducts.map(product => [product.handle, product]));

const results = leaves.map(candidate => {
  const code = String(candidate.code).toUpperCase();
  const auditRow = auditByCode.get(code) || {};
  const expectedHandle = (() => {
    try {
      const url = new URL(String(candidate.productUrl || ""));
      return url.origin === "https://www.mellojoyjapan.com" ? decodeURIComponent(url.pathname.split("/").filter(Boolean).at(-1) || "") : "";
    } catch { return ""; }
  })();
  const exactCodeCandidates = evidenceProducts.filter(product =>
    product.titleCodes.includes(code) || product.variants.some(variant => variant.codes.includes(code)));
  const candidates = evidenceProducts.filter(product => {
    const idHit = candidate.variantId && product.variants.some(variant => variant.id === Number(candidate.variantId));
    const handleHit = expectedHandle && product.handle === expectedHandle;
    return exactCodeCandidates.includes(product) || idHit || handleHit;
  });
  const exactIdProducts = evidenceProducts.filter(product =>
    candidate.variantId && product.variants.some(variant => variant.id === Number(candidate.variantId)));
  const variantTitleCandidates = candidates.filter(product =>
    product.variants.some(variant => variant.codes.includes(code)) &&
    !product.variants.some(variant => variant.id === Number(candidate.variantId)));
  const singleVariantCandidates = candidates.filter(product =>
    product.titleCodes.includes(code) && product.latestVariants.length === 1 &&
    !product.variants.some(variant => variant.id === Number(candidate.variantId)));
  const productEvidenceForRow = candidates.length ? candidates : (auditRow.handle && evidenceByHandle.has(auditRow.handle)
    ? [evidenceByHandle.get(auditRow.handle)] : []);
  const auditMismatch = String(auditRow.reason || "").includes("コード") &&
    (String(auditRow.reason || "").includes("一致") || String(auditRow.reason || "").includes("確認"));
  let evidenceClass = "no-exact-official-evidence";
  if (exactIdProducts.length === 1) evidenceClass = "registered-variant-id-exact";
  else if (exactIdProducts.length > 1 || (auditRow.matchReason === "multiple-products" && (exactCodeCandidates.length > 0 || candidate.variantId || expectedHandle))) evidenceClass = "ambiguous-multiple-candidates";
  else if (variantTitleCandidates.length) evidenceClass = "variant-title-exact-code-missing-registered-id";
  else if (singleVariantCandidates.length) evidenceClass = "single-variant-exact-product-code";
  else if (auditMismatch) evidenceClass = "official-code-or-variant-mismatch";
  return {
    code, catalogName: candidate.name,
    registeredVariantId: Number(candidate.variantId) || null,
    registeredProductUrl: candidate.productUrl || null,
    registeredOfficialTitle: candidate.officialTitle || null,
    evidenceClass,
    auditClassificationAtExport: auditRow.classification || "要確認",
    auditReason: auditRow.reason || "Product JSON evidence not found",
    auditMatchReason: auditRow.matchReason || "not-found",
    auditMatchMode: auditRow.matchMode || "",
    auditVariantId: auditRow.variantId || null,
    auditSnapshotFresh: auditRow.snapshotFresh === true,
    auditAvailabilityAtExport: auditRow.availability || "不明",
    exactCodeCandidateCount: exactCodeCandidates.length,
    variantTitleCandidateCount: variantTitleCandidates.length,
    singleVariantCandidateCount: singleVariantCandidates.length,
    exactIdProductCount: exactIdProducts.length,
    candidates: productEvidenceForRow
  };
});

const leadMap = new Map();
function addLead(codeValue, source, urlValue, variantIdValue) {
  const code = String(codeValue || "").toUpperCase();
  if (!/^(?:A|B|D|Z)\d{3}(?:-\d{1,2})?$/.test(code)) return;
  const item = leadMap.get(code) || { code, sources: new Set(), paths: new Set(), variantIds: new Set() };
  item.sources.add(source);
  if (urlValue) {
    try {
      const url = new URL(String(urlValue));
      if (url.origin === "https://www.mellojoyjapan.com") item.paths.add(url.pathname);
    } catch {}
  }
  if (Number(variantIdValue)) item.variantIds.add(Number(variantIdValue));
  leadMap.set(code, item);
}
for (const backup of backups) {
  for (const [code, item] of Object.entries(backup.data.lastDetections || {})) addLead(code, "lastDetections", item?.url, item?.variantId);
  for (const item of backup.data.discoveredProducts || []) addLead(item?.catalogMatchCode || item?.code, "discoveredProducts", item?.url, item?.variantId);
  for (const row of backup.data.performanceMetrics || []) {
    const metric = row?.metrics || {};
    addLead(metric.productCode || metric.code, "performanceMetrics", metric.productUrl, metric.variantId);
  }
  for (const row of backup.data.criticalPerformanceMetrics || []) {
    const metric = row?.metrics || {};
    addLead(metric.productCode || metric.code, "criticalPerformanceMetrics", metric.productUrl, metric.variantId);
  }
}
const detectionLeads = [...leadMap.values()].map(item => ({
  code: item.code, sources: [...item.sources], observedProductPaths: [...item.paths],
  observedVariantIds: [...item.variantIds]
}));

const summary = {
  catalogRecords: catalog.length,
  parentSeriesRecords: catalog.length - leaves.length,
  purchasableLeafRecords: leaves.length,
  sourceFiles: inputPaths,
  sourceExportTimes,
  mergedUniqueHandles: mergedProducts.length,
  mergedVersions: mergedProducts.reduce((sum, item) => sum + item.versions.length, 0),
  uniqueVariantIds: new Set(evidenceProducts.flatMap(item => item.variants.map(variant => variant.id).filter(Boolean))).size,
  exactProductOrVariantCodeMatches: results.filter(item => item.exactCodeCandidateCount > 0).length,
  officialEvidenceCandidateMatches: results.filter(item => item.candidates.length > 0).length,
  idOrHandleOnlyMatches: results.filter(item => item.candidates.length > 0 && item.exactCodeCandidateCount === 0).length,
  registeredVariantIdExact: results.filter(item => item.evidenceClass === "registered-variant-id-exact").length,
  variantTitleCodeButRegisteredIdMissing: results.filter(item => item.variantTitleCandidateCount > 0).length,
  singleVariantProductCodeCandidates: results.filter(item => item.singleVariantCandidateCount > 0).length,
  ambiguousCandidates: results.filter(item => item.evidenceClass === "ambiguous-multiple-candidates").length,
  nameOnlyAmbiguousCandidates: results.filter(item => item.auditMatchReason === "multiple-products" && item.exactCodeCandidateCount === 0 && !item.registeredVariantId && !item.registeredProductUrl).length,
  explicitCodeOrVariantMismatches: results.filter(item => item.evidenceClass === "official-code-or-variant-mismatch").length,
  noExactOfficialEvidence: results.filter(item => item.exactCodeCandidateCount === 0).length,
  catalogRegisteredVariantIds: leaves.filter(item => Number(item.variantId)).length,
  catalogRegisteredProductUrls: leaves.filter(item => item.productUrl).length,
  catalogRegisteredOfficialTitles: leaves.filter(item => item.officialTitle).length,
  detectionLeadCodes: detectionLeads.length,
  detectionLeadPaths: detectionLeads.reduce((sum, item) => sum + item.observedProductPaths.length, 0),
  inventoryWarning: "available values are historical observations at each Variant fetchedAt; only the latest snapshot version within 5 minutes of the export time is treated as fresh. Historical true is not current availability."
};
assert.equal(results.length, 103);
assert.ok(summary.mergedUniqueHandles > 0, "historical Product JSON inputs must produce at least one Handle");
assert.ok(summary.mergedVersions >= summary.mergedUniqueHandles, "each merged Handle must retain at least one version");

const mergedSnapshot = {
  exportedAt, schemaVersion: 1,
  summary: { products: mergedProducts.length, versions: summary.mergedVersions },
  products: mergedProducts.map(({ handle, productId, title, versions }) => ({ handle, productId, title, versions }))
};
const report = { generatedAt: new Date().toISOString(), sourceExportedAt: exportedAt, summary, auditSummary: audit.summary, detectionLeads, products: evidenceProducts, results };
const csvCell = value => '"' + String(value ?? "").replace(/"/g, '""') + '"';
const csv = [
  ["code","catalogName","registeredVariantId","registeredProductUrl","registeredOfficialTitle","evidenceClass","auditClassificationAtExport","auditReason","auditMatchReason","auditVariantId","auditSnapshotFresh","auditAvailabilityAtExport","candidateHandles","candidateProductIds","candidateOfficialTitles","candidateVariantIds"].map(csvCell).join(","),
  ...results.map(row => [
    row.code,row.catalogName,row.registeredVariantId,row.registeredProductUrl,row.registeredOfficialTitle,
    row.evidenceClass,row.auditClassificationAtExport,row.auditReason,row.auditMatchReason,row.auditVariantId,
    row.auditSnapshotFresh,row.auditAvailabilityAtExport,
    row.candidates.map(item => item.handle).join(";"),
    row.candidates.map(item => item.productId).join(";"),
    row.candidates.map(item => item.officialTitle).join(";"),
    row.candidates.flatMap(item => item.variants.map(variant => variant.id)).join(";")
  ].map(csvCell).join(","))
].join("\n") + "\n";
const lines = [
  "# Historical Product JSON + catalog reconciliation",
  "",
  "- Catalog: 114 records (103 purchasable leaf records; 11 parent/series records).",
  "- Sources: five dated Product JSON snapshots (2026-12-09 through 2026-12-13) plus Product JSON snapshot and whitelisted detection-evidence fields from the 2026-12-12 and 2026-12-13 Full Backups.",
  "- Full Backups are read as sources but are never copied to output. Settings, credentials, communication payloads, performance payload details and unrelated personal data are not emitted.",
  "- Historical inventory is not current inventory. The production audit's five-minute freshness rule is evaluated relative to the latest export timestamp.",
  "",
  "## Summary",
  "",
  "| Metric | Count |",
  "|---|---:|",
  ...Object.entries(summary).filter(([,value]) => typeof value === "number").map(([key,value]) => "| " + key + " | " + value + " |"),
  "",
  "## Evidence classes",
  "",
  "| Class | Count |",
  ...["registered-variant-id-exact","variant-title-exact-code-missing-registered-id","single-variant-exact-product-code","ambiguous-multiple-candidates","official-code-or-variant-mismatch","no-exact-official-evidence"].map(key => "| " + key + " | " + results.filter(row => row.evidenceClass === key).length + " |"),
  "",
  "## Per-code result",
  "",
  "| Code | Registered Variant ID | Evidence class | Audit status at export | Historical availability | Official product / Variant evidence |",
  "|---|---:|---|---|---|---|",
  ...results.map(row => "| " + row.code + " | " + (row.registeredVariantId || "—") + " | " + row.evidenceClass + " | " + row.auditClassificationAtExport + " | " + row.auditAvailabilityAtExport + " | " + (row.candidates.map(p => p.officialTitle + " (" + p.handle + "; " + p.variants.map(v => v.id + ":" + v.title).join(", ") + ")").join("<br>") || "—") + " |"),
  "",
  "## Detection history leads",
  "",
  "- Codes with sanitized detection/history leads: " + detectionLeads.length + ".",
  "- Detection history is discovery evidence only. It does not establish official Product JSON identity or authorize a catalog mapping.",
  "",
  "## Safety boundary",
  "",
  "- Read-only local file processing; no network, cart, Checkout, order, payment or Discord requests.",
  "- No catalog or extension Storage mutation.",
  "- The merged snapshot contains only product identity, Variant identity, prices, availability observations and timestamps; image URLs and all unrelated Full Backup data are excluded.",
  ""
];
fs.mkdirSync(outputDir, { recursive: true });
fs.writeFileSync(path.join(outputDir, "historical-product-json-merged-snapshot.json"), JSON.stringify(mergedSnapshot, null, 2) + "\n");
fs.writeFileSync(path.join(outputDir, "historical-product-json-audit.json"), JSON.stringify(report, null, 2) + "\n");
fs.writeFileSync(path.join(outputDir, "historical-product-json-audit.csv"), csv);
fs.writeFileSync(path.join(outputDir, "historical-product-json-audit.md"), lines.join("\n"));
console.log("Historical Product JSON integration audit: PASS");
console.log(JSON.stringify({ ...summary, outputDir, audit: audit.summary }, null, 2));
