(() => {
  "use strict";

  const TERMINAL_STATUSES = new Set(["stopped", "error", "completed", "failed"]);

  function createPurchaseSessionCoordinator(storage) {
    if (!storage || typeof storage.get !== "function" || typeof storage.set !== "function") {
      throw new TypeError("Purchase session storage adapter is required");
    }

    let tail = Promise.resolve();

    async function mutateNow(mutator, options = {}) {
      if (typeof mutator !== "function") throw new TypeError("A mutation callback is required");
        const state = await storage.get(["purchaseSession", "purchaseSessionGeneration"]);
        const current = state.purchaseSession || { status: "idle" };
        if (options.sessionId && current.sessionId !== options.sessionId) {
          return { ok: false, reason: "stale-session", session: current };
        }
        if (Number.isInteger(options.generation) && current.generation !== options.generation) {
          return { ok: false, reason: "stale-generation", session: current };
        }
        if (Array.isArray(options.statuses) && !options.statuses.includes(current.status)) {
          return { ok: false, reason: "stale-status", session: current };
        }
        if (options.rejectTerminal !== false && TERMINAL_STATUSES.has(current.status)) {
          return { ok: false, reason: "terminal-session", session: current };
        }

        const decision = mutator(current, state);
        if (decision && typeof decision.then === "function") {
          throw new TypeError("Purchase session mutations must be synchronous");
        }
        if (!decision || decision.commit === false || !decision.session) {
          return { ok: false, reason: decision?.reason || "no-change", session: current };
        }

        const next = {
          ...decision.session,
          revision: Math.max(0, Number(current.revision) || 0) + 1
        };
        await storage.set({
          purchaseSession: next,
          ...(decision.storage && typeof decision.storage === "object" ? decision.storage : {})
        });
        return { ok: true, session: next, value: decision.value };
      });
      return task;
    }

    function run(task) {
      if (typeof task !== "function") throw new TypeError("A queued task is required");
      const next = tail.then(() => task(mutateNow), () => task(mutateNow));
      tail = next.catch(() => {});
      return next;
    }

    function mutate(mutator, options = {}) {
      return run(commit => commit(mutator, options));
    }

    return {
      mutate,
      run,
      waitForIdle: () => tail
    };
  }

  function createSessionIdentity(previousGeneration, uuid) {
    const generation = Math.max(0, Number(previousGeneration) || 0) + 1;
    const sessionId = String(uuid || "").trim() || "session-" + generation + "-" + Date.now();
    return { sessionId, generation };
  }

  globalThis.MellojoyPurchaseSessionUtils = {
    createPurchaseSessionCoordinator,
    createSessionIdentity,
    TERMINAL_STATUSES: [...TERMINAL_STATUSES]
  };
})();
