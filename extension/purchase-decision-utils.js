(() => {
  "use strict";
  function selectPriorityCandidates(entries, now = Date.now()) {
    const selected = [], skippedSoldOut = [], skippedUnresolved = [];
    for (const entry of Array.isArray(entries) ? entries : []) {
      const candidate = entry?.candidate || null, result = entry?.result;
      if (result?.status === "rejected") {
        const error = result.reason;
        const gate = error?.purchaseGate;
        const detectedAt = Number(gate?.inventoryDetectedAt);
        const checkedAt = Number(gate?.inventoryCheckedAt);
        const fresh = Number.isFinite(detectedAt) && detectedAt > 0 &&
          Number.isFinite(checkedAt) && checkedAt >= detectedAt && Number(now) >= checkedAt;
        const soldOut = fresh && (
          gate?.reasonCode === "variant-sold-out" ||
          (gate?.productAvailability === false) ||
          (gate?.variantAvailability === false)
        );
        if (soldOut) {
          skippedSoldOut.push({ candidate, reason: String(error?.message || "在庫切れ") });
          continue;
        }
        const unresolvedAvailability = fresh && (
          gate?.reasonCode === "variant-availability-unknown" ||
          gate?.reasonCode === "product-availability-unknown"
        );
        if (error?.productDataUnavailable === true || unresolvedAvailability) {
          skippedUnresolved.push({ candidate, reason: String(error?.message || "商品情報を取得できません") });
          continue;
        }
        return { status: "hold", selected: [], skippedSoldOut, skippedUnresolved,
          blockedCandidate: candidate, reason: String(error?.message || error || "商品情報を確認できません") };
      }
      if (result?.status !== "fulfilled" || !result.value) {
        return { status: "hold", selected: [], skippedSoldOut, skippedUnresolved,
          blockedCandidate: candidate, reason: "商品情報を確認できません" };
      }
      const value = result.value, checkedAt = Number(value.inventoryCheckedAt);
      const detectedAt = Number(value.inventoryDetectedAt);
      const fresh = Number.isFinite(detectedAt) && detectedAt > 0 &&
        Number.isFinite(checkedAt) && checkedAt >= detectedAt && Number(now) >= checkedAt;
      if (!fresh) {
        return { status: "hold", selected: [], skippedSoldOut, skippedUnresolved,
          blockedCandidate: candidate || value.candidate,
          reason: "在庫検知後に取得した最新の商品情報を確認できません" };
      }
      if (value.productAvailability === false || value.variantAvailability === false) {
        skippedSoldOut.push({ candidate: candidate || value.candidate, reason: "商品または選択Variantが在庫なしです" });
        continue;
      }
      if (value.productAvailability !== true || value.variantAvailability !== true) {
        skippedUnresolved.push({ candidate: candidate || value.candidate, reason: "商品または選択Variantの在庫状態が不明です" });
        continue;
      }
      if (value.inventoryVerified !== true) {
        return { status: "hold", selected: [], skippedSoldOut, skippedUnresolved,
          blockedCandidate: candidate || value.candidate, reason: "最新在庫の検証状態を確認できません" };
      }
      selected.push(value);
    }
    return { status: selected.length ? "ready" : "none", selected, skippedSoldOut, skippedUnresolved,
      blockedCandidate: null,
      reason: selected.length ? "" :
        (skippedUnresolved.length ? "在庫ありと確認できる候補がありません（取得不能・在庫不明）" :
          "一致した希望商品はすべて売り切れです") };
  }
  globalThis.MellojoyPurchaseDecisionUtils = Object.freeze({ selectPriorityCandidates });
})();
