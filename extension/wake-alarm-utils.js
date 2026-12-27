// Wake-up alarm: a loud, looping sound on this PC when something needs the user during the
// night-time run (a priority product in stock, checkout open, a stop that needs a look, or
// monitoring that failed). It rings until the user presses "I'm awake" or the time limit ends.
// Pure decisions and the alarm sound, shared by the background worker, the offscreen audio
// document and the extension pages, so they can be tested in Node.
(() => {
  "use strict";
  const SETTINGS_KEY = "wakeAlarmSettings";
  const STATE_KEY = "wakeAlarmState";
  const TRIGGERS = Object.freeze(["inStock", "checkout", "needsYou", "monitor"]);
  const TRIGGER_LABELS = Object.freeze({
    inStock: "Priority product in stock",
    checkout: "Checkout open (you need to pay)",
    needsYou: "Purchase stopped and needs you",
    monitor: "Monitoring failed"
  });
  const DEFAULT_SETTINGS = Object.freeze({
    enabled: true, volume: 100, maxMinutes: 15,
    triggers: Object.freeze({ inStock: true, checkout: true, needsYou: true, monitor: true })
  });
  const TEST_SECONDS = 20;

  function clamp(value, min, max, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(max, Math.max(min, Math.round(number))) : fallback;
  }

  function normalizeSettings(raw) {
    const source = raw && typeof raw === "object" ? raw : {};
    const triggers = {};
    for (const key of TRIGGERS) {
      triggers[key] = typeof source.triggers?.[key] === "boolean" ? source.triggers[key] : DEFAULT_SETTINGS.triggers[key];
    }
    return {
      enabled: typeof source.enabled === "boolean" ? source.enabled : DEFAULT_SETTINGS.enabled,
      volume: clamp(source.volume, 10, 100, DEFAULT_SETTINGS.volume),
      maxMinutes: clamp(source.maxMinutes, 1, 60, DEFAULT_SETTINGS.maxMinutes),
      triggers
    };
  }

  /**
   * Decides whether an event starts the alarm.
   * input: { settings, state, trigger, key, date, now, test }
   * Each key rings at most once per JST day, so an acknowledged alarm does not come back for the
   * same reason; a different reason (e.g. checkout after in-stock) rings again.
   */
  function decideRing(input = {}) {
    const settings = normalizeSettings(input.settings);
    const state = input.state && typeof input.state === "object" ? input.state : {};
    const now = Number(input.now) || Date.now();
    if (input.test === true) return { ring: true, reason: "test", stopAt: now + TEST_SECONDS * 1000 };
    if (!settings.enabled) return { ring: false, reason: "disabled" };
    if (!TRIGGERS.includes(input.trigger)) return { ring: false, reason: "unknown-trigger" };
    if (!settings.triggers[input.trigger]) return { ring: false, reason: "trigger-off" };
    const date = String(input.date || "");
    const key = String(input.key || input.trigger);
    const rung = state.rungDate === date && Array.isArray(state.rungKeys) ? state.rungKeys : [];
    if (rung.includes(key)) return { ring: false, reason: "already-rung-today" };
    const stopAt = now + settings.maxMinutes * 60 * 1000;
    // A ringing alarm keeps ringing; a new reason only updates the text and the limit.
    return { ring: true, reason: state.active ? "update" : "start", stopAt, rungDate: date, rungKeys: [...rung, key].slice(-50) };
  }

  // A loud two-tone alarm pattern (about 2 s), as 16-bit mono PCM WAV bytes.
  function buildAlarmWav(sampleRate = 22050) {
    const pattern = [];
    for (let i = 0; i < 4; i++) pattern.push([1760, 0.12], [0, 0.05], [1320, 0.12], [0, 0.05]);
    pattern.push([0, 0.6]);
    // Sum the per-segment sample counts exactly as they are written below.
    const total = pattern.reduce((sum, [, seconds]) => sum + Math.round(seconds * sampleRate), 0);
    const buffer = new ArrayBuffer(44 + total * 2);
    const view = new DataView(buffer);
    const writeText = (offset, text) => { for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i)); };
    writeText(0, "RIFF"); view.setUint32(4, 36 + total * 2, true); writeText(8, "WAVE");
    writeText(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
    writeText(36, "data"); view.setUint32(40, total * 2, true);
    let offset = 44, phase = 0;
    for (const [frequency, seconds] of pattern) {
      const samples = Math.round(seconds * sampleRate);
      for (let i = 0; i < samples; i++) {
        // Square-ish wave (clipped sine) is much louder to the ear than a pure sine; short fades avoid clicks.
        const fade = Math.min(1, i / 200, (samples - i) / 200);
        phase += 2 * Math.PI * frequency / sampleRate;
        const value = frequency ? Math.max(-1, Math.min(1, Math.sin(phase) * 3)) * 0.95 * fade : 0;
        view.setInt16(offset, Math.round(value * 32767), true);
        offset += 2;
      }
    }
    return new Uint8Array(buffer);
  }

  globalThis.MellojoyWakeAlarmUtils = Object.freeze({
    SETTINGS_KEY, STATE_KEY, TRIGGERS, TRIGGER_LABELS, DEFAULT_SETTINGS, TEST_SECONDS,
    normalizeSettings, decideRing, buildAlarmWav
  });
})();
