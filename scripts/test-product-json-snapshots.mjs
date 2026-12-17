import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const context = { URL, TextEncoder, Date, JSON, Array, Object, String, Number, RegExp, Math, Map, Set, Error, globalThis: null };
context.globalThis = context;
vm.runInNewContext(fs.readFileSync("extension/product-json-snapshot-utils.js", "utf8"), context);
const api = context.MellojoyProductJsonSnapshotUtils;
const product = { id: 10419336741104, handle: "mellojoy-z095-1", title: "Mellojoy Christmas Transformation Z095-1",
  price: 299900, available: false, created_at: "2026-11-30T17:09:46+08:00", published_at: "2026-12-06T11:11:23+08:00",
  featured_image: "https://cdn.shopify.com/s/files/1/test.jpg", images: ["https://cdn.shopify.com/s/files/1/test.jpg"],
  options: [{ name: "尺寸", values: ["1 * ボックス"] }],
  variants: [{ id: 51245492535536, title: "1 * ボックス", options: ["1 * ボックス"], sku: null, available: false, price: 299900 }] };
const first = api.buildSnapshot(product, { handle: product.handle, sourceUrl: "https://www.mellojoyjapan.com/products/mellojoy-z095-1", fetchedAt: 1000 });
assert.equal(first.productId, product.id);
assert.equal(first.variants[0].sku, "");
assert.equal(first.variants[0].id, 51245492535536);
assert.equal(first.available, false);
assert.equal(first.images.length, 1);
const rawOnlyImageAudit = api.inspectImageFields(product);
assert.equal(rawOnlyImageAudit.productJsonNormalizedImagesCount, null);
assert.equal(rawOnlyImageAudit.productJsonNormalizedFeaturedImagePresent, null);
const stringImageAudit = api.inspectImageFields(product, first);
assert.equal(stringImageAudit.productJsonRawImagesFieldType, "array");
assert.equal(stringImageAudit.productJsonRawImagesCount, 1);
assert.equal(stringImageAudit.productJsonRawImageValueTypes, "string");
assert.equal(stringImageAudit.productJsonRawImageHosts, "cdn.shopify.com");
assert.equal(stringImageAudit.productJsonRawFeaturedImageType, "string");
assert.equal(stringImageAudit.productJsonRawFeaturedImagePresent, true);
assert.equal(stringImageAudit.productJsonNormalizedImagesCount, 1);
assert.equal(stringImageAudit.productJsonNormalizedFeaturedImagePresent, true);
assert.ok(!JSON.stringify(stringImageAudit).includes("/s/files/1/test.jpg"), "画像URL本体を診断値へ含めない");
assert.equal(stringImageAudit.productJsonRawImageUrlFormats, "absolute-https");
assert.equal(stringImageAudit.productJsonRawFeaturedImageFormat, "absolute-https");

const protocolRelativeProduct = {
  ...product,
  images: ["//cdn.shopify.com/s/files/1/protocol-relative.jpg"],
  featured_image: "//cdn.shopify.com/s/files/1/protocol-featured.jpg"
};
const protocolRelativeSnapshot = api.buildSnapshot(protocolRelativeProduct, {
  handle: product.handle, sourceUrl: "https://www.mellojoyjapan.com/products/mellojoy-z095-1", fetchedAt: 1004
});
const protocolRelativeAudit = api.inspectImageFields(protocolRelativeProduct, protocolRelativeSnapshot);
assert.equal(protocolRelativeSnapshot.images[0], "https://cdn.shopify.com/s/files/1/protocol-relative.jpg");
assert.equal(protocolRelativeSnapshot.featuredImage, "https://cdn.shopify.com/s/files/1/protocol-featured.jpg");
assert.equal(protocolRelativeAudit.productJsonRawImageUrlFormats, "protocol-relative");
assert.equal(protocolRelativeAudit.productJsonRawFeaturedImageFormat, "protocol-relative");
assert.equal(protocolRelativeAudit.productJsonRawImageHosts, "cdn.shopify.com");

const rootRelativeProduct = {
  ...product, images: ["/cdn/shop/files/root-relative.jpg"], featured_image: "/cdn/shop/files/root-featured.jpg"
};
const rootRelativeSnapshot = api.buildSnapshot(rootRelativeProduct, {
  handle: product.handle, sourceUrl: "https://www.mellojoyjapan.com/products/mellojoy-z095-1", fetchedAt: 1005
});
assert.equal(rootRelativeSnapshot.images[0], "https://www.mellojoyjapan.com/cdn/shop/files/root-relative.jpg");
assert.equal(rootRelativeSnapshot.featuredImage, "https://www.mellojoyjapan.com/cdn/shop/files/root-featured.jpg");
assert.equal(api.inspectImageFields(rootRelativeProduct, rootRelativeSnapshot).productJsonRawImageUrlFormats, "root-relative");

const untrustedImageProduct = {
  ...product,
  images: ["https://example.com/not-official.jpg", "http://cdn.shopify.com/insecure.jpg"],
  featured_image: "https://example.com/not-official-featured.jpg"
};
const untrustedImageSnapshot = api.buildSnapshot(untrustedImageProduct, {
  handle: product.handle, sourceUrl: "https://www.mellojoyjapan.com/products/mellojoy-z095-1", fetchedAt: 1006
});
assert.equal(untrustedImageSnapshot.images.length, 0, "外部host・HTTP画像は引き続き拒否する");
assert.equal(untrustedImageSnapshot.featuredImage, "", "外部featured imageは拒否する");
const unsafePortProduct = {
  ...product, images: ["https://cdn.shopify.com:8443/s/files/1/nonstandard-port.jpg"],
  featured_image: "https://user@cdn.shopify.com/s/files/1/credential.jpg"
};
const unsafePortSnapshot = api.buildSnapshot(unsafePortProduct, {
  handle: product.handle, sourceUrl: "https://www.mellojoyjapan.com/products/mellojoy-z095-1", fetchedAt: 1009
});
assert.equal(unsafePortSnapshot.images.length, 0, "非標準portの画像URLは拒否する");
assert.equal(unsafePortSnapshot.featuredImage, "", "認証情報付き画像URLは拒否する");
const objectImageProduct = { ...product, images: [{ src: "https://cdn.shopify.com/s/files/1/object.jpg" }],
  featured_image: { src: "https://cdn.shopify.com/s/files/1/object-featured.jpg" } };
const objectImageSnapshot = api.buildSnapshot(objectImageProduct, {
  handle: product.handle, sourceUrl: "https://www.mellojoyjapan.com/products/mellojoy-z095-1", fetchedAt: 1001
});
const objectImageAudit = api.inspectImageFields(objectImageProduct, objectImageSnapshot);
assert.equal(objectImageAudit.productJsonRawImageValueTypes, "object");
assert.equal(objectImageAudit.productJsonRawImageHosts, "cdn.shopify.com");
assert.equal(objectImageAudit.productJsonRawFeaturedImageType, "object");
assert.equal(objectImageAudit.productJsonNormalizedImagesCount, 1,
  "objectのsrc URLも正規化してsnapshotへ保持する");
assert.equal(objectImageAudit.productJsonNormalizedFeaturedImagePresent, true);
assert.equal(objectImageSnapshot.images[0], "https://cdn.shopify.com/s/files/1/object.jpg");
assert.equal(objectImageSnapshot.featuredImage, "https://cdn.shopify.com/s/files/1/object-featured.jpg");

const objectVariantsProduct = {
  ...product,
  images: [
    { url: "//cdn.shopify.com/s/files/1/object-url.jpg" },
    { originalSrc: "https://cdn.shopify.com/s/files/1/object-original-src.jpg" },
    { original_src: "/cdn/shop/files/object-original-src.jpg" }
  ],
  featured_image: { original_src: "/cdn/shop/files/object-featured.jpg" }
};
const objectVariantsSnapshot = api.buildSnapshot(objectVariantsProduct, {
  handle: product.handle, sourceUrl: "https://www.mellojoyjapan.com/products/mellojoy-z095-1", fetchedAt: 1007
});
assert.deepEqual(Array.from(objectVariantsSnapshot.images), [
  "https://cdn.shopify.com/s/files/1/object-url.jpg",
  "https://cdn.shopify.com/s/files/1/object-original-src.jpg",
  "https://www.mellojoyjapan.com/cdn/shop/files/object-original-src.jpg"
]);
assert.equal(objectVariantsSnapshot.featuredImage,
  "https://www.mellojoyjapan.com/cdn/shop/files/object-featured.jpg");

const relativePathProduct = {
  ...product, images: ["images/relative.jpg"], featured_image: "images/relative-featured.jpg"
};
const relativePathSnapshot = api.buildSnapshot(relativePathProduct, {
  handle: product.handle, sourceUrl: "https://www.mellojoyjapan.com/products/mellojoy-z095-1", fetchedAt: 1008
});
assert.equal(relativePathSnapshot.images[0], "https://www.mellojoyjapan.com/images/relative.jpg");
assert.equal(api.inspectImageFields(relativePathProduct, relativePathSnapshot).productJsonRawImageUrlFormats, "relative-path");
const emptyImageProduct = { ...product, images: [], featured_image: null };
const emptyImageSnapshot = api.buildSnapshot(emptyImageProduct, {
  handle: product.handle, sourceUrl: "https://www.mellojoyjapan.com/products/mellojoy-z095-1", fetchedAt: 1002
});
const emptyImageAudit = api.inspectImageFields(emptyImageProduct, emptyImageSnapshot);
assert.equal(emptyImageAudit.productJsonRawImagesFieldType, "array");
assert.equal(emptyImageAudit.productJsonRawImagesCount, 0, "空配列と未提供fieldを区別する");
assert.equal(emptyImageAudit.productJsonRawFeaturedImageType, "null");
assert.equal(emptyImageAudit.productJsonRawFeaturedImagePresent, false);
assert.equal(emptyImageAudit.productJsonNormalizedImagesCount, 0);
const missingImageProduct = { ...product, images: undefined, featured_image: undefined };
const missingImageSnapshot = api.buildSnapshot(missingImageProduct, {
  handle: product.handle, sourceUrl: "https://www.mellojoyjapan.com/products/mellojoy-z095-1", fetchedAt: 1003
});
const missingImageAudit = api.inspectImageFields(missingImageProduct, missingImageSnapshot);
assert.equal(missingImageAudit.productJsonRawImagesFieldType, "undefined");
assert.equal(missingImageAudit.productJsonRawImagesCount, null);
assert.equal(missingImageAudit.productJsonRawFeaturedImageType, "undefined");
assert.equal(missingImageAudit.productJsonNormalizedImagesCount, 0);
assert.throws(() => api.buildSnapshot(product, { handle: "wrong-handle", sourceUrl: "https://www.mellojoyjapan.com/products/wrong-handle" }), /handle does not match the detected URL/);
assert.throws(() => api.buildSnapshot(product, { handle: product.handle, sourceUrl: "https://evil.example/products/x" }), /lacks identifying fields/);
const firstMerge = api.mergeSnapshotRecords([], first);
assert.equal(firstMerge.productCount, 1);
assert.equal(firstMerge.versionCount, 1);
assert.equal(firstMerge.records[0].versions[0].images.length, 1, "snapshot mergeが正規化済み画像を保持する");
assert.equal(firstMerge.records[0].versions[0].featuredImage, first.featuredImage,
  "snapshot mergeがfeaturedImageを保持する");
const unchanged = api.mergeSnapshotRecords(firstMerge.records, { ...first, fetchedAt: 2000 });
assert.equal(unchanged.changed, false);
assert.equal(unchanged.versionCount, 1);
const changedSnapshot = api.buildSnapshot({ ...product, price: 319900 }, { handle: product.handle, sourceUrl: first.sourceUrl, fetchedAt: 3000 });
const changed = api.mergeSnapshotRecords(unchanged.records, changedSnapshot);
assert.equal(changed.changed, true);
assert.equal(changed.versionCount, 2);
assert.equal(changed.records[0].versions[0].price, 299900);
assert.equal(changed.records[0].versions[1].price, 319900);
assert.equal(api.summarize(changed.records).products, 1);
assert.equal(api.summarize(changed.records).versions, 2);
const oversizedVariants = Array.from({ length: 50 }, (_, index) => ({
  id: index + 1, title: "variant".repeat(15), options: Array.from({ length: 6 }, () => "option".repeat(11)),
  sku: "S".repeat(64), available: true, price: 299900
}));
assert.throws(() => api.sanitizeSnapshotRecord({ ...first, variants: oversizedVariants }), /storage limit/);

const contentSource = fs.readFileSync("extension/content.js", "utf8");
const backgroundSource = fs.readFileSync("extension/background.js", "utf8");
for (const field of [
  "productJsonFetchMs", "productJsonBodyReadParseMs", "productJsonSnapshotBuildMs",
  "productJsonImageAuditMs", "productJsonSnapshotSaveRoundTripMs", "productJsonTotalMs"
]) {
  assert.ok(contentSource.includes(field), field + "をProduct JSON収集側で計測する");
}
for (const field of [
  "productJsonSnapshotQueueWaitMs", "productJsonSnapshotStorageReadMs",
  "productJsonSnapshotSanitizeMs", "productJsonSnapshotMergeMs",
  "productJsonSnapshotStorageWriteMs", "productJsonSnapshotBackgroundMs"
]) {
  assert.ok(backgroundSource.includes(field), field + "をBackgroundの保存処理で計測する");
}
assert.ok(contentSource.includes("...(saved.imageAudit || {})"),
  "Background Storageの処理時間をContent Script側の性能ログへ引き継ぐ");
console.log("Product JSON snapshot tests passed: image audit, retention, and processing-cost telemetry.");
