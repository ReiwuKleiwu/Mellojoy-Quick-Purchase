const $ = selector => document.querySelector(selector);
const CODE_PATTERN = /^(A\d{3}|Z\d{3}(?:-\d{1,2})?)$/i;

async function ensureSeedCatalog() {
  const state = await chrome.storage.local.get(["candidatesSeeded", "candidates"]);
  if (state.candidatesSeeded) return;
  const response = await fetch(chrome.runtime.getURL("catalog.json"));
  const seed = await response.json();
  const existing = state.candidates || [];
  const merged = [...seed, ...existing.filter(item => !seed.some(seedItem => seedItem.code === item.code))];
  await chrome.storage.local.set({ candidates: merged, candidatesSeeded: true });
}

async function load() {
  await ensureSeedCatalog();
  const state = await chrome.storage.local.get(["enabled", "status", "candidates", "discoveredProducts"]);
  const candidates = state.candidates || [];
  const discoveries = state.discoveredProducts || [];
  $("#statusText").textContent = state.enabled ? (state.status || "監視準備中") : "停止中";
  $("#statusDetail").textContent = state.enabled
    ? "11:55から監視準備。商品情報収集より購入監視を優先します。"
    : "開始すると日本公式ショップの商品出現を監視します。";
  $("#statusDot").classList.toggle("on", Boolean(state.enabled));
  $("#toggleMonitor").textContent = state.enabled ? "監視を停止" : "監視を開始";
  $("#candidateCount").textContent = candidates.length + "件";
  $("#candidateList").replaceChildren();
  for (const item of candidates) {
    const row = document.createElement("div");
    row.className = "candidate";
    const label = document.createElement("div");
    label.textContent = item.code + " · " + item.name;
    const detail = document.createElement("small");
    detail.textContent = item.texture + " ／ " + item.status;
    label.append(detail);
    const remove = document.createElement("button");
    remove.className = "remove";
    remove.type = "button";
    remove.textContent = "×";
    remove.title = "候補から削除";
    remove.addEventListener("click", async () => {
      const latest = await chrome.storage.local.get("candidates");
      await chrome.storage.local.set({ candidates: (latest.candidates || []).filter(x => x.code !== item.code) });
      load();
    });
    row.append(label, remove);
    $("#candidateList").append(row);
  }
  $("#discoveryCount").textContent = discoveries.length + "件";
  $("#discoveredList").replaceChildren();
  for (const item of discoveries.slice(0, 12)) {
    const row = document.createElement("div");
    row.className = "candidate";
    const link = document.createElement("a");
    link.className = "discovery-link";
    link.href = item.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = item.code + " · " + item.name;
    const detail = document.createElement("small");
    detail.className = "discovery-state";
    detail.textContent = item.state === "available" ? "在庫あり表示を検知" :
      item.state === "sold-out" ? "売り切れ表示を検知" : "在庫状態は未判定";
    link.append(detail);
    row.append(link);
    $("#discoveredList").append(row);
  }
}

$("#toggleMonitor").addEventListener("click", async () => {
  const { enabled } = await chrome.storage.local.get("enabled");
  const nextEnabled = !enabled;
  await chrome.storage.local.set({ enabled: nextEnabled, status: nextEnabled ? "監視準備中" : "停止中" });
  if (nextEnabled) {
    const tabs = await chrome.tabs.query({ url: "https://www.mellojoyjapan.com/collections/*" });
    if (!tabs.length) {
      await chrome.tabs.create({ url: "https://www.mellojoyjapan.com/collections/all" });
    }
  }
  load();
});

$("#addForm").addEventListener("submit", async event => {
  event.preventDefault();
  const code = $("#productCode").value.trim().toUpperCase();
  if (!CODE_PATTERN.test(code)) {
    $("#productCode").setCustomValidity("A000またはZ000-0形式で入力してください。");
    $("#productCode").reportValidity();
    return;
  }
  $("#productCode").setCustomValidity("");
  const { candidates = [] } = await chrome.storage.local.get("candidates");
  if (!candidates.some(item => item.code === code)) {
    candidates.push({ code, name: "名称未登録", texture: "未分類", status: "未確認", enabledForPurchase: false });
    await chrome.storage.local.set({ candidates });
  }
  $("#productCode").value = "";
  load();
});

load();