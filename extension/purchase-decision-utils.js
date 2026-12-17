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
          gate?.reasonCode === "product-availability-conflict"
        );
        if (soldOut) {
          skippedSoldOut.push({ candidate, reason: String(error?.message || "sold out") });
          continue;
        }
        const unresolvedAvailability = fresh && (
          gate?.reasonCode === "variant-availability-unknown" ||
          gate?.reasonCode === "product-availability-unknown"
        );
        if (error?.productDataUnavailable === true || unresolvedAvailability) {
          skippedUnresolved.push({ candidate, reason: String(error?.message || "The product data could not be fetched") });
          continue;
        }
        return { status: "hold", selected: [], skippedSoldOut, skippedUnresolved,
          blockedCandidate: candidate, reason: String(error?.message || error || "Cannot confirm the product data") };
      }
      if (result?.status !== "fulfilled" || !result.value) {
        return { status: "hold", selected: [], skippedSoldOut, skippedUnresolved,
          blockedCandidate: candidate, reason: "Cannot confirm the product data" };
      }
      const value = result.value, checkedAt = Number(value.inventoryCheckedAt);
      const detectedAt = Number(value.inventoryDetectedAt);
      const fresh = Number.isFinite(detectedAt) && detectedAt > 0 &&
        Number.isFinite(checkedAt) && checkedAt >= detectedAt && Number(now) >= checkedAt;
      if (!fresh) {
        return { status: "hold", selected: [], skippedSoldOut, skippedUnresolved,
          blockedCandidate: candidate || value.candidate,
          reason: "Cannot confirm product data fetched after the in-stock detection" };
      }
      if (value.productAvailability === false || value.variantAvailability === false) {
        skippedSoldOut.push({ candidate: candidate || value.candidate, reason: "The product or the selected variant is sold out" });
        continue;
      }
      if (value.productAvailability !== true || value.variantAvailability !== true) {
        skippedUnresolved.push({ candidate: candidate || value.candidate, reason: "The stock of the product or the selected variant is unknown" });
        continue;
      }
      if (value.inventoryVerified !== true) {
        return { status: "hold", selected: [], skippedSoldOut, skippedUnresolved,
          blockedCandidate: candidate || value.candidate, reason: "Cannot confirm that the latest stock was verified" };
      }
      selected.push(value);
    }
    return { status: selected.length ? "ready" : "none", selected, skippedSoldOut, skippedUnresolved,
      blockedCandidate: null,
      reason: selected.length ? "" :
        (skippedUnresolved.length ? "No candidate is confirmed in stock (data unavailable or stock unknown)" :
          "All matched priority products are sold out") };
  }
  globalThis.MellojoyPurchaseDecisionUtils = Object.freeze({ selectPriorityCandidates });
})();
