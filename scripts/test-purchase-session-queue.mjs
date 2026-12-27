import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const source = fs.readFileSync("extension/purchase-session-queue-utils.js", "utf8");
const context = { globalThis: {}, Promise, TypeError, Number, String, Array, Object };
vm.runInNewContext(source, context);
const utils = context.globalThis.MellojoyPurchaseSessionQueueUtils;
assert.ok(utils, "purchase session queue utility is exported");

function createHarness(initialSession) {
  const state = { purchaseSession: initialSession };
  const writes = [];
  const storage = {
    async get(key) { return { [key]: state[key] }; },
    async set(value) { writes.push(value); Object.assign(state, value); }
  };
  const queue = utils.createSerialQueue();
  const store = utils.createPurchaseSessionStore({ storage, queue });
  return { state, writes, queue, store };
}

const harness = createHarness({ status: "checkout-opening", tabId: 17, startedAt: 100, checkoutNavigationRequestedAt: 110 });
const sessionKey = harness.store.getSessionKey(harness.state.purchaseSession);
assert.notEqual(
  utils.getSessionKey({ status: "checkout-opening", tabId: 17, startedAt: 100, sessionId: "generation-a" }),
  utils.getSessionKey({ status: "checkout-opening", tabId: 17, startedAt: 100, sessionId: "generation-b" }),
  "unique session IDs distinguish generations even when timestamps and tabs match"
);
let releaseFirst;
const firstGate = new Promise(resolve => { releaseFirst = resolve; });
const first = harness.store.update(async current => {
  await firstGate;
  return { ...current, checkoutPageArrivedAt: 150, status: "checkout-arrived" };
}, { expectedSessionKey: sessionKey, expectedStatuses: ["checkout-opening"] });
const second = harness.store.update(current => ({
  ...current, queueStartedAt: 160, status: "queue-waiting"
}), { expectedSessionKey: sessionKey, expectedStatuses: ["checkout-arrived"] });
releaseFirst();
const [firstResult, secondResult] = await Promise.all([first, second]);
assert.equal(firstResult.ok, true);
assert.equal(secondResult.ok, true, "second update reads the latest committed state");
assert.equal(harness.state.purchaseSession.checkoutPageArrivedAt, 150);
assert.equal(harness.state.purchaseSession.queueStartedAt, 160);
assert.equal(harness.state.purchaseSession.status, "queue-waiting");
assert.equal(harness.writes.length, 2);
assert.equal(firstResult.storageWriteMs, undefined,
  "ordinary session updates do not add timing overhead or timing fields unless explicitly requested");
const measuredWrite = await harness.store.update(current => ({
  ...current, storageWriteProbe: true
}), {
  expectedSessionKey: sessionKey,
  expectedStatuses: ["queue-waiting"],
  measureStorageWrite: true
});
assert.equal(measuredWrite.ok, true);
assert.ok(Number.isFinite(measuredWrite.storageWriteStartedAt));
assert.ok(Number.isFinite(measuredWrite.storageWriteCompletedAt));
assert.ok(Number.isFinite(measuredWrite.storageWriteMs) && measuredWrite.storageWriteMs >= 0,
  "explicitly measured Storage write returns its own non-negative duration");

const stale = await harness.store.update(current => ({ ...current, status: "stopped", reason: "stale timeout" }), {
  expectedSessionKey: "started:99:17", expectedStatuses: ["checkout-opening"]
});
assert.equal(stale.ok, false);
assert.equal(stale.reason, "stale-session");
assert.equal(harness.state.purchaseSession.status, "queue-waiting");

const invalidTransition = await harness.store.update(current => ({ ...current, status: "stopped" }), {
  expectedSessionKey: sessionKey, expectedStatuses: ["checkout-opening"]
});
assert.equal(invalidTransition.ok, false);
assert.equal(invalidTransition.reason, "session-status-changed");

const alarmRace = createHarness({ status: "checkout-opening", tabId: 22, startedAt: 200 });
const alarmKey = alarmRace.store.getSessionKey(alarmRace.state.purchaseSession);
const arrival = alarmRace.store.update(current => ({ ...current, status: "checkout-arrived", checkoutPageArrivedAt: 250 }), {
  expectedSessionKey: alarmKey, expectedStatuses: ["checkout-opening"]
});
const timeout = alarmRace.store.update(current => ({ ...current, status: "stopped", reason: "timeout" }), {
  expectedSessionKey: alarmKey, expectedStatuses: ["checkout-opening"]
});
const raceResults = await Promise.all([arrival, timeout]);
assert.equal(raceResults.filter(result => result.ok).length, 1);
assert.ok(["checkout-arrived", "stopped"].includes(alarmRace.state.purchaseSession.status));
if (alarmRace.state.purchaseSession.status === "checkout-arrived") {
  assert.equal(alarmRace.state.purchaseSession.checkoutPageArrivedAt, 250);
} else {
  assert.equal(alarmRace.state.purchaseSession.reason, "timeout");
}

const manualOutcomeRace = createHarness({
  status: "checkout-ready", tabId: 41, startedAt: 400, sessionId: "current-session"
});
const staleManualOutcome = await manualOutcomeRace.store.update(current => ({
  ...current, status: "completed"
}), {
  expectedSessionKey: "id:previous-session", expectedTabId: 41,
  expectedStatuses: ["checkout-ready"]
});
assert.equal(staleManualOutcome.ok, false, "a delayed manual result from an earlier popup session is rejected");
assert.equal(staleManualOutcome.reason, "stale-session");
assert.equal(manualOutcomeRace.state.purchaseSession.status, "checkout-ready");

const currentManualOutcome = await manualOutcomeRace.store.update(current => ({
  ...current, status: "completed"
}), {
  expectedSessionKey: "id:current-session", expectedTabId: 41,
  expectedStatuses: ["checkout-ready"]
});
assert.equal(currentManualOutcome.ok, true, "manual result is accepted for the session shown in the popup");
assert.equal(manualOutcomeRace.state.purchaseSession.status, "completed");

const inQueue = createHarness({ status: "checkout-ready", tabId: 31, startedAt: 300 });
await inQueue.queue.enqueue(async () => {
  const result = await inQueue.store.update(current => ({ ...current, status: "completed" }), {
    inQueue: true, expectedSessionKey: inQueue.store.getSessionKey(inQueue.state.purchaseSession),
    expectedStatuses: ["checkout-ready"]
  });
  assert.equal(result.ok, true, "in-queue mutation does not deadlock");
});
assert.equal(inQueue.state.purchaseSession.status, "completed");

// Log writes wait while a purchase is being sent, and never longer than the limit.
{
  const timers = [];
  const gate = utils.createWriteGate({ setTimeoutFn: fn => timers.push(fn) - 1, clearTimeoutFn: id => { timers[id] = null; } });
  const order = [];
  const writeAfterGate = name => gate.wait().then(() => order.push(name));
  await writeAfterGate("open");
  gate.hold(3000);
  const held = writeAfterGate("held");
  gate.hold(3000);
  await Promise.resolve();
  assert.deepEqual(order, ["open"]);
  assert.equal(timers[0], null, "a second hold replaces the timer");
  assert.equal(gate.release(), true);
  await held;
  assert.deepEqual(order, ["open", "held"]);
  assert.equal(gate.release(), false);
  gate.hold(3000);
  const late = writeAfterGate("time limit");
  timers.at(-1)();
  await late;
  assert.equal(gate.isHeld(), false, "the gate opens by itself");
}

console.log("Purchase session single-writer queue tests: PASS");
console.log("検証: 直列更新・最新状態保持・古いセッション拒否・状態遷移ガード・Checkout到達/タイムアウト競合・手動結果記録の世代ガード・キュー内更新");
