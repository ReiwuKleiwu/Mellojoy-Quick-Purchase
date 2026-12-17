(() => {
// 監視中の先読みcache保持用。購入可否の5秒期限には使用しない。
const INVENTORY_FRESHNESS_WINDOW_MS = 5000;
function isInventorySnapshotAfterDetection(checkedAt, detectedAt, now = Date.now()) {
  const fetched = Number(checkedAt);
  const detected = Number(detectedAt);
  const current = Number(now);
  return Number.isFinite(fetched) && fetched > 0 &&
    Number.isFinite(detected) && detected > 0 &&
    Number.isFinite(current) && fetched >= detected && current >= fetched;
}
function buildBatchCartPayload(verifiedCandidates, now = Date.now()) {
    if (!Array.isArray(verifiedCandidates) || verifiedCandidates.length < 1 || verifiedCandidates.length > 3) {
      throw new Error("一括カート投入の商品数が不正です");
    }
    if (verifiedCandidates.some(item => item?.inventoryVerified !== true || item?.available !== true)) {
      throw new Error("在庫ありと確認できていないVariantはカートに追加できません");
    }
    if (verifiedCandidates.some(item => !isInventorySnapshotAfterDetection(item?.inventoryCheckedAt, item?.inventoryDetectedAt, now))) {
      throw new Error("在庫検知後に取得した最新情報を確認できないVariantはカートに追加できません");
    }
    const ids = verifiedCandidates.map(item => Number(item?.variantId));
    if (ids.some(id => !Number.isSafeInteger(id) || id <= 0)) {
      throw new Error("一括カート投入に必要なvariant IDが不足しています");
    }
    if (new Set(ids).size !== ids.length) {
      throw new Error("一括カート投入に重複したvariant IDがあります");
    }
    return { items: ids.map(id => ({ id, quantity: 1 })) };
  }

function normalizeBatchText(value) {
    return String(value || "").normalize("NFKC").toLocaleLowerCase("ja").replace(/[\s　·・‐‑–—]+/g, "");
  }
  function extractOfficialProductIdentity(value) {
    const rawTitle = String(value || "").normalize("NFKC").trim();
    const productCodes = [...new Set(rawTitle.toUpperCase().match(/(?<![A-Z0-9])(?:A|B|D|Z)\d{3}(?:-\d{1,2})?(?![A-Z0-9])/g) || [])];
    const productName = rawTitle
      .replace(/^mellojoy\s*[-–—:：]\s*/i, "")
      .replace(/【[^】]*】|\[[^\]]*\]/g, " ")
      .replace(/(?<![A-Z0-9])(?:A|B|D|Z)\d{3}(?:-\d{1,2})?(?![A-Z0-9])/gi, " ")
      .replace(/[|｜]/g, " ")
      .replace(/\s*[-–—:：]\s*/g, " ")
      .replace(/[\s　]+/g, " ")
      .trim();
    return { rawTitle, productName, productCodes };
  }
  function resolveProductVariant(candidate, product, expectedVariantId = null, expectedHandle = "") {
    const result = (status, reasonCode, reason, variant = null) => ({ status, reasonCode, reason, variant });
    const code = String(candidate?.code || "").trim().toUpperCase();
    if (!/^(?:A|B|D|Z)\d{3}(?:-\d{1,2})?$/.test(code) || candidate?.status === "コード不一致") return result("failed", "invalid-code", "商品コードが不正です");
    if (!product || !Array.isArray(product.variants) || !product.variants.length) return result("failed", "missing-variants", "バリエーション情報を確認できません");
    if (!expectedHandle || String(product.handle || "") !== expectedHandle) return result("failed", "product-handle-mismatch", "商品JSONのハンドルが検知URLと一致しません");
    const registeredProductUrl = String(candidate.registeredProductUrl || candidate.productUrl || "").trim();
    if (registeredProductUrl) {
      let registeredHandle = "";
      try {
        const registeredUrl = new URL(registeredProductUrl);
        const registeredPath = registeredUrl.pathname.match(/^\/products\/([^/]+)\/?$/);
        if (registeredUrl.origin === "https://www.mellojoyjapan.com" && registeredPath) registeredHandle = decodeURIComponent(registeredPath[1]);
      } catch {}
      if (!registeredHandle) return result("failed", "registered-product-url-invalid", "カタログ登録URLを公式商品ページとして確認できません");
      if (registeredHandle !== expectedHandle || registeredHandle !== String(product.handle || "")) {
        return result("failed", "registered-product-url-mismatch", "カタログ登録URL・検知URL・公式商品JSONのHandleが一致しません");
      }
    }
    const officialIdentity = extractOfficialProductIdentity(product.title);
    const actualTitle = normalizeBatchText(officialIdentity.productName);
    const expectedTitles = [
      candidate.name,
      candidate.parentName,
      candidate.officialTitle,
      ...(Array.isArray(candidate.productTitleAliases) ? candidate.productTitleAliases : [])
    ].map(title => normalizeBatchText(extractOfficialProductIdentity(title).productName)).filter(title => title.length >= 4);
    const productCodes = officialIdentity.productCodes;
    const acceptedCodes = [code, candidate.parentCode].map(value => String(value || "").trim().toUpperCase()).filter(Boolean);
    const detectedProductCode = String(candidate.detectedProductCode || "").trim().toUpperCase();
    const detectedProductCodeMatches = acceptedCodes.includes(detectedProductCode);
    const titleProductCodeMatches = productCodes.some(foundCode => acceptedCodes.includes(foundCode));
    const skuMatches = product.variants.filter(variant => String(variant?.sku || "").trim().toUpperCase() === code);
    if (productCodes.some(foundCode => !acceptedCodes.includes(foundCode))) {
      return result("failed", "product-code-mismatch", "公式タイトル内の商品コードが登録商品コードと一致しません");
    }
    // 商品名に表記揺れがあっても、親商品の公式コードとVariantタイトル内の完全な子コードが
    // 一意に一致する場合は、後段でVariant IDとの同一性まで照合して判定する。
    const extractVariantCodes = value =>
      String(value || "").toUpperCase().match(/(?<![A-Z0-9])(?:A|B|D|Z)\d{3}-\d{1,2}(?![A-Z0-9])/g) || [];
    const variantCodeMatches = product.variants.filter(variant =>
      [variant?.title, ...(Array.isArray(variant?.options) ? variant.options : [])]
        .some(value => extractVariantCodes(value).includes(code)));
    if (variantCodeMatches.length > 1) {
      return result("ambiguous", "multiple-variant-code-matches", "Variantタイトル内の商品コードが複数のVariantに一致しています");
    }
    const titleMatches = !!actualTitle && expectedTitles.some(expectedTitle =>
      actualTitle === expectedTitle || actualTitle.includes(expectedTitle) ||
      (actualTitle.length >= 5 && expectedTitle.includes(actualTitle)));
    const parentCodeConfirmed = !!candidate.parentCode && productCodes.includes(String(candidate.parentCode).trim().toUpperCase());
    const variantCodeConfirmsIdentity = parentCodeConfirmed && variantCodeMatches.length === 1;
    // 名前不一致を補えるのは、親コードとVariant子コードが公式JSON上で一意に一致する場合だけ。
    if (!titleMatches && !variantCodeConfirmsIdentity) {
      return result("failed", "product-title-mismatch", "正式商品名が登録名と一致せず、親商品コードとVariant商品コードによる補完照合も成立しません");
    }
    if (!titleProductCodeMatches && !skuMatches.length && !detectedProductCodeMatches) {
      return result("failed", "product-code-unconfirmed", "【商品コード】・SKU・公式ページ検知情報から登録商品コードを確認できません");
    }
    if (!titleProductCodeMatches && skuMatches.length > 1 && !detectedProductCodeMatches) {
      return result("ambiguous", "multiple-product-code-skus", "登録商品コードと一致するSKUが複数あり、商品を一意に特定できません");
    }
    const wantedVariantRaw = String(candidate.variantName || candidate.texture || "");
    const wantedVariant = normalizeBatchText(wantedVariantRaw);
    const wantedOptionTokens = wantedVariantRaw.split(/[\/,]/).map(normalizeBatchText).filter(Boolean);
    const optionMatches = wantedVariant ? product.variants.filter(variant => {
      const names = [variant.title, ...(Array.isArray(variant.options) ? variant.options : [])].map(normalizeBatchText).filter(Boolean);
      const tokens = names.flatMap(value => value.split(/[\/,]/).filter(Boolean));
      return names.includes(wantedVariant) || (wantedOptionTokens.length > 0 &&
        wantedOptionTokens.every(token => names.includes(token) || tokens.includes(token)));
    }) : [];
    const hasCompleteOptionTuple = wantedOptionTokens.length >= 2;
    const skuObserved = product.variants.map(variant => String(variant?.sku || "").trim()).filter(Boolean);
    const optionObserved = product.variants.map(variant => ({
      id: Number(variant?.id) || null,
      title: String(variant?.title || ""),
      options: Array.isArray(variant?.options) ? variant.options.map(value => String(value || "")) : []
    }));
    const observations = {
      officialProductName: officialIdentity.productName,
      productCodes,
      productCodeMatches: titleProductCodeMatches,
      detectedProductCode,
      detectedProductCodeMatches,
      skuAvailable: skuObserved.length > 0,
      skuMatchesCode: skuMatches.length > 0,
      skuValues: skuObserved.slice(0, 20),
      optionValues: optionObserved.slice(0, 20),
      requestedVariantName: String(candidate.variantName || candidate.texture || ""),
      variantCodeValues: product.variants.map(variant => ({
        id: Number(variant?.id) || null,
        codes: [...new Set([variant?.title, ...(Array.isArray(variant?.options) ? variant.options : [])].flatMap(extractVariantCodes))]
      })).slice(0, 20),
      variantCodeMatchedIds: variantCodeMatches.map(variant => Number(variant?.id) || null),
      optionMatched: wantedVariant ? optionMatches.length > 0 : null,
      availabilityObserved: product.variants.some(item => typeof item?.available === "boolean"),
      availabilityValues: product.variants.slice(0, 20).map(item => ({ id: Number(item?.id) || null, available: typeof item?.available === "boolean" ? item.available : null }))
    };

    let matches;
    let matchMode;
    const hardVariantId = Number(expectedVariantId) || null;
    const variantCodeVariant = variantCodeMatches.length === 1 ? variantCodeMatches[0] : null;
    if (variantCodeVariant && skuMatches.length === 1 &&
        Number(variantCodeVariant.id) !== Number(skuMatches[0].id)) {
      return result("failed", "variant-evidence-conflict", "Variant商品コードと登録商品コード一致SKUが別Variantを示しています");
    }
    if (variantCodeVariant && hardVariantId && Number(variantCodeVariant.id) !== hardVariantId) {
      return result("failed", "variant-id-code-conflict", "登録Variant IDが公式Variantタイトルの商品コードと一致しません");
    }
    if (hardVariantId) {
      // 登録済みIDまたは公式URLのvariant IDを最優先する。SKU・optionの欠落や不一致は購入判定の必須条件にしない。
      matches = product.variants.filter(variant => Number(variant.id) === hardVariantId);
      matchMode = "variant-id";
      if (!matches.length) return result("failed", "variant-id-mismatch", "登録情報または公式URLのvariant IDが商品JSONにありません");
    } else if (variantCodeVariant) {
      matches = [variantCodeVariant];
      matchMode = "variant-code";
    } else {
      // IDがない場合は、商品コードと完全一致するSKUが1件だけある場合に限りSKUで特定する。
      // SKUも一致しない場合は、Product JSONのVariantが1件だけのときに限り採用する。
      // option名は診断情報に残すが、複数Variantから購入対象を選ぶ根拠にはしない。
      if (skuMatches.length > 1) {
        if (hasCompleteOptionTuple && optionMatches.length === 1 && skuMatches.some(item => Number(item.id) === Number(optionMatches[0].id))) {
          matches = optionMatches;
          matchMode = "option-tuple";
        } else {
          return result("ambiguous", "multiple-sku-matches", "商品コードと一致するSKUが複数あり、完全なオプション組でも一意に特定できません");
        }
      } else if (skuMatches.length === 1) {
        if (hasCompleteOptionTuple && optionMatches.length === 1 &&
            Number(optionMatches[0].id) !== Number(skuMatches[0].id)) {
          return result("failed", "variant-evidence-conflict", "商品コード一致SKUと完全オプション組が別Variantを示しています");
        }
        matches = skuMatches;
        matchMode = "sku-hint";
      } else if (hasCompleteOptionTuple && optionMatches.length === 1) {
        matches = optionMatches;
        matchMode = "option-tuple";
      } else if (hasCompleteOptionTuple && optionMatches.length > 1) {
        return result("ambiguous", "multiple-option-tuples", "完全オプション組に一致するVariantが複数あります");
      } else {
        matches = product.variants;
        matchMode = "unique-variant";
        if (matches.length > 1) {
          return result("ambiguous", "variant-id-required", "variant ID・一致SKU・完全オプション組がなく、複数のバリエーションが存在するため停止しました");
        }
      }
    }

    if (matches.length > 1) return result("ambiguous", "multiple-variants", "一致するバリエーション候補が複数あります");
    if (!matches.length) return result("failed", "variant-not-found", "一致するバリエーションがありません");
    const variant = matches[0];
    // variant.availableは取得できても購入可否のゲートには使わず、診断情報として記録する。
    const variantId = Number(variant.id);
    if (!Number.isSafeInteger(variantId) || variantId <= 0) return result("failed", "invalid-variant-id", "バリエーションIDを確認できません");
    return {
      status: "matched", reasonCode: "matched", reason: "", variant, variantId, matchMode, observations,
      matchedFields: ["productHandle", "productTitle", "productCode", "variantId",
        ...(registeredProductUrl ? ["registeredProductUrl"] : []),
        ...(titleProductCodeMatches ? ["titleProductCode"] : []),
        ...(detectedProductCodeMatches ? ["detectedProductCode"] : []),
        ...(skuMatches.some(item => Number(item.id) === variantId) ? ["skuObservedMatch"] : []),
        ...(optionMatches.some(item => Number(item.id) === variantId) ? ["optionObservedMatch"] : []),
        ...(variantCodeVariant && Number(variantCodeVariant.id) === variantId ? ["variantCodeObservedMatch"] : [])]
    };
  }
    function buildVariantFailureDiagnostic(candidate, product, resolution, expectedVariantId) {
    const variants = Array.isArray(product?.variants) ? product.variants : [];
    return {
      reasonCode: String(resolution?.reasonCode || "unknown").slice(0, 64),
      productHandle: String(product?.handle || "").slice(0, 180),
      productTitle: String(product?.title || "").slice(0, 240),
      expectedName: String(candidate?.name || "").slice(0, 180),
      officialProductIdentity: extractOfficialProductIdentity(product?.title || ""),
      expectedTitleAliases: [candidate?.officialTitle, ...(Array.isArray(candidate?.productTitleAliases) ? candidate.productTitleAliases : [])]
        .filter(Boolean).slice(0, 4).map(value => String(value || "").slice(0, 120)),
      expectedVariantId: Number(expectedVariantId) || null,
      expectedVariantName: String(candidate?.variantName || "").slice(0, 180),
      variantCount: variants.length,
      variants: variants.slice(0, 20).map(variant => ({
        id: Number(variant?.id) || null,
        sku: String(variant?.sku || "").slice(0, 64),
        title: String(variant?.title || "").slice(0, 120),
        options: Array.isArray(variant?.options) ? variant.options.slice(0, 6).map(value => String(value || "").slice(0, 80)) : [],
        available: variant?.available === true ? true : variant?.available === false ? false : null
      }))
    };
  }
  function buildRejectedCandidateRecord(candidate, result) {
    const error = result?.reason;
    const gate = error?.purchaseGate || null;
    const reasonCode = String(error?.variantDiagnostic?.reasonCode || gate?.reasonCode || "");
    const detectedAt = Number(gate?.inventoryDetectedAt);
    const checkedAt = Number(gate?.inventoryCheckedAt);
    const freshAvailability = Number.isFinite(detectedAt) && detectedAt > 0 &&
      Number.isFinite(checkedAt) && checkedAt >= detectedAt && Date.now() >= checkedAt;
    const availabilityReason = [
      "variant-sold-out", "product-availability-conflict",
      "variant-availability-unknown", "product-availability-unknown"
    ].includes(reasonCode);
    const failureKind = error?.name === "AbortError" ? "aborted" :
      error?.productDataUnavailable === true ? "product-data-unavailable" :
      (availabilityReason && !freshAvailability) ? "inventory-snapshot-stale" :
      ["variant-sold-out", "product-availability-conflict"].includes(reasonCode) ? "sold-out" :
      ["variant-availability-unknown", "product-availability-unknown"].includes(reasonCode) ? "availability-unknown" :
      (reasonCode || "preflight-failure");
    return {
      code: String(candidate?.code || "不明"),
      reason: String(error?.message || error || "照合失敗"),
      diagnostic: error?.variantDiagnostic || null,
      failureKind
    };
  }
  function resolveProductVariantWithLearnedId(candidate, product, hardExpectedVariantId, learnedVariantId, expectedHandle) {
    const primary = resolveProductVariant(candidate, product, hardExpectedVariantId || learnedVariantId || null, expectedHandle);
    // 学習済みVariant IDも照合根拠として扱う。不一致時にSKU・option・単一Variantへフォールバックしない。
    if (primary.status === "failed" && primary.reasonCode === "variant-id-mismatch" &&
        !Number(hardExpectedVariantId) && Number(learnedVariantId)) {
      return { ...primary, learnedMappingStale: true };
    }
    return primary;
  }

  // 商品の同一性確認と購入可能性確認を分離し、Variant自身のavailable=trueを購入条件にする。
  function resolvePurchasableProductVariantWithLearnedId(candidate, product, hardExpectedVariantId, learnedVariantId, expectedHandle, inventoryCheckedAt, inventoryDetectedAt, now = Date.now()) {
    const identity = resolveProductVariantWithLearnedId(candidate, product, hardExpectedVariantId, learnedVariantId, expectedHandle);
    if (identity.status !== "matched") return identity;
    if (!isInventorySnapshotAfterDetection(inventoryCheckedAt, inventoryDetectedAt, now)) {
      return {
        ...identity,
        status: "failed",
        reasonCode: "inventory-snapshot-stale",
        reason: "在庫検知後に取得した最新の在庫確認時刻を確認できません",
        inventoryVerified: false,
        available: false,
        inventoryCheckedAt: Number(inventoryCheckedAt) || null
      };
    }
    if (identity.variant?.available !== true) {
      const soldOut = identity.variant?.available === false;
      return {
        ...identity,
        status: "failed",
        reasonCode: soldOut ? "variant-sold-out" : "variant-availability-unknown",
        reason: soldOut ? "選択したVariantは在庫切れです" : "選択したVariantの在庫状態を確認できません（available=trueではありません）",
        inventoryVerified: false,
        available: false
      };
    }
    return { ...identity, inventoryVerified: true, available: true, inventoryStatus: "available", inventoryDetectedAt: Number(inventoryDetectedAt), inventoryCheckedAt: Number(inventoryCheckedAt) };
  }

  globalThis.MellojoyProductIdentityUtils = Object.freeze({
    INVENTORY_FRESHNESS_WINDOW_MS,
    isInventorySnapshotAfterDetection,
    buildBatchCartPayload,
    normalizeBatchText,
    extractOfficialProductIdentity,
    resolveProductVariant,
    buildVariantFailureDiagnostic,
    buildRejectedCandidateRecord,
    resolveProductVariantWithLearnedId,
    resolvePurchasableProductVariantWithLearnedId
  });
})();
