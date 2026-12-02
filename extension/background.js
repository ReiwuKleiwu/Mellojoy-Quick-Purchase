const DEFAULTS = {
  enabled: false,
  monitorStart: "11:55",
  replenishTime: "12:00",
  lastDetections: {},
  status: "停止中"
};

function japanClock() {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).format(new Date());
}

chrome.runtime.onInstalled.addListener(async () => {
  const current = await chrome.storage.local.get(Object.keys(DEFAULTS));
  const missing = {};
  for (const [key, value] of Object.entries(DEFAULTS)) {
    if (current[key] === undefined) missing[key] = value;
  }
  if (Object.keys(missing).length) await chrome.storage.local.set(missing);
  chrome.alarms.create("mellojoy-minute-check", { periodInMinutes: 1 });
});

chrome.alarms.onAlarm.addListener(async alarm => {
  if (alarm.name !== "mellojoy-minute-check") return;
  const { enabled, monitorStart, status } = await chrome.storage.local.get(["enabled", "monitorStart", "status"]);
  if (!enabled || japanClock() < monitorStart || status === "監視中") return;
  await chrome.storage.local.set({ status: "監視中" });
  chrome.notifications.create("mellojoy-monitor-start", {
    type: "basic", iconUrl: "icon.svg", title: "MeloJoy監視を開始",
    message: "日本公式ショップの商品出現を監視します。"
  }).catch(() => {});
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "PRODUCT_DETECTIONS") {
    (async () => {
      const { enabled, monitorStart, lastDetections = {}, candidates = [] } =
        await chrome.storage.local.get(["enabled", "monitorStart", "lastDetections", "candidates"]);
      if (!enabled || japanClock() < monitorStart) return;
      const registered = new Set(candidates.map(item => item.code));
      const relevant = message.items.filter(item => registered.has(item.code));
      const fresh = relevant.filter(item =>
        !lastDetections[item.code] ||
        lastDetections[item.code].url !== item.url ||
        lastDetections[item.code].state !== item.state
      );
      if (fresh.length) {
        const next = { ...lastDetections };
        for (const item of fresh) next[item.code] = {
          url: item.url, seenAt: Date.now(), available: item.available, state: item.state
        };
        await chrome.storage.local.set({ lastDetections: next });
        chrome.notifications.create({
          type: "basic", iconUrl: "icon.svg",
          title: fresh.some(item => item.state === "available") ? "Mellojoy 商品を検知" : "Mellojoy 商品ページを検知",
          message: fresh.slice(0, 3).map(item => item.code + " " + item.name).join("\n")
        }).catch(() => {});
      }
    })();
  }
  if (message?.type === "GET_STATE") {
    chrome.storage.local.get(null).then(sendResponse);
    return true;
  }
});