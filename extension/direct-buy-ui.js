// Control room: switch for direct buy (off by default).
(() => {
  const input = document.getElementById("directBuyEnabled"), status = document.getElementById("directBuyStatus");
  if (!input) return;
  async function render(note = "") {
    const { directBuyEnabled } = await chrome.storage.local.get("directBuyEnabled");
    input.checked = directBuyEnabled === true;
    status.textContent = note || (input.checked ? "On: the next purchase skips the cart check." : "Off: the cart is checked before checkout.");
  }
  input.addEventListener("change", async () => {
    try {
      await chrome.storage.local.set({ directBuyEnabled: input.checked });
      await render();
    } catch (error) { await render("Not saved: " + String(error?.message || error)).catch(() => {}); }
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.directBuyEnabled) render().catch(() => {});
  });
  render().catch(() => {});
})();
