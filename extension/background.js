const DEFAULTS = {
  enabled: false, monitorStart: "11:55", replenishTime: "12:00",
  lastDetections: {}, discoveredProducts: [], purchaseSession: { status: "idle" }, status: "停止中"
};
function japanClock() {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
}
async function notify(title, message) {
  try { await chrome.notifications.create({ type: "basic", iconUrl: "icon.svg", title, message }); } catch {}
}
chrome.runtime.onInstalled.addListener(async () => {
  const current = await chrome.storage.local.get([...Object.keys(DEFAULTS), "candidates", "candidatesSeeded"]);
  const missing = {};
  for (const [key, value] of Object.entries(DEFAULTS)) if (current[key] === undefined) missing[key] = value;
  if (Object.keys(missing).length) await chrome.storage.local.set(missing);
  if (!current.candidatesSeeded) {
    const response = await fetch(chrome.runtime.getURL("catalog.json"));
    const seed = await response.json();
    await chrome.storage.local.set({ candidates: current.candidates?.length ? current.candidates : seed, candidatesSeeded: true });
  }
  chrome.alarms.create("mellojoy-minute-check", { periodInMinutes: 1 });
});
chrome.alarms.onAlarm.addListener(async alarm => {
  if (alarm.name !== "mellojoy-minute-check") return;
  const { enabled, monitorStart, status } = await chrome.storage.local.get(["enabled", "monitorStart", "status"]);
  if (!enabled || japanClock() < monitorStart || status === "監視中") return;
  await chrome.storage.local.set({ status: "監視中" });
  await notify("Mellojoy監視を開始", "日本公式ショップの商品出現を監視します。");
});
async function handleDetections(message, sender) {
  const state = await chrome.storage.local.get(["enabled", "monitorStart", "lastDetections", "candidates", "discoveredProducts", "purchaseSession"]);
  const { enabled, monitorStart, candidates = [], lastDetections = {}, discoveredProducts = [], purchaseSession = { status: "idle" } } = state;
  if (!enabled || japanClock() < monitorStart) return;
  const registered = new Set(candidates.map(item => item.code));
  const discoveries = [...discoveredProducts];
  let changed = false;
  for (const item of message.items.filter(item => !registered.has(item.code))) {
    const index = discoveries.findIndex(old => old.code === item.code && old.url === item.url);
    if (index < 0) { discoveries.unshift({ ...item, firstSeenAt: Date.now(), lastSeenAt: Date.now() }); changed = true; }
    else if (discoveries[index].state !== item.state) { discoveries[index] = { ...discoveries[index], ...item, lastSeenAt: Date.now() }; changed = true; }
  }
  if (changed) await chrome.storage.local.set({ discoveredProducts: discoveries.slice(0, 200) });
  const relevant = message.items.filter(item => registered.has(item.code));
  const fresh = relevant.filter(item => !lastDetections[item.code] || lastDetections[item.code].url !== item.url || lastDetections[item.code].state !== item.state);
  if (fresh.length) {
    const next = { ...lastDetections };
    for (const item of fresh) next[item.code] = { url: item.url, seenAt: Date.now(), available: item.available, state: item.state };
    await chrome.storage.local.set({ lastDetections: next });
    await notify(fresh.some(item => item.state === "available") ? "Mellojoy 商品を検知" : "Mellojoy 商品ページを検知", fresh.slice(0, 3).map(item => item.code + " " + item.name).join("\n"));
  }
  if (purchaseSession.status !== "idle" || !sender.tab?.id) return;
  const pages = relevant.filter(item => item.isProductPage && item.state === "available");
  if (!pages.length) return;
  const eligible = candidates.filter(item => item.enabledForPurchase === true && item.status === "確認済み")
    .sort((a, b) => (a.priority ?? 9999) - (b.priority ?? 9999));
  const match = pages.map(page => ({
    page,
    candidate: eligible.find(item =>
      item.code === page.code ||
      (item.parentCode === page.code && Boolean(item.variantName))
    )
  })).find(x => x.candidate);
  if (!match) return;
  const session = { status: "adding-to-cart", code: match.candidate.code, name: match.candidate.name, url: match.page.url, tabId: sender.tab.id, startedAt: Date.now() };
  await chrome.storage.local.set({ purchaseSession: session, status: "購入処理中" });
  try {
    await chrome.tabs.sendMessage(sender.tab.id, { type: "START_PURCHASE", candidate: match.candidate, detected: match.page });
  } catch {
    await chrome.storage.local.set({ purchaseSession: { ...session, status: "error", reason: "商品ページとの通信に失敗" }, status: "要確認" });
    await notify("購入処理を開始できません", "商品ページを開き直して監視状態を確認してください。");
  }
}
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "PRODUCT_DETECTIONS") handleDetections(message, sender).catch(error => console.error("Mellojoy detection error", error));
  if (message?.type === "PURCHASE_RESULT") {
    (async () => {
      const { purchaseSession } = await chrome.storage.local.get("purchaseSession");
      if (!purchaseSession || purchaseSession.tabId !== sender.tab?.id) return;
      const next = { ...purchaseSession, status: message.status, updatedAt: Date.now(), reason: message.reason || "" };
      const nextStatus = message.status === "cart-added" ? "checkout-opening" : message.status;
      await chrome.storage.local.set({
        purchaseSession: { ...next, status: nextStatus },
        status: message.status === "checkout-ready" ? "チェックアウトで確認待ち" :
          message.status === "cart-added" ? "チェックアウトへ移動中" : "購入処理を要確認"
      });
      if (message.status === "cart-added") {
        try { await chrome.tabs.sendMessage(sender.tab.id, { type: "GO_TO_CHECKOUT" }); }
        catch { await chrome.tabs.update(sender.tab.id, { url: "https://www.mellojoyjapan.com/checkout" }); }
      } else if (message.status === "checkout-ready") {
        await notify("チェックアウト画面を開きました", "商品・数量・配送先・支払い方法を確認し、注文確定はご自身で行ってください。");
      } else await notify("購入処理を停止しました", message.reason || "商品状態を確認できませんでした。");
    })();
  }
  if (message?.type === "GET_STATE") { chrome.storage.local.get(null).then(sendResponse); return true; }
});