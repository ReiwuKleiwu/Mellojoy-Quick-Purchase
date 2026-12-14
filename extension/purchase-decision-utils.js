(() => {
  "use strict";
  function selectPriorityCandidates(entries, now = Date.now()) {
    const selected = [], skippedSoldOut = [];
    for (const entry of Array.isArray(entries) ? entries : []) {
      const candidate = entry?.candidate || null, result = entry?.result;
      if (result?.status === "rejected") {
        const gate = result.reason?.purchaseGate;
        const detectedAt = Number(gate?.inventoryDetectedAt);
        const checkedAt = Number(gate?.inventoryCheckedAt);
        const soldOut = gate?.reasonCode === "variant-sold-out" &&
          typeof gate.productAvailability === "boolean" && gate.variantAvailability === false &&
          Number.isFinite(detectedAt) && detectedAt > 0 &&
          Number.isFinite(checkedAt) && checkedAt >= detectedAt && Number(now) >= checkedAt;
        if (soldOut) { skippedSoldOut.push({ candidate, reason: String(result.reason?.message || "在庫切れ") }); continue; }
        return { status: "hold", selected: [], skippedSoldOut, blockedCandidate: candidate,
          reason: String(result.reason?.message || result.reason || "商品情報を確認できません") };
      }
      if (result?.status !== "fulfilled" || !result.value) {
        return { status: "hold", selected: [], skippedSoldOut, blockedCandidate: candidate, reason: "商品情報を確認できません" };
      }
      const value = result.value, checkedAt = Number(value.inventoryCheckedAt);
      const detectedAt = Number(value.inventoryDetectedAt);
      const fresh = Number.isFinite(detectedAt) && detectedAt > 0 &&
        Number.isFinite(checkedAt) && checkedAt >= detectedAt && Number(now) >= checkedAt;
      if (value.productAvailability !== true || value.variantAvailability !== true ||
          value.inventoryVerified !== true || !fresh) {
        return { status: "hold", selected: [], skippedSoldOut, blockedCandidate: candidate || value.candidate,
          reason: "商品全体・選択Variantの在庫状態、または在庫検知後の最新取得を確認できません" };
      }
      selected.push(value);
    }
    return { status: selected.length ? "ready" : "none", selected, skippedSoldOut, blockedCandidate: null,
      reason: selected.length ? "" : "一致した希望商品はすべて売り切れです" };
  }
  globalThis.MellojoyPurchaseDecisionUtils = Object.freeze({ selectPriorityCandidates });
})();