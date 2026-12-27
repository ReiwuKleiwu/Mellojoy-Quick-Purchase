// Local database for checkout recordings (IndexedDB of the extension; never uploaded, not part of the
// full backup). Used by the background worker (writing) and the Control room (export, delete).
(() => {
  "use strict";
  const DB_NAME = "mellojoy-checkout-recorder";
  const MAX_RECORDINGS = 8, MAX_RECORDING_BYTES = 60 * 1024 * 1024;
  const SETTING_KEY = "checkoutRecorderEnabled";
  let opened = null;
  function open() {
    opened ||= new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore("recordings", { keyPath: "id" });
        request.result.createObjectStore("entries", { autoIncrement: true }).createIndex("recordingId", "recordingId");
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => { opened = null; reject(request.error); };
    });
    return opened;
  }
  async function run(mode, work) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(["recordings", "entries"], mode);
      let result;
      transaction.oncomplete = () => resolve(result?.result);
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
      result = work(transaction.objectStore("recordings"), transaction.objectStore("entries"));
    });
  }
  const list = async () => ((await run("readonly", recordings => recordings.getAll())) || []).sort((a, b) => b.startedAt - a.startedAt);
  const entriesOf = id => run("readonly", (_recordings, entries) => entries.index("recordingId").getAll(id));
  function remove(id) {
    return run("readwrite", (recordings, entries) => {
      recordings.delete(id);
      const cursor = entries.index("recordingId").openKeyCursor(id);
      cursor.onsuccess = () => { if (cursor.result) { entries.delete(cursor.result.primaryKey); cursor.result.continue(); } };
    });
  }
  async function create(recording) {
    await run("readwrite", recordings => recordings.put({ entries: 0, snapshots: 0, bytes: 0, ...recording }));
    for (const old of (await list()).slice(MAX_RECORDINGS)) await remove(old.id);
  }
  // Pages are only stored up to the size limit; the event list always continues.
  async function add(id, entry) {
    return run("readwrite", (recordings, entries) => {
      const read = recordings.get(id);
      read.onsuccess = () => {
        const recording = read.result;
        if (!recording) return;
        let stored = entry;
        const size = JSON.stringify(entry).length;
        if (entry.html && recording.bytes + size > MAX_RECORDING_BYTES) stored = { ...entry, html: "", htmlSkipped: "size limit" };
        entries.add({ ...stored, recordingId: id });
        recordings.put({ ...recording, entries: recording.entries + 1, snapshots: recording.snapshots + (stored.html ? 1 : 0),
          bytes: recording.bytes + (stored === entry ? size : 500), lastEntryAt: entry.at });
      };
    });
  }
  async function exportRecording(id) {
    const recording = (await list()).find(item => item.id === id);
    if (!recording) return null;
    const entries = (await entriesOf(id)).map(({ recordingId, ...entry }) => entry);
    return { format: "mellojoy-checkout-recording", version: 1, exportedAt: Date.now(), recording,
      events: entries.map(({ html, ...entry }) => entry),
      pages: entries.filter(entry => entry.html).map(({ at, pageId, url, reason, number, html }) => ({ at, pageId, url, reason, number, html })) };
  }
  globalThis.MellojoyCheckoutRecorderStore = Object.freeze({ SETTING_KEY, list, create, add, remove, exportRecording });
})();
