const $ = selector => document.querySelector(selector);
const CODE_PATTERN = /^(?:A|Z)\d{3}(?:-\d{1,2})?$/i;

async function ensureSeedCatalog() {
  // Retired candidates use the corrected Z072 codes. Z027 was never a released product; remove any stale local entries too.
  const obsoleteCodes = new Set(["Z072-5", "Z072-8", "Z072-10", "Z067-2", "Z027", "Z027-5", "Z027-8"]);
  const state = await chrome.storage.local.get(["candidatesSeeded", "candidates", "prioritySlots", "productSeries"]);
  const response = await fetch(chrome.runtime.getURL("catalog.json"));
  const seed = await response.json();
  const existing = (state.candidates || []).filter(item => !obsoleteCodes.has(item.code));
  const existingByCode = new Map(existing.map(item => [item.code, item]));
  const seedCodes = new Set(seed.map(item => item.code));

  // Merge the canonical catalog while preserving user-managed fields for valid entries.
  const mergedSeed = seed.map(item => {
    const old = existingByCode.get(item.code) || {};
    return {
      ...item,
      ...old,
      parentCode: item.parentCode,
      variantName: old.variantName || item.variantName || ""
    };
  });
  const customCandidates = existing.filter(item => !seedCodes.has(item.code));
  const merged = [...mergedSeed, ...customCandidates];

  // Remove retired codes from saved priority slots so they cannot remain selectable.
  const slots = Array.isArray(state.prioritySlots) ? state.prioritySlots : ["", "", ""];
  const cleanedSlots = slots.map(slot => {
    const variantCode = typeof slot === "string" ? slot : slot?.variantCode;
    const groupCode = typeof slot === "string" ? "" : slot?.groupCode;
    return obsoleteCodes.has(variantCode) || obsoleteCodes.has(groupCode)
      ? { groupCode: "", variantCode: "" } : slot;
  });
  const slotsChanged = JSON.stringify(slots) !== JSON.stringify(cleanedSlots);
  const series = Array.isArray(state.productSeries) ? state.productSeries : [];
  const withoutRetiredSeries = series.filter(item => !["Z072", "Z027"].includes(item.code));
  const managedSeries = [
    ["A029", "カップケーキ（仮）"],
    ["A033", "ながーいシリーズ"],
    ["Z001", "贅沢スフレ"],
    ["Z028", "チーズベアー"],
    ["Z060", "ダブルブレッド極厚仕立て"],
    ["Z062", "バタークリームチーズ"],
    ["Z071", "桜シーズン"],
    ["Z079", "アイス"]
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
  const candidatesChanged = JSON.stringify(state.candidates || []) !== JSON.stringify(merged);

  if (candidatesChanged || !state.candidatesSeeded || slotsChanged ||
      JSON.stringify(series) !== JSON.stringify(withSakura)) {
    await chrome.storage.local.set({
      candidates: merged,
      candidatesSeeded: true,
      prioritySlots: cleanedSlots,
      productSeries: withSakura,
      ...(slotsChanged ? { enabled: false, dailyConfirmedDate: "", status: "旧候補を整理したため起動未確定" } : {})
    });
  }
}
function canResetPurchase(status) {
  return ["checkout-ready", "stopped", "error", "completed"].includes(status);
}

function sessionLabel(session = {}) {
  const labels = {
    idle: "待機中",
    "opening-product": "商品ページへ移動中",
    "adding-to-cart": session.mode === "batch" ? "複数商品を一括投入・確認中" : "カート投入を確認中",
    "cart-added": "カート追加済み",
    "checking-cart": "カート内容を照合中",
    "checkout-opening": "チェックアウトへ移動中",
    "checkout-ready": "チェックアウト画面で確認待ち",
    completed: "注文完了を記録済み",
    stopped: "安全確認で停止",
    error: "エラー・要確認"
  };
  return labels[session.status] || session.status || "待機中";
}

async function saveCandidates(candidates) {
  await chrome.storage.local.set({ candidates });
  refreshPopup();
}

// DOM変化を即時検知し、公式ページの商品情報は毎秒条件付き再確認する。
async function fetchOfficialThumbnails() {
  const button = $("#fetchThumbnails");
  const status = $("#thumbnailStatus");
  const timeParts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).formatToParts(new Date());
  const time = Object.fromEntries(timeParts.map(part => [part.type, part.value]));
  const { enabled, dailyConfirmedDate } = await chrome.storage.local.get(["enabled", "dailyConfirmedDate"]);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  if (enabled && dailyConfirmedDate === today) {
    status.textContent = "監視中は通信負荷を抑えるため、公式画像の取得を停止しています。";
    return;
  }
  if (!MellojoyThumbnailUtils.isWithinOfficialWindow(Number(time.hour), Number(time.minute))) {
    status.textContent = "公式画像の取得は日本時間11:55:00〜12:10:00（終了時刻を含まない）の補充時間内のみ実行できます。";
    return;
  }
  button.disabled = true;
  button.textContent = "公式画像を取得中…";
  status.textContent = "日本公式ショップの商品一覧を確認しています。画像はライブラリに保存し、SKUが一意に確認できたものだけ自動登録します。";
  try {
    const [{ candidates = [], imageLibrary = [] }, catalogResponse] = await Promise.all([
      chrome.storage.local.get(["candidates", "imageLibrary"]),
      fetch(chrome.runtime.getURL("catalog.json"))
    ]);
    if (!catalogResponse.ok) throw new Error("商品台帳を読み込めませんでした。");
    const seed = await catalogResponse.json();
    const seedCodes = new Set(seed.map(item => String(item.code).toUpperCase()));
    const imageByCode = new Map();
    const libraryById = new Map((imageLibrary || []).map(item => [item.id, item]));
    const seen = new Set();
    let pagesRead = 0;
    let ambiguousCards = 0;
    let collected = 0;

    for (let page = 1; page <= 10; page++) {
      const response = await fetch("https://www.mellojoyjapan.com/collections/all?page=" + page, { credentials: "omit" });
      if (!response.ok) throw new Error("公式商品一覧を読み込めませんでした（HTTP " + response.status + "）。");
      const source = await response.text();
      const doc = new DOMParser().parseFromString(source, "text/html");
      const links = [...doc.querySelectorAll('a[href*="/products/"]')];
      let pageProducts = 0;

      for (const link of links) {
        const href = new URL(link.getAttribute("href"), "https://www.mellojoyjapan.com").href;
        if (seen.has(href)) continue;
        seen.add(href);

        // Keep the nearest single-image card for the library. Auto-assignment
        // additionally requires exactly one unambiguous SKU in that card.
        let card = link;
        let image = null;
        let cardText = "";
        let codes = [];
        let ambiguous = false;
        for (let depth = 0; depth < 6 && card; depth++, card = card.parentElement) {
          const images = [...card.querySelectorAll("img")];
          if (images.length > 1) break;
          if (images.length !== 1) continue;
          const candidateImage = images[0];
          const candidateText = [card.textContent || "", candidateImage.getAttribute("alt") || "", link.getAttribute("aria-label") || ""].join(" ");
          const candidateCodes = [...new Set([...candidateText.matchAll(/(?:A|Z)\d{3}(?:-\d{1,2})?/gi)].map(match => match[0].toUpperCase()))];
          if (!image) { image = candidateImage; cardText = candidateText; }
          if (candidateCodes.length > 1) { ambiguous = true; break; }
          if (candidateCodes.length === 1) {
            image = candidateImage;
            cardText = candidateText;
            codes = candidateCodes;
            break;
          }
        }
        if (!image) continue;

        let raw = image.getAttribute("data-src") || image.getAttribute("data-original") || image.getAttribute("src") || "";
        const srcset = image.getAttribute("data-srcset") || image.getAttribute("srcset") || "";
        if (srcset) {
          const choices = srcset.split(",").map(part => part.trim().split(/\s+/)[0]).filter(Boolean);
          if (choices.length) raw = choices[choices.length - 1];
        }
        if (!raw || raw.startsWith("data:")) continue;
        let imageUrl;
        try { imageUrl = new URL(raw.replace(/^\/\//, "https://"), "https://www.mellojoyjapan.com").href; } catch { continue; }
        if (!MellojoyThumbnailUtils.isOfficialImageUrl(imageUrl)) continue;

        pageProducts++;
        collected++;
        const sourceCode = !ambiguous && codes.length === 1 ? codes[0] : "";
        if (ambiguous || codes.length !== 1) ambiguousCards++;
        const title = (link.textContent || "").trim() || (image.getAttribute("alt") || "").trim() || "商品名未確認";
        const id = href + "|" + imageUrl;
        const previous = libraryById.get(id) || {};
        libraryById.set(id, {
          ...previous,
          id,
          url: imageUrl,
          sourceCode,
          title,
          alt: image.getAttribute("alt") || "",
          productUrl: href,
          source: "mellojoyjapan.com",
          addedAt: previous.addedAt || Date.now(),
          lastSeenAt: Date.now()
        });
        if (sourceCode) imageByCode.set(sourceCode, imageUrl);
      }

      pagesRead++;
      if (pageProducts === 0 && page >= 2) break;
      await new Promise(resolve => setTimeout(resolve, 250));
    }

    let updated = 0;
    const next = candidates.map(item => {
      const code = String(item.code || "").toUpperCase();
      if (!seedCodes.has(code)) return item;
      const imageUrl = imageByCode.get(code);
      if (!imageUrl || item.manualImageUrl) return item;
      if (item.imageUrl !== imageUrl) updated++;
      return MellojoyThumbnailUtils.applyAuto(item, imageUrl);
    });
    const nextLibrary = [...libraryById.values()].sort((a, b) => (b.lastSeenAt || b.addedAt || 0) - (a.lastSeenAt || a.addedAt || 0));
    await chrome.storage.local.set({
      candidates: next,
      imageLibrary: nextLibrary,
      thumbnailLastFetchedAt: Date.now()
    });
    status.textContent = "画像ライブラリに" + collected + "件を保存（全" + nextLibrary.length + "件）。SKU完全一致で" +
      updated + "件を自動更新しました。手動割り当て画像は保護しています。" +
      (ambiguousCards ? " SKU不明・複数SKUの画像 " + ambiguousCards + "件はライブラリ内で手動選択できます。" : "");
    button.textContent = "公式画像を再取得";
    await refreshPopup();
  } catch (error) {
    status.textContent = "画像取得に失敗しました：" + (error?.message || "不明なエラー");
    button.textContent = "公式画像を再取得";
  } finally {
    button.disabled = false;
  }
}
function productGroupSearchText(item) {
  return [
    item.code, item.name,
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
        option.textContent = item.code + " · " + item.name + (item.texture ? "（" + item.texture + "）" : "");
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
      const { prioritySlots = [] } = await chrome.storage.local.get("prioritySlots");
      const next = normalizePrioritySlots(prioritySlots, candidates);
      groupSelect.setCustomValidity("");
      const autoVariant = chosen?.variants.length === 1 ? chosen.variants[0].code : "";
      if (autoVariant && next.some((item, i) => i !== index && item.variantCode === autoVariant)) {
        groupSelect.setCustomValidity("同じSKUコードの商品は複数の希望枠に指定できません。");
        groupSelect.reportValidity();
        groupSelect.value = slot.groupCode;
        return;
      }
      next[index] = { groupCode: chosen?.code || "", variantCode: autoVariant };
      await chrome.storage.local.set({ prioritySlots: next, enabled: false, dailyConfirmedDate: "", status: "商品設定が変更されたため起動未確定" });
      await chrome.runtime.sendMessage({ type: "CANCEL_DAILY_RUN" });
      refreshPopup();
    });
    variant.addEventListener("change", async () => {
      const { prioritySlots = [] } = await chrome.storage.local.get("prioritySlots");
      const next = normalizePrioritySlots(prioritySlots, candidates);
      if (variant.value && next.some((item, i) => i !== index && item.variantCode === variant.value)) {
        variant.setCustomValidity("同じSKUコードの商品は複数の希望枠に指定できません。");
        variant.reportValidity();
        variant.value = slot.variantCode || "";
        return;
      }
      variant.setCustomValidity("");
      next[index] = { groupCode: groupSelect.value, variantCode: variant.value };
      await chrome.storage.local.set({ prioritySlots: next, enabled: false, dailyConfirmedDate: "", status: "商品設定が変更されたため起動未確定" });
      await chrome.runtime.sendMessage({ type: "CANCEL_DAILY_RUN" });
      refreshPopup();
    });
    wrap.append(title, search, suggestions, groupSelect, variantLabel, variant, preview);
    host.append(wrap);
  });
}
async function refreshPopup() {
  await ensureSeedCatalog();
  const state = await chrome.storage.local.get(["enabled", "dailyConfirmedDate", "status", "candidates", "discoveredProducts", "purchaseSession", "prioritySlots", "communicationLogs", "performanceMetrics", "imageLibrary", "productSeries", "detectionOnlyMode", "detectionTestRuns"]);
  const candidates = state.candidates || [];
  const discoveries = state.discoveredProducts || [];
  const session = state.purchaseSession || { status: "idle" };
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
  renderPrioritySlots(candidates, state.prioritySlots || ["", "", ""], state.productSeries || []);
  renderProductSeries(state.productSeries || [], candidates);
  renderImageLibrary(state.imageLibrary || [], candidates);
  renderCommunication(state.communicationLogs || []);
  updatePerformanceExportStatus(state.performanceMetrics || []);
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
    title.textContent = item.code + " · " + item.name;
    const detail = document.createElement("small");
    detail.textContent = item.texture + " ／ " + item.status + (item.variantName ? " ／ " + item.variantName : "");
    info.append(title, detail);
    // 商品カタログは参照専用。バリエーション名などの自由入力欄は表示しない。
    const actions = document.createElement("div");
    actions.className = "candidate-actions";
    const rename = document.createElement("button");
    rename.type = "button"; rename.textContent = "名前変更"; rename.title = "商品名を変更";
    rename.addEventListener("click", async () => {
      const nextName = prompt("商品名を入力してください", item.name || "");
      if (nextName === null) return;
      const cleanName = nextName.trim();
      if (!cleanName) { alert("商品名を空欄にはできません。"); return; }
      const latest = await chrome.storage.local.get("candidates");
      const updated = (latest.candidates || []).map(candidate => candidate.code === item.code ? { ...candidate, name: cleanName } : candidate);
      await chrome.storage.local.set({ candidates: updated });
      await refreshPopup();
    });
    const remove = document.createElement("button");
    remove.type = "button"; remove.textContent = "削除"; remove.title = "商品カタログから削除"; remove.className = "remove";
    remove.addEventListener("click", async () => {
      if (!confirm(item.code + "「" + item.name + "」を商品カタログから削除しますか？購入優先枠に設定されている場合は、その枠も解除します。")) return;
      const latest = await chrome.storage.local.get(["candidates", "prioritySlots"]);
      const updated = (latest.candidates || []).filter(x => x.code !== item.code);
      const slots = normalizePrioritySlots(latest.prioritySlots || [], latest.candidates || []).map(slot =>
        slot.variantCode === item.code ? { groupCode: "", variantCode: "" } : slot
      );
      await chrome.storage.local.set({ candidates: updated, prioritySlots: slots, enabled: false, dailyConfirmedDate: "", status: "商品設定が変更されたため起動未確定" });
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
    const stateLabel = item.state === "available" ? "在庫あり表示を検知" :
      item.state === "sold-out" ? "売り切れ表示を検知" : "在庫状態は未判定";
    const resolutionLabel = item.resolution === "linked" ? "既存商品に割り当て済み：" + item.matchedCandidateCode :
      item.resolution === "registered" ? "新規登録済み" :
      item.resolution === "series-registered" ? "親シリーズ登録済み" :
      item.resolution === "ignored" ? "対象外" :
      item.resolution === "hold" ? "保留中" : "未処理";
    detail.textContent = stateLabel + " ／ " + resolutionLabel;
    body.append(link, detail);
    const controls = document.createElement("div");
    controls.className = "discovery-controls";
    const kind = document.createElement("select");
    kind.className = "discovery-kind";
    kind.innerHTML = '<option value="single">単品として登録</option><option value="variant">親シリーズから派生登録</option><option value="series">親シリーズとして登録</option>';
    const nameInput = document.createElement("input");
    nameInput.className = "discovery-name";
    nameInput.type = "text";
    nameInput.placeholder = "商品名";
    nameInput.value = item.name || "";
    const codeInput = document.createElement("input");
    codeInput.className = "discovery-code";
    codeInput.type = "text";
    codeInput.placeholder = "個別商品コード（例：A089-1）";
    codeInput.value = item.code || "";
    const parentInput = document.createElement("input");
    parentInput.className = "discovery-parent";
    parentInput.type = "text";
    parentInput.placeholder = "親シリーズコード（例：A089）";
    parentInput.value = item.code && item.code.includes("-") ? item.code.split("-")[0] : "";
    const parentNameInput = document.createElement("input");
    parentNameInput.className = "discovery-parent-name";
    parentNameInput.type = "text";
    parentNameInput.placeholder = "親シリーズ名（新規の場合）";
    const textureInput = document.createElement("input");
    textureInput.className = "discovery-texture";
    textureInput.type = "text";
    textureInput.placeholder = "バリエーション・触感（任意）";
    const syncRegistrationFields = () => {
      const isVariant = kind.value === "variant";
      const isSeries = kind.value === "series";
      parentInput.hidden = !isVariant;
      parentNameInput.hidden = !isVariant && !isSeries;
      textureInput.hidden = !isVariant;
      codeInput.placeholder = isSeries ? "親シリーズコード（例：A089）" : (isVariant ? "個別商品コード（例：A089-1）" : "単品コード（例：A039）");
      if (isVariant && !parentInput.value && codeInput.value.includes("-")) parentInput.value = codeInput.value.split("-")[0];
    };
    kind.addEventListener("change", syncRegistrationFields);
    syncRegistrationFields();
    const target = document.createElement("select");
    target.className = "discovery-target";
    const blank = document.createElement("option");
    blank.value = "";
    blank.textContent = "既存商品へ割り当て";
    target.append(blank);
    for (const candidate of candidates) {
      const option = document.createElement("option");
      option.value = candidate.code;
      option.textContent = candidate.code + " · " + candidate.name;
      if (candidate.code === item.code) option.selected = true;
      target.append(option);
    }
    const applyImageLabel = document.createElement("label");
    applyImageLabel.className = "discovery-image-option";
    const applyImage = document.createElement("input");
    applyImage.type = "checkbox";
    applyImage.checked = Boolean(item.imageUrl && MellojoyThumbnailUtils.isOfficialImageUrl(item.imageUrl));
    applyImage.disabled = !item.imageUrl || !MellojoyThumbnailUtils.isOfficialImageUrl(item.imageUrl);
    applyImageLabel.append(applyImage, document.createTextNode("検出画像も割り当てる"));
    const linkButton = document.createElement("button");
    linkButton.type = "button";
    linkButton.textContent = "既存商品に割り当て";
    linkButton.disabled = item.resolution === "linked";
    linkButton.addEventListener("click", async () => {
      if (!target.value) { alert("割り当て先の商品を選択してください。"); return; }
      const latest = await chrome.storage.local.get(["candidates", "discoveredProducts"]);
      const selected = (latest.candidates || []).find(candidate => candidate.code === target.value);
      if (!selected) { alert("割り当て先の商品が見つかりません。"); return; }
      const updatedCandidates = (latest.candidates || []).map(candidate =>
        candidate.code === target.value && applyImage.checked && item.imageUrl && MellojoyThumbnailUtils.isOfficialImageUrl(item.imageUrl)
          ? MellojoyThumbnailUtils.applyManual(candidate, { url: item.imageUrl, title: item.name, sourceCode: item.code })
          : candidate
      );
      const key = discoveryKey(item);
      const updatedDiscoveries = (latest.discoveredProducts || []).filter(discovery => discoveryKey(discovery) !== key);
      const deletedDiscoveries = [...new Set([...(latest.deletedDiscoveries || []), key])].slice(-500);
      await chrome.storage.local.set({ candidates: updatedCandidates, discoveredProducts: updatedDiscoveries, deletedDiscoveries });
      await refreshPopup();
    });
    const register = document.createElement("button");
    register.type = "button";
    register.textContent = "新規商品として登録";
    register.disabled = !item.code || candidates.some(candidate => candidate.code === item.code) || item.resolution === "registered";
    register.addEventListener("click", async () => {
      const code = codeInput.value.trim().toUpperCase();
      const name = nameInput.value.trim();
      const parentCode = parentInput.value.trim().toUpperCase();
      const parentName = parentNameInput.value.trim();
      if (!CODE_PATTERN.test(code)) { alert("商品コードは A089 または A089-1 の形式で入力してください。"); return; }
      if (!name) { alert("商品名を入力してください。"); return; }
      const latest = await chrome.storage.local.get(["candidates", "discoveredProducts", "productSeries"]);
      const currentCandidates = latest.candidates || [];
      const series = latest.productSeries || [];
      if (kind.value === "series") {
        if (code.includes("-")) { alert("親シリーズコードには枝番を付けないでください（例：A089）。"); return; }
        if (currentCandidates.some(candidate => candidate.code === code)) { alert("このコードは商品カタログに個別商品として登録済みです。単品と親シリーズを混同しないよう確認してください。"); return; }
        const nextSeries = [...series.filter(entry => entry.code !== code), { code, name, updatedAt: Date.now() }];
        await chrome.storage.local.set({ productSeries: nextSeries });
        await markDiscoveryRegistered(latest.discoveredProducts || [], item, "series-registered");
        await refreshPopup();
        return;
      }
      if (currentCandidates.some(candidate => candidate.code === code)) { alert("同じ個別商品コードは既に登録されています。既存商品への割り当てを選択してください。"); return; }
      let parent = "";
      if (kind.value === "variant") {
        if (!parentCode || code !== parentCode + "-" + code.split("-").at(-1) || !/^\d{1,2}$/.test(code.split("-").at(-1))) {
          alert("派生商品のコードは親シリーズコード＋枝番（例：A089-1）にしてください。"); return;
        }
        if (parentCode.includes("-")) { alert("親シリーズコードに枝番は使用できません。"); return; }
        parent = parentCode;
        if (!series.some(entry => entry.code === parentCode)) {
          const existingChild = currentCandidates.find(candidate => candidate.parentCode === parentCode);
          const existingParent = currentCandidates.find(candidate => candidate.code === parentCode);
          const inferredName = existingChild?.name || existingParent?.name || parentName;
          if (!inferredName) { alert("新しい親シリーズの場合は親シリーズ名も入力してください。"); return; }
          series.push({ code: parentCode, name: inferredName, updatedAt: Date.now(), inferred: !parentName && Boolean(existingChild || existingParent) });
        }
      } else if (code.includes("-")) {
        alert("枝番付きコードは「親シリーズから派生登録」を選択してください。"); return;
      }
      const nextCandidates = [...currentCandidates, {
        code, name, ...(parent ? { parentCode: parent } : {}),
        texture: textureInput.value.trim() || "未分類", status: "未確認",
        enabledForPurchase: false, priority: currentCandidates.length,
        ...(item.imageUrl && MellojoyThumbnailUtils.isOfficialImageUrl(item.imageUrl)
          ? { imageUrl: item.imageUrl, thumbnailSource: "official-discovery" } : {})
      }];
      await chrome.storage.local.set({ candidates: nextCandidates, productSeries: series });
      await markDiscoveryRegistered(latest.discoveredProducts || [], item, "registered");
      await refreshPopup();
    });
    const hold = document.createElement("button");
    hold.type = "button";
    hold.textContent = item.resolution === "hold" ? "保留中" : "保留";
    hold.disabled = item.resolution === "hold";
    hold.addEventListener("click", async () => updateDiscoveryResolution(item, "hold"));
    const ignore = document.createElement("button");
    ignore.type = "button";
    ignore.textContent = item.resolution === "ignored" ? "対象外済み" : "対象外";
    ignore.disabled = item.resolution === "ignored";
    ignore.addEventListener("click", async () => {
      if (!confirm("この検出商品を対象外にしますか？商品カタログや希望順位は変更されません。")) return;
      await updateDiscoveryResolution(item, "ignored");
    });
    const deleteDiscovery = document.createElement("button");
    deleteDiscovery.type = "button";
    deleteDiscovery.textContent = "履歴から削除";
    deleteDiscovery.addEventListener("click", async () => {
      if (!confirm("この検出履歴を削除しますか？同じ商品が再検出されても自動で履歴に戻さないようにします。")) return;
      const key = discoveryKey(item);
      const latest = await chrome.storage.local.get(["discoveredProducts", "deletedDiscoveries"]);
      const next = (latest.discoveredProducts || []).filter(entry => discoveryKey(entry) !== key);
      const tombstones = [...new Set([...(latest.deletedDiscoveries || []), key])].slice(-500);
      await chrome.storage.local.set({ discoveredProducts: next, deletedDiscoveries: tombstones });
      await refreshPopup();
    });
    controls.append(kind, nameInput, codeInput, parentInput, parentNameInput, textureInput, target, applyImageLabel, linkButton, register, hold, ignore, deleteDiscovery);
    row.append(thumb, body, controls);
    $("#discoveredList").append(row);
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
      const latest = await chrome.storage.local.get("candidates");
      const target = (latest.candidates || []).find(candidate => candidate.code === select.value);
      if (!target) { alert("割り当て先の商品が見つかりません。"); return; }
      const updated = latest.candidates.map(candidate =>
        candidate.code === select.value ? MellojoyThumbnailUtils.applyManual(candidate, image) : candidate
      );
      await chrome.storage.local.set({ candidates: updated });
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
  chrome.storage.local.get(["performanceMetrics"]).then(({ performanceMetrics = [] }) => {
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
        "cartSku", "cartQuantity", "cartVerified", "expectedBatchCount", "batchCount", "batchSkus", "skippedCandidates", "cartAddStatus", "cartAddResponseItems", "cartAddError", "detectionToCartMs", "cartProcessMs",
        "pageType", "pageUrl", "productCode", "productName", "productUrl", "stockState",
        "firstSeenAt", "observedAt", "comparisonEvent", "event", "error"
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
function updatePerformanceExportStatus(metrics) {
  const count = $("#performanceMetricCount");
  if (count) count.textContent = "保存済み計測データ " + metrics.length + "件";
}
$("#exportMetricsJson").addEventListener("click", () => downloadPerformanceData("json"));
$("#exportMetricsCsv").addEventListener("click", () => downloadPerformanceData("csv"));
$("#fetchThumbnails").addEventListener("click", fetchOfficialThumbnails);

$("#clearLogs").addEventListener("click", async () => {
  await chrome.storage.local.set({ communicationLogs: [] });
  refreshPopup();
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && (changes.communicationLogs || changes.status || changes.enabled || changes.purchaseSession || changes.detectionOnlyMode || changes.detectionTestRuns)) refreshPopup();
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
  if (!confirm("公式サイトで注文完了画面と注文番号を確認しましたか？")) return;
  const orderNumber = prompt("注文番号を入力してください（不明・未表示なら空欄でOK）", "") || "";
  const { purchaseSession } = await chrome.storage.local.get("purchaseSession");
  if (!purchaseSession || purchaseSession.status !== "checkout-ready") return;
  await chrome.storage.local.set({
    purchaseSession: { ...purchaseSession, status: "completed", orderNumber: orderNumber.trim(), completedAt: Date.now() },
    status: "注文完了を記録済み"
  });
  refreshPopup();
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
  await chrome.storage.local.set({ purchaseSession: { status: "idle" }, status: enabled ? "監視中" : "停止中" });
  refreshPopup();
});

$("#addForm").addEventListener("submit", async event => {
  event.preventDefault();
  const code = $("#productCode").value.trim().toUpperCase();
  if (!CODE_PATTERN.test(code)) {
    $("#productCode").setCustomValidity("A000またはZ000-0形式で入力してください。");
    $("#productCode").reportValidity(); return;
  }
  $("#productCode").setCustomValidity("");
  const { candidates = [] } = await chrome.storage.local.get("candidates");
  if (!candidates.some(item => item.code === code)) {
    candidates.push({ code, name: "名称未登録", texture: "未分類", status: "未確認", enabledForPurchase: false, priority: candidates.length });
    await chrome.storage.local.set({ candidates });
  }
  $("#productCode").value = ""; refreshPopup();
});
refreshPopup();