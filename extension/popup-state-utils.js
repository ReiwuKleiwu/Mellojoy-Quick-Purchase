(() => {
"use strict";
function syncPurchaseFlags(candidates, slots) {
  const list = Array.isArray(candidates) ? candidates : [];
  const selectedCodes = new Set((Array.isArray(slots) ? slots : [])
    .map(slot => typeof slot === "string" ? slot : slot?.variantCode)
    .filter(Boolean));
  const parentOf = item => item.parentCode || "";
  const eligibleCodes = new Set(list
    .filter(item => selectedCodes.has(item.code) && item.status !== "コード不一致" &&
      !list.some(other => other.code !== item.code && parentOf(other) === item.code))
    .map(item => item.code));
  return list.map(item => ({ ...item, enabledForPurchase: eligibleCodes.has(item.code) }));
}
function canResetPurchase(status) {
  return ["checkout-ready", "stopped", "error", "completed", "failed"].includes(status);
}
function sessionLabel(session = {}) {
  const labels = {
    idle: "Idle",
    "opening-product": "Moving to product page",
    "adding-to-cart": session.mode === "batch" ? "Adding multiple products to cart / verifying" : "Verifying cart add",
    "cart-added": "Added to cart",
    "checking-cart": "Matching cart contents",
    "checkout-opening": "Moving to checkout",
    "checkout-arrived": "Reached Checkout / checking state",
    "queue-waiting": "In queue",
    "checkout-ready": "Waiting for confirmation on Checkout",
    completed: "Order completion recorded",
    failed: "Purchase failure recorded",
    stopped: "Stopped by safety check",
    error: "Error / needs review"
  };
  return labels[session.status] || session.status || "Idle";
}

function productGroupSearchText(item) {
  return [
    item.code, item.customName || item.name, item.name,
    ...item.variants.flatMap(variant => [
      variant.code, variant.name, variant.texture, variant.variantName || ""
    ])
  ].filter(Boolean).join(" ").toLocaleLowerCase("ja");
}
function buildProductGroups(candidates, productSeries = []) {
  const groups = new Map();
  // Register the series list first, so search results do not depend on which products exist.
  for (const series of productSeries || []) {
    if (!series?.code) continue;
    groups.set(series.code, { code: series.code, name: series.name || series.code, variants: [] });
  }
  for (const item of candidates) {
    const groupCode = item.parentCode || item.code;
    if (!groups.has(groupCode)) groups.set(groupCode, { code: groupCode, name: "", variants: [] });
    const group = groups.get(groupCode);
    if (item.code === groupCode) group.name = item.name.replace(/（親シリーズ）/g, "");
    else group.variants.push(item);
  }
  for (const group of groups.values()) {
    if (!group.name) group.name = group.variants[0]?.name.replace(/\s+[A-Z]?\d{3}-\d+$/, "") || group.code;
    if (!group.variants.length) {
      const single = candidates.find(item => item.code === group.code);
      if (single) group.variants.push(single);
    }
    group.variants.sort((a,b) => a.code.localeCompare(b.code, "ja", { numeric: true }));
  }
  // Series are ordered by product code, letters then numbers (A039 → A089 → Z080 → Z080-1).
  return [...groups.values()].sort((a, b) =>
    String(a.code || "").localeCompare(String(b.code || ""), "en", { numeric: true, sensitivity: "base" })
  );
}
function buildProductSeriesEntries(series, candidates) {
  const combined = new Map((Array.isArray(series) ? series : [])
    .filter(entry => entry?.code)
    .map(entry => [entry.code, entry]));
  for (const candidate of Array.isArray(candidates) ? candidates : []) {
    const parentCode = candidate.parentCode || "";
    if (!parentCode || combined.has(parentCode)) continue;
    combined.set(parentCode, {
      code: parentCode,
      name: String(candidate.name || parentCode).replace(/\s+[A-Z]?\d{3}-\d+$/, ""),
      inferred: true
    });
  }
  return [...combined.values()].sort((a, b) =>
    String(a.code).localeCompare(String(b.code), "en", { numeric: true }));
}
function normalizePrioritySlots(slots, candidates) {
  return Array.from({length:3}, (_, index) => {
    const value = slots?.[index];
    if (typeof value === "string") {
      const candidate = candidates.find(item => item.code === value);
      return candidate ? { groupCode: candidate.parentCode || candidate.code, variantCode: candidate.code } : { groupCode: "", variantCode: "" };
    }
    return { groupCode: value?.groupCode || "", variantCode: value?.variantCode || "" };
  });
}
function purchaseProgressState(session, code, testRun) {
  const itemResult = (Array.isArray(session?.candidateResults) ? session.candidateResults : [])
    .find(item => String(item.code || "").toUpperCase() === String(code || "").toUpperCase());
  if (itemResult) {
    const states = {
      verifying: ["Checking stock / Variant", "Matching official Product JSON with the wished variation", "working"],
      verified: ["Stock confirmed", "Uniquely confirmed an in-stock Variant", "success"],
      "cart-added": ["Cart add done", "Waiting for cart contents to be matched", "working"],
      "cart-verified": ["Cart matched", "Confirmed product ID, name, and quantity", "success"],
      "checkout-opening": ["Moving to Checkout", "Opening checkout directly, without a cart check", "working"],
      "checkout-arrived": ["Reached Checkout", "Checking for a waiting screen", "working"],
      "queue-waiting": ["In queue", "Detected the official site's waiting screen", "working"],
      "queue-passed": ["Queue passed", "Checking that the Checkout page is ready", "working"],
      "checkout-ready": ["Checkout reached", "Waiting for final review of the order", "success"],
      completed: ["Order completion recorded", "The user confirmed and recorded the order completion", "success"],
      stopped: ["This product stopped", itemResult.reason || "Stopped by the per-product safety check", "warning"],
      "cart-add-uncertain": ["Cart state needs review", itemResult.reason || "The add response is unclear. Check the cart manually", "warning"],
      "cart-verification-failed": ["Cart matching failed", itemResult.reason || "Cart contents do not match", "warning"],
      error: ["Needs review", itemResult.reason || "An error occurred while processing this product", "warning"]
    };
    const state = states[itemResult.status] || ["Processing", itemResult.reason || "Checking the per-product state", "neutral"];
    return { label: state[0], detail: state[1], tone: state[2], result: itemResult };
  }
  const activeCandidates = Array.isArray(session?.batchCandidates) ? session.batchCandidates : [];
  const isActive = activeCandidates.some(item => item.code === code) || session?.code === code;
  if (isActive) {
    if (["opening-product", "adding-to-cart"].includes(session.status))
      return { label: "Checking stock / Variant", detail: "Matching official information", tone: "working" };
    if (["cart-added", "checking-cart"].includes(session.status))
      return { label: "Added to cart", detail: "Matching cart contents", tone: "working" };
    if (session.status === "checkout-opening")
      return { label: "Moving to Checkout", detail: "Opening the page after cart verification", tone: "working" };
    if (session.status === "checkout-arrived")
      return { label: "Reached Checkout", detail: "Checking for a waiting screen", tone: "working" };
    if (session.status === "queue-waiting")
      return { label: "In queue", detail: "Monitoring the official site's waiting screen", tone: "working" };
    if (session.status === "checkout-ready")
      return { label: "Checkout reached", detail: "Waiting for final review of the order", tone: "success" };
    if (session.status === "completed")
      return { label: "Order completion recorded", detail: "Order completion has been recorded", tone: "success" };
    if (["stopped", "error"].includes(session.status))
      return { label: session.status === "error" ? "Needs review" : "Stopped", detail: session.reason || "The purchase process stopped", tone: "warning" };
  }
  if ((testRun?.candidates || []).some(item => item.code === code))
    return { label: "Detected (test)", detail: "Recorded in detection-only mode. No purchase was made", tone: "neutral" };
  return { label: "Not detected", detail: "Waiting for detection on the sales page", tone: "neutral" };
}
globalThis.MellojoyPopupStateUtils = Object.freeze({
  syncPurchaseFlags, canResetPurchase, sessionLabel,
  productGroupSearchText, buildProductGroups, buildProductSeriesEntries, normalizePrioritySlots, purchaseProgressState
});
})();
