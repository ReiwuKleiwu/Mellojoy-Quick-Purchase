import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const popupSource = fs.readFileSync("extension/popup.js", "utf8");
// The departure-board rows render no thumbnail; if a progress image is ever rendered again it must
// be limited to official image URLs.
assert.ok(!/purchase-progress-thumb|purchase-progress-item[^\n]*img/.test(popupSource.slice(popupSource.indexOf("function renderPurchaseProgress"), popupSource.indexOf("// Short status words"))) ||
  popupSource.includes("const safeProgressImageUrl = MellojoyThumbnailUtils.isOfficialImageUrl(item.imageUrl) ? item.imageUrl : \"\";"),
  "purchase progress thumbnails must validate official image URLs");
assert.ok(popupSource.includes("const safeCandidateImageUrl = MellojoyThumbnailUtils.isOfficialImageUrl(item.imageUrl) ? item.imageUrl : \"\";"),
  "catalog thumbnails must validate official image URLs");

const context = { URL };
context.globalThis = context;
vm.runInNewContext(fs.readFileSync("extension/thumbnail-utils.js", "utf8"), context);
const utils = context.MellojoyThumbnailUtils;

assert.deepEqual(Array.from(utils.extractProductCodes("商品名", "/products/mellojoy-melloya-star-wish-tree-d002-blind-box")), ["D002"], "商品コードがURLスラッグにだけ含まれる商品も特定する");
assert.deepEqual(Array.from(utils.extractProductCodes("/products/series-z072-2-normal")), ["Z072-2"], "URLから枝番付き商品コードを特定する");
assert.deepEqual(Array.from(utils.extractProductCodes("A035 と D002", "/products/d002")), ["A035", "D002"], "複数コードを検出して曖昧判定できるようにする");

const productPage = {
  querySelector(selector) {
    if (selector === 'meta[property="og:image"]') return { content: "//cdn.shopify.com/s/files/1/0000/products/d002.jpg" };
    return null;
  }
};
assert.equal(
  utils.extractOfficialProductImage(productPage, "https://www.mellojoyjapan.com/products/d002"),
  "https://cdn.shopify.com/s/files/1/0000/products/d002.jpg",
  "登録済み商品ページのOG画像を公式CDN画像として取得する"
);
const untrustedProductPage = {
  querySelector() { return { content: "https://example.com/not-official.jpg" }; }
};
assert.equal(
  utils.extractOfficialProductImage(untrustedProductPage, "https://www.mellojoyjapan.com/products/d002"),
  "",
  "公式外のOG画像を拒否する"
);
const autoUrl = "https://cdn.shopify.com/s/files/1/0000/products/auto.jpg";
const manualUrl = "https://cdn.shopify.com/s/files/1/0000/products/manual.jpg";
const product = { code: "A089-1", name: "チョコレコード", imageUrl: autoUrl, autoImageUrl: autoUrl, thumbnailSource: "official-exact-sku" };

assert.equal(utils.isOfficialImageUrl(autoUrl), true, "Shopify公式CDNの画像URLを許可する");
assert.equal(utils.isOfficialImageUrl("https://example.com/image.jpg"), false, "外部ドメイン画像を拒否する");
assert.equal(utils.isOfficialImageUrl("http://cdn.shopify.com/image.jpg"), false, "HTTP画像を拒否する");
assert.equal(utils.isOfficialImageUrl("https://cdn.shopify.com:8443/image.jpg"), false, "非標準ポートを拒否する");
assert.equal(utils.isOfficialImageUrl("https://user:pass@cdn.shopify.com/image.jpg"), false, "userinfo付き画像URLを拒否する");

const manuallyAssigned = utils.applyManual(product, { url: manualUrl });
assert.equal(manuallyAssigned.imageUrl, manualUrl, "手動割り当て画像を表示対象にする");
assert.equal(manuallyAssigned.manualImageUrl, manualUrl, "手動画像の保護情報を保存する");
assert.equal(manuallyAssigned.autoImageUrl, autoUrl, "元の自動画像を解除時の復元用に保持する");
assert.equal(utils.applyAuto(manuallyAssigned, "https://cdn.shopify.com/new-auto.jpg").imageUrl, manualUrl, "自動取得で手動画像を上書きしない");

const cleared = utils.clearManual(manuallyAssigned);
assert.equal(cleared.imageUrl, autoUrl, "手動解除後は以前の自動画像に戻す");
assert.equal(cleared.manualImageUrl, undefined, "手動割り当て情報を解除する");

const manualOnly = utils.applyManual({ code: "Z999-1" }, { url: manualUrl });
const clearedManualOnly = utils.clearManual(manualOnly);
assert.equal(clearedManualOnly.imageUrl, undefined, "自動画像がない商品は手動解除後に画像なしへ戻す");

const autoUpdated = utils.applyAuto({ code: "A036" }, autoUrl);
assert.equal(autoUpdated.imageUrl, autoUrl, "SKU完全一致の自動画像を登録する");
assert.equal(autoUpdated.thumbnailSource, "official-exact-sku", "自動画像の取得元を記録する");
const refreshedAuto = utils.applyAuto({
  code: "D002", imageUrl: autoUrl, autoImageUrl: autoUrl, thumbnailSource: "official-exact-sku"
}, "https://cdn.shopify.com/s/files/1/0000/d002-current.jpg");
assert.equal(refreshedAuto.imageUrl, "https://cdn.shopify.com/s/files/1/0000/d002-current.jpg", "既存の自動画像を最新の公式商品ページ画像で更新する");
assert.equal(refreshedAuto.autoImageUrl, refreshedAuto.imageUrl, "更新後の自動画像URLを復元用にも保存する");

const assignedSet = utils.assignedImageUrls([
  { imageUrl: autoUrl, manualImageUrl: manualUrl },
  { autoImageUrl: "https://cdn.shopify.com/s/files/1/0000/legacy.jpg" }
]);
assert.equal(assignedSet.has(autoUrl), true, "自動画像URLを割り当て済みとして扱う");
assert.equal(assignedSet.has(manualUrl), true, "手動画像URLを割り当て済みとして扱う");
const pruned = utils.pruneAssignedImages([
  { id: "assigned-auto", url: autoUrl },
  { id: "assigned-manual", url: manualUrl },
  { id: "unassigned", url: "https://cdn.shopify.com/s/files/1/0000/new.jpg" },
  { id: "duplicate", url: "https://cdn.shopify.com/s/files/1/0000/new.jpg" }
], [{ imageUrl: autoUrl, manualImageUrl: manualUrl }, { autoImageUrl: "https://cdn.shopify.com/s/files/1/0000/legacy.jpg" }]);
assert.deepEqual(Array.from(pruned, item => item.id), ["unassigned"], "割り当て済み・重複URLをライブラリから除外する");

console.log("サムネイルテストOK: 公式URL制限 / 手動割り当て / 自動上書き防止 / 割り当て解除 / 画像ライブラリ重複排除");
