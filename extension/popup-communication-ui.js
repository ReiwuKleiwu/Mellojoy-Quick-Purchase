(() => {
  function renderCommunication({ document, logs }) {
    const panel = document.querySelector("#communicationLog");
    const summary = document.querySelector("#communicationSummary");
    if (!panel || !summary) return;
    panel.replaceChildren();
    const entries = Array.isArray(logs) ? logs : [];
    const recent = entries.slice(-30).reverse();
    if (!recent.length) {
      const empty = document.createElement("p");
      empty.textContent = "監視開始後、送受信ログがここに表示されます。";
      panel.append(empty);
      summary.textContent = "通信待機中";
      return;
    }
    const latest = recent[0];
    const roundTrips = entries.filter(item => item.direction === "応答" && Number.isFinite(item.ms)).slice(-10);
    const average = roundTrips.length
      ? Math.round(roundTrips.reduce((sum, item) => sum + item.ms, 0) / roundTrips.length)
      : null;
    summary.textContent = "最終通信 " + new Date(latest.at).toLocaleTimeString("ja-JP") +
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
  globalThis.MellojoyPopupCommunicationUI = Object.freeze({ renderCommunication });
})();