(function (root) {
  "use strict";
  function createSerialQueue() {
    let tail = Promise.resolve();
    return {
      enqueue(task) {
        const run = tail.catch(() => {}).then(task);
        tail = run.catch(() => {});
        return run;
      },
      flush() { return tail; }
    };
  }
  function getSessionKey(session) {
    if (!session || (session.status === "idle" && !session.startedAt && session.tabId == null)) return "idle";
    if (session.sessionId) return "id:" + String(session.sessionId);
    if (Number(session.startedAt) > 0) return "started:" + Number(session.startedAt) + ":" + (session.tabId == null ? "none" : String(session.tabId));
    return "legacy:" + (session.tabId == null ? "none" : String(session.tabId));
  }
  function createPurchaseSessionStore({ storage, queue }) {
    if (!storage || typeof storage.get !== "function" || typeof storage.set !== "function") throw new TypeError("purchaseSession storage adapter is required");
    if (!queue || typeof queue.enqueue !== "function") throw new TypeError("purchaseSession serial queue is required");
    async function update(mutator, options = {}) {
      if (typeof mutator !== "function") throw new TypeError("purchaseSession mutator must be a function");
      const execute = async () => {
        const stored = await storage.get("purchaseSession");
        const current = stored?.purchaseSession || { status: "idle" };
        if (options.expectedSessionKey !== undefined && getSessionKey(current) !== options.expectedSessionKey) {
          return { ok: false, reason: "stale-session", previousSession: current };
        }
        if (options.expectedTabId !== undefined && current.tabId !== options.expectedTabId) {
          return { ok: false, reason: "sender-tab-mismatch", previousSession: current };
        }
        if (Array.isArray(options.expectedStatuses) && !options.expectedStatuses.includes(current.status)) {
          return { ok: false, reason: "session-status-changed", previousSession: current };
        }
        const next = await mutator(current);
        if (!next || typeof next !== "object" || Array.isArray(next)) return { ok: false, reason: "no-session-change", previousSession: current };
        const extraState = typeof options.extraState === "function" ? options.extraState(current, next) : (options.extraState || {});
        const storageWriteStartedAt = options.measureStorageWrite === true ? Date.now() : null;
        await storage.set({ purchaseSession: next, ...extraState });
        const storageWriteCompletedAt = options.measureStorageWrite === true ? Date.now() : null;
        return {
          ok: true, previousSession: current, session: next,
          ...(options.measureStorageWrite === true ? {
            storageWriteStartedAt,
            storageWriteCompletedAt,
            storageWriteMs: Math.max(0, storageWriteCompletedAt - storageWriteStartedAt)
          } : {})
        };
      };
      return options.inQueue ? execute() : queue.enqueue(execute);
    }
    return { update, getSessionKey };
  }
  // Lets log writes wait while a purchase is being sent: every write rewrites the whole log (up to several MB)
  // and slows down the few writes the purchase needs. Opens by itself after maxMs, so logs are only delayed.
  function createWriteGate({ setTimeoutFn = (...args) => setTimeout(...args), clearTimeoutFn = id => clearTimeout(id) } = {}) {
    let held = null;
    function release() {
      if (!held) return false;
      const current = held;
      held = null;
      clearTimeoutFn(current.timer);
      current.open();
      return true;
    }
    function hold(maxMs) {
      if (held) clearTimeoutFn(held.timer);
      else {
        held = {};
        held.promise = new Promise(resolve => { held.open = resolve; });
      }
      held.timer = setTimeoutFn(release, maxMs);
    }
    return { hold, release, wait: () => held ? held.promise : Promise.resolve(), isHeld: () => Boolean(held) };
  }
  root.MellojoyPurchaseSessionQueueUtils = { createSerialQueue, createPurchaseSessionStore, getSessionKey, createWriteGate };
})(globalThis);
