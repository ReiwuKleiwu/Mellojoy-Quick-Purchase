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
    idle: "待機中",
    "opening-product": "商品ページへ移動中",
    "adding-to-cart": session.mode === "batch" ? "複数商品を一括投入・確認中" : "カート投入を確認中",
    "cart-added": "カート追加済み",
    "checking-cart": "カート内容を照合中",
    "checkout-opening": "チェックアウトへ移動中",
    "checkout-arrived": "Checkout画面に到達・状態確認中",
    "queue-waiting": "順番待ち中",
    "checkout-ready": "Checkout画面で確認待ち",
    completed: "注文完了を記録済み",
    failed: "購入失敗を記録済み",
    stopped: "安全確認で停止",
    error: "エラー・要確認"
  };
  return labels[session.status] || session.status || "待機中";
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
  // 親シリーズ一覧を先に登録し、検索候補が商品候補の有無に左右されないようにする。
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
  // シリーズ選択は商品コードのアルファベット・数字順（A039 → A089 → Z080 → Z080-1）。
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
      verifying: ["在庫・Variant確認中", "公式Product JSONと希望バリエーションを照合しています", "working"],
      verified: ["在庫確認済み", "在庫ありVariantを一意に確認しました", "success"],
      "cart-added": ["カート追加処理済み", "カート内容の照合を待っています", "working"],
      "cart-verified": ["カート照合済み", "商品ID・商品名・数量を確認しました", "success"],
      "checkout-arrived": ["Checkout画面に到達", "待機画面の有無を確認しています", "working"],
      "queue-waiting": ["順番待ち中", "公式サイトの待機画面を検知しています", "working"],
      "queue-passed": ["順番待ち通過を検知", "Checkout画面の準備を確認しています", "working"],
      "checkout-ready": ["Checkout到達", "注文内容の最終確認待ちです", "success"],
      completed: ["注文完了を記録", "ユーザーが注文完了を確認・記録しました", "success"],
      stopped: ["この商品は停止", itemResult.reason || "商品単位の安全確認で停止しました", "warning"],
      "cart-add-uncertain": ["カート状態要確認", itemResult.reason || "追加応答が不明です。カートを手動確認してください", "warning"],
      "cart-verification-failed": ["カート照合失敗", itemResult.reason || "カート内容が一致しません", "warning"],
      error: ["要確認", itemResult.reason || "商品単位の処理でエラーが発生しました", "warning"]
    };
    const state = states[itemResult.status] || ["処理中", itemResult.reason || "商品別の状態を確認しています", "neutral"];
    return { label: state[0], detail: state[1], tone: state[2], result: itemResult };
  }
  const activeCandidates = Array.isArray(session?.batchCandidates) ? session.batchCandidates : [];
  const isActive = activeCandidates.some(item => item.code === code) || session?.code === code;
  if (isActive) {
    if (["opening-product", "adding-to-cart"].includes(session.status))
      return { label: "在庫・Variant確認中", detail: "公式情報を照合しています", tone: "working" };
    if (["cart-added", "checking-cart"].includes(session.status))
      return { label: "カート投入済み", detail: "カート内容を照合しています", tone: "working" };
    if (session.status === "checkout-opening")
      return { label: "Checkoutへ移動中", detail: "カート検証後に画面を開いています", tone: "working" };
    if (session.status === "checkout-arrived")
      return { label: "Checkout画面に到達", detail: "待機画面の有無を確認しています", tone: "working" };
    if (session.status === "queue-waiting")
      return { label: "順番待ち中", detail: "公式サイトの待機画面を監視しています", tone: "working" };
    if (session.status === "checkout-ready")
      return { label: "Checkout到達", detail: "注文内容の最終確認待ちです", tone: "success" };
    if (session.status === "completed")
      return { label: "注文完了を記録", detail: "注文完了の記録済みです", tone: "success" };
    if (["stopped", "error"].includes(session.status))
      return { label: session.status === "error" ? "要確認" : "停止", detail: session.reason || "購入処理が停止しました", tone: "warning" };
  }
  if ((testRun?.candidates || []).some(item => item.code === code))
    return { label: "検知済み（テスト）", detail: "検知のみモードの記録です。購入処理は行っていません", tone: "neutral" };
  return { label: "未検出", detail: "販売ページでの検知を待っています", tone: "neutral" };
}
globalThis.MellojoyPopupStateUtils = Object.freeze({
  syncPurchaseFlags, canResetPurchase, sessionLabel,
  productGroupSearchText, buildProductGroups, buildProductSeriesEntries, normalizePrioritySlots, purchaseProgressState
});
})();
