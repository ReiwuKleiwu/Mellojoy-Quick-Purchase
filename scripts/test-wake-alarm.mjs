// Unit tests for the wake-up alarm decisions, the alarm sound and the event wiring. Offline.
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const context = { Math, Number, String, Object, Array, Uint8Array, ArrayBuffer, DataView, Date };
context.globalThis = context;
vm.runInNewContext(fs.readFileSync("extension/wake-alarm-utils.js", "utf8"), context);
const W = context.MellojoyWakeAlarmUtils;

// Settings
const defaults = W.normalizeSettings(undefined);
assert.equal(defaults.enabled, true, "The alarm is on by default");
assert.equal(JSON.stringify(defaults.triggers), JSON.stringify({ inStock: true, checkout: true, needsYou: true, monitor: true }));
assert.equal(W.normalizeSettings({ volume: 5 }).volume, 10, "Volume has a floor of 10 %");
assert.equal(W.normalizeSettings({ volume: 250 }).volume, 100);
assert.equal(W.normalizeSettings({ maxMinutes: 0 }).maxMinutes, 1);
assert.equal(W.normalizeSettings({ maxMinutes: "abc" }).maxMinutes, 15);
assert.equal(W.normalizeSettings({ triggers: { monitor: false } }).triggers.monitor, false);
assert.equal(W.normalizeSettings({ triggers: { monitor: "no" } }).triggers.monitor, true, "Non-boolean values fall back to the default");

// Ring decisions
const now = 1_000_000;
const base = { settings: {}, state: {}, trigger: "inStock", key: "in-stock", date: "2026-12-21", now };
let decision = W.decideRing(base);
assert.equal(decision.ring, true);
assert.equal(decision.stopAt, now + 15 * 60 * 1000, "Rings until the time limit");
assert.equal(decision.rungKeys.join(), "in-stock");
const afterFirst = { rungDate: "2026-12-21", rungKeys: decision.rungKeys, active: false };
assert.equal(W.decideRing({ ...base, state: afterFirst }).reason, "already-rung-today", "The same reason rings once per day");
assert.equal(W.decideRing({ ...base, state: afterFirst, date: "2026-12-22" }).ring, true, "It rings again on the next day");
const checkout = W.decideRing({ ...base, state: afterFirst, trigger: "checkout", key: "checkout-ready" });
assert.equal(checkout.ring, true, "A new reason rings even after an acknowledged alarm");
assert.equal(checkout.rungKeys.join(), "in-stock,checkout-ready");
assert.equal(W.decideRing({ ...base, state: { ...afterFirst, active: true }, key: "other" }).reason, "update", "A ringing alarm is updated, not restarted");
assert.equal(W.decideRing({ ...base, settings: { enabled: false } }).reason, "disabled");
assert.equal(W.decideRing({ ...base, settings: { triggers: { inStock: false } } }).reason, "trigger-off");
assert.equal(W.decideRing({ ...base, trigger: "nope" }).reason, "unknown-trigger");
const test = W.decideRing({ ...base, settings: { enabled: false }, test: true });
assert.equal(test.ring, true, "The test button rings even when the alarm is off");
assert.equal(test.stopAt, now + W.TEST_SECONDS * 1000);
assert.equal(test.rungKeys, undefined, "A test does not use up a reason");

// Sound: a valid, loud, looping WAV of about 2 s, at the default rate and others.
for (const rate of [undefined, 8000, 11025, 22050, 44100, 48000]) {
  assert.doesNotThrow(() => W.buildAlarmWav(rate), "The sound builds at " + (rate || "the default rate"));
}
const wav = W.buildAlarmWav(8000);
const text = (start, length) => String.fromCharCode(...wav.slice(start, start + length));
assert.equal(text(0, 4), "RIFF");
assert.equal(text(8, 4), "WAVE");
const view = new DataView(wav.buffer);
const dataBytes = view.getUint32(40, true);
assert.equal(dataBytes, wav.length - 44);
const seconds = dataBytes / 2 / 8000;
assert.ok(seconds > 1.5 && seconds < 2.5, "About 2 s per loop: " + seconds);
let peak = 0;
for (let offset = 44; offset < wav.length; offset += 2) peak = Math.max(peak, Math.abs(view.getInt16(offset, true)));
assert.ok(peak > 30000, "Near full scale");

// Wiring
const background = fs.readFileSync("extension/background.js", "utf8");
const manifest = JSON.parse(fs.readFileSync("extension/manifest.json", "utf8"));
assert.ok(manifest.permissions.includes("offscreen"), "The offscreen permission is requested for audio playback");
assert.ok(background.includes('reasons: ["AUDIO_PLAYBACK"]'));
const trigger = background.slice(background.indexOf("function wakeAlarmTriggerForEvent"), background.indexOf("async function notifyDiscordEvent"));
assert.ok(trigger.includes('"variant-in-stock"') && trigger.includes('"checkout-reached"') && trigger.includes('"purchase-failed"'));
assert.ok(trigger.includes('"purchase-failed-manual|"'), "A failure the user records by hand does not ring");
assert.ok(trigger.includes('"monitor-gave-up|"') && trigger.includes('"monitor-blocked|"'), "Only unrecoverable monitoring failures ring");
assert.ok(background.includes('triggerWakeAlarm("inStock", "in-stock", "Priority product in stock"'), "A priority product shown in stock rings at detection");
assert.ok(background.includes('triggerWakeAlarm("checkout", "checkout-ready"'), "A ready checkout rings");
const listener = background.slice(background.lastIndexOf('message?.type !== "WAKE_ALARM_TEST"'));
assert.ok(listener.includes("isExtensionUiSender(sender)"), "Only the extension's own pages can test or stop the alarm");
const offscreen = fs.readFileSync("extension/offscreen-alarm.js", "utf8");
assert.ok(offscreen.includes("sender?.id !== chrome.runtime.id") && offscreen.includes("audio.loop = true"));

console.log("Wake-up alarm tests: PASS");
console.log("Offline: no request was sent to the shop.");
