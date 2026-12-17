(() => {
  let mutationQueue = Promise.resolve();
  function enqueueMutation(operation) {
    const task = mutationQueue.catch(() => {}).then(operation);
    mutationQueue = task.catch(() => {});
    return task;
  }
  function assignImage(args) {
    return enqueueMutation(async () => {
      const { storage, image, code, thumbnailUtils, onMissingTarget, refreshPopup } = args || {};
      if (!storage || typeof storage.get !== "function" || typeof storage.set !== "function") {
        throw new TypeError("Assigning images needs a Chrome storage adapter");
      }
      if (!image?.url || typeof thumbnailUtils?.isOfficialImageUrl !== "function" ||
          !thumbnailUtils.isOfficialImageUrl(image.url)) {
        return { ok: false, reason: "unofficial-image" };
      }
      const latest = await storage.get(["candidates", "imageLibrary"]);
      const candidates = Array.isArray(latest.candidates) ? latest.candidates : [];
      const target = candidates.find(candidate => candidate.code === code);
      if (!target) {
        if (typeof onMissingTarget === "function") onMissingTarget();
        return { ok: false, reason: "target-not-found" };
      }
      const updatedCandidates = candidates.map(candidate =>
        candidate.code === code ? thumbnailUtils.applyManual(candidate, image) : candidate
      );
      const imageLibrary = thumbnailUtils.pruneAssignedImages(
        Array.isArray(latest.imageLibrary) ? latest.imageLibrary : [],
        updatedCandidates
      );
      await storage.set({ candidates: updatedCandidates, imageLibrary });
      if (typeof refreshPopup === "function") await refreshPopup();
      return { ok: true };
    });
  }
  globalThis.MellojoyPopupImageLibraryStorageUtils = Object.freeze({ assignImage });
})();
