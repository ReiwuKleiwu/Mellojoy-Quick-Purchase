// Plays the wake-up alarm in a loop. Controlled only by the background worker.
(() => {
  "use strict";
  const bytes = globalThis.MellojoyWakeAlarmUtils.buildAlarmWav();
  const audio = new Audio(URL.createObjectURL(new Blob([bytes], { type: "audio/wav" })));
  audio.loop = true;
  let lastError = "";

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.target !== "wake-alarm-offscreen" || sender?.id !== chrome.runtime.id) return false;
    if (message.type === "PLAY") {
      audio.volume = Math.min(1, Math.max(0.1, Number(message.volume) / 100 || 1));
      audio.currentTime = 0;
      audio.play().then(() => { lastError = ""; sendResponse({ ok: true, playing: true }); })
        .catch(error => { lastError = String(error?.name || error); sendResponse({ ok: false, reason: lastError }); });
      return true;
    }
    if (message.type === "STOP") {
      audio.pause();
      audio.currentTime = 0;
      sendResponse({ ok: true, playing: false });
      return false;
    }
    if (message.type === "STATUS") {
      sendResponse({ ok: true, playing: !audio.paused, volume: audio.volume, lastError });
      return false;
    }
    return false;
  });
})();
