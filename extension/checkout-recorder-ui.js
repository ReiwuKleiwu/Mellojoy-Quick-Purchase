// Control room: switch, start, export and delete checkout recordings.
(() => {
  const find = id => document.getElementById(id);
  if (!find("checkoutRecorderEnabled")) return;
  const store = globalThis.MellojoyCheckoutRecorderStore;
  const control = action => chrome.runtime.sendMessage({ type: "CHECKOUT_RECORDER_CONTROL", action });
  const time = at => new Date(at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
  const sampleControl = action => chrome.runtime.sendMessage({ type: "CHECKOUT_SAMPLE_CONTROL", action });
  async function renderSample() {
    const { checkoutSampleEnabled } = await chrome.storage.local.get("checkoutSampleEnabled");
    const result = await sampleControl("status").catch(() => null), sample = result?.sample || {};
    const product = sample.product?.code || sample.product?.handle || "";
    find("checkoutSampleEnabled").checked = checkoutSampleEnabled !== false;
    find("repeatCheckoutSample").disabled = !["done", "failed"].includes(sample.status);
    find("checkoutSampleStatus").textContent = sample.status === "done"
      ? "Sample: recorded with " + product + " on " + time(sample.finishedAt) + " (reached: " + sample.reached + ")."
      : result?.incognitoAllowed === false ? "Sample: NOT READY. Turn on \"Allow in Incognito\" in the extension's details."
      : sample.status === "running" ? "Sample: recording with " + product + "."
      : sample.status === "failed" ? "Sample: not recorded yet. Last try: " + sample.reason
      : "Sample: ready. Waits for an available product during the next armed run.";
  }
  async function render(note = "") {
    await renderSample().catch(() => {});
    const { [store.SETTING_KEY]: enabled } = await chrome.storage.local.get(store.SETTING_KEY);
    const [recordings, state] = await Promise.all([store.list(), control("status").catch(() => null)]);
    find("checkoutRecorderEnabled").checked = enabled !== false;
    const select = find("checkoutRecordingList"), selected = select.value;
    select.replaceChildren(...recordings.map(item => new Option(time(item.startedAt) + (item.trigger === "sample" ? " · sample · " : " · ") + item.snapshots + " pages, " +
      item.entries + " events, " + (item.bytes / 1048576).toFixed(1) + " MB", item.id)));
    if (recordings.some(item => item.id === selected)) select.value = selected;
    for (const id of ["checkoutRecordingList", "exportCheckoutRecording", "deleteCheckoutRecording"]) find(id).disabled = !recordings.length;
    find("startCheckoutRecording").disabled = state?.active === true;
    find("stopCheckoutRecording").disabled = state?.active !== true;
    find("checkoutRecorderStatus").textContent = note || (state?.active ? "Recording since " + time(state.startedAt) + "." :
      recordings.length ? recordings.length + " recording(s) on this PC." : "No recordings yet.");
  }
  const guarded = work => async () => { try { await render(await work() || ""); } catch (error) { await render("Failed: " + String(error?.message || error)).catch(() => {}); } };
  find("checkoutRecorderEnabled").addEventListener("change", guarded(() =>
    chrome.storage.local.set({ [store.SETTING_KEY]: find("checkoutRecorderEnabled").checked })));
  find("checkoutSampleEnabled").addEventListener("change", guarded(() =>
    chrome.storage.local.set({ checkoutSampleEnabled: find("checkoutSampleEnabled").checked })));
  find("repeatCheckoutSample").addEventListener("click", guarded(async () => { await sampleControl("again"); }));
  find("startCheckoutRecording").addEventListener("click", guarded(async () => {
    const result = await control("start");
    return result?.ok ? "" : result?.reason || "The recording could not be started.";
  }));
  find("stopCheckoutRecording").addEventListener("click", guarded(async () => { await control("stop"); }));
  find("exportCheckoutRecording").addEventListener("click", guarded(async () => {
    const data = await store.exportRecording(find("checkoutRecordingList").value);
    if (!data) return "Recording not found.";
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = data.recording.id + ".json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return "Exported. Look through the file before you share it.";
  }));
  find("deleteCheckoutRecording").addEventListener("click", guarded(async () => {
    if (await globalThis.MellojoyDialog.confirm("Delete this recording? This cannot be undone.", "Delete recording", true)) await store.remove(find("checkoutRecordingList").value);
  }));
  window.addEventListener("hashchange", () => render().catch(() => {}));
  render().catch(() => {});
})();
