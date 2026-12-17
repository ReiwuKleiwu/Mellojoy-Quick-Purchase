// Decides whether the monitoring tab has gone silent during the monitoring window.
// Pure logic so it can be tested without Chrome; background.js performs the actions.
(() => {
  "use strict";
  const STALL_MS = 7000;          // normal cadence ~1 s; one hung request + retry delay stays below this
  const START_GRACE_MS = 8000;    // time for a (re)loaded shop tab to start polling
  const MAX_RECOVERY_ATTEMPTS = 3;
  const PURCHASE_ACTIVE = new Set(["opening-product", "adding-to-cart", "checking-cart", "checkout-opening"]);

  function decideWatchdogAction(input = {}) {
    const state = input.state || {};
    const now = Number(input.now) || 0;
    const clock = String(input.clock || "");
    const active = state.enabled === true && state.dailyConfirmedDate === input.today &&
      state.lastAutoStartDate === input.today &&
      clock >= String(state.monitorStart || "11:55") && clock < "12:10:00";
    if (!active) return { action: "reset", reason: "outside-monitoring" };
    if (PURCHASE_ACTIVE.has(String(state.purchaseSession?.status || "idle"))) {
      return { action: "none", reason: "purchase-in-progress" };
    }
    const heartbeatAt = Number(input.heartbeatAt) || 0;
    const graceUntil = Number(input.graceUntil) || 0;
    if (now < graceUntil) return { action: "none", reason: "grace" };
    const reference = Math.max(heartbeatAt, graceUntil - START_GRACE_MS, 0);
    const silentForMs = reference ? now - reference : Infinity;
    if (silentForMs <= STALL_MS) return { action: "none", reason: "healthy", silentForMs };
    const attempts = Number(input.attempts) || 0;
    if (attempts >= MAX_RECOVERY_ATTEMPTS) {
      return input.gaveUp ? { action: "none", reason: "gave-up", silentForMs }
        : { action: "give-up", reason: "max-attempts", silentForMs };
    }
    return { action: "recover", attempt: attempts + 1, silentForMs };
  }

  globalThis.MellojoyMonitorWatchdogUtils = Object.freeze({
    decideWatchdogAction, STALL_MS, START_GRACE_MS, MAX_RECOVERY_ATTEMPTS
  });
})();
