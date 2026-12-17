import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const background = fs.readFileSync("extension/background.js", "utf8");
const backgroundDetectionDecisionUtilsSource = fs.readFileSync("extension/background-detection-decision-utils.js", "utf8");
const contentScript = fs.readFileSync("extension/content.js", "utf8");
const preflightScript = fs.readFileSync("extension/batch-purchase-preflight-utils.js", "utf8");
function extract(source, startText, endText, label) {
  const start = source.indexOf(startText);
  const end = source.indexOf(endText, start);
  assert.ok(start >= 0 && end > start, label + "を本番コードから抽出できる");
  return source.slice(start, end).trim();
}

const cartValidationSource = fs.readFileSync("extension/cart-validation-utils.js", "utf8");
const cartValidationUtils = vm.runInNewContext(
  cartValidationSource + "\nglobalThis.MellojoyCartValidationUtils",
  { URL, decodeURIComponent }
);
const { validateCartSnapshot } = cartValidationUtils;


const identityUtilsSource = fs.readFileSync("extension/product-identity-utils.js", "utf8");
const identityUtils = vm.runInNewContext(
  identityUtilsSource + "\nglobalThis.MellojoyProductIdentityUtils",
  { URL, decodeURIComponent }
);
const {
  buildBatchCartPayload,
  normalizeBatchText,
  extractOfficialProductIdentity,
  resolveProductVariant,
  buildVariantFailureDiagnostic,
  buildRejectedCandidateRecord,
  resolveProductVariantWithLearnedId,
  resolvePurchasableProductVariantWithLearnedId,
  INVENTORY_FRESHNESS_WINDOW_MS
} = identityUtils;
const purchaseDecisionSource = fs.readFileSync("extension/purchase-decision-utils.js", "utf8");
const purchaseDecisionUtils = vm.runInNewContext(
  purchaseDecisionSource + "\nglobalThis.MellojoyPurchaseDecisionUtils",
  { Date, Number, String, Array, Object }
);
const { selectPriorityCandidates } = purchaseDecisionUtils;
const decisionNow = 1_800_000_000_000;
assert.equal(buildRejectedCandidateRecord({ code: "A001" }, {
  reason: Object.assign(new Error("Product JSON and HTML fallback returned 404"), { productDataUnavailable: true })
}).failureKind, "product-data-unavailable", "Product JSON / HTML transient fetch failure is classified for safe preflight re-evaluation");
assert.equal(buildRejectedCandidateRecord({ code: "A001" }, {
  reason: Object.assign(new Error("availability unknown"), { purchaseGate: {
    reasonCode: "variant-availability-unknown", inventoryDetectedAt: 1000, inventoryCheckedAt: 1001
  } })
}).failureKind, "availability-unknown", "unknown stock is classified without being treated as available");
assert.equal(buildRejectedCandidateRecord({ code: "A001" }, {
  reason: Object.assign(new Error("Variant ID mismatch"), { variantDiagnostic: { reasonCode: "variant-id-mismatch" } })
}).failureKind, "variant-id-mismatch", "identity / Variant mismatch is not classified as retry-safe");
assert.equal(buildRejectedCandidateRecord({ code: "A001" }, {
  reason: Object.assign(new Error("owner lost"), { name: "AbortError" })
}).failureKind, "aborted", "AbortError remains a global stop");
assert.equal(buildRejectedCandidateRecord({ code: "A001" }, {
  reason: Object.assign(new Error("stale sold-out snapshot"), {
    purchaseGate: { reasonCode: "variant-sold-out", inventoryDetectedAt: 2000, inventoryCheckedAt: 1000 }
  })
}).failureKind, "inventory-snapshot-stale", "stale stock evidence cannot authorize late-candidate re-evaluation");
const availableValue = { candidate: { code: "A002" }, productAvailability: true, variantAvailability: true,
  inventoryVerified: true, inventoryDetectedAt: decisionNow - 200, inventoryCheckedAt: decisionNow - 100, available: true };
const soldOutError = new Error("A001: 選択したVariantは在庫切れです");
soldOutError.purchaseGate = { reasonCode: "variant-sold-out", productAvailability: true,
  variantAvailability: false, inventoryDetectedAt: decisionNow - 200, inventoryCheckedAt: decisionNow - 100 };
const soldOutFallback = selectPriorityCandidates([
  { candidate: { code: "A001" }, result: { status: "rejected", reason: soldOutError } },
  { candidate: availableValue.candidate, result: { status: "fulfilled", value: availableValue } }
], decisionNow);
assert.equal(soldOutFallback.status, "ready", "確認済み売り切れだけを飛ばして次候補へ進む");
assert.deepEqual([...soldOutFallback.skippedSoldOut].map(item => item.candidate.code), ["A001"]);
assert.deepEqual([...soldOutFallback.selected].map(item => item.candidate.code), ["A002"]);
const networkPartial = selectPriorityCandidates([
  { candidate: { code: "A001" }, result: { status: "rejected", reason: Object.assign(new Error("Product JSON 404 / HTML 404"), { productDataUnavailable: true }) } },
  { candidate: availableValue.candidate, result: { status: "fulfilled", value: availableValue } }
], decisionNow);
assert.equal(networkPartial.status, "ready", "商品情報を取得できない候補だけを除外し、独立して確認できた候補を継続する");
assert.deepEqual([...networkPartial.selected].map(item => item.candidate.code), ["A002"]);
assert.deepEqual([...networkPartial.skippedUnresolved].map(item => item.candidate.code), ["A001"]);
const abortHold = selectPriorityCandidates([
  { candidate: { code: "A001" }, result: { status: "rejected", reason: Object.assign(new Error("owner lost"), { name: "AbortError" }) } },
  { candidate: availableValue.candidate, result: { status: "fulfilled", value: availableValue } }
], decisionNow);
assert.equal(abortHold.status, "hold", "session/owner abort is global and cannot be downgraded to a candidate-level skip");
const unknownHold = selectPriorityCandidates([
  { candidate: { code: "A001" }, result: { status: "fulfilled", value: { ...availableValue,
    candidate: { code: "A001" }, variantAvailability: undefined } } },
  { candidate: availableValue.candidate, result: { status: "fulfilled", value: availableValue } }
], decisionNow);
assert.equal(unknownHold.status, "ready", "在庫不明の候補だけを除外し、独立したavailable候補を継続する");
assert.deepEqual([...unknownHold.selected].map(item => item.candidate.code), ["A002"]);
assert.deepEqual([...unknownHold.skippedUnresolved].map(item => item.candidate.code), ["A001"]);
const conflictHold = selectPriorityCandidates([
  { candidate: { code: "A001" }, result: { status: "fulfilled", value: { ...availableValue,
    candidate: { code: "A001" }, productAvailability: false } } },
  { candidate: availableValue.candidate, result: { status: "fulfilled", value: availableValue } }
], decisionNow);
assert.equal(conflictHold.status, "ready", "商品全体がavailable=falseの候補を除外し、独立したavailable候補を継続する");
assert.deepEqual([...conflictHold.selected].map(item => item.candidate.code), ["A002"]);

const identityHold = selectPriorityCandidates([
  { candidate: { code: "A001" }, result: { status: "rejected", reason: Object.assign(new Error("Variant ID mismatch"), {
    variantDiagnostic: { reasonCode: "variant-id-mismatch" }, purchaseGate: { reasonCode: "variant-id-mismatch" }
  }) } },
  { candidate: availableValue.candidate, result: { status: "fulfilled", value: availableValue } }
], decisionNow);
assert.equal(identityHold.status, "hold", "商品identity / Variant ID不一致は候補単位skipへ格下げせずバッチ全体を停止する");

const olderButPostDetection = selectPriorityCandidates([
  { candidate: { code: "A001" }, result: { status: "fulfilled", value: { ...availableValue,
    candidate: { code: "A001" }, inventoryDetectedAt: decisionNow - 10000, inventoryCheckedAt: decisionNow - 9000 } } }
], decisionNow);
assert.equal(olderButPostDetection.status, "ready", "検知後に取得した情報は5秒を超えても時間制限だけでは失効させない");
const preDetectionSnapshot = selectPriorityCandidates([
  { candidate: { code: "A001" }, result: { status: "fulfilled", value: { ...availableValue,
    candidate: { code: "A001" }, inventoryDetectedAt: decisionNow - 100, inventoryCheckedAt: decisionNow - 101 } } }
], decisionNow);
assert.equal(preDetectionSnapshot.status, "hold", "在庫検知前のProduct JSONは購入判断に再利用しない");
const allSoldOut = selectPriorityCandidates([
  { candidate: { code: "A001" }, result: { status: "rejected", reason: soldOutError } }
], decisionNow);
assert.equal(allSoldOut.status, "none", "全候補が確認済み売り切れならカート追加しない");

const z078Candidate = {
  code: "Z078-2",
  parentCode: "Z078",
  name: "ふわふわ肉球ミルクパフ",
  variantName: "Z078-2 ムースクリーム"
};
const z078Product = {
  handle: "mellojoy-z078-paws",
  title: "Mellojoy -ねっとりヨーグルト&ムースクリーム&もちもちもち- わふわ肉球ミルクパフ【Z078】【 開封後のキャンセルができません】",
  variants: [
    { id: 49968294854896, sku: "", title: "【Z078-1】ねっとりヨーグルト- わふわ肉球ミルクパフ", options: [], available: false },
    { id: 50368876839152, sku: "", title: "【Z078-2】ムースクリーム - わふわ肉球ミルクパフ", options: [], available: false },
    { id: 50647964614896, sku: "", title: "【Z078-3】もちもちもち - わふわ肉球ミルクパフ", options: [], available: true }
  ]
};
const z078WrongId = resolveProductVariant(z078Candidate, z078Product, 50647964614896, z078Product.handle);
assert.equal(z078WrongId.reasonCode, "variant-id-code-conflict",
  "Z078-2にZ078-3のVariant IDが登録されている場合は、商品名の表記揺れより先にIDと子コードの矛盾を検出して停止する");
const z078CorrectId = resolveProductVariant(z078Candidate, z078Product, 50368876839152, z078Product.handle);
assert.equal(z078CorrectId.status, "matched", "親コード・一意なVariant子コード・正しいVariant IDが一致すれば商品名の表記揺れを補完できる");
assert.equal(z078CorrectId.variantId, 50368876839152, "Z078-2のVariant IDを選び、在庫ありのZ078-3を誤選択しない");
assert.ok(z078CorrectId.matchedFields.includes("variantCodeObservedMatch"), "Variant子コードによる照合根拠を記録する");
const z078InventoryCheckedAt = Date.now();
const z078Purchasable = resolvePurchasableProductVariantWithLearnedId(
  z078Candidate, z078Product, 50368876839152, null, z078Product.handle,
  z078InventoryCheckedAt, z078InventoryCheckedAt - 1, z078InventoryCheckedAt
);
assert.equal(z078Purchasable.reasonCode, "variant-sold-out",
  "正しいZ078-2 Variantが在庫切れなら、商品同定に成功しても購入処理は停止する");

const z072Candidate = {
  code: "Z072-2",
  name: "メロジョイ贅沢スフレ ノーマル",
  productTitleAliases: ["メロジョイ贅沢スフレ"],
  variantName: "ノーマル / ミディアムサイズ / ムースクリーム"
};
const z072Product = {
  handle: "mellojoy-gsbjhrdjhruy-12歳以上対象",
  title: "Mellojoy - ムースクリーム——ミディアムサイズ(中号M)メロジョイ贅沢スフレ",
  variants: [{
    id: 49841091936496,
    sku: "Z072-2",
    title: "ノーマル / ミディアムサイズ / ムースクリーム",
    options: ["ノーマル", "ミディアムサイズ", "ムースクリーム"],
    available: true
  }]
};
const z072Resolution = resolveProductVariant(z072Candidate, z072Product, 49841091936496, z072Product.handle);
assert.equal(z072Resolution.status, "matched", "親商品名aliasとvariant IDが一致すればZ072-2を照合できる");
const z072WithoutAlias = resolveProductVariant({
  ...z072Candidate,
  name: "メロジョイ贅沢スフレ ノーマル",
  productTitleAliases: [],
  parentName: "メロジョイ贅沢スフレ"
}, z072Product, 49841091936496, z072Product.handle);
assert.equal(z072WithoutAlias.status, "matched", "productTitleAliasesが空でも登録済みparentNameとvariant IDでZ072-2を照合できる");
const z072WrongParentName = resolveProductVariant({
  ...z072Candidate,
  productTitleAliases: [],
  parentName: "別シリーズの商品"
}, z072Product, 49841091936496, z072Product.handle);
assert.equal(z072WrongParentName.reasonCode, "product-title-mismatch", "無関係なparentNameでは商品名照合を通過しない");
assert.ok(z072Resolution.matchedFields.includes("variantId") && z072Resolution.matchedFields.includes("skuObservedMatch"), "SKU一致は必須条件ではなく観測情報として記録する");
const z072DifferentSku = resolveProductVariant(z072Candidate, {
  ...z072Product,
  variants: [{ ...z072Product.variants[0], sku: "Z072-8" }]
}, 49841091936496, z072Product.handle);
assert.equal(z072DifferentSku.reasonCode, "product-code-unconfirmed", "商品名にコードがなく登録SKUとも異なる場合はVariant IDだけで商品コード照合を通さない");
const a042OfficialTitle = "Mellojoy - ドーパミン王国シリーズ第二弾【A042】【 開封後のキャンセルができません】【ブラインドボックスのおもちゃ】";
const a042Identity = extractOfficialProductIdentity(a042OfficialTitle);
assert.equal(a042Identity.productName, "ドーパミン王国シリーズ第二弾", "ショップ名・コード・注意書きを除いて正式商品名だけを抽出する");
assert.deepEqual([...a042Identity.productCodes], ["A042"], "【A042】から商品コードを抽出する");
const a042Candidate = {
  code: "A042", name: "ドーパミン王国シリーズ第二弾",
  registeredProductUrl: "https://www.mellojoyjapan.com/products/dopamine-kingdom-series-2",
  variantId: 51203252846832
};
const a042Product = {
  handle: "dopamine-kingdom-series-2", title: a042OfficialTitle,
  variants: [{ id: 51203252846832, sku: "A042", title: "Default Title", options: [], available: true }]
};
const a042Resolution = resolveProductVariant(a042Candidate, a042Product, 51203252846832, a042Product.handle);
assert.equal(a042Resolution.status, "matched", "A042は正式商品名・括弧付き商品コード・登録URL・Variant IDが一致すれば照合できる");
assert.ok(a042Resolution.matchedFields.includes("titleProductCode") &&
  a042Resolution.matchedFields.includes("registeredProductUrl") &&
  a042Resolution.matchedFields.includes("variantId"), "A042の4つの照合根拠を記録する");
const a042WrongCode = resolveProductVariant(a042Candidate, {
  ...a042Product, title: a042OfficialTitle.replace("[A042]", "[A041]").replace("【A042】", "【A041】")
}, 51203252846832, a042Product.handle);
assert.equal(a042WrongCode.reasonCode, "product-code-mismatch", "正式商品名が一致しても商品コード違いは停止する");
const a042WrongVariant = resolveProductVariant(a042Candidate, {
  ...a042Product, variants: [{ ...a042Product.variants[0], id: 51203252846833 }]
}, 51203252846832, a042Product.handle);
assert.equal(a042WrongVariant.reasonCode, "variant-id-mismatch", "商品名・商品コード・URLが一致してもVariant ID違いは停止する");
const a042WrongName = resolveProductVariant(a042Candidate, {
  ...a042Product, title: a042OfficialTitle.replace("ドーパミン王国シリーズ第二弾", "ドーパミン王国シリーズ第一弾")
}, 51203252846832, a042Product.handle);
assert.equal(a042WrongName.reasonCode, "product-title-mismatch", "ショップ名・注意書きを除いた正式商品名が違えば停止する");

const a040Candidate = { code: "A040", name: "もこもこ山の野菜＆フルーツパーティー", texture: "ムースクリーム" };
const a040Product = {
  handle: "mellojoy-a040",
  title: "Mellojoy - ムースクリーム - もこもこ山の野菜＆フルーツパーティー",
  variants: [{ id: 700040, sku: "A040", title: "ムースクリーム", options: ["ムースクリーム"], available: true }]
};
const a040Resolution = resolveProductVariant(a040Candidate, a040Product, null, a040Product.handle);
assert.equal(a040Resolution.status, "matched", "A040は登録商品名の完全な文字列・質感・一意variant IDで第2ルート照合できる");
assert.equal(a040Resolution.matchMode, "sku-hint", "登録商品コードと完全一致するSKUでVariantを特定する");
assert.equal(a040Resolution.variantId, 700040, "第2ルートでもvariant IDを確定する");
const a040PartialOfficialTitle = resolveProductVariant(a040Candidate, {
  ...a040Product,
  title: "Mellojoy - もこもこ山【A040】"
}, 700040, a040Product.handle);
assert.equal(a040PartialOfficialTitle.status, "matched",
  "公式タイトルが登録商品名の5文字以上の一部でも、商品コード・Handle・Variant IDが一致すれば照合できる");
const a040TooShortOfficialTitle = resolveProductVariant(a040Candidate, {
  ...a040Product,
  title: "Mellojoy - 山【A040】"
}, 700040, a040Product.handle);
assert.equal(a040TooShortOfficialTitle.reasonCode, "product-title-mismatch",
  "短すぎる一般的な商品名断片だけでは購入照合を通過させない");
const a040DetectedCodeEvidence = resolveProductVariant({
  ...a040Candidate, detectedProductCode: "A040"
}, { ...a040Product, variants: [{ ...a040Product.variants[0], sku: "" }] }, 700040, a040Product.handle);
assert.equal(a040DetectedCodeEvidence.status, "matched", "公式商品ページ検知で商品コードを確認でき、Variant IDも一致すればSKU欠落時も照合できる");
assert.ok(a040DetectedCodeEvidence.matchedFields.includes("detectedProductCode"), "公式ページで確認した商品コードを照合根拠として記録する");
const a040RegisteredUrlMatch = resolveProductVariant({
  ...a040Candidate, registeredProductUrl: "https://www.mellojoyjapan.com/products/mellojoy-a040"
}, a040Product, null, a040Product.handle);
assert.equal(a040RegisteredUrlMatch.status, "matched", "カタログ登録URL・検知URL・Product JSONのHandleが一致すればURL照合を通す");
const a040RegisteredUrlMismatch = resolveProductVariant({
  ...a040Candidate, registeredProductUrl: "https://www.mellojoyjapan.com/products/another-product"
}, a040Product, null, a040Product.handle);
assert.equal(a040RegisteredUrlMismatch.reasonCode, "registered-product-url-mismatch", "カタログ登録URLと検知URLのHandle不一致を停止する");
const a040MultipleCodes = resolveProductVariant(a040Candidate, {
  ...a040Product, title: a040Product.title + " A040 A041"
}, 700040, a040Product.handle);
assert.equal(a040MultipleCodes.reasonCode, "product-code-mismatch", "公式商品名に登録コード以外のコードが混在する場合は停止する");
const a040DuplicateSku = resolveProductVariant(a040Candidate, {
  ...a040Product, variants: [
    a040Product.variants[0],
    { ...a040Product.variants[0], id: 700044 }
  ]
}, 700040, a040Product.handle);
assert.equal(a040DuplicateSku.reasonCode, "multiple-product-code-skus", "タイトルに商品コードがない場合、重複SKUはVariant IDがあっても曖昧として停止する");
const a040WrongProductCode = resolveProductVariant(a040Candidate, {
  ...a040Product, title: a040Product.title + " A041"
}, 700040, a040Product.handle);
assert.equal(a040WrongProductCode.reasonCode, "product-code-mismatch", "公式商品名に別の商品コードがある場合はVariant ID一致でも停止する");
const a040ShortTitle = resolveProductVariant(a040Candidate, { ...a040Product, title: "Mellojoy" }, null, a040Product.handle);
assert.equal(a040ShortTitle.reasonCode, "product-title-mismatch", "商品名の短い部分一致だけでは第2ルートを許可しない");
const a040WrongSku = resolveProductVariant(a040Candidate, {
  ...a040Product, variants: [{ ...a040Product.variants[0], sku: "A040-1" }]
}, null, a040Product.handle);
assert.equal(a040WrongSku.reasonCode, "product-code-unconfirmed", "公式タイトルにコードがなくSKUも不一致なら商品コードを確認できず停止する");
const a040Ambiguous = resolveProductVariant(a040Candidate, {
  ...a040Product, title: a040Product.title + " A040", variants: [{ ...a040Product.variants[0], sku: "" }, { ...a040Product.variants[0], sku: "", id: 700041 }]
}, null, a040Product.handle);
assert.equal(a040Ambiguous.status, "ambiguous", "複数variantがある場合は停止する");
const a040UniqueOptionAmongMany = resolveProductVariant(a040Candidate, {
  ...a040Product, title: a040Product.title + " A040",
  variants: [
    { ...a040Product.variants[0], sku: "" },
    { id: 700042, sku: "", title: "通常クリーム", options: ["通常クリーム"], available: true }
  ]
}, null, a040Product.handle);
assert.equal(a040UniqueOptionAmongMany.status, "ambiguous", "単一のoption名だけでは複数Variantから選ばず停止する");
const a040OptionTupleCandidate = { ...a040Candidate, variantName: "通常クリーム / Mサイズ / ムースクリーム" };
const a040OptionTupleProduct = {
  ...a040Product, title: a040Product.title + " A040",
  variants: [
    { id: 700045, sku: "", title: "通常クリーム / Mサイズ / ムースクリーム",
      options: ["通常クリーム", "Mサイズ", "ムースクリーム"], available: true },
    { id: 700046, sku: "", title: "通常クリーム / Lサイズ / ムースクリーム",
      options: ["通常クリーム", "Lサイズ", "ムースクリーム"], available: true }
  ]
};
const a040OptionTupleMatch = resolveProductVariant(a040OptionTupleCandidate, a040OptionTupleProduct, null, a040Product.handle);
assert.equal(a040OptionTupleMatch.status, "matched", "2項目以上の完全オプション組が1件に一致すればVariantを特定する");
assert.equal(a040OptionTupleMatch.variantId, 700045);
assert.equal(a040OptionTupleMatch.matchMode, "option-tuple");
const a040OptionSkuConflict = resolveProductVariant(a040OptionTupleCandidate, {
  ...a040OptionTupleProduct,
  variants: [
    a040OptionTupleProduct.variants[0],
    { ...a040OptionTupleProduct.variants[1], sku: "A040" }
  ]
}, null, a040Product.handle);
assert.equal(a040OptionSkuConflict.reasonCode, "variant-evidence-conflict",
  "商品コード一致SKUと完全オプション組が別Variantを示す場合は停止する");
const a040ExactSkuAmongMany = resolveProductVariant(a040Candidate, {
  ...a040Product,
  variants: [
    { ...a040Product.variants[0], sku: "A040" },
    { id: 700043, sku: "A041", title: "別商品", options: ["別商品"], available: true }
  ]
}, null, a040Product.handle);
assert.equal(a040ExactSkuAmongMany.status, "matched", "商品コードと完全一致するSKUが1件ならSKUで特定できる");
const a040NoAttributes = resolveProductVariant({ ...a040Candidate, texture: "" }, {
  ...a040Product, variants: [{ ...a040Product.variants[0], sku: "A040", title: "Default Title", options: [] }]
}, null, a040Product.handle);
assert.equal(a040NoAttributes.status, "matched", "variantが1件だけならSKU・optionがなくても一意に特定できる");
const a040UnavailableProduct = { ...a040Product, variants: [{ ...a040Product.variants[0], sku: "A040", available: false }] };
const a040Unavailable = resolveProductVariant(a040Candidate, a040UnavailableProduct, null, a040Product.handle);
assert.equal(a040Unavailable.status, "matched", "商品識別と在庫判定は独立し、在庫なしでも同一性確認自体は成功する");
assert.equal(a040Unavailable.observations.availabilityValues[0].available, false, "在庫なし情報は診断ログ用に保持する");
const inventoryNow = Date.now();
const a040SoldOutPurchase = resolvePurchasableProductVariantWithLearnedId(a040Candidate, a040UnavailableProduct, null, null, a040Product.handle, inventoryNow, inventoryNow - 1, inventoryNow);
assert.equal(a040SoldOutPurchase.reasonCode, "variant-sold-out", "在庫なしVariantは購入候補から除外する");
const a040UnknownProduct = { ...a040Product, variants: [{ ...a040Product.variants[0], sku: "A040", available: undefined }] };
const a040UnknownAvailability = resolvePurchasableProductVariantWithLearnedId(a040Candidate, a040UnknownProduct, null, null, a040Product.handle, inventoryNow, inventoryNow - 1, inventoryNow);
assert.equal(a040UnknownAvailability.reasonCode, "variant-availability-unknown", "available欠落・不明のVariantは購入候補から除外する");
const a040AvailablePurchase = resolvePurchasableProductVariantWithLearnedId(a040Candidate, a040Product, null, null, a040Product.handle, inventoryNow, inventoryNow - 1, inventoryNow);
assert.equal(a040AvailablePurchase.status, "matched", "available=trueのVariantだけ購入可能判定を通過する");
assert.equal(a040AvailablePurchase.inventoryVerified, true, "在庫あり確認済みフラグを付与する");
assert.equal(a040AvailablePurchase.inventoryCheckedAt, inventoryNow, "在庫確認時刻をProduct JSON取得完了時刻として保持する");
const a040PreDetectionInventory = resolvePurchasableProductVariantWithLearnedId(
  a040Candidate, a040Product, null, null, a040Product.handle,
  inventoryNow - 1, inventoryNow, inventoryNow
);
assert.equal(a040PreDetectionInventory.reasonCode, "inventory-snapshot-stale", "在庫検知前のProduct JSONは購入不可にする");
const a040MissingTimestamp = resolvePurchasableProductVariantWithLearnedId(
  a040Candidate, a040Product, null, null, a040Product.handle, null, inventoryNow - 1, inventoryNow
);
assert.equal(a040MissingTimestamp.reasonCode, "inventory-snapshot-stale", "取得時刻不明の在庫情報は購入不可にする");
const a040DiagnosticProduct = { ...a040Product, title: "別の商品タイトル", variants: [{ ...a040Product.variants[0], sku: "A040-1", available: false }] };
const a040DiagnosticFailure = resolveProductVariant(a040Candidate, a040DiagnosticProduct, null, a040Product.handle);
const a040Diagnostic = buildVariantFailureDiagnostic(a040Candidate, a040DiagnosticProduct, a040DiagnosticFailure, null);
assert.equal(a040Diagnostic.variants[0].sku, "A040-1", "A040の失敗ログに不一致SKUを残す");
assert.equal(a040Diagnostic.variants[0].id, 700040, "A040の失敗ログにvariant IDを残す");
assert.equal(a040Diagnostic.variants[0].available, false, "商品照合失敗時も在庫観測値を診断情報に残す");
assert.equal(a040Diagnostic.reasonCode, "product-title-mismatch", "商品名不一致は在庫状態に関係なく停止する");
assert.ok(a040Diagnostic.variants.length <= 20 && a040Diagnostic.productTitle.length <= 240, "失敗診断は件数・文字数を制限する");
const a040Rejected = buildRejectedCandidateRecord(a040Candidate, {
  reason: { message: "A040: 商品名不一致", variantDiagnostic: a040Diagnostic }
});
assert.equal(a040Rejected.code, "A040");
assert.equal(a040Rejected.diagnostic.reasonCode, "product-title-mismatch", "A040の失敗理由・variant情報を購入フローログへ保持する");
assert.equal(a040Rejected.diagnostic.variants[0].id, 700040, "A040のvariant ID診断を保持する");
const z072TitleMismatch = resolveProductVariant(z072Candidate, {
  ...z072Product, title: "別表記の商品タイトル"
}, 49841091936496, z072Product.handle);
assert.equal(z072TitleMismatch.reasonCode, "product-title-mismatch", "Z072-2の商品名不一致は安全停止を維持する");
const z072Diagnostic = buildVariantFailureDiagnostic(z072Candidate, {
  ...z072Product, title: "別表記の商品タイトル"
}, z072TitleMismatch, 49841091936496);
const z072Rejected = buildRejectedCandidateRecord(z072Candidate, {
  reason: { message: "Z072-2: 商品名不一致", variantDiagnostic: z072Diagnostic }
});
assert.equal(z072Rejected.diagnostic.productTitle, "別表記の商品タイトル", "Z072-2の実際の商品JSONタイトルを失敗ログへ保持する");
assert.equal(z072Rejected.diagnostic.variants[0].sku, "Z072-2", "Z072-2のSKU・variant ID・option情報を失敗ログへ保持する");

const candidates = [
  { code: "Z071-6", name: "桜シーズン", variantName: "桜", variantId: 710006 },
  { code: "Z071-7", name: "桜シーズン", variantName: "浴衣羊", variantId: 710007 },
  { code: "A041", name: "オー！ドーナツー", variantName: "ムースクリーム", variantId: 700041 }
];
const a040CartCandidate = {
  code: "A040", name: a040Product.title, texture: "ムースクリーム",
  variantName: "ムースクリーム", variantId: 700040, matchMode: "exact-title-fallback"
};
const a040Cart = {
  item_count: 1,
  items: [{ sku: "", product_title: a040Product.title, title: "ムースクリーム",
    variant_title: "ムースクリーム", variant_id: 700040, quantity: 1 }]
};
assert.equal(validateCartSnapshot(a040Cart, [a040CartCandidate]).ok, true, "SKUなしでもvariant ID・商品名・数量が一致すればカート検証を許可する");

const a042CartCandidate = { code: "A042", name: a042OfficialTitle, variantId: 51203252846832 };
const a042Cart = { item_count: 1, items: [{
  sku: "A042", product_title: "Mellojoy - ドーパミン王国シリーズ第二弾【A042】",
  title: "ドーパミン王国シリーズ第二弾", variant_id: 51203252846832, quantity: 1
}] };
assert.equal(validateCartSnapshot(a042Cart, [a042CartCandidate]).ok, true, "カート検証でもショップ名・コード・注意書きを除いた商品名とVariant IDを照合する");

assert.equal(validateCartSnapshot({ item_count: 1, items: [{ ...a040Cart.items[0], variant_id: 700041 }] }, [a040CartCandidate]).ok, false, "SKUなし商品のvariant ID違いを拒否する");
assert.equal(validateCartSnapshot({ item_count: 1, items: [{ ...a040Cart.items[0], product_title: "別の商品" }] }, [a040CartCandidate]).ok, false, "SKUなし商品の商品名違いを拒否する");
assert.equal(validateCartSnapshot({ item_count: 1, items: [{ ...a040Cart.items[0], variant_title: "別の質感" }] }, [a040CartCandidate]).ok, true, "variant ID一致時はカートvariant title不一致だけでは停止しない");
assert.equal(validateCartSnapshot({ item_count: 1, items: [{ ...a040Cart.items[0], sku: "A040-1" }] }, [a040CartCandidate]).ok, true, "variant ID一致時はカートSKU不一致だけでは停止しない");
const item = (candidate, overrides = {}) => ({
  sku: candidate.code,
  variant_id: candidate.variantId,
  product_title: candidate.name,
  title: candidate.name + " - " + candidate.variantName,
  variant_title: candidate.variantName,
  quantity: 1,
  ...overrides
});

const twoCart = { item_count: 2, items: [item(candidates[0]), item(candidates[1])] };
const threeCart = { item_count: 3, items: candidates.map(candidate => item(candidate)) };
assert.equal(validateCartSnapshot(twoCart, candidates.slice(0, 2)).ok, true, "2商品を各1個含むカートを許可する");
assert.equal(validateCartSnapshot(threeCart, candidates).ok, true, "3商品を各1個含むカートを許可する");
assert.equal(validateCartSnapshot({ item_count: 1, items: [item(candidates[0])] }, candidates.slice(0, 2)).ok, false, "一部商品が不足するカートを拒否する");
assert.equal(validateCartSnapshot({ item_count: 3, items: [...twoCart.items, item(candidates[2]), item(candidates[2])] }, candidates).ok, false, "余分な商品行を拒否する");
assert.equal(validateCartSnapshot({ item_count: 2, items: [item(candidates[0]), item(candidates[1], { sku: "Z071-8" })] }, candidates.slice(0, 2)).ok, true, "別SKUだけでは停止せずvariant IDで照合する");
assert.equal(validateCartSnapshot({ item_count: 2, items: [item(candidates[0]), item(candidates[1], { quantity: 2 })] }, candidates.slice(0, 2)).ok, false, "数量2を拒否する");
assert.equal(validateCartSnapshot({ item_count: 2, items: [item(candidates[0]), item(candidates[1], { variant_title: "浴衣" })] }, candidates.slice(0, 2)).ok, true, "variant ID一致時はvariant title不一致だけでは停止しない");
assert.equal(validateCartSnapshot({ item_count: 2, items: [item(candidates[0]), item(candidates[1], { sku: "" })] }, candidates.slice(0, 2)).ok, true, "SKU欠落でもvariant IDで照合する");
assert.equal(validateCartSnapshot({ item_count: 2, items: [item(candidates[0]), item(candidates[0])] }, candidates.slice(0, 2)).ok, false, "同一variant IDの重複を拒否する");
assert.equal(validateCartSnapshot(twoCart, [candidates[0], candidates[0]]).ok, false, "期待SKU自体の重複を拒否する");
assert.equal(validateCartSnapshot(null, candidates.slice(0, 2)).ok, false, "カート情報欠落を拒否する");

const cartBuildNow = Date.now();
const verified = (variantId, sku, inventoryCheckedAt = cartBuildNow, inventoryDetectedAt = inventoryCheckedAt - 1) => ({
  variantId, sku, inventoryVerified: true, available: true, inventoryDetectedAt, inventoryCheckedAt
});
const onePayload = buildBatchCartPayload([verified(123, "Z071-6")]);
assert.deepEqual(JSON.parse(JSON.stringify(onePayload)), { items: [{ id: 123, quantity: 1 }] }, "1商品を数量1でpayload化する");
const threePayload = buildBatchCartPayload([
  verified(123, "Z071-6"),
  verified(124, "Z071-7"),
  verified(125, "A041")
]);
assert.equal(threePayload.items.length, 3, "最大3商品を1つのpayloadにまとめる");
assert.ok(threePayload.items.every(entry => entry.quantity === 1), "全商品を数量1に固定する");
assert.throws(() => buildBatchCartPayload([]), "空の一括追加を拒否する");
assert.throws(() => buildBatchCartPayload([verified(123, "Z071-6"), verified(123, "Z071-7")]), "variant ID重複を拒否する");
assert.deepEqual(JSON.parse(JSON.stringify(buildBatchCartPayload([verified(123, ""), verified(124, "")]))), { items: [{ id: 123, quantity: 1 }, { id: 124, quantity: 1 }] }, "SKU欠落でも在庫確認済みVariant IDからpayloadを生成する");
assert.throws(() => buildBatchCartPayload([{ variantId: 0, inventoryVerified: true, available: true }]), "不正なvariant IDを拒否する");
assert.throws(() => buildBatchCartPayload([{ variantId: 123, inventoryVerified: false, available: false }]), "在庫なしVariantのpayload生成を拒否する");
assert.throws(() => buildBatchCartPayload([{ variantId: 123, inventoryVerified: false, available: null }]), "在庫不明Variantのpayload生成を拒否する");
assert.throws(() => buildBatchCartPayload([{ variantId: 123, sku: "Z071-6" }]), "在庫確認フラグがないVariantのpayload生成を拒否する");
assert.doesNotThrow(() => buildBatchCartPayload([verified(123, "Z071-6", cartBuildNow - 9000, cartBuildNow - 10000)], cartBuildNow),
  "在庫検知後に取得済みなら5秒経過だけを理由にpayload生成を拒否しない");
assert.throws(() => buildBatchCartPayload([verified(123, "Z071-6", cartBuildNow - 100, cartBuildNow - 99)], cartBuildNow),
  "在庫検知前のProduct JSONではpayload生成を拒否する");
assert.throws(() => buildBatchCartPayload([{ variantId: 123, inventoryVerified: true, available: true }], cartBuildNow),
  "取得時刻がない在庫情報のpayload生成を拒否する");
assert.throws(() => buildBatchCartPayload(Array.from({ length: 4 }, (_, index) => verified(index + 1, "Z" + String(index + 1).padStart(3, "0")))), "4商品以上を拒否する");

assert.ok(preflightScript.includes("Promise.allSettled(candidates.map"), "候補商品データを並列照合する");
assert.ok(preflightScript.includes("const productRequests = new Map()"), "同じ商品ページのProduct JSONを重複取得しない");
assert.ok(preflightScript.includes("return productRequests.get(handle)"), "同じ商品ハンドルの並列候補は同じ取得Promiseを共有する");
assert.ok(preflightScript.includes("loadProductJson(handle, code, inventoryDetectedAt)") &&
  preflightScript.includes("requestStartedWallAt < Number(inventoryDetectedAt)"), "在庫検知後に開始した最新Product JSON取得を購入判断の必須条件にする");
assert.ok(preflightScript.includes("MellojoyProductJsonSnapshotUtils.buildSnapshot(product, {") &&
  preflightScript.includes('chrome.runtime.sendMessage({ type: "PRODUCT_JSON_SNAPSHOT", snapshot })') &&
  !preflightScript.includes('await chrome.runtime.sendMessage({ type: "PRODUCT_JSON_SNAPSHOT"'),
  "購入判断に使った同一Product JSONを追加通信・保存待ちなしで監査Snapshotへ渡す");
assert.ok(!preflightScript.includes("recentProductJsonByHandle.get(handle)") &&
  !preflightScript.includes("inFlightProductJsonByHandle?.get(handle)"), "購入判断で先読みcache・検知前in-flightを再利用しない");
assert.ok(contentScript.includes("productJsonPrefetchHitCount") && contentScript.includes("productJsonInFlightHandoffCount") &&
  preflightScript.includes("postDetectionProductJsonByHandle?.get(handle)"),
  "検知後に開始したProduct JSONだけをprefetch/handoff件数として記録する");
assert.ok(preflightScript.includes('fetch(shopifyAjaxPath("cart.js")'), "カート照合もロケール対応URLを使う");
assert.ok(contentScript.includes('fetch(shopifyAjaxPath("cart/add.js")'), "カート追加APIを1回のfetchで呼ぶ");
assert.ok(preflightScript.includes("resolvePurchasableProductVariantWithLearnedId"), "購入処理は商品識別後にVariant単位の在庫ゲートを通す");
assert.ok(identityUtilsSource.includes("inventoryVerified !== true") && identityUtilsSource.includes("item?.available !== true"), "Cart payload builderも在庫確認済みVariant以外を拒否する");
assert.ok(identityUtilsSource.includes("productTitleAliases"), "親商品名を商品JSONタイトルの照合aliasとして渡す");
assert.ok(identityUtilsSource.includes('matchMode = "variant-id"') && identityUtilsSource.includes("skuMatchesCode") && identityUtilsSource.includes("optionValues"), "variant IDを優先しSKU・optionを観測ログに残す");
assert.ok(cartValidationSource.includes("expectedByVariantId.get(actualVariantId)") && cartValidationSource.includes("SKU, variant title and options are recorded"), "カートはvariant ID・商品名・数量で検証する");
assert.ok(preflightScript.includes("buildVariantFailureDiagnostic") && preflightScript.includes("variantDiagnostic"), "照合失敗時にProduct JSONの限定診断を記録する");
assert.ok(contentScript.includes("variantRejectedCandidates: rejectedCandidates"), "照合失敗診断を重要な購入フローログへ保存する");
assert.ok(preflightScript.includes("buildRejectedCandidateRecord(candidates[index], result)"), "候補ごとの商品タイトル・SKU・variant ID・optionを失敗ログに保持する");
assert.ok(contentScript.includes("Not resent to avoid duplicates"), "応答不明時に自動再送しない");
assert.ok(backgroundDetectionDecisionUtilsSource.includes("const uniqueMatches = [...new Map(matches.map(match => [match.candidate.code, match])).values()]"), "検知候補をSKU単位で重複排除する");

console.log("一括購入テスト: PASS");
console.log("カート検証: 2商品・3商品・不足・余分・variant ID違い・数量違い・SKU/option欠落許容・重複");
console.log("payload検証: 1〜3商品・数量1固定・重複ID・不正ID・SKU欠落許容・4商品超");
console.log("並列照合・在庫ありVariant限定・在庫なし/不明の除外・一括POST・再送禁止の静的検査: PASS");
console.log("オフライン実行: 実ショップ、実カート、チェックアウト、注文、決済には接続していません。");
