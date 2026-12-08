(() => {
  "use strict";
  function classifyAvailability(product, variant) {
    if (!product || !variant) return "unknown";
    if (product.available === false || variant.available === false) return "sold-out";
    if (product.available === true && variant.available === true) return "available";
    return "unknown";
  }
  function selectPriorityCandidates(entries) {
    const selected = [];
    const skippedSoldOut = [];
    for (const entry of Array.isArray(entries) ? entries : []) {
      const candidate = entry?.candidate || null;
      const result = entry?.result;
      if (result?.status === "rejected") {
        return { status: "retry", selected, skippedSoldOut, blockedCandidate: candidate,
          reason: String(result.reason?.message || result.reason || "商品情報の取得に失敗しました") };
      }
      if (result?.status !== "fulfilled" || !result.value) {
        return { status: "hold", selected, skippedSoldOut, blockedCandidate: candidate, reason: "商品情報を確認できません" };
      }
      const value = result.value;
      const availability = classifyAvailability(value.product, value.variant);
      if (availability === "sold-out") {
        skippedSoldOut.push(candidate?.code || value.candidate?.code || "");
        continue;
      }
      if (availability !== "available") {
        return { status: "hold", selected, skippedSoldOut, blockedCandidate: candidate || value.candidate,
          reason: "Product JSONまたはVariantの在庫状態が不明です" };
      }
      selected.push(value);
    }
    return { status: selected.length ? "ready" : "none", selected, skippedSoldOut, blockedCandidate: null, reason: "" };
  }
  globalThis.MellojoyPurchaseDecisionUtils = Object.freeze({ classifyAvailability, selectPriorityCandidates });
})();
