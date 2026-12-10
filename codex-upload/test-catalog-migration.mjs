import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const context = { console };
vm.runInNewContext(fs.readFileSync("extension/catalog-migration-utils.js", "utf8"), context);
const { migrateLegacyZ089 } = context.MellojoyCatalogMigrationUtils;
const catalog = JSON.parse(fs.readFileSync("extension/catalog.json", "utf8"));
const canonicalMochi = catalog.find(item => item.code === "Z089-1");
const canonicalMousse = catalog.find(item => item.code === "Z089-2");
assert.ok(canonicalMochi && canonicalMousse, "Z089の正規カタログ項目が存在すること");

const state = {
  candidates: [
    {
      code: "A089-1", name: "チョコレコード", parentCode: "A089", texture: "ムースクリーム",
      status: "要確認", variantName: "A089-1 ムースクリーム", variantId: 111,
      productUrl: "https://old.invalid", officialTitle: "旧タイトル", userMemo: "旧データ"
    },
    {
      code: "A089-2", name: "チョコレコード", parentCode: "A089", texture: "もちもちもち",
      variantName: "A089-2 もちもちもち", variantId: 222
    },
    {
      ...canonicalMousse,
      status: "確認済み",
      manualImageUrl: "manual-new",
      userMemo: "既存Z089側の設定"
    },
    { code: "A042", name: "別商品" }
  ],
  prioritySlots: [
    { groupCode: "A089", variantCode: "A089-1" },
    "A089-2",
    { groupCode: "Z001", variantCode: "Z001-1" }
  ],
  productSeries: [
    { code: "A089", name: "チョコレコード" },
    { code: "Z001", name: "贅沢スフレ" }
  ],
  enabled: true,
  dailyConfirmedDate: "2026-12-08",
  communicationLogs: [{ keep: true }],
  variantMappings: { "A089-1": { variantId: 111 }, "A089-2": { variantId: 222 }, "Z089-2": { variantId: 50740929528048 } }
};

const result = migrateLegacyZ089(state, catalog);
assert.equal(result.candidates.some(item => item.code === "A089-1" || item.code === "A089-2"), false,
  "旧A089コードを候補一覧から除去すること");
assert.equal(result.candidates.filter(item => item.code === "Z089-1").length, 1,
  "Z089-1の重複候補を1件に統合すること");
assert.equal(result.candidates.filter(item => item.code === "Z089-2").length, 1,
  "Z089-2の重複候補を1件に統合すること");

const migratedMochi = result.candidates.find(item => item.code === "Z089-1");
const migratedMousse = result.candidates.find(item => item.code === "Z089-2");
assert.equal(migratedMochi.texture, "もちもちもち", "もちもちもちをZ089-1へ移行すること");
assert.equal(migratedMousse.texture, "ムースクリーム", "ムースクリームをZ089-2へ移行すること");
assert.equal(migratedMousse.variantId, canonicalMousse.variantId, "古いVariant IDを正規値で更新すること");
assert.equal(migratedMousse.productUrl, canonicalMousse.productUrl, "古い商品URLを正規値で更新すること");
assert.equal(migratedMousse.officialTitle, canonicalMousse.officialTitle, "古い公式タイトルを正規値で更新すること");
assert.equal(migratedMousse.status, "確認済み", "既存Z089側のユーザー確認状態を保持すること");
assert.equal(migratedMousse.manualImageUrl, "manual-new", "既存Z089側の手動画像を保持すること");
assert.equal(migratedMousse.userMemo, "既存Z089側の設定");
assert.equal(result.prioritySlots[0].groupCode, "Z089", "希望枠の親コードをZ089へ移行すること");
assert.equal(result.prioritySlots[0].variantCode, "Z089-2", "旧A089-1（ムース）をZ089-2へ移行すること");
assert.equal(result.prioritySlots[1], "Z089-1", "旧A089-2（もちもち）をZ089-1へ移行すること");
assert.equal(result.prioritySlots[2].variantCode, "Z001-1", "無関係な希望枠を保持すること");
assert.equal(result.productSeries[0].code, "Z089", "親シリーズコードも移行すること");
assert.equal(result.candidates.find(item => item.code === "A042").name, "別商品", "無関係な候補を保持すること");
assert.equal(result.requiresReconfirmation, false, "確実な移行では起動確定状態を不必要に解除しないこと");
assert.equal(state.enabled, true, "元の保存データを直接変更しないこと");
assert.equal(state.communicationLogs[0].keep, true, "無関係な保存データを保持すること");
assert.equal(result.variantMappings["A089-1"], undefined, "旧A089-1の学習済みVariant IDを除去すること");
assert.equal(result.variantMappings["A089-2"], undefined, "旧A089-2の学習済みVariant IDを除去すること");
assert.equal(result.variantMappings["Z089-2"].variantId, 50740929528048, "既存Z089の学習済み情報は保持すること");

const uncertain = migrateLegacyZ089({
  candidates: [{ code: "A089-1", name: "チョコレコード", texture: "不明" }],
  prioritySlots: [{ groupCode: "A089", variantCode: "A089-1" }]
}, catalog);
assert.equal(uncertain.candidates.some(item => item.code.startsWith("A089")), false,
  "判定不能な旧候補を残さないこと");
assert.equal(uncertain.prioritySlots[0].groupCode, "", "判定不能な希望枠の親コードを空にすること");
assert.equal(uncertain.prioritySlots[0].variantCode, "", "判定不能な希望枠の商品コードを空にすること");
assert.equal(uncertain.requiresReconfirmation, true, "希望枠を安全に復元できない場合は再確認を要求すること");

const conflictingDuplicate = migrateLegacyZ089({
  candidates: [
    { code: "A089-1", texture: "ムースクリーム" },
    { code: "A089-1", texture: "もちもちもち" }
  ],
  prioritySlots: ["A089-1"]
}, catalog);
assert.equal(conflictingDuplicate.candidates.some(item => ["Z089-1", "Z089-2"].includes(item.code)), false,
  "同一旧コードに矛盾した手触りがある場合は移行しないこと");
assert.equal(conflictingDuplicate.prioritySlots[0], "", "矛盾した旧コードの希望枠は空にすること");
assert.equal(conflictingDuplicate.requiresReconfirmation, true, "矛盾時は再確認を要求すること");

const idempotent = migrateLegacyZ089({
  candidates: result.candidates,
  prioritySlots: result.prioritySlots,
  productSeries: result.productSeries
}, catalog);
assert.equal(idempotent.changed, false, "2回目の移行でデータを再変更しないこと");

console.log("Z089 local migration: PASS (texture remap, canonical fields, deduplication, priority slots, preservation, ambiguity guard, idempotency)");
