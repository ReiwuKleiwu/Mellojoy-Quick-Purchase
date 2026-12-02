const DEFAULTS = {
  enabled: false, monitorStart: "11:55", replenishTime: "12:00",
  lastDetections: {}, discoveredProducts: [], purchaseSession: { status: "idle" }, prioritySlots: ["", "", ""], communicationLogs: [], lastAutoStartDate: "", status: "停止中"
};
function japanDate() { return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()); }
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
chrome.runtime.onStartup.addListener(() => chrome.alarms.create("mellojoy-minute-check", { periodInMinutes: 1 }));
let communicationLogQueue = Promise.resolve();
function addCommunicationLog(entry) {
  communicationLogQueue = communicationLogQueue.then(async () => {
    const { communicationLogs = [] } = await chrome.storage.local.get("communicationLogs");
    communicationLogs.push({ ...entry, at: Date.now() });
    await chrome.storage.local.set({ communicationLogs: communicationLogs.slice(-100) });
  });
  return communicationLogQueue;
}
chrome.alarms.onAlarm.addListener(async alarm => {
  if (alarm.name !== "mellojoy-minute-check") return;
  const { enabled, monitorStart, lastAutoStartDate } = await chrome.storage.local.get(["enabled", "monitorStart", "lastAutoStartDate"]);
  const today = japanDate();
  if (!enabled || japanClock() < monitorStart || lastAutoStartDate === today) return;
  await chrome.storage.local.set({ status: "監視中", lastAutoStartDate: today });
  const tabs = await chrome.tabs.query({ url: "https://www.mellojoyjapan.com/collections/*" });
  if (!tabs.length) await chrome.tabs.create({ url: "https://www.mellojoyjapan.com/collections/all" });
  await notify("Mellojoy監視を自動開始", "11:55になったため、日本公式ショップの監視を開始しました。");
});
async function handleDetections(message, sender) {
  const state = await chrome.storage.local.get(["enabled", "monitorStart", "lastDetections", "candidates", "discoveredProducts", "purchaseSession", "prioritySlots"]);
  const { enabled, monitorStart, candidates = [], lastDetections = {}, discoveredProducts = [], purchaseSession = { status: "idle" }, prioritySlots = [] } = state;
  if (!enabled || japanClock() < monitorStart) return;
  const registered = new Set(candidates.map(item => item.code));
  const discoveries = [...discoveredProducts];
  const imageByCode = new Map(message.items.filter(item => item.imageUrl).map(item => [item.code, item.imageUrl]));
  const imageByParent = new Map(message.items.filter(item => item.imageUrl).map(item => [item.code, item.imageUrl]));
  const variantNameByCode = new Map(message.items.filter(item => item.variantName).map(item => [item.code, item.variantName]));
  const enrichedCandidates = candidates.map(item => {
    const imageUrl = imageByCode.get(item.code) || imageByParent.get(item.parentCode) || item.imageUrl;
    const variantName = item.variantName || variantNameByCode.get(item.code) || "";
    return (imageUrl && imageUrl !== item.imageUrl) || (variantName && variantName !== item.variantName)
      ? { ...item, imageUrl, variantName } : item;
  });
  if (enrichedCandidates.some((item, index) => item !== candidates[index])) {
    chrome.storage.local.set({ candidates: enrichedCandidates }).catch(() => {});
  }
  let changed = false;
  for (const item of message.items.filter(item => !registered.has(item.code))) {
    const index = discoveries.findIndex(old => old.code === item.code && old.url === item.url);
    if (index < 0) { discoveries.unshift({ ...item, firstSeenAt: Date.now(), lastSeenAt: Date.now() }); changed = true; }
    else if (discoveries[index].state !== item.state) { discoveries[index] = { ...discoveries[index], ...item, lastSeenAt: Date.now() }; changed = true; }
  }
  // Discovery bookkeeping is deliberately fire-and-forget; it must not delay purchase routing.
  if (changed) chrome.storage.local.set({ discoveredProducts: discoveries.slice(0, 200) }).catch(() => {});
  const relevant = message.items.filter(item => registered.has(item.code));
  const fresh = relevant.filter(item => !lastDetections[item.code] || lastDetections[item.code].url !== item.url || lastDetections[item.code].state !== item.state);
  if (fresh.length) {
    const next = { ...lastDetections };
    for (const item of fresh) next[item.code] = { url: item.url, seenAt: Date.now(), available: item.available, state: item.state };
    await chrome.storage.local.set({ lastDetections: next });
    await notify(fresh.some(item => item.state === "available") ? "Mellojoy 商品を検知" : "Mellojoy 商品ページを検知", fresh.slice(0, 3).map(item => item.code + " " + item.name).join("\n"));
  }
  if (!sender.tab?.id) return;
  const selectedCodes = prioritySlots.map(slot => typeof slot === "string" ? slot : slot?.variantCode).filter(Boolean);
  const hasPrioritySelection = prioritySlots.some(slot => typeof slot === "string" ? Boolean(slot) : Boolean(slot?.groupCode));
  const eligible = candidates.map((item, index) => ({ ...item, __registrationOrder: index }))
    .filter(item => item.enabledForPurchase === true && item.status === "確認済み" &&
      (!hasPrioritySelection || selectedCodes.includes(item.code)))
    .sort((a, b) => {
      const ai = selectedCodes.indexOf(a.code), bi = selectedCodes.indexOf(b.code);
      const ar = ai >= 0 ? ai : 1000 + (a.priority ?? a.__registrationOrder);
      const br = bi >= 0 ? bi : 1000 + (b.priority ?? b.__registrationOrder);
      return ar - br;
    });

  const candidateFor = page => eligible.find(item =>
    item.code === page.code ||
    (item.parentCode === page.code && Boolean(item.variantName))
  );

  // When a listing card is detected, open its official product page first.
  if (purchaseSession.status === "opening-product" && purchaseSession.tabId === sender.tab.id) {
    const candidate = candidates.find(item => item.code === purchaseSession.code);
    const productPage = relevant.find(item => item.isProductPage && item.state === "available" &&
      (item.code === candidate?.code || item.code === candidate?.parentCode));
    if (!candidate || !candidate.enabledForPurchase || candidate.status !== "確認済み") return;
    if (!productPage) return;
    const session = { ...purchaseSession, status: "adding-to-cart", url: productPage.url };
    await chrome.storage.local.set({ purchaseSession: session, status: "購入処理中" });
    try {
      await chrome.tabs.sendMessage(sender.tab.id, { type: "START_PURCHASE", candidate, detected: productPage });
    } catch {
      await chrome.storage.local.set({ purchaseSession: { ...session, status: "error", reason: "商品ページとの通信に失敗" }, status: "要確認" });
      await notify("購入処理を開始できません", "商品ページを開き直して監視状態を確認してください。");
    }
    return;
  }

  if (purchaseSession.status !== "idle") return;
  const availableItems = relevant.filter(item => item.state === "available");
  const matches = availableItems.map(page => ({ page, candidate: candidateFor(page) })).filter(x => x.candidate);
  matches.sort((a, b) => eligible.indexOf(a.candidate) - eligible.indexOf(b.candidate));
  const match = matches[0];
  if (!match) return;
  const session = {
    status: match.page.isProductPage ? "adding-to-cart" : "opening-product",
    code: match.candidate.code, name: match.candidate.name, url: match.page.url,
    tabId: sender.tab.id, startedAt: Date.now()
  };
  await chrome.storage.local.set({ purchaseSession: session, status: match.page.isProductPage ? "購入処理中" : "商品ページへ移動中" });
  try {
    if (match.page.isProductPage) {
      await chrome.tabs.sendMessage(sender.tab.id, { type: "START_PURCHASE", candidate: match.candidate, detected: match.page });
    } else {
      await chrome.tabs.update(sender.tab.id, { url: match.page.url });
    }
  } catch {
    await chrome.storage.local.set({ purchaseSession: { ...session, status: "error", reason: "商品ページを開けませんでした" }, status: "要確認" });
    await notify("商品ページへ移動できません", "日本公式ショップで商品ページを手動で確認してください。");
  }
}
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "PRODUCT_DETECTIONS") {
    const started = Number(message.sentAt) || Date.now();
    addCommunicationLog({ direction: "受信", message: "商品検知データ " + (message.items?.length || 0) + "件" }).catch(() => {});
    handleDetections(message, sender)
      .then(() => {
        const ms = Date.now() - started;
        addCommunicationLog({ direction: "応答", message: "バックグラウンド処理完了", ms }).catch(() => {});
        sendResponse({ ok: true, receivedAt: Date.now(), ms });
      })
      .catch(error => {
        console.error("Mellojoy detection error", error);
        sendResponse({ ok: false });
      });
    return true;
  }
  if (message?.type === "CART_PAGE_LOADED") {
    (async () => {
      const { purchaseSession, candidates = [] } = await chrome.storage.local.get(["purchaseSession", "candidates"]);
      if (!purchaseSession || purchaseSession.status !== "adding-to-cart" || purchaseSession.tabId !== sender.tab?.id) return;
      const candidate = candidates.find(item => item.code === purchaseSession.code);
      const body = String(message.bodyText || "").toLowerCase();
      const hasName = candidate?.name && body.includes(candidate.name.toLowerCase());
      const hasVariant = candidate?.variantName && body.includes(candidate.variantName.toLowerCase());
      const hasCode = body.includes(purchaseSession.code.toLowerCase()) ||
        (candidate?.parentCode && body.includes(candidate.parentCode.toLowerCase()));
      if (!hasName && !(hasVariant && hasCode)) {
        const stopped = { ...purchaseSession, status: "stopped", reason: "カート画面で対象商品を確認できません" };
        await chrome.storage.local.set({ purchaseSession: stopped, status: "購入処理を要確認" });
        await notify("カート内容を確認できません", "誤操作防止のためチェックアウトへ進まず停止しました。");
        return;
      }
      await chrome.storage.local.set({
        purchaseSession: { ...purchaseSession, status: "checkout-opening", updatedAt: Date.now() },
        status: "チェックアウトへ移動中"
      });
      try { await chrome.tabs.sendMessage(sender.tab.id, { type: "GO_TO_CHECKOUT" }); }
      catch { await chrome.tabs.update(sender.tab.id, { url: "https://www.mellojoyjapan.com/checkout" }); }
    })().then(() => sendResponse({ ok: true })).catch(error => {
      console.error("Mellojoy cart verification error", error);
      sendResponse({ ok: false });
    });
    return true;
  }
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
    })().then(() => sendResponse({ ok: true })).catch(error => {
      console.error("Mellojoy purchase result error", error);
      sendResponse({ ok: false });
    });
    return true;
  }
  if (message?.type === "GET_STATE") {
    chrome.storage.local.get(null).then(sendResponse);
    return true;
  }
});