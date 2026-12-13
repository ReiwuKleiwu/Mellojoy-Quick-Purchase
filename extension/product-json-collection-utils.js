(() => {
  "use strict";
  const CODE_RE = /\b(?:A|B|D|Z)\d{3}(?:-\d{1,2})?\b/g;
  const normalize = value => String(value || "").normalize("NFKC").toLocaleLowerCase("ja").replace(/[\s　·・‐‑–—]+/g, "");
  function resolveVariant(candidate, product, expectedVariantId = null) {
    const result = (status, reasonCode, reason, variant = null) => ({ status, reasonCode, reason, variant });
    const code = String(candidate?.code || "").trim().toUpperCase();
    if (!/^(?:A|B|D|Z)\d{3}(?:-\d{1,2})?$/.test(code) || candidate?.status === "コード不一致") return result("failed", "invalid-code", "商品コードが不正です");
    if (!product || !Array.isArray(product.variants) || !product.variants.length) return result("failed", "missing-variants", "バリエーション情報を確認できません");
    const actualTitle = normalize(product.title);
    const expectedTitles = [candidate.name, candidate.parentName, candidate.officialTitle, ...(Array.isArray(candidate.productTitleAliases) ? candidate.productTitleAliases : [])]
      .map(normalize).filter(title => title.length >= 4);
    if (!actualTitle || !expectedTitles.some(title => actualTitle === title || actualTitle.includes(title))) {
      return result("failed", "product-title-mismatch", "登録商品名または親シリーズ名の全文を公式商品名で確認できません");
    }
    const productCodes = [...new Set(String(product.title || "").toUpperCase().match(CODE_RE) || [])];
    const acceptedCodes = [code, candidate.parentCode].map(value => String(value || "").trim().toUpperCase()).filter(Boolean);
    const skuMatches = product.variants.filter(variant => String(variant?.sku || "").trim().toUpperCase() === code);
    if (productCodes.length) {
      if (!productCodes.every(found => acceptedCodes.includes(found))) {
        return result("failed", "product-code-mismatch", "公式商品名に含まれる商品コードが登録商品コードと一致しません");
      }
    } else if (skuMatches.length > 1) {
      return result("ambiguous", "multiple-product-code-skus", "登録商品コードと一致するSKUが複数あり、商品を一意に特定できません");
    } else if (!skuMatches.length) {
      return result("failed", "product-code-unconfirmed", "公式商品名にもSKUにも登録商品コードを確認できません");
    }
    const hardId = Number(expectedVariantId) || null;
    let matches, matchMode;
    if (hardId) {
      matches = product.variants.filter(variant => Number(variant.id) === hardId);
      matchMode = "variant-id";
      if (!matches.length) return result("failed", "variant-id-mismatch", "登録Variant IDが商品JSONにありません");
    } else {
      if (skuMatches.length > 1) return result("ambiguous", "multiple-sku-matches", "商品コードと一致するSKUが複数あります");
      if (skuMatches.length === 1) {
        matches = skuMatches;
        matchMode = "sku-hint";
      } else {
        matches = product.variants;
        matchMode = "unique-variant";
        if (matches.length > 1) return result("ambiguous", "variant-id-required", "一致SKUがなく複数Variantがあるため停止しました");
      }
    }
    if (matches.length > 1) return result("ambiguous", "multiple-variants", "一致するVariant候補が複数あります");
    if (!matches.length) return result("failed", "variant-not-found", "一致するVariantがありません");
    const variant = matches[0], variantId = Number(variant.id);
    if (!Number.isSafeInteger(variantId) || variantId <= 0) return result("failed", "invalid-variant-id", "Variant IDを確認できません");
    return { status: "matched", reasonCode: "matched", reason: "", variant, variantId, matchMode };
  }
  function prepareAuditProducts(snapshotEntries, options = {}) {
    const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
    const maxAgeMs = options.maxAgeMs === undefined ? Infinity : Number(options.maxAgeMs);
    const entries = Array.isArray(snapshotEntries) ? snapshotEntries : [];
    return entries.flatMap(entry => {
      const versions = Array.isArray(entry?.versions) ? entry.versions : [];
      const latest = versions.reduce((best, version) =>
        !best || (Number(version?.fetchedAt) || 0) > (Number(best?.fetchedAt) || 0) ? version : best, null);
      if (!latest) return [];
      const fetchedAt = Number(latest.fetchedAt);
      const ageMs = Number.isFinite(fetchedAt) && fetchedAt > 0 ? now - fetchedAt : null;
      const fresh = Number.isFinite(maxAgeMs)
        ? ageMs !== null && ageMs >= 0 && ageMs <= maxAgeMs
        : true;
      return [{
        ...latest,
        handle: String(entry?.handle || latest.handle || ""),
        snapshotFetchedAt: ageMs === null ? null : fetchedAt,
        snapshotAgeMs: ageMs,
        snapshotFresh: fresh
      }];
    });
  }
  function auditCatalog(catalog, products, publishedProductCount = null, variantMappings = {}, options = {}) {
    const all = Array.isArray(catalog) ? catalog : [];
    const published = Array.isArray(products) ? products : [];
    const parentCodes = new Set(all.map(item => String(item.parentCode || "").trim().toUpperCase()).filter(Boolean));
    const byCode = new Map(all.map(item => [String(item.code || "").toUpperCase(), item]));
    const candidates = all.filter(item => {
      const code = String(item.code || "").toUpperCase();
      return /^(?:A|B|D|Z)\d{3}(?:-\d{1,2})?$/.test(code) && !parentCodes.has(code);
    });
    const results = candidates.map(candidate => {
      const code = String(candidate.code).toUpperCase();
      const parent = candidate.parentCode ? byCode.get(String(candidate.parentCode).toUpperCase()) : null;
      const prepared = { ...candidate, parentName: candidate.parentName || parent?.name || "" };
      const learnedId = Number(variantMappings?.[code]?.variantId) || null;
      const expectedId = Number(candidate.variantId) || learnedId || null;
      const expectedHandle = (() => {
        try {
          const url = new URL(String(candidate.productUrl || ""));
          if (url.origin !== "https://www.mellojoyjapan.com") return "";
          const match = url.pathname.match(/^\/products\/([^/]+)\/?$/);
          return match ? decodeURIComponent(match[1]) : "";
        } catch { return ""; }
      })();
      const titleNeedles = [prepared.name, prepared.parentName, prepared.officialTitle]
        .map(normalize).filter(value => value.length >= 4);
      const possible = published.filter(product => {
        const title = String(product?.title || "");
        const codes = [...new Set(title.toUpperCase().match(CODE_RE) || [])];
        const codeHit = codes.includes(code) || (prepared.parentCode && codes.includes(String(prepared.parentCode).toUpperCase()));
        const nameHit = titleNeedles.some(needle => normalize(title).includes(needle) || needle.includes(normalize(title)));
        const idHit = expectedId && (product.variants || []).some(variant => Number(variant.id) === expectedId);
        const handleHit = expectedHandle && String(product.handle || "") === expectedHandle;
        return Boolean(idHit || handleHit || codeHit || nameHit);
      });
      let product = null, matchReason = "";
      const idProducts = possible.filter(item => expectedId && (item.variants || []).some(v => Number(v.id) === expectedId));
      const handleProducts = possible.filter(item => expectedHandle && String(item.handle || "") === expectedHandle);
      if (idProducts.length === 1) { product = idProducts[0]; matchReason = "registered-variant-id"; }
      else if (handleProducts.length === 1) { product = handleProducts[0]; matchReason = "registered-product-url"; }
      else if (possible.length === 1) { product = possible[0]; matchReason = "title-or-code"; }
      else if (possible.length > 1) {
        return { code, name: candidate.name, classification: "要確認", reason: "複数の商品JSONが候補に一致しました", matchMode: "", productTitle: "", handle: "", handles: possible.map(item => String(item.handle || "")).filter(Boolean), variantId: null, availability: "不明", matchReason: "multiple-products" };
      }
      if (!product) return { code, name: candidate.name, classification: options.collectionComplete === false ? "要確認" : "停止", reason: options.collectionComplete === false ? "Product JSON収集が未完了のため、未取得か未公開か確認できません" : "取得した公式Product JSONに該当商品がありません", matchMode: "", productTitle: "", handle: "", handles: [], variantId: null, availability: "未公開・未取得", matchReason: "not-found" };
      if (expectedHandle && String(product.handle || "") !== expectedHandle) {
        return { code, name: candidate.name, classification: "停止", reason: "登録商品URLのHandleと公式JSONが一致しません", matchMode: "", productTitle: product.title || "", handle: product.handle || "", handles: [String(product.handle || "")].filter(Boolean), variantId: null, availability: "不明", matchReason };
      }
      const resolved = resolveVariant(prepared, product, expectedId);
      const variant = resolved.variant;
      // 商品単位のavailableではなく、選択したVariant自身のavailableで購入可否を判定する。
      const observedAvailable = typeof variant?.available === "boolean" ? variant.available : null;
      const snapshotFresh = product.snapshotFresh !== false;
      const available = snapshotFresh ? observedAvailable : null;
      const classification = resolved.status !== "matched" ? (resolved.status === "ambiguous" ? "要確認" : "停止") :
        !snapshotFresh ? "要確認" :
        available === true ? "進行可能" : available === false ? "停止" : "要確認";
      const availabilityReason = !snapshotFresh ? "保存済みProduct JSONが古いため最新の在庫を確認してください" :
        available === true ? "" :
        available === false ? "選択したVariantは売り切れです" : "選択したVariantの在庫状態が不明です";
      return {
        code, name: candidate.name, classification,
        reason: resolved.reason || availabilityReason,
        handles: [String(product.handle || "")].filter(Boolean),
        matchMode: resolved.matchMode || "", productTitle: String(product.title || ""),
        handle: String(product.handle || ""), variantId: resolved.variantId || null,
        sku: String(variant?.sku || ""), variantTitle: String(variant?.title || ""),
        availability: available === true ? "販売可能" : available === false ? "売り切れ" : "不明",
        observedAvailability: observedAvailable === true ? "販売可能" : observedAvailable === false ? "売り切れ" : "不明",
        snapshotFetchedAt: Number(product.snapshotFetchedAt || product.fetchedAt) || null,
        snapshotAgeMs: product.snapshotAgeMs !== null && product.snapshotAgeMs !== undefined && Number.isFinite(Number(product.snapshotAgeMs)) ? Number(product.snapshotAgeMs) : null,
        snapshotFresh,
        matchReason
      };
    });
    const summary = {
      catalogCount: all.length, parentSeriesCount: all.length - candidates.length, collectionComplete: options.collectionComplete !== false,
      candidateCount: candidates.length, publishedProductCount: publishedProductCount !== null && publishedProductCount !== undefined && Number.isFinite(Number(publishedProductCount)) ? Number(publishedProductCount) : published.length,
      proceedable: results.filter(item => item.classification === "進行可能").length,
      review: results.filter(item => item.classification === "要確認").length,
      stopped: results.filter(item => item.classification === "停止").length,
      currentAvailable: results.filter(item => item.availability === "販売可能").length,
      currentSoldOut: results.filter(item => item.availability === "売り切れ").length,
      availabilityUnknown: results.filter(item => item.availability === "不明" || item.availability === "未公開・未取得").length
    };
    return { generatedAt: Date.now(), assumption: "進行可能は商品・Variantを一意に識別でき、選択Variant自身のavailable=trueを確認できた場合に限る。available=falseは停止、在庫不明は要確認とする。", summary, results };
  }
  function assessGlobalCollectionCompletion(audit) {
    const results = Array.isArray(audit?.results) ? audit.results : [];
    const expected = Number(audit?.summary?.candidateCount);
    const candidateCount = Number.isSafeInteger(expected) && expected >= 0 ? expected : results.length;
    const unresolved = results.filter(item => {
      const variantId = Number(item?.variantId);
      return !String(item?.productTitle || "").trim() ||
        !String(item?.handle || "").trim() ||
        !Number.isSafeInteger(variantId) || variantId <= 0 ||
        !["variant-id", "sku-hint", "unique-variant"].includes(String(item?.matchMode || "")) ||
        !["registered-variant-id", "registered-product-url", "title-or-code"].includes(String(item?.matchReason || "")) ||
        !["販売可能", "売り切れ"].includes(String(item?.observedAvailability || ""));
    });
    const complete = candidateCount > 0 && results.length === candidateCount && unresolved.length === 0;
    return {
      complete, candidateCount, completedCount: Math.max(0, results.length - unresolved.length),
      unresolvedCount: unresolved.length + Math.max(0, candidateCount - results.length),
      unresolvedCodes: unresolved.map(item => String(item?.code || "")).filter(Boolean),
      reason: complete ? "all-leaf-identities-and-variant-inventory-observed" :
        results.length !== candidateCount ? "candidate-result-count-mismatch" :
        "missing-or-ambiguous-official-product-identity"
    };
  }
  globalThis.MellojoyProductJsonCollectionUtils = Object.freeze({
    auditCatalog, resolveVariant, prepareAuditProducts, assessGlobalCollectionCompletion
  });
})();