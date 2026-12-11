(() => {
  "use strict";
  function buildDiscoveryCardViewModel(item, candidates, discoveryUtils, indexedAssessment = null) {
    const assessment = indexedAssessment || discoveryUtils.assessCatalogCandidate(item, candidates);
    const keywordNote = Array.isArray(item?.matchedKeywords) && item.matchedKeywords.length
      ? " ／ 一致キーワード：" + item.matchedKeywords.join("・") : "";
    const stateLabel = item?.state === "available" ? "在庫あり表示を検知"
      : item?.state === "sold-out" ? "売り切れ表示を検知" : "在庫状態は未判定";
    let evidenceText;
    let evidenceRisk;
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
      evidenceRisk = "new";
    }
    const priorityLabel = evidenceRisk === "code-conflict" ? "要確認：商品コード衝突"
      : evidenceRisk === "possible-duplicate" ? "要確認：名称一致"
      : "既存一致候補なし";
    return {
      linkText: (item?.code || "SKU未確認") + " · " + (item?.name || "商品名未確認"),
      detailText: stateLabel + keywordNote + " ／ 登録前の照合候補",
      evidenceText,
      evidenceRisk,
      priorityLabel
    };
  }

  function buildDiscoveryListViewModel(discoveries, candidates, discoveryUtils) {
    const rank = { "code-conflict": 0, "possible-duplicate": 1, new: 2 };
    const source = Array.isArray(discoveries) ? discoveries : [];
    if (!source.length) return { items: [], counts: { codeConflict: 0, possibleDuplicate: 0, noExistingMatch: 0 }, totalCount: 0 };
    const matchIndex = typeof discoveryUtils.createCatalogMatchIndex === "function" &&
      typeof discoveryUtils.assessCatalogCandidateWithIndex === "function"
      ? discoveryUtils.createCatalogMatchIndex(candidates) : null;
    const items = source.map((item, originalIndex) => ({
      item,
      originalIndex,
      viewModel: buildDiscoveryCardViewModel(item, candidates, discoveryUtils,
        matchIndex ? discoveryUtils.assessCatalogCandidateWithIndex(item, matchIndex) : null)
    }));
    const counts = { codeConflict: 0, possibleDuplicate: 0, noExistingMatch: 0 };
    for (const entry of items) {
      if (entry.viewModel.evidenceRisk === "code-conflict") counts.codeConflict += 1;
      else if (entry.viewModel.evidenceRisk === "possible-duplicate") counts.possibleDuplicate += 1;
      else counts.noExistingMatch += 1;
    }
    items.sort((a, b) =>
      (rank[a.viewModel.evidenceRisk] ?? 2) - (rank[b.viewModel.evidenceRisk] ?? 2) ||
      a.originalIndex - b.originalIndex
    );
    return { items, counts, totalCount: items.length };
  }

  globalThis.MellojoyPopupDiscoveryViewUtils = Object.freeze({
    buildDiscoveryCardViewModel,
    buildDiscoveryListViewModel
  });
})();
