const $ = selector => document.querySelector(selector);
const CODE_PATTERN = /^(?:A|D|Z)\d{3}(?:-\d{1,2})?$/i;

// 手動結果記録の開始時点で表示していた購入セッションを保持し、確認ダイアログ中の切替を検出する。
let displayedPurchaseSessionIdentity = null;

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

async function ensureSeedCatalog() {
  // Retired candidates use the corrected Z072 codes. Z027 was never a released product; remove any stale local entries too.
  const obsoleteCodes = new Set(["Z072-5", "Z072-10", "Z067-2", "Z027", "Z027-5", "Z027-8"]);
  const state = await chrome.storage.local.get(["candidatesSeeded", "candidates", "prioritySlots", "productSeries", "variantMappings"]);
  const response = await fetch(chrome.runtime.getURL("catalog.json"));
  const seed = await response.json();
  const migration = MellojoyCatalogMigrationUtils.migrateLegacyZ089(state, seed);
  const existing = (migration.candidates || []).filter(item => !obsoleteCodes.has(item.code));

  // Official product identity always comes from the packaged catalog. Local user settings
  // (purchase flags, status, manual images, notes and custom fields) remain untouched.
  const merged = MellojoyCatalogSyncUtils.mergeCatalogCandidates(existing, seed);

  // Remove retired codes from saved priority slots so they cannot remain selectable.
  const slots = Array.isArray(migration.prioritySlots) ? migration.prioritySlots : ["", "", ""];
  const cleanedSlots = slots.map(slot => {
    const variantCode = typeof slot === "string" ? slot : slot?.variantCode;
    const groupCode = typeof slot === "string" ? "" : slot?.groupCode;
    return obsoleteCodes.has(variantCode) || obsoleteCodes.has(groupCode)
      ? { groupCode: "", variantCode: "" } : slot;
  });
  const obsoleteSlotsRemoved = JSON.stringify(slots) !== JSON.stringify(cleanedSlots);
  const slotsChanged = migration.slotsChanged || obsoleteSlotsRemoved;
  const needsReconfirmation = migration.requiresReconfirmation || obsoleteSlotsRemoved;
  const series = Array.isArray(migration.productSeries) ? migration.productSeries : [];
  const withoutRetiredSeries = series.filter(item => !["Z027"].includes(item.code));
  const managedSeries = [
    ["A029", "カップケーキ（仮）"],
    ["A033", "ながーいシリーズ"],
    ["Z001", "贅沢スフレ"],
    ["Z028", "チーズベアー"],
    ["Z060", "ダブルブレッド極厚仕立て"],
    ["Z062", "バタークリームチーズ"],
    ["Z071", "桜シーズン"],
    ["Z079", "アイス"],
    ["Z072", "メロジョイ贅沢スフレ"]
  ];
  const managedCodes = new Set(managedSeries.map(([code]) => code));
  const withSakura = [
    ...withoutRetiredSeries.filter(item => !managedCodes.has(item.code)),
    ...managedSeries.map(([code, name]) => ({
      ...(withoutRetiredSeries.find(item => item.code === code) || {}),
      code,
      name
    }))
  ];
  // Catalog refresh must not recalculate or overwrite the user's purchase ON/OFF settings.
  const syncedCandidates = merged;
  const candidatesChanged = JSON.stringify(state.candidates || []) !== JSON.stringify(syncedCandidates);

  if (candidatesChanged || !state.candidatesSeeded || slotsChanged || migration.changed ||
      JSON.stringify(series) !== JSON.stringify(withSakura)) {
    await chrome.storage.local.set({
      candidates: syncedCandidates,
      candidatesSeeded: true,
      prioritySlots: cleanedSlots,
      productSeries: withSakura,
      variantMappings: migration.variantMappings,
      ...(needsReconfirmation ? { enabled: false, dailyConfirmedDate: "", status: "旧候補を安全に整理したため起動未確定" } : {})
    });
  }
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

async function saveCandidates(candidates) {
  const { prioritySlots = [] } = await chrome.storage.local.get("prioritySlots");
  await chrome.storage.local.set({ candidates: syncPurchaseFlags(candidates, prioritySlots) });
  refreshPopup();
}

// DOM変化を即時検知し、公式ページの商品情報は毎秒条件付き再確認する。
async function fetchOfficialThumbnails() {
  return globalThis.MellojoyOfficialThumbnailCollector.fetchOfficialThumbnails({
    $,
    chrome,
    fetch: window.fetch.bind(window),
    DOMParser: window.DOMParser,
    MellojoyThumbnailUtils,
    refreshPopup,
    now: () => Date.now(),
    setTimeout: window.setTimeout.bind(window)
  });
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
function renderPrioritySlots(candidates, slots, productSeries = []) {
  const groups = buildProductGroups(candidates, productSeries);
  const normalized = normalizePrioritySlots(slots, candidates);
  const host = $("#prioritySlots");
  host.replaceChildren();
  normalized.forEach((slot, index) => {
    const group = groups.find(item => item.code === slot.groupCode);
    const wrap = document.createElement("div");
    wrap.className = "priority-slot";
    const title = document.createElement("label");
    title.textContent = "第" + (index + 1) + "希望";
    const search = document.createElement("input");
    search.className = "priority-search";
    search.type = "search";
    search.placeholder = "シリーズ名・コードで検索";
    const suggestions = document.createElement("div");
    suggestions.className = "priority-suggestions";
    suggestions.hidden = true;
    suggestions.setAttribute("role", "listbox");
    const groupSelect = document.createElement("select");
    groupSelect.className = "priority-group";
    const renderGroupOptions = (filter = "", selectedCode = "") => {
      groupSelect.replaceChildren();
      const blank = document.createElement("option");
      blank.value = "";
      blank.textContent = "シリーズを選択";
      groupSelect.append(blank);
      const query = filter.trim().toLocaleLowerCase("ja");
      for (const item of groups) {
        if (query && !productGroupSearchText(item).includes(query)) continue;
        const option = document.createElement("option");
        option.value = item.code;
        option.textContent = item.code + " · " + item.name;
        groupSelect.append(option);
      }
      groupSelect.value = selectedCode;
    };
    renderGroupOptions("", slot.groupCode);
    const renderSuggestions = () => {
      const query = search.value.trim().toLocaleLowerCase("ja");
      suggestions.replaceChildren();
      if (!query) { suggestions.hidden = true; return; }
      const matches = groups.filter(item => productGroupSearchText(item).includes(query));
      if (!matches.length) {
        const empty = document.createElement("div");
        empty.className = "priority-suggestion-empty";
        empty.textContent = "一致する商品がありません";
        suggestions.append(empty);
      } else {
        for (const item of matches) {
          const option = document.createElement("button");
          option.type = "button";
          option.className = "priority-suggestion";
          option.setAttribute("role", "option");
          const name = document.createElement("strong");
          name.textContent = item.name;
          const meta = document.createElement("small");
          meta.textContent = item.code + " · " + [...new Set(item.variants.map(variant => variant.texture))].join(" / ");
          option.append(name, meta);
          option.addEventListener("mousedown", event => event.preventDefault());
          option.addEventListener("click", () => {
            search.value = item.name;
            groupSelect.value = item.code;
            suggestions.hidden = true;
            groupSelect.dispatchEvent(new Event("change", { bubbles: true }));
          });
          suggestions.append(option);
        }
      }
      suggestions.hidden = false;
    };
    search.addEventListener("input", () => {
      const selected = groupSelect.value;
      const matchingSelected = groups.some(item => item.code === selected &&
        productGroupSearchText(item).includes(search.value.trim().toLocaleLowerCase("ja")));
      renderGroupOptions(search.value, matchingSelected ? selected : "");
      renderSuggestions();
    });
    search.addEventListener("focus", renderSuggestions);
    search.addEventListener("keydown", event => {
      if (event.key === "Escape") suggestions.hidden = true;
      if (event.key === "Enter" && !suggestions.hidden) {
        const first = suggestions.querySelector(".priority-suggestion");
        if (first) { event.preventDefault(); first.click(); }
      }
    });
    const variantLabel = document.createElement("label");
    variantLabel.textContent = "バリエーション";
    const variant = document.createElement("select");
    variant.className = "priority-variant";
    const fillVariants = (chosen, selectedCode = "") => {
      variant.replaceChildren();
      const blank = document.createElement("option");
      blank.value = "";
      blank.textContent = chosen?.variants.length > 1 ? "種類を選択してください" : "商品を選択";
      variant.append(blank);
      for (const item of chosen?.variants || []) {
        const option = document.createElement("option");
        option.value = item.code;
        option.textContent = item.code + " · " + (item.customName || item.name) + (item.texture ? "（" + item.texture + "）" : "");
        variant.append(option);
      }
      variant.value = selectedCode;
      variant.disabled = !chosen;
    };
    fillVariants(group, slot.variantCode || "");
    const preview = document.createElement("div");
    preview.className = "priority-preview";
    const image = document.createElement("img");
    image.alt = "";
    image.hidden = true;
    const caption = document.createElement("span");
    const selectedItem = candidates.find(item => item.code === slot.variantCode) ||
      (group?.variants.length === 1 ? group.variants[0] : null);
    if (selectedItem?.imageUrl) { image.src = selectedItem.imageUrl; image.hidden = false; }
    caption.textContent = selectedItem ? selectedItem.name + " · " + selectedItem.code :
      (group ? "バリエーションを選択してください" : "未選択");
    preview.append(image, caption);
    groupSelect.addEventListener("change", async () => {
      const chosen = groups.find(item => item.code === groupSelect.value);
      const latest = await chrome.storage.local.get(["prioritySlots", "candidates"]);
      const next = normalizePrioritySlots(latest.prioritySlots || [], latest.candidates || candidates);
      groupSelect.setCustomValidity("");
      const autoVariant = chosen?.variants.length === 1 ? chosen.variants[0].code : "";
      if (autoVariant && next.some((item, i) => i !== index && item.variantCode === autoVariant)) {
        groupSelect.setCustomValidity("同じSKUコードの商品は複数の希望枠に指定できません。");
        groupSelect.reportValidity();
        groupSelect.value = slot.groupCode;
        return;
      }
      next[index] = { groupCode: chosen?.code || "", variantCode: autoVariant };
      await chrome.storage.local.set({ candidates: syncPurchaseFlags(latest.candidates || candidates, next), prioritySlots: next, enabled: false, dailyConfirmedDate: "", status: "商品設定が変更されたため起動未確定" });
      await chrome.runtime.sendMessage({ type: "CANCEL_DAILY_RUN" });
      refreshPopup();
    });
    variant.addEventListener("change", async () => {
      const latest = await chrome.storage.local.get(["prioritySlots", "candidates"]);
      const next = normalizePrioritySlots(latest.prioritySlots || [], latest.candidates || candidates);
      if (variant.value && next.some((item, i) => i !== index && item.variantCode === variant.value)) {
        variant.setCustomValidity("同じSKUコードの商品は複数の希望枠に指定できません。");
        variant.reportValidity();
        variant.value = slot.variantCode || "";
        return;
      }
      variant.setCustomValidity("");
      next[index] = { groupCode: groupSelect.value, variantCode: variant.value };
      await chrome.storage.local.set({ candidates: syncPurchaseFlags(latest.candidates || candidates, next), prioritySlots: next, enabled: false, dailyConfirmedDate: "", status: "商品設定が変更されたため起動未確定" });
      await chrome.runtime.sendMessage({ type: "CANCEL_DAILY_RUN" });
      refreshPopup();
    });
    wrap.append(title, search, suggestions, groupSelect, variantLabel, variant, preview);
    host.append(wrap);
  });
}

let checkoutTimingTimer = null;
let checkoutTimingSession = null;
function renderCheckoutTiming(session) {
  checkoutTimingSession = session || {};
  const element = $("#checkoutTiming");
  if (!element) return;
  const queueActive = checkoutTimingSession.status === "queue-waiting" && Number(checkoutTimingSession.queueStartedAt) > 0;
  if (queueActive && !checkoutTimingTimer) {
    checkoutTimingTimer = setInterval(() => renderCheckoutTiming(checkoutTimingSession), 1000);
  } else if (!queueActive && checkoutTimingTimer) {
    clearInterval(checkoutTimingTimer);
    checkoutTimingTimer = null;
  }
  const duration = value => {
    const ms = Math.max(0, Number(value) || 0);
    return ms < 1000 ? Math.round(ms) + "ms" : (ms / 1000).toFixed(1) + "秒";
  };
  const lines = [];
  if (checkoutTimingSession.checkoutPreparationMs !== undefined && checkoutTimingSession.checkoutPreparationMs !== null)
    lines.push("Checkout前処理 " + duration(checkoutTimingSession.checkoutPreparationMs));
  if (checkoutTimingSession.checkoutNavigationDispatchMs !== undefined && checkoutTimingSession.checkoutNavigationDispatchMs !== null)
    lines.push("遷移要求→実行 " + duration(checkoutTimingSession.checkoutNavigationDispatchMs));
  if (checkoutTimingSession.checkoutRequestToArrivalMs !== undefined && checkoutTimingSession.checkoutRequestToArrivalMs !== null)
    lines.push("遷移要求→画面到達 " + duration(checkoutTimingSession.checkoutRequestToArrivalMs));
  if (Number(checkoutTimingSession.queueStartedAt) > 0) {
    const waitMs = checkoutTimingSession.queueWaitMs !== undefined && checkoutTimingSession.queueWaitMs !== null
      ? checkoutTimingSession.queueWaitMs : Date.now() - checkoutTimingSession.queueStartedAt;
    const start = new Date(checkoutTimingSession.queueStartedAt).toLocaleTimeString("ja-JP");
    lines.push("順番待ち " + duration(waitMs) + (checkoutTimingSession.queueWaitMs == null ? "（開始 " + start + "）" : ""));
  } else if (checkoutTimingSession.status === "checkout-ready") {
    lines.push("順番待ち表示は未検知");
  }
  if (checkoutTimingSession.checkoutReadyAfterQueueMs !== undefined && checkoutTimingSession.checkoutReadyAfterQueueMs !== null)
    lines.push("待機終了→Checkout準備 " + duration(checkoutTimingSession.checkoutReadyAfterQueueMs));
  if (checkoutTimingSession.cartVerifiedToCheckoutReadyMs !== undefined && checkoutTimingSession.cartVerifiedToCheckoutReadyMs !== null)
    lines.push("カート照合→Checkout準備 " + duration(checkoutTimingSession.cartVerifiedToCheckoutReadyMs));
  if (checkoutTimingSession.checkoutNavigationMethod)
    lines.push("遷移方法 " + checkoutTimingSession.checkoutNavigationMethod);
  element.textContent = lines.join(" ／ ");
  element.hidden = lines.length === 0;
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

function renderPurchaseProgress(candidates, slots, session, testRun) {
  const host = $("#purchaseProgressList");
  const selected = normalizePrioritySlots(slots, candidates)
    .map((slot, index) => ({ ...slot, priority: index + 1 }))
    .filter(slot => slot.variantCode);
  host.replaceChildren();
  $("#purchaseProgressCount").textContent = selected.length + "商品";
  if (!selected.length) {
    const empty = document.createElement("p");
    empty.className = "purchase-progress-empty";
    empty.textContent = "購入希望に商品を登録すると、ここに状況が表示されます。";
    host.append(empty);
    return;
  }
  for (const slot of selected) {
    const item = candidates.find(candidate => candidate.code === slot.variantCode);
    if (!item) continue;
    const row = document.createElement("article");
    row.className = "purchase-progress-item";
    row.dataset.productCode = item.code;
    const image = document.createElement("img");
    image.className = "purchase-progress-thumb";
    image.alt = "";
    image.loading = "lazy";
    if (item.imageUrl) image.src = item.imageUrl;
    image.hidden = !item.imageUrl;
    const body = document.createElement("div");
    body.className = "purchase-progress-body";
    const heading = document.createElement("strong");
    heading.textContent = "第" + slot.priority + "希望 · " + (item.customName || item.name || item.code);
    const meta = document.createElement("small");
    meta.textContent = item.code + (item.variantName ? " ／ " + item.variantName : "");
    const state = purchaseProgressState(session, item.code, testRun);
    const status = document.createElement("span");
    status.className = "purchase-progress-status " + state.tone;
    status.textContent = state.label;
    const detail = document.createElement("small");
    detail.className = "purchase-progress-detail";
    const result = state.result || null;
    const evidence = [];
    if (result?.stage) evidence.push("段階：" + ({
      "variant-check": "Variant・在庫確認", "cart-add": "カート追加",
      "cart-validation": "カート照合", checkout: "Checkout", preflight: "事前確認"
    }[result.stage] || result.stage));
    if (result?.variantId) evidence.push("Variant ID " + result.variantId);
    if (result?.inventoryCheckedAt) {
      evidence.push("在庫確認 " + new Date(result.inventoryCheckedAt).toLocaleTimeString("ja-JP") +
        (result.inventorySource === "product-html" ? "（HTML代替）" : "（Product JSON）"));
    }
    if (result?.matchMode) evidence.push("照合 " + result.matchMode);
    if (result?.reasonCode) evidence.push("判定コード " + result.reasonCode);
    detail.textContent = [state.detail, ...evidence].join(" ／ ");
    body.append(heading, meta, status, detail);
    row.append(image, body);
    host.append(row);
  }
}

async function refreshPopup() {
  await ensureSeedCatalog();
  const state = await chrome.storage.local.get(["enabled", "dailyConfirmedDate", "status", "candidates", "discoveredProducts", "discoveryKeywords", "purchaseSession", "prioritySlots", "communicationLogs", "performanceMetrics", "criticalPerformanceMetrics", "performanceMetricsSchemaVersion", "imageLibrary", "productSeries", "detectionOnlyMode", "detectionTestRuns", "productJsonSnapshots", "productJsonCollectionStatus", "productJsonCatalogAudit", "productPageHtmlComparison", "productPageHtmlSnapshots", "discordWebhookUrl", "discordNotificationPreferences"]);
  const webhookInput = $("#discordWebhookUrl");
  if (webhookInput && document.activeElement !== webhookInput) webhookInput.value = state.discordWebhookUrl || "";
  const webhookStatus = $("#discordWebhookStatus");
  if (webhookStatus) webhookStatus.textContent = state.discordWebhookUrl ? "Webhook URLをローカル保存済み（接続テストは未確認の場合があります）。" : "未設定。接続テストを送るまではDiscordへ通信しません。";
  const notificationPreferences = MellojoyDiscordWebhookUtils.normalizeNotificationPreferences(state.discordNotificationPreferences);
  const notificationPreferenceInputs = {
    productDetection: "#discordNotifyProductDetection", inventoryConfirmed: "#discordNotifyInventoryConfirmed",
    cartAdded: "#discordNotifyCartAdded", cartVerified: "#discordNotifyCartVerified",
    checkout: "#discordNotifyCheckout", queue: "#discordNotifyQueue", errors: "#discordNotifyErrors",
    purchaseCompleted: "#discordNotifyPurchaseCompleted", purchaseFailed: "#discordNotifyPurchaseFailed"
  };
  for (const [key, selector] of Object.entries(notificationPreferenceInputs)) {
    const input = $(selector);
    if (input) input.checked = notificationPreferences[key];
  }
  const candidates = state.candidates || [];
  const keywordInput = $("#discoveryKeywords");
  if (keywordInput && document.activeElement !== keywordInput) {
    keywordInput.value = (state.discoveryKeywords || []).join("\n");
  }
  const keywordStatus = $("#discoveryKeywordStatus");
  if (keywordStatus) keywordStatus.textContent = (state.discoveryKeywords || []).length
    ? "保存済み " + state.discoveryKeywords.length + "件" : "キーワード未設定";
  const discoveries = MellojoyDiscoveryUtils.removeCatalogDuplicates(state.discoveredProducts || [], candidates);
  if (discoveries.length !== (state.discoveredProducts || []).length) {
    await chrome.storage.local.set({ discoveredProducts: discoveries });
  }
  const snapshotSummary = MellojoyProductJsonSnapshotUtils.summarize(state.productJsonSnapshots || []);
  $("#productJsonSnapshotCount").textContent = snapshotSummary.products + "商品 / " + snapshotSummary.versions + "版";
  const collectionStatus = state.productJsonCollectionStatus || {};
  const collectionLabels = {
    scheduled: "本日11:55に収集開始を予約済み",
    running: "全商品Product JSONを取得中",
    completed: "全商品Product JSONの取得完了",
    partial: "一部取得で終了（応答・時間制限を確認）",
    error: "取得エラー",
    cancelled: "予約キャンセル済み",
    expired: "本日の収集時間外"
  };
  $("#productJsonCollectionStatus").textContent = (collectionLabels[collectionStatus.state] || "未予約") +
    (collectionStatus.productsFetched !== undefined ? " ／ 一覧 " + collectionStatus.productsFetched + "件" : "") +
    (collectionStatus.snapshotsSaved !== undefined ? " ／ 保存 " + collectionStatus.snapshotsSaved + "件" : "") +
    (collectionStatus.error ? " ／ " + collectionStatus.error : "");
  const scheduledForFuture = collectionStatus.state === "scheduled" && Number(collectionStatus.scheduledFor) > Date.now();
  $("#scheduleProductJsonCollection").disabled = collectionStatus.state === "running" || scheduledForFuture;
  $("#cancelProductJsonCollection").disabled = collectionStatus.state !== "scheduled";
  const audit = state.productJsonCatalogAudit;
  const auditSummary = audit?.summary;
  $("#productJsonAuditSummary").textContent = auditSummary
    ? "照合 " + auditSummary.candidateCount + "件 ／ 進行可能 " + auditSummary.proceedable +
      "件 ／ 要確認 " + auditSummary.review + "件 ／ 停止 " + auditSummary.stopped +
      "件 ／ 公開Product JSON " + auditSummary.publishedProductCount + "商品 ／ 販売可能 " + auditSummary.currentAvailable +
      "件・売り切れ " + auditSummary.currentSoldOut + "件・在庫不明 " + auditSummary.availabilityUnknown + "件"
    : "取得したJSONとカタログを照合すると、進行可能・要確認・停止の件数を表示します。";
  $("#runProductJsonAudit").disabled = collectionStatus.state === "running";
  const htmlSnapshots = state.productPageHtmlSnapshots || [];
  const htmlComparison = state.productPageHtmlComparison;
  const htmlSummary = htmlComparison?.summary;
  $("#productPageHtmlCollectionStatus").textContent = htmlSummary
    ? "HTML代替取得 " + htmlSnapshots.length + "件 ／ 両方 " + htmlSummary.both +
      "件・HTML未取得（JSONのみ記録） " + htmlSummary.bulkOnly + "件・HTMLのみ " + htmlSummary.htmlOnly +
      "件・内容不一致 " + htmlSummary.conflicts + "件。HTML取得は.js失敗時のみ実行されます。"
    : "HTML代替取得データはまだありません。.js取得に失敗した商品があれば、通常ページHTMLの取得結果をここに保存します。";
  $("#exportProductPageHtmlComparison").disabled = !htmlComparison;
  $("#exportProductJsonAudit").disabled = !audit?.results?.length;
  const session = state.purchaseSession || { status: "idle" };
  displayedPurchaseSessionIdentity = {
    sessionId: String(session.sessionId || ""),
    startedAt: Number(session.startedAt) || 0,
    tabId: Number.isInteger(session.tabId) ? session.tabId : null
  };
  $("#statusText").textContent = state.enabled ? (state.status || "監視準備中") : "停止中";
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const confirmedToday = state.dailyConfirmedDate === today && Boolean(state.enabled);
  $("#statusDetail").textContent = confirmedToday
    ? "本日の起動を確定済み。トップページはDOM変化を即時検知し、HTMLを毎秒確認します。商品一覧HTMLも約1秒間隔で取得し、トップページの検知・購入判定に使います。商品一覧タブ自体は監視しません。エラー時は通信間隔を自動で延ばします。翌日は自動で未確定に戻ります。"
    : "商品設定は保存されますが、毎日あらためて起動確定が必要です。未確定のままでは監視・購入処理を開始しません。";
  $("#statusDot").classList.toggle("on", confirmedToday);
  $("#fetchThumbnails").disabled = confirmedToday;
  $("#fetchThumbnails").title = confirmedToday ? "監視中は画像取得を停止します" : "";
  $("#toggleMonitor").textContent = confirmedToday ? "本日のBot作動をキャンセル" : "本日のBot作動を確定して監視予約";
  $("#toggleMonitor").classList.toggle("armed", confirmedToday);
  const detectionOnlyMode = state.detectionOnlyMode === true;
  const testButton = $("#toggleDetectionTest");
  testButton.textContent = "検知のみモード：" + (detectionOnlyMode ? "ON" : "OFF");
  testButton.classList.toggle("test-mode-on", detectionOnlyMode);
  testButton.disabled = Boolean(state.enabled) || session.status !== "idle";
  const latestTestRun = (state.detectionTestRuns || []).at(-1);
  $("#detectionTestSummary").textContent = latestTestRun
    ? "最終記録 " + new Date(latestTestRun.at).toLocaleTimeString("ja-JP") +
      " ／ 候補 " + latestTestRun.candidates.length + "件：" +
      (latestTestRun.candidates.map(item => item.code).join("・") || "希望商品との一致なし") +
      " ／ 検知元 " + (latestTestRun.sourcePages.join("＋") || "未記録")
    : "テスト結果はまだありません。";
  const sessionCodes = session.mode === "batch" && Array.isArray(session.batchCandidates)
    ? session.batchCandidates.map(item => item.code).filter(Boolean).join(" / ")
    : (session.code || "");
  $("#purchaseStatus").textContent = sessionLabel(session) +
    (session.mode === "batch" ? " · " + (session.batchSize || session.batchCandidates?.length || 0) + "商品" : "") +
    (sessionCodes ? " · " + sessionCodes : "");
  const reasonEl = $("#purchaseReason");
  const reasonText = session.reason || (session.status === "stopped" ? (state.status || "") : "");
  reasonEl.textContent = reasonText;
  reasonEl.hidden = !reasonText;
  $("#resetPurchase").disabled = !canResetPurchase(session.status);
  $("#markOrderComplete").disabled = session.status !== "checkout-ready";
  $("#markOrderFailed").disabled = session.status !== "checkout-ready";
  renderPrioritySlots(candidates, state.prioritySlots || ["", "", ""], state.productSeries || []);
  renderPurchaseProgress(candidates, state.prioritySlots || ["", "", ""], session, (state.detectionTestRuns || []).at(-1));
  renderCheckoutTiming(session);
  renderProductSeries(state.productSeries || [], candidates);
  renderImageLibrary(state.imageLibrary || [], candidates);
  renderCommunication(state.communicationLogs || []);
  updatePerformanceExportStatus(MellojoyPerformanceLogUtils.mergeForExport(state).length);
  $("#candidateCount").textContent = candidates.length + "件";
  $("#candidateList").replaceChildren();

  const ordered = [...candidates]
    .sort((a, b) => String(a.code || "").localeCompare(String(b.code || ""), "en", { numeric: true, sensitivity: "base" }));
  for (let position = 0; position < ordered.length; position++) {
    const item = ordered[position];
    const row = document.createElement("div");
    row.className = "candidate candidate-expanded";
    const thumb = document.createElement("img");
    thumb.className = "candidate-thumb";
    thumb.alt = "";
    thumb.loading = "lazy";
    if (item.imageUrl) thumb.src = item.imageUrl;
    thumb.hidden = !item.imageUrl;
    const info = document.createElement("div");
    info.className = "candidate-info";
    const title = document.createElement("strong");
    title.textContent = item.code + " · " + (item.customName || item.name);
    const detail = document.createElement("small");
    detail.textContent = item.texture + " ／ " + item.status + (item.variantName ? " ／ " + item.variantName : "") + (item.enabledForPurchase ? " ／ 購入ON（希望登録）" : " ／ 購入OFF（希望未登録）");
    info.append(title, detail);
    // 商品カタログは参照専用。バリエーション名などの自由入力欄は表示しない。
    const actions = document.createElement("div");
    actions.className = "candidate-actions";
    const rename = document.createElement("button");
    rename.type = "button"; rename.textContent = "名前変更"; rename.title = "商品名を変更";
    rename.addEventListener("click", async () => {
      const nextName = prompt("表示する商品名を入力してください", item.customName || item.name || "");
      if (nextName === null) return;
      const cleanName = nextName.trim();
      if (!cleanName) { alert("商品名を空欄にはできません。"); return; }
      const latest = await chrome.storage.local.get("candidates");
      const updated = (latest.candidates || []).map(candidate => candidate.code === item.code ? { ...candidate, customName: cleanName } : candidate);
      await chrome.storage.local.set({ candidates: updated });
      await refreshPopup();
    });
    const remove = document.createElement("button");
    remove.type = "button"; remove.textContent = "削除"; remove.title = "商品カタログから削除"; remove.className = "remove";
    remove.addEventListener("click", async () => {
      if (!confirm(item.code + "「" + (item.customName || item.name) + "」を商品カタログから削除しますか？購入優先枠に設定されている場合は、その枠も解除します。")) return;
      const latest = await chrome.storage.local.get(["candidates", "prioritySlots"]);
      const updated = (latest.candidates || []).filter(x => x.code !== item.code);
      const slots = normalizePrioritySlots(latest.prioritySlots || [], latest.candidates || []).map(slot =>
        slot.variantCode === item.code ? { groupCode: "", variantCode: "" } : slot
      );
      await chrome.storage.local.set({ candidates: syncPurchaseFlags(updated, slots), prioritySlots: slots, enabled: false, dailyConfirmedDate: "", status: "商品設定が変更されたため起動未確定" });
      await chrome.runtime.sendMessage({ type: "CANCEL_DAILY_RUN" });
      await refreshPopup();
    });
    if (item.manualImageUrl) {
      const clearManual = document.createElement("button");
      clearManual.type = "button";
      clearManual.textContent = "手動解除";
      clearManual.title = "手動画像の割り当てを解除";
      clearManual.addEventListener("click", async () => {
        const latest = await chrome.storage.local.get("candidates");
        const updated = (latest.candidates || []).map(candidate =>
          candidate.code === item.code ? MellojoyThumbnailUtils.clearManual(candidate) : candidate
        );
        await chrome.storage.local.set({ candidates: updated });
        await refreshPopup();
      });
      actions.append(clearManual);
    }
    actions.append(rename, remove);
    row.append(thumb, info, actions);
    $("#candidateList").append(row);
  }

  $("#discoveryCount").textContent = discoveries.length + "件";
  $("#discoveredList").replaceChildren();
  const textureChoices = ["もちもちもち", "ぱんぱんパンケーキ", "ムースクリーム", "ねっとりヨーグルト", "クリーミークリーム", "その他", "未分類"];
  for (const item of discoveries.slice(0, 40)) {
    const row = document.createElement("article");
    row.className = "candidate discovery-card";
    const thumb = document.createElement("img");
    thumb.className = "candidate-thumb";
    thumb.alt = "";
    thumb.loading = "lazy";
    thumb.src = item.imageUrl || "";
    thumb.hidden = !item.imageUrl;
    const body = document.createElement("div");
    body.className = "discovery-body";
    const link = document.createElement("a");
    link.className = "discovery-link";
    link.href = item.url; link.target = "_blank"; link.rel = "noopener noreferrer";
    link.textContent = (item.code || "SKU未確認") + " · " + (item.name || "商品名未確認");
    const detail = document.createElement("small");
    detail.className = "discovery-state";
    const keywordNote = Array.isArray(item.matchedKeywords) && item.matchedKeywords.length
      ? " ／ 一致キーワード：" + item.matchedKeywords.join("・") : "";
    detail.textContent = (item.state === "available" ? "在庫あり表示を検知" : item.state === "sold-out" ? "売り切れ表示を検知" : "在庫状態は未判定") + keywordNote + " ／ 登録前の照合候補";
    const assessment = MellojoyDiscoveryUtils.assessCatalogCandidate(item, candidates);
    const evidence = document.createElement("small");
    evidence.className = "discovery-state";
    if (assessment.codeConflicts.length) {
      evidence.textContent = "要確認：同じ商品コードが別URLで登録済み（" +
        assessment.codeConflicts.map(match => match.candidate.code + " · " + match.candidate.name).join(" / ") +
        "）。コードを確認するまで新規登録できません。";
      evidence.dataset.risk = "code-conflict";
    } else if (assessment.nameMatches.length) {
      evidence.textContent = "名称一致の既存商品あり（" +
        assessment.nameMatches.map(match => match.candidate.code + " · " + match.candidate.name).join(" / ") +
        "）。公式URLが異なるため、同一商品か確認してください。";
      evidence.dataset.risk = "possible-duplicate";
    } else {
      evidence.textContent = (item.code ? "商品コード取得済み" : "商品コード未確認") +
        (MellojoyDiscoveryUtils.normalizeProductUrl(item.url) ? " ／ 日本公式商品URL確認済み" : " ／ 公式商品URL未確認");
      evidence.dataset.risk = "new";
    }
    body.append(link, detail, evidence);

    const controls = document.createElement("div");
    controls.className = "discovery-controls discovery-workflow";
    const section = (labelText) => {
      const wrap = document.createElement("div");
      wrap.className = "discovery-field";
      const label = document.createElement("label");
      label.textContent = labelText;
      wrap.append(label);
      return wrap;
    };
    const kindField = section("登録方法");
    const kind = document.createElement("select");
    kind.className = "discovery-kind";
    kind.innerHTML = '<option value="single">単品登録</option><option value="series">シリーズ元登録</option><option value="variant">シリーズ子登録</option>';
    kindField.append(kind);

    const codeField = section("商品コード");
    const codeInput = document.createElement("input");
    codeInput.className = "discovery-code";
    codeInput.value = item.code || "";
    codeInput.placeholder = "例：Z089 / Z089-1";
    codeInput.autocomplete = "off";
    codeField.append(codeInput);

    const nameField = section("商品名");
    const nameInput = document.createElement("input");
    nameInput.className = "discovery-name";
    nameInput.value = item.name || "";
    nameInput.placeholder = "商品名";
    nameField.append(nameInput);

    const matchField = section("既存カタログとの照合候補");
    const matchList = document.createElement("div");
    matchList.className = "discovery-picker";
    matchList.hidden = true;
    const selectedMatch = document.createElement("p");
    selectedMatch.className = "discovery-selected";
    selectedMatch.textContent = "コードまたは商品名を入力すると、既存商品を候補表示します。";
    matchField.append(selectedMatch, matchList);

    const targetField = section("統合先（既存商品）");
    const targetPicker = document.createElement("div");
    targetPicker.className = "discovery-picker";
    const targetSummary = document.createElement("button");
    targetSummary.type = "button";
    targetSummary.className = "discovery-picker-trigger";
    targetSummary.textContent = "既存商品を選択";
    const targetOptions = document.createElement("div");
    targetOptions.className = "discovery-picker-options";
    targetOptions.hidden = true;
    targetPicker.append(targetSummary, targetOptions);
    targetField.append(targetPicker);

    const parentField = section("シリーズ元");
    const parentPicker = document.createElement("div");
    parentPicker.className = "discovery-picker";
    const parentSummary = document.createElement("button");
    parentSummary.type = "button";
    parentSummary.className = "discovery-picker-trigger";
    parentSummary.textContent = "シリーズ元を選択";
    const parentOptions = document.createElement("div");
    parentOptions.className = "discovery-picker-options";
    parentOptions.hidden = true;
    parentPicker.append(parentSummary, parentOptions);
    parentField.append(parentPicker);

    const parentNameField = section("シリーズ名");
    const parentNameInput = document.createElement("input");
    parentNameInput.className = "discovery-parent-name";
    parentNameInput.placeholder = "シリーズ名";
    parentNameField.append(parentNameInput);

    const branchField = section("商品CDの枝番");
    const branchRow = document.createElement("div");
    branchRow.className = "discovery-branch-row";
    const branchSelect = document.createElement("select");
    branchSelect.className = "discovery-branch-select";
    branchSelect.hidden = true;
    const manualBranch = document.createElement("input");
    manualBranch.className = "discovery-branch-manual";
    manualBranch.type = "number";
    manualBranch.min = "0"; manualBranch.max = "99"; manualBranch.step = "1";
    manualBranch.placeholder = "枝番（例：0）";
    branchRow.append(branchSelect, manualBranch);
    branchField.append(branchRow);

    const textureField = section("種類・手触り");
    const textureSelect = document.createElement("select");
    textureSelect.className = "discovery-texture-select";
    textureSelect.innerHTML = '<option value="">種類を選択（任意）</option>' + textureChoices.map(value => '<option value="' + value + '">' + value + '</option>').join("");
    const textureManual = document.createElement("input");
    textureManual.className = "discovery-texture-manual";
    textureManual.placeholder = "一覧にない種類は入力";
    textureField.append(textureSelect, textureManual);

    const applyImageLabel = document.createElement("label");
    applyImageLabel.className = "discovery-image-option";
    const applyImage = document.createElement("input");
    applyImage.type = "checkbox";
    applyImage.checked = Boolean(item.imageUrl && MellojoyThumbnailUtils.isOfficialImageUrl(item.imageUrl));
    applyImage.disabled = !item.imageUrl || !MellojoyThumbnailUtils.isOfficialImageUrl(item.imageUrl);
    applyImageLabel.append(applyImage, document.createTextNode("検出画像も割り当てる"));

    const candidatesByCode = new Map(candidates.map(candidate => [candidate.code, candidate]));
    const seriesEntries = new Map((state.productSeries || []).map(entry => [entry.code, entry]));
    for (const candidate of candidates) {
      const parent = candidate.parentCode || candidate.code;
      if (candidate.parentCode && !seriesEntries.has(parent)) seriesEntries.set(parent, { code: parent, name: candidate.name.replace(/\s+[A-Z]?\d{3}-\d+$/, ""), inferred: true });
    }
    const seriesImage = code => {
      const parentCandidate = candidatesByCode.get(code);
      if (parentCandidate?.imageUrl) return parentCandidate.imageUrl;
      return candidates.find(candidate => candidate.parentCode === code && candidate.imageUrl)?.imageUrl || "";
    };
    const makeChoice = (entry, imageUrl, meta, onChoose) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "discovery-choice";
      const image = document.createElement("img");
      image.alt = ""; image.loading = "lazy"; image.src = imageUrl || ""; image.hidden = !imageUrl;
      const copy = document.createElement("span");
      const strong = document.createElement("strong");
      strong.textContent = entry.code + " · " + entry.name;
      const small = document.createElement("small");
      small.textContent = meta || "";
      copy.append(strong, small); button.append(image, copy);
      button.addEventListener("click", onChoose);
      return button;
    };
    let selectedTarget = "";
    let selectedParent = "";
    const setTarget = code => {
      selectedTarget = code;
      linkButton.disabled = !code;
      const candidate = candidatesByCode.get(code);
      targetSummary.textContent = candidate ? code + " · " + candidate.name : "既存商品を選択";
      targetOptions.hidden = true;
    };
    const setParent = code => {
      selectedParent = code;
      const entry = seriesEntries.get(code);
      parentSummary.textContent = entry ? code + " · " + entry.name : "シリーズ元を選択";
      parentOptions.hidden = true;
      const prefix = code + "-";
      const used = new Set(candidates.filter(candidate => candidate.parentCode === code || candidate.code.startsWith(prefix)).map(candidate => Number(candidate.code.split("-").at(-1))).filter(Number.isInteger));
      const currentSuffix = codeInput.value.startsWith(prefix) ? Number(codeInput.value.slice(prefix.length)) : 0;
      const options = Array.from({length:20}, (_, index) => index + 1).filter(number => !used.has(number) || number === currentSuffix);
      branchSelect.replaceChildren();
      const blankOption = document.createElement("option"); blankOption.value = ""; blankOption.textContent = "枝番を選択"; branchSelect.append(blankOption);
      for (const number of options) {
        const option = document.createElement("option"); option.value = String(number); option.textContent = String(number).padStart(2,"0") + (used.has(number) ? "（入力中）" : "（未使用）"); branchSelect.append(option);
      }
      branchSelect.value = currentSuffix && options.includes(currentSuffix) ? String(currentSuffix) : "";
      if (branchSelect.value) manualBranch.value = "";
      if (!codeInput.value || !codeInput.value.includes("-")) codeInput.value = code + (branchSelect.value ? "-" + branchSelect.value : "");
    };
    const existingChoices = candidates.map(candidate => makeChoice(
      { code: candidate.code, name: candidate.name }, candidate.imageUrl,
      (candidate.parentCode ? "親：" + candidate.parentCode + " ／ " : "") + (candidate.texture || "種類未登録"),
      () => { setTarget(candidate.code); setParent(candidate.parentCode || candidate.code); }
    ));
    for (const choice of existingChoices) targetOptions.append(choice);
    targetSummary.addEventListener("click", () => { targetOptions.hidden = !targetOptions.hidden; });
    for (const entry of [...seriesEntries.values()].sort((a,b) => a.code.localeCompare(b.code,"en",{numeric:true}))) {
      parentOptions.append(makeChoice(entry, seriesImage(entry.code), "親シリーズ", () => setParent(entry.code)));
    }
    parentSummary.addEventListener("click", () => { parentOptions.hidden = !parentOptions.hidden; });

    const refreshMatches = () => {
      const query = (codeInput.value + " " + nameInput.value).trim();
      const terms = query.split(/\s+/).map(value => MellojoyDiscoveryUtils.normalizeKeyword(value)).filter(value => value.length >= 2);
      const matches = candidates.filter(candidate => terms.some(term =>
        MellojoyDiscoveryUtils.normalizeKeyword(candidate.code).includes(term) ||
        MellojoyDiscoveryUtils.normalizeName(candidate.name).includes(term)
      )).slice(0, 8);
      matchList.replaceChildren();
      for (const candidate of matches) {
        matchList.append(makeChoice({code:candidate.code,name:candidate.name}, candidate.imageUrl, candidate.texture || "種類未登録", () => {
          setTarget(candidate.code);
          selectedMatch.textContent = "統合候補：" + candidate.code + " · " + candidate.name;
          matchList.hidden = true;
        }));
      }
      matchList.hidden = !matches.length;
      if (!matches.length) selectedMatch.textContent = query ? "一致する既存商品はありません。新規登録できます。" : "コードまたは商品名を入力すると、既存商品を候補表示します。";
      else if (matches.length > 1) selectedMatch.textContent = "複数の既存商品が一致しています。必ず対象を選択してから統合してください。";
    };
    codeInput.addEventListener("input", () => {
      if (kind.value === "variant" && codeInput.value.includes("-") && !selectedParent) {
        const inferredParent = codeInput.value.split("-")[0].toUpperCase();
        if (seriesEntries.has(inferredParent)) setParent(inferredParent);
      }
      refreshMatches();
    });
    nameInput.addEventListener("input", refreshMatches);
    const updateBranchCode = value => {
      const prefix = selectedParent || codeInput.value.trim().toUpperCase().split("-")[0];
      if (prefix && value) { codeInput.value = prefix + "-" + value; refreshMatches(); }
    };
    branchSelect.addEventListener("change", () => updateBranchCode(branchSelect.value));
    manualBranch.addEventListener("input", () => updateBranchCode(manualBranch.value));
    manualBranch.addEventListener("change", () => updateBranchCode(manualBranch.value));

    const syncFields = () => {
      const isVariant = kind.value === "variant";
      const isSeries = kind.value === "series";
      parentField.hidden = !isVariant;
      parentNameField.hidden = !isSeries;
      branchField.hidden = !isVariant;
      textureField.hidden = true;
      if (isVariant && !selectedParent && codeInput.value.includes("-")) {
        const inferred = codeInput.value.split("-")[0].toUpperCase();
        if (seriesEntries.has(inferred)) setParent(inferred);
      }
      if (isVariant && !branchSelect.options.length) {
        const blank = document.createElement("option"); blank.value = ""; blank.textContent = "枝番を選択"; branchSelect.append(blank);
        for (let number = 0; number <= 99; number++) {
          const option = document.createElement("option"); option.value = String(number); option.textContent = String(number).padStart(2,"0"); branchSelect.append(option);
        }
      }
      if (isSeries) codeInput.placeholder = "シリーズ元の商品CD（例：Z000）";
      else if (isVariant) codeInput.placeholder = "親CDから自動生成（例：Z000-0）";
      else codeInput.placeholder = "単品コード（例：Z089）";
    };
    kind.addEventListener("change", syncFields);
    syncFields();

    const linkButton = document.createElement("button");
    linkButton.type = "button"; linkButton.textContent = "選択した既存商品に統合";
    linkButton.className = "discovery-primary";
    linkButton.disabled = true;
    const updateLinkState = () => { linkButton.disabled = !selectedTarget; };
    targetSummary.addEventListener("click", updateLinkState);
    // Keep the selected target explicit; typing a possible duplicate never auto-merges it.
    const hold = document.createElement("button");
    hold.type = "button"; hold.textContent = "保留";
    hold.addEventListener("click", async () => updateDiscoveryResolution(item, "hold"));
    const ignore = document.createElement("button");
    ignore.type = "button"; ignore.textContent = "対象外";
    ignore.addEventListener("click", async () => {
      if (confirm("この検出商品を対象外にしますか？")) await updateDiscoveryResolution(item, "ignored");
    });
    const deleteDiscovery = document.createElement("button");
    deleteDiscovery.type = "button"; deleteDiscovery.textContent = "履歴から削除";
    deleteDiscovery.addEventListener("click", async () => {
      if (!confirm("この検出履歴を削除しますか？同じ商品が再検出されても自動で一覧に戻しません。")) return;
      const key = discoveryKey(item);
      const latest = await chrome.storage.local.get(["discoveredProducts", "deletedDiscoveries"]);
      await chrome.storage.local.set({
        discoveredProducts: (latest.discoveredProducts || []).filter(entry => discoveryKey(entry) !== key),
        deletedDiscoveries: [...new Set([...(latest.deletedDiscoveries || []), key])].slice(-500)
      });
      await refreshPopup();
    });
    linkButton.addEventListener("click", async () => {
      if (!selectedTarget) { alert("統合先の商品を選択してください。"); return; }
      const latest = await chrome.storage.local.get(["candidates", "discoveredProducts", "deletedDiscoveries", "imageLibrary"]);
      const selected = (latest.candidates || []).find(candidate => candidate.code === selectedTarget);
      if (!selected) { alert("統合先の商品が見つかりません。"); return; }
      const updatedCandidates = (latest.candidates || []).map(candidate => {
        if (candidate.code !== selectedTarget) return candidate;
        let updated = { ...candidate, productUrl: candidate.productUrl || item.url, productTitle: candidate.productTitle || item.productTitle || item.name };
        if (applyImage.checked && item.imageUrl && MellojoyThumbnailUtils.isOfficialImageUrl(item.imageUrl)) {
          updated = MellojoyThumbnailUtils.applyManual(updated, { url: item.imageUrl, title: item.name, sourceCode: item.code });
        }
        return updated;
      });
      const key = discoveryKey(item);
      await chrome.storage.local.set({
        candidates: updatedCandidates,
        imageLibrary: applyImage.checked
          ? MellojoyThumbnailUtils.pruneAssignedImages(latest.imageLibrary || [], updatedCandidates)
          : (latest.imageLibrary || []),
        discoveredProducts: (latest.discoveredProducts || []).filter(discovery => discoveryKey(discovery) !== key),
        deletedDiscoveries: [...new Set([...(latest.deletedDiscoveries || []), key])].slice(-500)
      });
      await refreshPopup();
    });

    const register = document.createElement("button");
    register.type = "button"; register.textContent = "新規登録";
    register.className = "discovery-primary";
    register.addEventListener("click", async () => {
      const code = codeInput.value.trim().toUpperCase();
      const name = nameInput.value.trim();
      const parentName = parentNameInput.value.trim();
      if (!CODE_PATTERN.test(code)) { alert("商品コードは A089 または A089-1 の形式で入力してください。"); return; }
      if (!name) { alert("商品名を入力してください。"); return; }
      if (!MellojoyDiscoveryUtils.normalizeProductUrl(item.url)) {
        alert("日本公式の商品ページURLを確認できないため、新規登録を停止しました。公式商品ページで確認してから再試行してください。");
        return;
      }
      const latest = await chrome.storage.local.get(["candidates", "discoveredProducts", "productSeries", "imageLibrary"]);
      const current = latest.candidates || [];
      const series = [...(latest.productSeries || [])];
      const assessment = MellojoyDiscoveryUtils.assessCatalogCandidate({ ...item, code }, current);
      if (assessment.codeConflicts.length || current.some(candidate => candidate.code === code)) {
        alert("同じ商品コードが別商品または別URLで登録済みです。コードの衝突を解消するまで新規登録できません。");
        return;
      }
      if (assessment.nameMatches.length) {
        const matches = assessment.nameMatches.map(match => match.candidate.code + " · " + match.candidate.name).join("\n");
        if (!confirm("既存カタログに同じ正規化商品名がありますが、公式URLは異なります。別商品として登録することを確認しますか？\n\n" + matches)) return;
      }
      if (kind.value === "series") {
        if (code.includes("-")) { alert("親シリーズコードには枝番を付けないでください。"); return; }
        const seriesName = parentName || name;
        if (!seriesName) { alert("親シリーズ名を入力してください。"); return; }
        await chrome.storage.local.set({ productSeries: [...series.filter(entry => entry.code !== code), {code,name:seriesName,updatedAt:Date.now()}] });
        await markDiscoveryRegistered(latest.discoveredProducts || [], item, "series-registered");
        await refreshPopup(); return;
      }
      let parentCode = "";
      if (kind.value === "variant") {
        parentCode = selectedParent || code.split("-")[0];
        const suffix = code.split("-")[1];
        if (!parentCode || suffix === undefined || suffix === "" || code !== parentCode + "-" + suffix || !/^\d{1,2}$/.test(suffix)) { alert("シリーズ元を選び、枝番（0〜99）を入力してください。"); return; }
        if (!series.some(entry => entry.code === parentCode)) { alert("先にシリーズ元登録を行ってください。"); return; }
      } else if (code.includes("-")) { alert("枝番付きコードは「親シリーズから子商品を追加」を選択してください。"); return; }
      const newCandidate = {
        code, name, ...(parentCode ? {parentCode} : {}),
        productUrl: item.url, productTitle: item.productTitle || item.name,
        status: "未確認", enabledForPurchase: false, priority: current.length,
        ...(item.imageUrl && MellojoyThumbnailUtils.isOfficialImageUrl(item.imageUrl) ? {imageUrl:item.imageUrl,thumbnailSource:"official-discovery"} : {})
      };
      const updatedCandidates = [...current, newCandidate];
      await chrome.storage.local.set({
        candidates: updatedCandidates,
        productSeries: series,
        imageLibrary: MellojoyThumbnailUtils.pruneAssignedImages(latest.imageLibrary || [], updatedCandidates)
      });
      await markDiscoveryRegistered(latest.discoveredProducts || [], item, "registered");
      await refreshPopup();
    });
    const group = (heading, description) => {
      const section = document.createElement("section");
      section.className = "discovery-step";
      const title = document.createElement("strong");
      title.className = "discovery-step-title";
      title.textContent = heading;
      section.append(title);
      if (description) {
        const hint = document.createElement("small");
        hint.className = "discovery-step-hint";
        hint.textContent = description;
        section.append(hint);
      }
      return section;
    };
    const productInfoGroup = group("検出された商品情報", "コード・商品名を確認してください。必要なら修正できます。");
    productInfoGroup.append(codeField, nameField);
    const matchGroup = group("① 既存商品に統合", "同じ商品が登録済みなら、こちらから選択します。");
    matchGroup.append(matchField, targetField, linkButton);
    const registerGroup = group("② 新しい商品として登録", "既存商品にない場合だけ、新規登録します。");
    registerGroup.append(kindField, parentField, parentNameField, branchField, applyImageLabel, register);
    const actionGroup = group("その他");
    actionGroup.classList.add("discovery-secondary-actions");
    actionGroup.append(hold, ignore, deleteDiscovery);
    controls.append(productInfoGroup, matchGroup, registerGroup, actionGroup);
    row.append(thumb, body, controls);
    $("#discoveredList").append(row);
    refreshMatches();
  }
}

function discoveryKey(item) { return String(item.code || "") + "|" + String(item.url || ""); }
async function markDiscoveryRegistered(discoveries, item, resolution) {
  // 登録・修正が完了した候補は未処理候補一覧から取り除き、再検出でも復活させない。
  const key = discoveryKey(item);
  const updated = (discoveries || []).filter(discovery => discoveryKey(discovery) !== key);
  const { deletedDiscoveries = [] } = await chrome.storage.local.get("deletedDiscoveries");
  const tombstones = [...new Set([...deletedDiscoveries, key])].slice(-500);
  await chrome.storage.local.set({ discoveredProducts: updated, deletedDiscoveries: tombstones });
}
function renderProductSeries(series, candidates) {
  const host = $("#seriesList");
  if (!host) return;
  host.replaceChildren();
  const combined = new Map((series || []).map(entry => [entry.code, entry]));
  for (const candidate of candidates) {
    const parentCode = candidate.parentCode || "";
    if (!parentCode) continue;
    if (!combined.has(parentCode)) combined.set(parentCode, {
      code: parentCode,
      name: candidate.name.replace(/\s+[A-Z]?\d{3}-\d+$/, ""),
      inferred: true
    });
  }
  const entries = [...combined.values()].sort((a, b) => a.code.localeCompare(b.code, "en", { numeric: true }));
  if (!entries.length) {
    const empty = document.createElement("p");
    empty.className = "hint";
    empty.textContent = "親シリーズはまだ登録されていません。新商品取得時に「親シリーズとして登録」または派生商品登録から作成できます。";
    host.append(empty);
    return;
  }
  for (const entry of entries) {
    const row = document.createElement("div");
    row.className = "series-row";
    const label = document.createElement("span");
    const children = candidates.filter(item => item.parentCode === entry.code);
    label.textContent = entry.code + " · " + entry.name + "（派生商品 " + children.length + "件）";
    const rename = document.createElement("button");
    rename.type = "button";
    rename.textContent = "名前変更";
    rename.addEventListener("click", async () => {
      const name = prompt("親シリーズ名を入力してください", entry.name);
      if (name === null) return;
      if (!name.trim()) { alert("シリーズ名を空欄にはできません。"); return; }
      const latest = await chrome.storage.local.get("productSeries");
      const current = latest.productSeries || [];
      const updated = current.some(item => item.code === entry.code)
        ? current.map(item => item.code === entry.code ? { ...item, name: name.trim(), updatedAt: Date.now() } : item)
        : [...current, { code: entry.code, name: name.trim(), updatedAt: Date.now() }];
      await chrome.storage.local.set({ productSeries: updated });
      await refreshPopup();
    });
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "削除";
    remove.disabled = children.length > 0;
    remove.title = children.length ? "派生商品があるシリーズは削除できません" : "親シリーズを削除";
    remove.addEventListener("click", async () => {
      if (children.length || !confirm(entry.code + " の親シリーズ情報を削除しますか？")) return;
      const latest = await chrome.storage.local.get("productSeries");
      await chrome.storage.local.set({ productSeries: (latest.productSeries || []).filter(item => item.code !== entry.code) });
      await refreshPopup();
    });
    row.append(label, rename, remove);
    host.append(row);
  }
}
async function updateDiscoveryResolution(item, resolution) {
  const latest = await chrome.storage.local.get("discoveredProducts");
  const updated = (latest.discoveredProducts || []).map(discovery =>
    discovery.code === item.code && discovery.url === item.url
      ? { ...discovery, resolution, resolvedAt: Date.now() } : discovery
  );
  await chrome.storage.local.set({ discoveredProducts: updated });
  await refreshPopup();
}

function renderImageLibrary(images, candidates) {
  const host = $("#imageLibraryList");
  host.replaceChildren();
  const unassignedImages = MellojoyThumbnailUtils.pruneAssignedImages(images, candidates);
  if (JSON.stringify(unassignedImages) !== JSON.stringify(images)) {
    chrome.storage.local.set({ imageLibrary: unassignedImages }).catch(() => {});
  }
  images = unassignedImages;
  $("#imageLibraryCount").textContent = images.length + "件";
  if (!images.length) {
    const empty = document.createElement("p");
    empty.className = "hint";
    empty.textContent = "まだ画像がありません。「公式画像を取得・更新」を実行すると、取得した画像がここに保存されます。";
    host.append(empty);
    return;
  }
  for (const image of images) {
    const card = document.createElement("article");
    card.className = "image-library-item";
    const preview = document.createElement("img");
    preview.src = image.url;
    preview.alt = "";
    const info = document.createElement("div");
    info.className = "image-library-info";
    const title = document.createElement("strong");
    title.textContent = image.title || image.alt || "商品名未確認";
    const meta = document.createElement("small");
    meta.textContent = (image.sourceCode || "SKU未判定") + " · " + (image.source || "公式画像");
    info.append(title, meta);
    const select = document.createElement("select");
    select.className = "image-assignment-target";
    const blank = document.createElement("option");
    blank.value = "";
    blank.textContent = "割り当てる商品を選択";
    select.append(blank);
    for (const candidate of candidates) {
      const option = document.createElement("option");
      option.value = candidate.code;
      option.textContent = candidate.code + " · " + candidate.name;
      if (candidate.manualImageUrl === image.url) option.selected = true;
      select.append(option);
    }
    const assign = document.createElement("button");
    assign.type = "button";
    assign.textContent = "この画像を割り当て";
    assign.disabled = !image.url || !MellojoyThumbnailUtils.isOfficialImageUrl(image.url);
    assign.addEventListener("click", async () => {
      if (!select.value) { alert("割り当て先の商品を選択してください。"); return; }
      const latest = await chrome.storage.local.get(["candidates", "imageLibrary"]);
      const target = (latest.candidates || []).find(candidate => candidate.code === select.value);
      if (!target) { alert("割り当て先の商品が見つかりません。"); return; }
      const updated = latest.candidates.map(candidate =>
        candidate.code === select.value ? MellojoyThumbnailUtils.applyManual(candidate, image) : candidate
      );
      await chrome.storage.local.set({
        candidates: updated,
        imageLibrary: MellojoyThumbnailUtils.pruneAssignedImages(latest.imageLibrary || [], updated)
      });
      await refreshPopup();
    });
    card.append(preview, info, select, assign);
    host.append(card);
  }
}

function renderCommunication(logs) {
  const panel = $("#communicationLog");
  panel.replaceChildren();
  const recent = logs.slice(-30).reverse();
  if (!recent.length) {
    const empty = document.createElement("p");
    empty.textContent = "監視開始後、送受信ログがここに表示されます。";
    panel.append(empty);
    $("#communicationSummary").textContent = "通信待機中";
    return;
  }
  const latest = recent[0];
  const roundTrips = logs.filter(item => item.direction === "応答" && Number.isFinite(item.ms)).slice(-10);
  const average = roundTrips.length ? Math.round(roundTrips.reduce((sum, item) => sum + item.ms, 0) / roundTrips.length) : null;
  $("#communicationSummary").textContent = "最終通信 " + new Date(latest.at).toLocaleTimeString("ja-JP") +
    (average === null ? "" : " ／ 直近応答平均 " + average + "ms");
  for (const item of recent) {
    const row = document.createElement("div");
    row.className = "communication-entry " + (item.direction === "応答" ? "response" : "request");
    const time = document.createElement("time");
    time.textContent = new Date(item.at).toLocaleTimeString("ja-JP");
    const label = document.createElement("strong");
    label.textContent = item.direction + (item.ms !== undefined ? " · " + item.ms + "ms" : "");
    const detail = document.createElement("span");
    detail.textContent = item.message || "";
    row.append(time, label, detail);
    panel.append(row);
  }
}
function downloadPerformanceData(format) {
  chrome.storage.local.get([
    "performanceMetrics", "criticalPerformanceMetrics", "performanceMetricsSchemaVersion"
  ]).then(storage => {
    const performanceMetrics = MellojoyPerformanceLogUtils.mergeForExport(storage);
    if (!performanceMetrics.length) {
      alert("保存された性能計測データがありません。");
      return;
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    let content;
    let mime;
    let extension;
    if (format === "csv") {
      const columns = [
        "at", "timestamp", "source", "status", "fetchMs", "parseMs", "collectMs",
        "responseBytes", "totalCount", "changedCount", "variantCount", "hasSku",
        "hasAvailability", "backgroundMs", "roundTripMs", "cartItemCount",
        "cartSku", "cartQuantity", "cartVerified", "expectedBatchCount", "batchCount", "batchSkus", "skippedCandidates", "cartAddStatus", "cartAddResponseItems", "cartAddError", "variantMatches", "variantRejectedCandidates", "reason", "detectionToCartMs", "cartProcessMs",
        "backgroundQueueMs", "backgroundHandlingMs", "candidateMatchingMs", "cartBaselineMs",
        "productJsonWallMs", "productJsonTotalMs", "productJsonMaxMs", "productJsonRequestCount", "productJsonPrefetchHitCount",
        "variantValidationMs", "preCartAddReadyMs", "cartAddRequestMs",
        "domMutationObservedAt", "domMutationToScanMs", "mutationRecordCount",
        "pageStateExtractMs", "pageStateProductCount", "pageStateReason", "pageStateObservedAt",
        "pageStateReceivedAt", "pageStateMessageLatencyMs", "pageStateToJsonStartMs",
        "detectionObservedAt", "detectionSourcePages", "sourcePages",
        "pageType", "pageUrl", "productCode", "productName", "productUrl", "stockState",
        "firstSeenAt", "observedAt", "documentStartedAt", "comparisonEvent", "event", "error",
        "productHandle", "variantCount", "variantsWithId", "productIdAvailable", "fallbackFor", "requestUrl", "responseUrl", "contentType", "responseBodyPreview",
        "responseBodyTruncated", "errorName", "errorMessage", "elapsedMs"
      ];
      const quote = value => '"' + String(value ?? "").replace(/"/g, '""') + '"';
      const rows = performanceMetrics.map(entry => {
        const metrics = entry.metrics || {};
        return columns.map(column => quote(column === "at"
          ? new Date(entry.at).toISOString()
          : column === "timestamp" ? entry.at : metrics[column])).join(",");
      });
      content = "\uFEFF" + [columns.join(","), ...rows].join("\r\n");
      mime = "text/csv;charset=utf-8";
      extension = "csv";
    } else {
      content = JSON.stringify({
        exportedAt: new Date().toISOString(),
        recordCount: performanceMetrics.length,
        records: performanceMetrics
      }, null, 2);
      mime = "application/json;charset=utf-8";
      extension = "json";
    }
    const url = URL.createObjectURL(new Blob([content], { type: mime }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "mellojoy-performance-" + stamp + "." + extension;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }).catch(() => alert("計測データの読み込みに失敗しました。"));
}
function updatePerformanceExportStatus(countValue) {
  const count = $("#performanceMetricCount");
  if (count) count.textContent = "保存済み計測データ " + Number(countValue || 0) + "件";
}
$("#exportProductJsonSnapshots").addEventListener("click", async () => {
  if (!await ensureDataToolsIdle()) return;
  const status = $("#productJsonSnapshotStatus");
  try {
    const { productJsonSnapshots = [] } = await chrome.storage.local.get("productJsonSnapshots");
    const summary = MellojoyProductJsonSnapshotUtils.summarize(productJsonSnapshots);
    downloadLocalJson("mellojoy-product-json-snapshots-" + new Date().toISOString().slice(0, 10) + ".json", {
      exportedAt: new Date().toISOString(), schemaVersion: 1, summary, products: productJsonSnapshots
    });
    status.textContent = "保存データを出力しました。商品 " + summary.products + "件 / バージョン " + summary.versions + "件。";
  } catch (error) { status.textContent = "出力失敗: " + String(error.message || error); }
});
$("#exportMetricsJson").addEventListener("click", () => downloadPerformanceData("json"));
$("#exportMetricsCsv").addEventListener("click", () => downloadPerformanceData("csv"));
$("#fetchThumbnails").addEventListener("click", fetchOfficialThumbnails);

$("#clearLogs").addEventListener("click", async () => {
  await chrome.storage.local.set({ communicationLogs: [] });
  refreshPopup();
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && (changes.communicationLogs || changes.status || changes.enabled || changes.purchaseSession || changes.detectionOnlyMode || changes.detectionTestRuns || changes.productJsonSnapshots || changes.productJsonCollectionStatus || changes.productJsonCatalogAudit || changes.productPageHtmlCollectionStatus || changes.productPageHtmlComparison || changes.prioritySlots || changes.candidates)) refreshPopup();
});

$("#toggleDetectionTest").addEventListener("click", async () => {
  const { enabled, purchaseSession, detectionOnlyMode } = await chrome.storage.local.get(["enabled", "purchaseSession", "detectionOnlyMode"]);
  if (enabled || (purchaseSession && purchaseSession.status !== "idle")) {
    alert("監視停止中かつ購入処理が待機中の場合のみ切り替えできます。");
    await refreshPopup();
    return;
  }
  const next = !detectionOnlyMode;
  if (next && !confirm("検知のみモードをONにします。検知候補は記録されますが、商品JSON照合・カート追加・チェックアウトには進みません。明日の検知統合テスト用に有効化しますか？")) return;
  await chrome.storage.local.set({
    detectionOnlyMode: next,
    ...(next ? { detectionTestRuns: [], status: "検知統合テスト待機中" } : {})
  });
  await refreshPopup();
});

$("#toggleMonitor").addEventListener("click", async () => {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const { enabled, dailyConfirmedDate } = await chrome.storage.local.get(["enabled", "dailyConfirmedDate"]);
  const type = enabled && dailyConfirmedDate === today ? "CANCEL_DAILY_RUN" : "CONFIRM_DAILY_RUN";
  const result = await chrome.runtime.sendMessage({ type });
  if (!result?.ok) alert(result?.reason || "本日の起動設定を変更できませんでした。");
  await refreshPopup();
});

$("#markOrderComplete").addEventListener("click", async () => {
  const expectedSession = displayedPurchaseSessionIdentity ? { ...displayedPurchaseSessionIdentity } : null;
  if (!expectedSession || !Number.isInteger(expectedSession.tabId) || expectedSession.startedAt <= 0) {
    alert("購入セッション情報を確認できません。画面を更新してから再試行してください。");
    await refreshPopup();
    return;
  }
  if (!confirm("公式サイトの注文完了画面を確認しましたか？ 注文完了として記録し、Discordへ通知します。")) return;
  const orderNumber = prompt("注文番号を入力してください（不明・未表示なら空欄でOK）", "") || "";
  const result = await chrome.runtime.sendMessage({
    type: "RECORD_PURCHASE_OUTCOME", outcome: "completed", orderNumber: orderNumber.trim(),
    sessionId: expectedSession.sessionId, sessionStartedAt: expectedSession.startedAt, tabId: expectedSession.tabId
  });
  if (!result?.ok) alert(result?.reason || "注文完了を記録できませんでした。");
  await refreshPopup();
});

$("#markOrderFailed").addEventListener("click", async () => {
  const expectedSession = displayedPurchaseSessionIdentity ? { ...displayedPurchaseSessionIdentity } : null;
  if (!expectedSession || !Number.isInteger(expectedSession.tabId) || expectedSession.startedAt <= 0) {
    alert("購入セッション情報を確認できません。画面を更新してから再試行してください。");
    await refreshPopup();
    return;
  }
  if (!confirm("公式サイトで注文が完了しなかったことを確認しましたか？ 購入失敗として記録し、Discordへ通知します。")) return;
  const reason = prompt("失敗理由（任意）", "") || "";
  const result = await chrome.runtime.sendMessage({
    type: "RECORD_PURCHASE_OUTCOME", outcome: "failed", reason: reason.trim(),
    sessionId: expectedSession.sessionId, sessionStartedAt: expectedSession.startedAt, tabId: expectedSession.tabId
  });
  if (!result?.ok) alert(result?.reason || "購入失敗を記録できませんでした。");
  await refreshPopup();
});

$("#resetPurchase").addEventListener("click", async () => {
  const { enabled, purchaseSession } = await chrome.storage.local.get(["enabled", "purchaseSession"]);
  if (!canResetPurchase(purchaseSession?.status)) {
    alert("購入処理が進行中のため解除できません。処理結果が確定してから、公式サイトのカート状態を確認してください。");
    await refreshPopup();
    return;
  }
  const ok = confirm("公式サイトのカート・チェックアウト状態を確認し、必要な場合はカートを整理しましたか？\n未確認のまま解除すると、同じ商品を再度カートに追加する可能性があります。");
  if (!ok) return;
  const result = await chrome.runtime.sendMessage({ type: "RESET_PURCHASE_SESSION" });
  if (!result?.ok) {
    alert(result?.reason || "購入セッションを解除できませんでした。状態を再確認してください。");
    await refreshPopup();
    return;
  }
  await refreshPopup();
});


function downloadLocalJson(filename, value) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function ensureDataToolsIdle() {
  const { enabled, purchaseSession = { status: "idle" } } = await chrome.storage.local.get(["enabled", "purchaseSession"]);
  if (enabled || purchaseSession.status !== "idle") {
    alert("データ操作は監視停止中かつ購入処理が待機中の場合のみ実行できます。");
    return false;
  }
  return true;
}
$("#exportFullBackup").addEventListener("click", async () => {
  if (!await ensureDataToolsIdle()) return;
  const status = $("#backupStatus");
  try {
    const storage = await chrome.storage.local.get(null);
    const envelope = MellojoyBackupUtils.createBackupEnvelope(storage);
    const serialized = JSON.stringify(envelope, null, 2);
    if (new Blob([serialized]).size > 8 * 1024 * 1024) throw new Error("バックアップが8MBを超えています。不要な古いログを整理してから再実行してください。");
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    downloadLocalJson("mellojoy-full-backup-" + stamp + ".json", envelope);
    const summary = MellojoyBackupUtils.summarizeBackup(envelope.data);
    status.textContent = "バックアップを作成しました。候補 " + summary.candidates + "件／新規発見 " +
      summary.discoveredProducts + "件／画像 " + summary.imageLibrary + "件／計測 " + summary.performanceMetrics + "件（通常 " + summary.normalPerformanceMetrics + "／重要 " + summary.criticalPerformanceMetrics + "）。";
  } catch (error) {
    status.textContent = "バックアップ失敗: " + String(error.message || error);
    alert(status.textContent);
  }
});
$("#importFullBackup").addEventListener("change", async event => {
  const file = event.target.files?.[0];
  if (!file) return;
  const status = $("#backupStatus");
  try {
    if (!await ensureDataToolsIdle()) return;
    if (file.size > 8 * 1024 * 1024) throw new Error("ファイルが8MBを超えています。");
    const envelope = JSON.parse(await file.text());
    const incoming = MellojoyBackupUtils.validateBackupEnvelope(envelope);
    const summary = MellojoyBackupUtils.summarizeBackup(incoming);
    const confirmText = "バックアップを現在のデータへ統合します。\n商品候補 " + summary.candidates +
      "件／新規発見 " + summary.discoveredProducts + "件／画像 " + summary.imageLibrary +
      "件／計測 " + summary.performanceMetrics + "件。\n同一コードの商品はバックアップ側の情報で復元し、現在PCにしかない商品は保持します。監視と購入処理は停止状態になります。続行しますか？";
    if (!confirm(confirmText)) return;
    const current = await chrome.storage.local.get(null);
    const merged = MellojoyBackupUtils.mergeBackupData(current, incoming);
    const estimatedBytes = new Blob([JSON.stringify(merged)]).size;
    if (estimatedBytes > 9 * 1024 * 1024) throw new Error("復元後のデータ量が安全上限（9MB）を超えるため、保存を中止しました。");
    // Backup merge runs only while idle. Keep purchaseSession out of this bulk write so
    // every session mutation still goes through the background serial queue.
    const { purchaseSession: ignoredPurchaseSession, ...restoredState } = merged;
    await chrome.storage.local.set(restoredState);
    status.textContent = "復元しました。既存データと統合済みです。監視は停止中です。";
    await refreshPopup();
  } catch (error) {
    status.textContent = "復元できませんでした。保存状態を確認してください: " + String(error.message || error);
    alert(status.textContent);
  } finally {
    event.target.value = "";
  }
});
async function exportCatalogProposal(format) {
  if (!await ensureDataToolsIdle()) return;
  const status = $("#backupStatus");
  try {
    const [{ candidates = [] }, response] = await Promise.all([
      chrome.storage.local.get("candidates"),
      fetch(chrome.runtime.getURL("catalog.json"))
    ]);
    if (!response.ok) throw new Error("正式カタログを読み込めません。");
    const canonical = await response.json();
    const proposal = MellojoyBackupUtils.buildCatalogProposal(canonical, candidates);
    const stamp = new Date().toISOString().slice(0, 10);
    if (format === "json") {
      downloadLocalJson("mellojoy-catalog-proposal-" + stamp + ".json", {
        generatedAt: new Date().toISOString(),
        baseCatalogCount: canonical.length,
        addedCodes: proposal.addedCodes,
        catalog: proposal.catalog
      });
    } else {
      const blob = new Blob(["\\uFEFF", proposal.markdown], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob), link = document.createElement("a");
      link.href = url;
      link.download = "mellojoy-product-catalog-proposal-" + stamp + ".md";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    status.textContent = "Gitカタログ反映候補を出力しました。新規追加候補: " + proposal.addedCodes.length +
      "件（" + (proposal.addedCodes.join("、") || "なし") + "）。正式カタログへの反映前に差分確認してください。";
  } catch (error) {
    status.textContent = "カタログ出力失敗: " + String(error.message || error);
    alert(status.textContent);
  }
}
$("#exportCatalogJson").addEventListener("click", () => exportCatalogProposal("json"));
$("#exportCatalogMarkdown").addEventListener("click", () => exportCatalogProposal("markdown"));


$("#scheduleProductJsonCollection").addEventListener("click", async () => {
  const ok = confirm("今日11:55〜12:10に、公式サイトの公開Product JSON一覧を読み取り専用で取得します。購入・カート追加・チェックアウトには触れません。予約しますか？");
  if (!ok) return;
  const result = await chrome.runtime.sendMessage({ type: "SCHEDULE_PRODUCT_JSON_COLLECTION" });
  if (!result?.ok) alert(result?.reason || "収集を予約できませんでした。");
  await refreshPopup();
});
$("#cancelProductJsonCollection").addEventListener("click", async () => {
  const result = await chrome.runtime.sendMessage({ type: "CANCEL_PRODUCT_JSON_COLLECTION" });
  if (!result?.ok) alert("収集予約をキャンセルできませんでした。");
  await refreshPopup();
});
$("#exportProductPageHtmlComparison").addEventListener("click", async () => {
  const { productPageHtmlSnapshots = [], productPageHtmlComparison = {} } =
    await chrome.storage.local.get(["productPageHtmlSnapshots", "productPageHtmlComparison"]);
  if (!productPageHtmlComparison?.summary) return;
  downloadLocalJson("mellojoy-product-page-html-comparison-" + new Date().toISOString().replace(/[:.]/g, "-") + ".json", {
    exportedAt: new Date().toISOString(), comparison: productPageHtmlComparison, htmlProducts: productPageHtmlSnapshots
  });
});
$("#runProductJsonAudit").addEventListener("click", async () => {
  const status = $("#productJsonAuditSummary");
  const button = $("#runProductJsonAudit");
  button.disabled = true;
  status.textContent = "保存済みProduct JSONと正式カタログを照合しています…";
  try {
    const [{ productJsonSnapshots = [], variantMappings = [] , productJsonCollectionStatus = {} }, response] = await Promise.all([
      chrome.storage.local.get(["productJsonSnapshots", "variantMappings", "productJsonCollectionStatus"]),
      fetch(chrome.runtime.getURL("catalog.json"))
    ]);
    if (!response.ok) throw new Error("正式カタログを読み込めませんでした");
    const catalog = await response.json();
    const currentHandles = Array.isArray(productJsonCollectionStatus.collectedHandles) ? new Set(productJsonCollectionStatus.collectedHandles) : null;
    const products = productJsonSnapshots.flatMap(entry => {
      if (currentHandles && !currentHandles.has(entry.handle)) return [];
      const latest = Array.isArray(entry.versions) ? entry.versions.at(-1) : null;
      return latest ? [{ ...latest, handle: entry.handle || latest.handle }] : [];
    });
    const audit = MellojoyProductJsonCollectionUtils.auditCatalog(catalog, products, productJsonCollectionStatus.productsFetched, variantMappings, {
      collectionComplete: productJsonCollectionStatus.complete === true
    });
    await chrome.storage.local.set({ productJsonCatalogAudit: audit });
    const s = audit.summary;
    status.textContent = "照合 " + s.candidateCount + "件 ／ 進行可能 " + s.proceedable +
      "件 ／ 要確認 " + s.review + "件 ／ 停止 " + s.stopped +
      "件 ／ 公開Product JSON " + s.publishedProductCount + "商品。販売可能 " + s.currentAvailable +
      "件・売り切れ " + s.currentSoldOut + "件・在庫不明 " + s.availabilityUnknown + "件。";
  } catch (error) {
    status.textContent = "照合失敗: " + String(error?.message || error);
  } finally {
    button.disabled = false;
    await refreshPopup();
  }
});
$("#exportProductJsonAudit").addEventListener("click", async () => {
  const { productJsonCatalogAudit: audit } = await chrome.storage.local.get("productJsonCatalogAudit");
  if (!audit?.results?.length) return;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  downloadLocalJson("mellojoy-product-json-catalog-audit-" + stamp + ".json", audit);
  const columns = ["code","name","classification","reason","availability","matchMode","productTitle","handle","variantId","sku","variantTitle"];
  const escapeCsv = value => '"' + String(value ?? "").replace(/"/g, '""') + '"';
  const csv = ["\uFEFF" + columns.join(","), ...audit.results.map(row => columns.map(key => escapeCsv(row[key])).join(","))].join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob), link = document.createElement("a");
  link.href = url; link.download = "mellojoy-product-json-catalog-audit-" + stamp + ".csv";
  link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
});

$("#saveDiscoveryKeywords").addEventListener("click", async () => {
  const values = $("#discoveryKeywords").value.split(/\r?\n/)
    .map(value => value.trim()).filter(Boolean);
  const unique = new Map();
  let ignoredShort = 0;
  for (const value of values) {
    const normalized = MellojoyDiscoveryUtils.normalizeKeyword(value);
    if (normalized.length < 2) { ignoredShort++; continue; }
    if (!unique.has(normalized)) unique.set(normalized, value);
  }
  const keywords = [...unique.values()];
  await chrome.storage.local.set({ discoveryKeywords: keywords });
  $("#discoveryKeywordStatus").textContent = "保存済み " + keywords.length + "件" +
    (ignoredShort ? " ／ 1文字以下を" + ignoredShort + "件除外" : "");
  await refreshPopup();
});

$("#saveDiscordWebhook").addEventListener("click", async () => {
  const status = $("#discordWebhookStatus");
  const button = $("#saveDiscordWebhook");
  button.disabled = true;
  try {
    const value = MellojoyDiscordWebhookUtils.normalizeWebhookUrl($("#discordWebhookUrl").value);
    const result = await chrome.runtime.sendMessage({ type: "SAVE_DISCORD_WEBHOOK", url: value });
    if (!result?.ok) throw new Error(result?.reason || "Webhook URLを保存できませんでした。");
    status.textContent = value ? "Webhook URLをこのPCに保存しました。接続テストはまだ送信していません。" : "Webhook URLを削除しました。Discord通知は無効です。";
    await refreshPopup();
  } catch (error) {
    status.textContent = String(error?.message || error);
  } finally {
    button.disabled = false;
  }
});
$("#testDiscordWebhook").addEventListener("click", async () => {
  const status = $("#discordWebhookStatus");
  const button = $("#testDiscordWebhook");
  button.disabled = true;
  status.textContent = "Discordへ接続テストを送信しています…";
  try {
    const result = await chrome.runtime.sendMessage({ type: "TEST_DISCORD_WEBHOOK" });
    status.textContent = result?.ok
      ? "接続テスト成功（HTTP " + result.status + "）。Discordチャンネルを確認してください。"
      : (result?.reason || "接続テストに失敗しました。");
  } catch {
    status.textContent = "接続テストに失敗しました。拡張機能の状態を確認してください。";
  } finally {
    button.disabled = false;
  }
});

const discordNotificationPreferenceInputs = {
  productDetection: "#discordNotifyProductDetection", inventoryConfirmed: "#discordNotifyInventoryConfirmed",
  cartAdded: "#discordNotifyCartAdded", cartVerified: "#discordNotifyCartVerified",
  checkout: "#discordNotifyCheckout", queue: "#discordNotifyQueue", errors: "#discordNotifyErrors",
  purchaseCompleted: "#discordNotifyPurchaseCompleted", purchaseFailed: "#discordNotifyPurchaseFailed"
};
for (const [key, selector] of Object.entries(discordNotificationPreferenceInputs)) {
  $(selector).addEventListener("change", async () => {
    const current = await chrome.storage.local.get("discordNotificationPreferences");
    const next = MellojoyDiscordWebhookUtils.normalizeNotificationPreferences(current.discordNotificationPreferences);
    next[key] = $(selector).checked;
    await chrome.storage.local.set({ discordNotificationPreferences: next });
  });
}

// 商品登録は「新しく見つかった商品」の照合・登録フローに集約する。
refreshPopup();