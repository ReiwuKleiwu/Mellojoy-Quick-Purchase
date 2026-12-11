(() => {
  "use strict";
  function buildCardViewModel(item, candidates, discoveryUtils) {
    const assessment = discoveryUtils.assessCatalogCandidate(item, candidates);
    const keywordNote = Array.isArray(item?.matchedKeywords) && item.matchedKeywords.length
      ? " ／ 一致キーワード：" + item.matchedKeywords.join("・") : "";
    const detailText = (item?.state === "available" ? "在庫あり表示を検知"
      : item?.state === "sold-out" ? "売り切れ表示を検知" : "在庫状態は未判定") +
      keywordNote + " ／ 登録前の照合候補";
    let evidenceText = "";
    let evidenceRisk = "new";
    if (assessment.codeConflicts.length) {
      evidenceText = "要確認：同じ商品コードが別URLで登録済み（" +
        assessment.codeConflicts.map(match => match.candidate.code + " · " + match.candidate.name).join(" / ") +
        "）。コードを確認するまで新規登録できません。";
      evidenceRisk = "code-conflict";
    } else if (assessment.nameMatches.length) {
      evidenceText = "名称一致の既存商品あり（" +
        assessment.nameMatches.map(match => match.candidate.code + " · " + match.candidate.name).join(" / ") +
        "）。公式URLが異なるため、同一商品か確認してください。";
      evidenceRisk = "possible-duplicate";
    } else {
      evidenceText = (item?.code ? "商品コード取得済み" : "商品コード未確認") +
        (discoveryUtils.normalizeProductUrl(item?.url) ? " ／ 日本公式商品URL確認済み" : " ／ 公式商品URL未確認");
    }
    return {
      linkText: (item?.code || "SKU未確認") + " · " + (item?.name || "商品名未確認"),
      detailText, evidenceText, evidenceRisk, assessment
    };
  }
  function buildSeriesEntries(candidates, productSeries = []) {
    const entries = new Map((Array.isArray(productSeries) ? productSeries : [])
      .filter(entry => entry?.code).map(entry => [entry.code, entry]));
    for (const candidate of Array.isArray(candidates) ? candidates : []) {
      const parent = candidate.parentCode || candidate.code;
      if (candidate.parentCode && !entries.has(parent)) {
        entries.set(parent, {
          code: parent,
          name: String(candidate.name || "").replace(/\\s+[A-Z]?\\d{3}-\\d+$/, ""),
          inferred: true
        });
      }
    }
    return entries;
  }
  function resolveSeriesImage(code, candidates) {
    const list = Array.isArray(candidates) ? candidates : [];
    const parentCandidate = new Map(list.map(candidate => [candidate.code, candidate])).get(code);
    if (parentCandidate?.imageUrl) return parentCandidate.imageUrl;
    return list.find(candidate => candidate.parentCode === code && candidate.imageUrl)?.imageUrl || "";
  }
  function buildBranchOptions(parentCode, candidates, currentCode) {
    const prefix = parentCode + "-";
    const used = new Set((Array.isArray(candidates) ? candidates : [])
      .filter(candidate => candidate.parentCode === parentCode || String(candidate.code || "").startsWith(prefix))
      .map(candidate => Number(String(candidate.code || "").split("-").at(-1)))
      .filter(Number.isInteger));
    const currentSuffix = String(currentCode || "").startsWith(prefix)
      ? Number(String(currentCode).slice(prefix.length)) : 0;
    const options = Array.from({ length: 20 }, (_, index) => index + 1)
      .filter(number => !used.has(number) || number === currentSuffix);
    return {
      options,
      usedNumbers: [...used],
      currentSuffix,
      selectedValue: currentSuffix && options.includes(currentSuffix) ? String(currentSuffix) : ""
    };
  }
  function findCandidateMatches(query, candidates, discoveryUtils) {
    const terms = String(query || "").split(/\\s+/)
      .map(value => discoveryUtils.normalizeKeyword(value)).filter(value => value.length >= 2);
    return (Array.isArray(candidates) ? candidates : []).filter(candidate => terms.some(term =>
      discoveryUtils.normalizeKeyword(candidate.code).includes(term) ||
      discoveryUtils.normalizeName(candidate.name).includes(term)
    )).slice(0, 8);
  }
  function buildNewCandidate({ code, name, parentCode = "", item, priority, isOfficialImageUrl }) {
    const candidate = {
      code, name, ...(parentCode ? { parentCode } : {}),
      productUrl: item.url, productTitle: item.productTitle || item.name,
      status: "未確認", enabledForPurchase: false, priority
    };
    if (item.imageUrl && typeof isOfficialImageUrl === "function" && isOfficialImageUrl(item.imageUrl)) {
      candidate.imageUrl = item.imageUrl;
      candidate.thumbnailSource = "official-discovery";
    }
    return candidate;
  }
  globalThis.MellojoyPopupDiscoveryUtils = Object.freeze({
    buildCardViewModel, buildSeriesEntries, resolveSeriesImage,
    buildBranchOptions, findCandidateMatches, buildNewCandidate
  });
})();
