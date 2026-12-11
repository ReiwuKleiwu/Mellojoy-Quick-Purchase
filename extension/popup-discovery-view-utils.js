(() => {
  "use strict";
  function buildDiscoveryCardViewModel(item, candidates, discoveryUtils) {
    const assessment = discoveryUtils.assessCatalogCandidate(item, candidates);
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
    return {
      linkText: (item?.code || "SKU未確認") + " · " + (item?.name || "商品名未確認"),
      detailText: stateLabel + keywordNote + " ／ 登録前の照合候補",
      evidenceText,
      evidenceRisk
    };
  }
  globalThis.MellojoyPopupDiscoveryViewUtils = Object.freeze({ buildDiscoveryCardViewModel });
})();
