(() => {
  let mutationQueue = Promise.resolve();
  function enqueueMutation(operation) {
    const task = mutationQueue.catch(() => {}).then(operation);
    mutationQueue = task.catch(() => {});
    return task;
  }
  function discoveryKey(item) {
    return String(item?.code || "") + "|" + String(item?.url || "");
  }
  function removeDiscovery(args) {
    return enqueueMutation(async () => {
      const { storage, item } = args || {};
      if (!storage || typeof storage.get !== "function" || typeof storage.set !== "function") {
        throw new TypeError("Updating discoveries needs a Chrome storage adapter");
      }
      const key = discoveryKey(item);
      const latest = await storage.get(["discoveredProducts", "deletedDiscoveries"]);
      const discoveries = Array.isArray(latest.discoveredProducts) ? latest.discoveredProducts : [];
      const deletedDiscoveries = Array.isArray(latest.deletedDiscoveries) ? latest.deletedDiscoveries : [];
      const updated = discoveries.filter(discovery => discoveryKey(discovery) !== key);
      const tombstones = [...new Set([...deletedDiscoveries, key])].slice(-500);
      await storage.set({ discoveredProducts: updated, deletedDiscoveries: tombstones });
      return { ok: true, removedCount: discoveries.length - updated.length };
    });
  }
  function updateResolution(args) {
    return enqueueMutation(async () => {
      const { storage, item, resolution, now = Date.now } = args || {};
      if (!storage || typeof storage.get !== "function" || typeof storage.set !== "function") {
        throw new TypeError("Updating discoveries needs a Chrome storage adapter");
      }
      const latest = await storage.get("discoveredProducts");
      const discoveries = Array.isArray(latest.discoveredProducts) ? latest.discoveredProducts : [];
      let updatedCount = 0;
      const updated = discoveries.map(discovery => {
        if (discovery.code !== item?.code || discovery.url !== item?.url) return discovery;
        updatedCount += 1;
        return { ...discovery, resolution, resolvedAt: now() };
      });
      if (!updatedCount) return { ok: true, updatedCount: 0 };
      await storage.set({ discoveredProducts: updated });
      return { ok: true, updatedCount };
    });
  }
  globalThis.MellojoyPopupDiscoveryStorageUtils = Object.freeze({
    discoveryKey, removeDiscovery, updateResolution
  });
})();
