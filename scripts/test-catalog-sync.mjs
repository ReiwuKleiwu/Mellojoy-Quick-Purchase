import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const context = { console };
vm.runInNewContext(fs.readFileSync("extension/catalog-sync-utils.js", "utf8"), context);
const { mergeCatalogCandidates } = context.MellojoyCatalogSyncUtils;
const catalog = JSON.parse(fs.readFileSync("extension/catalog.json", "utf8"));

const oldZ089 = {
  code: "Z089-2",
  name: "古い商品名",
  customName: "自分で付けた表示名",
  parentCode: "A089",
  texture: "もちもちもち",
  variantName: "古いVariant名",
  productUrl: "https://old.example/products/old-handle",
  officialTitle: "古い公式タイトル",
  variantId: 123,
  priceJPY: 1,
  status: "確認済み",
  enabledForPurchase: true,
  imageUrl: "https://images.example/manual-choice.webp",
  manualImageUrl: "https://images.example/manual-choice.webp",
  autoImageUrl: "https://images.example/old-auto.webp",
  userMemo: "ユーザー独自メモ",
  customSetting: { keep: true }
};
const localCandidates = [
  oldZ089,
  {
    code: "A042",
    name: "古いA042名",
    status: "要確認",
    enabledForPurchase: false,
    manualImageUrl: "manual-a042",
    privateNote: "A042固有設定"
  },
  {
    code: "LOCAL-001",
    name: "ユーザー独自登録",
    enabledForPurchase: true,
    userMemo: "カタログ外候補"
  }
];

const merged = mergeCatalogCandidates(localCandidates, catalog);
const canonicalZ089 = catalog.find(item => item.code === "Z089-2");
const nextZ089 = merged.find(item => item.code === "Z089-2");
assert.ok(canonicalZ089 && nextZ089, "Z089-2のカタログ・ローカル双方の候補が存在すること");

// Official identity fields must always follow catalog.json.
for (const field of ["code", "name", "parentCode", "texture", "variantName", "productUrl", "officialTitle", "variantId", "priceJPY", "textureOptions"]) {
  assert.deepEqual(nextZ089[field], canonicalZ089[field], field + "は公式カタログ値を優先すること");
}
assert.equal(nextZ089.name, canonicalZ089.name, "照合用の商品名は公式カタログ値を維持すること");
assert.equal(nextZ089.customName, "自分で付けた表示名", "ユーザーが変更した表示名はカタログ同期後も維持すること");
assert.equal(nextZ089.productUrl, canonicalZ089.productUrl, "古い商品URLを更新すること");
assert.equal(nextZ089.officialTitle, canonicalZ089.officialTitle, "古い公式タイトルを更新すること");
assert.equal(nextZ089.variantId, canonicalZ089.variantId, "古いVariant IDを更新すること");

// Local user-owned fields must survive catalog refresh unchanged.
assert.equal(nextZ089.status, "確認済み", "ユーザーの確認状態を保持すること");
assert.equal(nextZ089.enabledForPurchase, true, "購入ON/OFF設定を保持すること");
assert.equal(nextZ089.imageUrl, oldZ089.imageUrl, "割り当て済み画像を保持すること");
assert.equal(nextZ089.manualImageUrl, oldZ089.manualImageUrl, "手動画像を保持すること");
assert.equal(nextZ089.autoImageUrl, oldZ089.autoImageUrl, "既存画像情報を保持すること");
assert.equal(nextZ089.userMemo, oldZ089.userMemo, "ユーザーメモを保持すること");
assert.deepEqual(nextZ089.customSetting, oldZ089.customSetting, "未知の独自設定も保持すること");

// Existing local-only candidates are not discarded.
assert.ok(merged.some(item => item.code === "LOCAL-001"), "カタログ外のユーザー登録候補を保持すること");
const nextA042 = merged.find(item => item.code === "A042");
assert.equal(nextA042.status, "要確認", "別商品の確認状態を保持すること");
assert.equal(nextA042.enabledForPurchase, false, "別商品の購入OFFを保持すること");
assert.equal(nextA042.manualImageUrl, "manual-a042", "別商品の手動画像を保持すること");

// Fields removed from the canonical catalog must not remain stale locally.
const stale = mergeCatalogCandidates([
  { code: "TEST-1", name: "旧名", productUrl: "https://old.example", variantId: 999, enabledForPurchase: true }
], [{ code: "TEST-1", name: "新名", enabledForPurchase: false }])[0];
assert.equal(stale.name, "新名", "新しいカタログ名へ更新すること");
assert.equal(Object.hasOwn(stale, "productUrl"), false, "カタログから削除されたURLをローカルにも残さないこと");
assert.equal(Object.hasOwn(stale, "variantId"), false, "カタログから削除されたVariant IDをローカルにも残さないこと");
assert.equal(stale.enabledForPurchase, true, "公式カタログの購入初期値で既存購入設定を上書きしないこと");

// New catalog entries use catalog defaults; repeated merges are stable.
const once = mergeCatalogCandidates(localCandidates, catalog);
const twice = mergeCatalogCandidates(once, catalog);
assert.deepEqual(twice, once, "カタログ更新を繰り返しても結果が変わらないこと");
const newEntry = catalog.find(item => !localCandidates.some(local => local.code === item.code));
assert.equal(merged.find(item => item.code === newEntry.code).enabledForPurchase, newEntry.enabledForPurchase,
  "新規候補はカタログ側の初期購入設定を使うこと");


const recoveredVariantIds = {
  A028: 48632480399600, A032: 49015389946096, A036: 49831452737776,
  A038: 50041823101168, Z002: 47712223985904, "Z048-8": 49487400534256,
  "Z072-13": 50358908748016,
  "Z001-1": 47712222806256, "Z001-2": 47712222839024, "Z001-3": 47712222871792,
  "Z001-4": 48086199894256, "Z001-5": 48086199927024, "Z001-6": 48086199959792,
  "Z078-1": 49968294854896, "Z078-2": 50368876839152, "Z078-3": 50647964614896,
  "Z079-3": 50408637661424, "Z079-4": 50408637694192
};
for (const [code, id] of Object.entries(recoveredVariantIds)) {
  const item = catalog.find(candidate => candidate.code === code);
  assert.ok(item, code + " recovered catalog entry exists");
  assert.equal(item.variantId, id, code + " must use the exact saved official Product JSON Variant ID");
  assert.ok(item.productUrl?.startsWith("https://www.mellojoyjapan.com/products/"), code + " official URL is retained");
  assert.ok(item.officialTitle, code + " official title is retained");
  assert.ok(item.variantName, code + " official variant name is retained");
  assert.equal(item.enabledForPurchase, false, code + " remains purchase-OFF after recovery");
}
assert.equal(catalog.some(item => item.code === "Z072-5"), false, "retired Z072-5 must not be reintroduced");
const heldA041 = catalog.find(item => item.code === "A041");
assert.ok(heldA041 && !heldA041.variantId && !heldA041.productUrl && !heldA041.officialTitle,
  "A041 remains untouched and held pending the user's explicit official verification");
assert.ok(!catalog.some(item => ["Z001-10", "Z001-13", "Z001-14"].includes(item.code)),
  "unmapped large-size Z001 variants remain unregistered rather than being inferred");

const officialImageCodes = [
  "A028", "A032", "A036", "A037", "A038", "A039", "A040", "A042", "A043", "B002", "D002",
  "Z001", "Z001-1", "Z001-2", "Z001-3", "Z001-4", "Z001-5", "Z001-6", "Z002", "Z048-8",
  "Z072-2", "Z072-12", "Z078-1", "Z078-2", "Z078-3", "Z079", "Z079-3", "Z079-4",
  "Z087-1", "Z087-2", "Z094", "Z095-1", "Z095-2"
];
for (const code of officialImageCodes) {
  const item = catalog.find(candidate => candidate.code === code);
  assert.ok(item?.imageUrl?.startsWith("https://www.mellojoyjapan.com/cdn/shop/files/"),
    code + " official image URL is persisted in the canonical catalog");
}
for (const code of ["A032", "A042", "D002", "Z078-1"]) {
  const item = catalog.find(candidate => candidate.code === code);
  assert.equal(item.manualImageUrl, item.imageUrl, code + " manual image assignment is preserved");
  assert.equal(item.thumbnailSource, "manual-library", code + " remains protected from automatic overwrite");
}
const freshCatalogCandidates = mergeCatalogCandidates([], catalog);
for (const code of officialImageCodes) {
  assert.equal(freshCatalogCandidates.find(item => item.code === code).imageUrl,
    catalog.find(item => item.code === code).imageUrl, code + " image seeds a new PC from canonical catalog");
}
const localManualImage = "https://cdn.shopify.com/local-manual-override.jpg";
const refreshedManual = mergeCatalogCandidates([
  { code: "A032", imageUrl: localManualImage, manualImageUrl: localManualImage }
], catalog).find(item => item.code === "A032");
assert.equal(refreshedManual.imageUrl, localManualImage, "catalog refresh must not overwrite an existing local manual image");
assert.equal(refreshedManual.manualImageUrl, localManualImage, "catalog refresh must retain an existing local manual image");
assert.equal(catalog.find(item => item.code === "A041")?.imageUrl, undefined, "A041 image remains untouched while its official verification is held");


const emptyLocalImage = mergeCatalogCandidates([
  { code: "A028", imageUrl: "", autoImageUrl: "" }
], catalog).find(item => item.code === "A028");
assert.equal(emptyLocalImage.imageUrl, catalog.find(item => item.code === "A028").imageUrl,
  "canonical official image fills an empty image slot on an existing local candidate");

const existingLocalAuto = "https://cdn.shopify.com/existing-local-auto.jpg";
const localAutoImage = mergeCatalogCandidates([
  { code: "A037", imageUrl: existingLocalAuto, autoImageUrl: existingLocalAuto }
], catalog).find(item => item.code === "A037");
assert.equal(localAutoImage.imageUrl, existingLocalAuto, "existing local auto-image must not be overwritten by canonical image data");

const staleLocalAuto = "https://cdn.shopify.com/stale-a042-auto.jpg";
const canonicalManualA042 = mergeCatalogCandidates([
  { code: "A042", imageUrl: staleLocalAuto, autoImageUrl: staleLocalAuto }
], catalog).find(item => item.code === "A042");
assert.equal(canonicalManualA042.imageUrl, catalog.find(item => item.code === "A042").manualImageUrl,
  "canonical manual assignment must replace a stale local automatic image");
assert.equal(canonicalManualA042.manualImageUrl, catalog.find(item => item.code === "A042").manualImageUrl,
  "canonical manual assignment must be seeded into an existing local candidate");

console.log("Canonical catalog/local merge: PASS (official identity precedence, user settings preservation, custom candidates, stale field removal, idempotency)");
