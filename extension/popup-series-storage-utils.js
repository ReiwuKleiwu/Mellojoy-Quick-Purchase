(() => {
  function assertStorage(storage) {
    if (!storage || typeof storage.get !== "function" || typeof storage.set !== "function") {
      throw new TypeError("シリーズ更新にはChrome Storage adapterが必要です");
    }
  }
  async function renameSeries({ storage, entry, name, now = Date.now, refreshPopup }) {
    assertStorage(storage);
    const latest = await storage.get("productSeries");
    const current = Array.isArray(latest.productSeries) ? latest.productSeries : [];
    const updatedAt = now();
    const updated = current.some(item => item.code === entry?.code)
      ? current.map(item => item.code === entry.code ? { ...item, name, updatedAt } : item)
      : [...current, { code: entry?.code, name, updatedAt }];
    await storage.set({ productSeries: updated });
    if (typeof refreshPopup === "function") await refreshPopup();
    return { ok: true, updatedCount: 1 };
  }
  async function removeSeries({ storage, entry, refreshPopup }) {
    assertStorage(storage);
    const latest = await storage.get("productSeries");
    const current = Array.isArray(latest.productSeries) ? latest.productSeries : [];
    const updated = current.filter(item => item.code !== entry?.code);
    const removedCount = current.length - updated.length;
    if (removedCount) await storage.set({ productSeries: updated });
    if (typeof refreshPopup === "function") await refreshPopup();
    return { ok: true, removedCount };
  }
  globalThis.MellojoyPopupSeriesStorageUtils = Object.freeze({ renameSeries, removeSeries });
})();
