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

console.log("Canonical catalog/local merge: PASS (official identity precedence, user settings preservation, custom candidates, stale field removal, idempotency)");
