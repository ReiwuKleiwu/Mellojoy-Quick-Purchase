(() => {
  "use strict";
  function selectPriorityCandidates(entries, now = Date.now(), freshnessWindowMs = 5000) {
    const selected = [], skippedSoldOut = [];
    for (const entry of Array.isArray(entries) ? entries : []) {
      const candidate = entry?.candidate || null, result = entry?.result;
      if (result?.status === "rejected") {
        const gate = result.reason?.purchaseGate;
        const soldOut = gate?.reasonCode === "variant-sold-out" &&
          typeof gate.productAvailability === "boolean" && gate.variantAvailability === false &&
          Number.isFinite(Number(gate.inventoryCheckedAt)) && Number(gate.inventoryCheckedAt) > 0 &&
          Number(now) >= Number(gate.inventoryCheckedAt) &&
          Number(now) - Number(gate.inventoryCheckedAt) <= freshnessWindowMs;
        if (soldOut) { skippedSoldOut.push({ candidate, reason: String(result.reason?.message || "在庫切れ") }); continue; }
        return { status: "hold", selected: [], skippedSoldOut, blockedCandidate: candidate,
          reason: String(result.reason?.message || result.reason || "商品情報を確認できません") };
      }
      if (result?.status !== "fulfilled" || !result.value) {
        return { status: "hold", selected: [], skippedSoldOut, blockedCandidate: candidate, reason: "商品情報を確認できません" };
      }
      const value = result.value, checkedAt = Number(value.inventoryCheckedAt);
      const fresh = Number.isFinite(checkedAt) && checkedAt > 0 && Number(now) >= checkedAt &&
        Number(now) - checkedAt <= freshnessWindowMs;
      if (value.productAvailability !== true || value.variantAvailability !== true ||
          value.inventoryVerified !== true || !fresh) {
        return { status: "hold", selected: [], skippedSoldOut, blockedCandidate: candidate || value.candidate,
          reason: "商品全体・選択Variantの在庫状態、または在庫確認の鮮度を確認できません" };
      }
      selected.push(value);
    }
    return { status: selected.length ? "ready" : "none", selected, skippedSoldOut, blockedCandidate: null,
      reason: selected.length ? "" : "一致した希望商品はすべて売り切れです" };
  }
  globalThis.MellojoyPurchaseDecisionUtils = Object.freeze({ selectPriorityCandidates });
})();