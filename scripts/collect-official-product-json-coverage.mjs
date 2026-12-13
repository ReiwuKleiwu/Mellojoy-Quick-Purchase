import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ORIGIN = "https://www.mellojoyjapan.com";
const DISCOVERED_HANDLE_CANDIDATES = [
  { code: "A035", handle: "mellojoy-zzz-12歳以上対象", source: "official-search-result" },
  { code: "A035", handle: "mellojoy-qqq-12歳以上対象", source: "official-search-result" },
  { code: "A036", handle: "mellojoy-ムースクリーム-メロジョイトーストスティック、集合-a036-開封後のキャンセルができません-ブラインドボックスのおもちゃ-12歳以上対象", source: "official-search-result" },
  { code: "A041", handle: "mellojoy-ムースクリーム-オー-ドーナツーa041-開封後のキャンセルができません-ブラインドボックスのおもちゃ-12歳以上対象", source: "official-search-result" },
  { code: "Z002-1", handle: "mellojoy-ムースクリーム-バター-new-z002-1-ブラインドボックスのおもちゃ", source: "official-search-result" },
  { code: "Z079-3", handle: "mellojoy-ムースクリーム-特濃牛乳アイス-z079-ブラインドボックスのおもちゃ-12歳以上対象", source: "official-search-result" },
  { code: "Z001-1", handle: "mellojoy-贅沢スフレ12歳以上対象", source: "official-search-result" }
];

const PAGE_SIZE = 250;
const MAX_PAGES = 20;
const SEARCH_PROBE_CODES = ["A035", "A036", "A041", "Z002-1", "Z019-2", "Z001-1", "Z079-3", "Z060-1", "Z024-4", "Z072-2", "Z087-1", "Z089-1"];
const OUTPUT_DIR = path.resolve(process.env.OFFICIAL_PRODUCT_AUDIT_DIR || "artifacts/official-product-json-audit");
const CODE_RE = /(?:^|[^A-Z0-9])((?:A|B|D|Z)\d{3}(?:-\d{1,2})?)(?=$|[^A-Z0-9])/gi;

function codesIn(value) {
  const result = new Set();
  const text = String(value || "").toUpperCase();
  for (const match of text.matchAll(CODE_RE)) result.add(match[1]);
  return [...result];
}

function compactProduct(product, fetchedAt) {
  const variants = (Array.isArray(product.variants) ? product.variants : []).map(variant => ({
    id: Number(variant.id) || null,
    title: String(variant.title || ""),
    options: Array.isArray(variant.options) ? variant.options.map(String) : [variant.option1, variant.option2, variant.option3].filter(value => value !== null && value !== undefined && value !== "").map(String),
    sku: String(variant.sku || ""),
    available: typeof variant.available === "boolean" ? variant.available : null,
    price: variant.price ?? null
  }));
  const images = (Array.isArray(product.images) ? product.images : [])
    .map(image => String(typeof image === "string" ? image : image?.src || "")).filter(Boolean);
  return {
    handle: String(product.handle || ""),
    productId: Number(product.id) || null,
    title: String(product.title || ""),
    publishedAt: product.published_at || null,
    updatedAt: product.updated_at || null,
    variants,
    options: (Array.isArray(product.options) ? product.options : []).map(option => ({
      name: String(option.name || ""),
      values: Array.isArray(option.values) ? option.values.map(String) : []
    })),
    available: variants.some(variant => variant.available === true),
    price: product.variants?.[0]?.price ?? null,
    featuredImage: images[0] || null,
    images,
    fetchedAt,
    sourceUrl: ORIGIN + "/products/" + encodeURIComponent(String(product.handle || ""))
  };
}

function matchCodeToProducts(code, products) {
  const productMatches = products.filter(product => {
    const productCodes = codesIn([product.title, product.handle].join(" "));
    const variantCodes = (product.variants || []).flatMap(variant => codesIn([variant.title, variant.sku].join(" ")));
    return productCodes.includes(code) || variantCodes.includes(code);
  });
  const candidates = productMatches.map(product => {
    const productCodeEvidence = codesIn([product.title, product.handle].join(" ")).filter(value => value === code);
    let variantMatches = (product.variants || []).filter(variant =>
      String(variant.sku || "").trim().toUpperCase() === code ||
      codesIn(variant.title).includes(code)
    );
    if (!variantMatches.length && productCodeEvidence.length === 1 && (product.variants || []).length === 1) {
      variantMatches = [{ ...product.variants[0], matchEvidence: "single-variant-of-exact-code-product" }];
    }
    return {
      handle: product.handle,
      productId: product.productId,
      officialTitle: product.title,
      productUrl: product.sourceUrl,
      variantCount: (product.variants || []).length,
      productCodeEvidence,
      variantMatches: variantMatches.map(variant => ({
        variantId: variant.id,
        variantTitle: variant.title,
        sku: variant.sku,
        available: variant.available,
        matchEvidence: variant.matchEvidence || (String(variant.sku || "").trim().toUpperCase() === code ? "exact-sku" : "exact-variant-title-code")
      }))
    };
  });
  const allVariants = candidates.flatMap(candidate => candidate.variantMatches.map(variant => ({ ...variant, handle: candidate.handle, productId: candidate.productId, officialTitle: candidate.officialTitle, productUrl: candidate.productUrl })));
  return {
    productCandidateCount: candidates.length,
    variantCandidateCount: allVariants.length,
    status: candidates.length > 1 || allVariants.length > 1 || candidates.some(candidate => candidate.variantCount > 1 && candidate.variantMatches.length === 0) ? "ambiguous" :
      candidates.length === 1 && allVariants.length === 1 ? "variant-confirmed" :
      candidates.length === 1 ? "product-only" : "not-found",
    candidates,
    uniqueVariant: allVariants.length === 1 ? allVariants[0] : null
  };
}

function csvCell(value) {
  return '"' + String(value ?? "").replace(/"/g, '""') + '"';
}

function selfTest() {
  assert.deepEqual(codesIn("Mellojoy【A035】 Mini / A035-1"), ["A035", "A035-1"]);
  assert.deepEqual(codesIn("A0351 and XA035"), []);
  const sample = [{
    handle: "mellojoy-a041",
    productId: 1,
    title: "Mellojoy - オー！ドーナツ【A041】",
    sourceUrl: ORIGIN + "/products/mellojoy-a041",
    variants: [{ id: 50556280537328, title: "1 * ボックス", sku: "A041", available: false }]
  }];
  const match = matchCodeToProducts("A041", sample);
  assert.equal(match.status, "variant-confirmed");
  assert.equal(match.uniqueVariant.variantId, 50556280537328);
  assert.equal(match.uniqueVariant.available, false);
  assert.equal(matchCodeToProducts("A040", sample).status, "not-found");
}
selfTest();

async function fetchProducts() {
  const products = [];
  const requests = [];
  const sources = [
    "/products.json",
    "/collections/all/products.json",
    "/collections/mellojoy/products.json"
  ];
  for (const endpoint of sources) {
    let endpointComplete = false;
    const endpointHandles = new Set();
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const url = ORIGIN + endpoint + "?limit=" + PAGE_SIZE + "&page=" + page;
      const response = await fetch(url, {
        method: "GET",
        headers: { Accept: "application/json", "User-Agent": "Mellojoy-Quick-Purchase-official-catalog-audit/1.0" },
        signal: AbortSignal.timeout(20000),
        redirect: "follow"
      });
      requests.push({ url, status: response.status, page, endpoint });
      if (!response.ok) throw new Error("Official Product JSON request failed: HTTP " + response.status + " " + endpoint + " page=" + page);
      const payload = await response.json();
      if (!Array.isArray(payload?.products)) throw new Error("Official Product JSON response has no products array: " + endpoint);
      const pageProducts = payload.products;
      if (pageProducts.length === 0) {
        endpointComplete = true;
        break;
      }
      let newHandles = 0;
      for (const product of pageProducts) {
        const handle = String(product.handle || "");
        if (!handle) continue;
        if (!endpointHandles.has(handle)) newHandles += 1;
        endpointHandles.add(handle);
        products.push(product);
      }
      if (newHandles === 0) {
        throw new Error("Pagination did not advance; refusing to mark collection complete: " + endpoint + " page=" + page);
      }
    }
    if (!endpointComplete) {
      throw new Error("Pagination safety limit reached; collection is incomplete: " + endpoint);
    }
  }
  const searchResults = [];
  const searchHandles = new Set();
  for (const code of SEARCH_PROBE_CODES) {
    const searchUrl = new URL("/search/suggest.json", ORIGIN);
    searchUrl.searchParams.set("q", code);
    searchUrl.searchParams.set("resources[type]", "product");
    searchUrl.searchParams.set("resources[limit]", "10");
    searchUrl.searchParams.set("resources[options][unavailable_products]", "last");
    try {
      const response = await fetch(searchUrl, {
        method: "GET",
        headers: { Accept: "application/json", "User-Agent": "Mellojoy-Quick-Purchase-official-catalog-audit/1.0" },
        signal: AbortSignal.timeout(20000),
        redirect: "follow"
      });
      requests.push({ url: searchUrl.toString(), status: response.status, endpoint: "product-search", code });
      if (!response.ok) {
        searchResults.push({ code, status: response.status, productCount: 0 });
      } else {
        const payload = await response.json();
        const matches = payload?.resources?.results?.products;
        if (!Array.isArray(matches)) {
          searchResults.push({ code, status: "unexpected-schema", productCount: 0 });
        } else {
          for (const product of matches) if (product?.handle) searchHandles.add(String(product.handle));
          searchResults.push({ code, status: 200, productCount: matches.length, handles: matches.map(product => String(product.handle || "")).filter(Boolean) });
        }
      }
    } catch (error) {
      searchResults.push({ code, status: "error", error: String(error), productCount: 0 });
    }
    await new Promise(resolve => setTimeout(resolve, 400));
  }
  const supplementTargets = new Map();
  const addSupplement = (handle, code, source) => {
    if (!handle) return;
    const target = supplementTargets.get(handle) || { handle, owners: [] };
    if (!target.owners.some(owner => owner.code === code && owner.source === source)) target.owners.push({ code, source });
    supplementTargets.set(handle, target);
  };
  for (const item of DISCOVERED_HANDLE_CANDIDATES) addSupplement(item.handle, item.code, item.source);
  for (const result of searchResults) {
    for (const handle of result.handles || []) addSupplement(handle, result.code, "official-search-suggest");
  }
  for (const candidate of candidates) {
    try {
      const url = new URL(String(candidate.productUrl || ""));
      if (url.origin === ORIGIN) {
        const pathParts = url.pathname.split("/").filter(Boolean);
        if (pathParts.length === 2 && pathParts[0] === "products") addSupplement(decodeURIComponent(pathParts[1]), String(candidate.code).toUpperCase(), "catalog-productUrl");
      }
    } catch {}
  }
  const supplementResults = [];
  for (const target of supplementTargets.values()) {
    const { handle, owners } = target;
    const url = ORIGIN + "/products/" + encodeURIComponent(handle) + ".js";
    try {
      const response = await fetch(url, {
        method: "GET",
        headers: { Accept: "application/json", "User-Agent": "Mellojoy-Quick-Purchase-official-catalog-audit/1.0" },
        signal: AbortSignal.timeout(20000),
        redirect: "follow"
      });
      requests.push({ url, status: response.status, endpoint: "product-handle", owners });
      supplementResults.push({ handle, status: response.status, owners });
      if (response.status === 200) {
        const product = await response.json();
        if (product && typeof product === "object" && product.handle) products.push(product);
      }
    } catch (error) {
      supplementResults.push({ handle, status: "error", owners, error: String(error) });
    }
  }
  const deduped = new Map();
  for (const product of products) {
    const handle = String(product.handle || "");
    if (!handle) continue;
    const previous = deduped.get(handle);
    if (!previous || Date.parse(product.updated_at || 0) >= Date.parse(previous.updated_at || 0)) deduped.set(handle, product);
  }
  return { products: [...deduped.values()], requests, complete: true, supplementResults, searchResults };
}

const root = process.cwd();
const catalog = JSON.parse(fs.readFileSync(path.join(root, "extension/catalog.json"), "utf8"));
const parentCodes = new Set(catalog.map(item => String(item.parentCode || "").trim().toUpperCase()).filter(Boolean));
const candidates = catalog.filter(item => /^(?:A|B|D|Z)\d{3}(?:-\d{1,2})?$/.test(String(item.code || "").toUpperCase()) &&
  !parentCodes.has(String(item.code || "").toUpperCase()));
assert.equal(catalog.length, 114);
assert.equal(candidates.length, 103);

const collection = await fetchProducts();
const fetchedAt = Date.now();
const products = collection.products.map(product => compactProduct(product, fetchedAt));
const snapshot = {
  exportedAt: new Date(fetchedAt).toISOString(),
  schemaVersion: 1,
  collection: {
    source: ORIGIN + "/products.json?limit=" + PAGE_SIZE,
    complete: collection.complete,
    requestCount: collection.requests.length,
    searchQueryCount: collection.searchResults.length,
    searchResults: collection.searchResults,
    handleSupplementResults: collection.supplementResults,
    requests: collection.requests
  },
  summary: {
    products: products.length,
    versions: products.length,
    variants: products.reduce((sum, product) => sum + product.variants.length, 0)
  },
  products: products.map(product => ({
    handle: product.handle,
    versions: [product]
  }))
};
snapshot.summary.bytes = Buffer.byteLength(JSON.stringify(snapshot), "utf8");

const utilsContext = { URL };
vm.runInNewContext(fs.readFileSync(path.join(root, "extension/product-json-collection-utils.js"), "utf8"), utilsContext);
const auditUtils = utilsContext.MellojoyProductJsonCollectionUtils;
const prepared = auditUtils.prepareAuditProducts(snapshot.products, { now: fetchedAt, maxAgeMs: 5 * 60 * 1000 });
const audit = auditUtils.auditCatalog(catalog, prepared, products.length, {}, { collectionComplete: false });
const auditByCode = new Map(audit.results.map(row => [String(row.code).toUpperCase(), row]));

const rows = candidates.map(candidate => {
  const code = String(candidate.code).toUpperCase();
  const rawMatch = matchCodeToProducts(code, products);
  const audited = auditByCode.get(code) || {};
  const chosen = rawMatch.uniqueVariant;
  return {
    code,
    catalogName: candidate.name || "",
    registeredVariantId: Number(candidate.variantId) || null,
    registeredProductUrl: candidate.productUrl || "",
    registeredUrlFetchStatus: (() => { const value = String(candidate.productUrl || ""); if (!value) return "no-registered-url"; try { const url = new URL(value); const parts = url.pathname.split("/").filter(Boolean); const handle = url.origin === ORIGIN && parts[0] === "products" ? decodeURIComponent(parts[1] || "") : ""; if (!handle) return "invalid-registered-url"; return collection.supplementResults.find(item => item.handle === handle && item.owners.some(owner => owner.code === code && owner.source === "catalog-productUrl"))?.status || "not-fetched"; } catch { return "invalid-registered-url"; } })(),
    discoveredHandleFetches: collection.supplementResults.filter(item => item.owners.some(owner => owner.code === code && owner.source !== "catalog-productUrl")).map(item => ({ handle: item.handle, status: item.status, source: item.owners.find(owner => owner.code === code)?.source || "" })),
    searchProbeStatus: collection.searchResults.find(item => item.code === code)?.status || "not-probed",
    registeredOfficialTitle: candidate.officialTitle || "",
    productJsonStatus: rawMatch.status,
    productCandidateCount: rawMatch.productCandidateCount,
    variantCandidateCount: rawMatch.variantCandidateCount,
    officialTitle: chosen?.officialTitle || rawMatch.candidates[0]?.officialTitle || "",
    handle: chosen?.handle || rawMatch.candidates[0]?.handle || "",
    officialProductUrl: chosen?.productUrl || rawMatch.candidates[0]?.productUrl || "",
    observedVariantId: chosen?.variantId || null,
    observedVariantTitle: chosen?.variantTitle || "",
    observedSku: chosen?.sku || "",
    observedAvailable: chosen?.available ?? null,
    registeredVariantIdMatches: Boolean(chosen && Number(candidate.variantId) === Number(chosen.variantId)),
    strictAuditClassification: audited.classification || "not-audited",
    strictAuditReason: audited.reason || "",
    strictAuditMatchReason: audited.matchReason || ""
  };
});

const summary = {
  generatedAt: snapshot.exportedAt,
  catalogRecords: catalog.length,
  purchasableLeafRecords: candidates.length,
  officialProductsCollected: products.length,
  officialVariantsCollected: snapshot.summary.variants,
  collectionComplete: collection.complete,
  collectionRequests: collection.requests.length,
  handleSupplementRequests: collection.supplementResults.length,
  handleSupplementSuccesses: collection.supplementResults.filter(item => item.status === 200).length,
  searchProbeCodes: collection.searchResults.length,
  searchProbeProductsFound: collection.searchResults.reduce((sum, item) => sum + Number(item.productCount || 0), 0),
  searchProbeRejected: collection.searchResults.filter(item => item.status === 417).length,
  strictAuditCollectionComplete: false,
  productCandidateCodes: rows.filter(row => row.productCandidateCount > 0).length,
  uniqueVariantConfirmedCodes: rows.filter(row => row.productJsonStatus === "variant-confirmed").length,
  ambiguousCodes: rows.filter(row => row.productJsonStatus === "ambiguous").length,
  notFoundCodes: rows.filter(row => row.productJsonStatus === "not-found").length,
  registeredVariantIdMatches: rows.filter(row => row.registeredVariantIdMatches).length,
  catalogUrlsRegistered: rows.filter(row => Boolean(row.registeredProductUrl)).length,
  catalogUrlFetchSuccesses: rows.filter(row => row.registeredUrlFetchStatus === 200).length,
  catalogUrlFetch404: rows.filter(row => row.registeredUrlFetchStatus === 404).length,
  catalogUrlsMissing: rows.filter(row => row.registeredUrlFetchStatus === "no-registered-url").length,
  strictAudit: audit.summary,
  note: "Read-only public Shopify Product JSON collection. No catalog, extension Storage, cart, Checkout, order, payment, or Discord writes."
};

fs.mkdirSync(OUTPUT_DIR, { recursive: true });
fs.writeFileSync(path.join(OUTPUT_DIR, "official-product-json-snapshot.json"), JSON.stringify(snapshot, null, 2) + "\n");
fs.writeFileSync(path.join(OUTPUT_DIR, "official-product-json-coverage.json"), JSON.stringify({ summary, rows }, null, 2) + "\n");
const columns = Object.keys(rows[0]);
fs.writeFileSync(path.join(OUTPUT_DIR, "official-product-json-coverage.csv"),
  [columns.join(","), ...rows.map(row => columns.map(key => csvCell(row[key])).join(","))].join("\n") + "\n");
const md = [
  "# Official Product JSON coverage audit",
  "",
  "- Generated: " + summary.generatedAt,
  "- Catalog: 114 records / 103 purchasable leaf records",
  "- Official Product JSON: " + products.length + " products / " + snapshot.summary.variants + " variants",
  "- Public listing pagination complete: " + collection.complete + " (" + collection.requests.length + " read-only GET requests)",
  "- Catalog URL / discovered-handle GET successes: " + collection.supplementResults.filter(item => item.status === 200).length + "/" + collection.supplementResults.length,
  "- Search probes with product suggestions: " + collection.searchResults.filter(item => Number(item.productCount || 0) > 0).length + "/" + collection.searchResults.length,
  "- Strict audit collection-complete flag: false (not all catalog entries are proven to be in the public listing)",
  "- Product candidates: " + summary.productCandidateCodes,
  "- Unique Variant confirmed: " + summary.uniqueVariantConfirmedCodes,
  "- Ambiguous: " + summary.ambiguousCodes,
  "- Not found in collected public sources (remains 要確認): " + summary.notFoundCodes,
  "- Registered Variant ID matches: " + summary.registeredVariantIdMatches,
  "- Catalog URL direct GET: " + summary.catalogUrlFetchSuccesses + " success / " + summary.catalogUrlFetch404 + " HTTP 404 / " + summary.catalogUrlsMissing + " missing URL, out of " + summary.catalogUrlsRegistered + " registered URLs",
  "- Strict audit: proceedable " + audit.summary.proceedable + " / review " + audit.summary.review + " / stopped " + audit.summary.stopped,
  "",
  "Only unique code-to-product-and-Variant evidence is marked variant-confirmed. Ambiguous or missing candidates are not assigned. Current availability is recorded as observed, not used to override the user's virtual-inventory scenario.",
  "",
  "| Code | Catalog name | Product JSON match | Product candidates | Variant candidates | Registered ID | Observed ID | Official title | Strict audit | Reason |",
  "|---|---|---|---:|---:|---:|---:|---|---|---|",
  ...rows.map(row => "| " + [row.code, row.catalogName, row.productJsonStatus, row.productCandidateCount, row.variantCandidateCount, row.registeredVariantId || "—", row.observedVariantId || "—", row.officialTitle || "—", row.strictAuditClassification, row.strictAuditReason || "—"].join(" | ") + " |"),
  "",
  "## Safety",
  "",
  summary.note,
  ""
].join("\n");
fs.writeFileSync(path.join(OUTPUT_DIR, "official-product-json-coverage.md"), md);
console.log(JSON.stringify(summary, null, 2));
