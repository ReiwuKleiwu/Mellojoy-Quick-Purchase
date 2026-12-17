(() => {
  let mutationQueue = Promise.resolve();
  function enqueueMutation(operation) {
    const task = mutationQueue.catch(() => {}).then(operation);
    mutationQueue = task.catch(() => {});
    return task;
  }
  function assertStorage(storage) {
    if (!storage || typeof storage.get !== "function" || typeof storage.set !== "function") {
      throw new TypeError("Updating series needs a Chrome storage adapter");
    }
  }
  function renameSeries(args) {
    return enqueueMutation(async () => {
      const { storage, entry, name, now = Date.now, refreshPopup } = args || {};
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
    });
  }
  function removeSeries(args) {
    return enqueueMutation(async () => {
      const { storage, entry, refreshPopup } = args || {};
      assertStorage(storage);
      const latest = await storage.get("productSeries");
      const current = Array.isArray(latest.productSeries) ? latest.productSeries : [];
      const updated = current.filter(item => item.code !== entry?.code);
      const removedCount = current.length - updated.length;
      if (removedCount) await storage.set({ productSeries: updated });
      if (typeof refreshPopup === "function") await refreshPopup();
      return { ok: true, removedCount };
    });
  }
  globalThis.MellojoyPopupSeriesStorageUtils = Object.freeze({ renameSeries, removeSeries });
})();
