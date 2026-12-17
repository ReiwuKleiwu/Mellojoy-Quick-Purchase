// Applies the saved theme (System / Light / Dark) before first paint and keeps every open
// extension page in step. The choice is stored in chrome.storage.local as "uiTheme" and cached in
// localStorage so the first paint already uses it.
(() => {
  "use strict";
  const VALID = new Set(["system", "light", "dark"]);
  function apply(value) {
    const theme = VALID.has(value) ? value : "system";
    if (theme === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
    try { localStorage.setItem("uiTheme", theme); } catch {}
    return theme;
  }
  try { apply(localStorage.getItem("uiTheme")); } catch {}
  if (typeof chrome !== "undefined" && chrome.storage?.local) {
    chrome.storage.local.get("uiTheme").then(({ uiTheme }) => apply(uiTheme)).catch(() => {});
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes.uiTheme) apply(changes.uiTheme.newValue);
    });
  }
  globalThis.MellojoyTheme = Object.freeze({
    apply,
    current: () => document.documentElement.dataset.theme || "system",
    save: value => chrome.storage.local.set({ uiTheme: apply(value) })
  });
})();
