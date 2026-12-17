(function (root) {
  "use strict";

  const STORAGE_KEY = "cartAddAttemptLock";

  function createAttemptRecord(input = {}) {
    const attemptId = String(input.attemptId || "").trim();
    const sessionId = String(input.sessionId || "").trim();
    const sessionStartedAt = Number(input.sessionStartedAt);
    const tabId = Number(input.tabId);
    if (!attemptId || !Number.isFinite(sessionStartedAt) || sessionStartedAt <= 0 ||
        !Number.isInteger(tabId) || tabId < 0) return null;
    const candidates = (Array.isArray(input.candidates) ? input.candidates : []).slice(0, 3).map(item => ({
      code: String(item?.code || "").trim().toUpperCase(),
      variantId: Number(item?.variantId) || 0,
      quantity: Math.max(1, Number(item?.quantity) || 1)
    }));
    if (!candidates.length || candidates.some(item => !item.code || item.variantId <= 0)) return null;
    return {
      attemptId, sessionId, sessionStartedAt, tabId, candidates,
      status: "in-flight", createdAt: Number(input.createdAt) || Date.now(),
      updatedAt: Number(input.createdAt) || Date.now(), reason: ""
    };
  }

  function canBegin(existing, next) {
    return !existing && Boolean(next?.attemptId && next.status === "in-flight");
  }

  function matchesSession(lock, session) {
    return Boolean(lock && session &&
      (!lock.sessionId || lock.sessionId === String(session.sessionId || "")) &&
      Number(lock.sessionStartedAt) === Number(session.startedAt) &&
      Number(lock.tabId) === Number(session.tabId));
  }

  function markUncertain(lock, attemptId, reason = "", updatedAt = Date.now()) {
    if (!lock || lock.attemptId !== String(attemptId || "")) return null;
    return {
      ...lock, status: "uncertain",
      reason: String(reason || "The cart add result could not be confirmed.").slice(0, 240),
      updatedAt: Number(updatedAt) || Date.now()
    };
  }

  function canResolveByCartVerification(lock, session, verified) {
    return verified === true && matchesSession(lock, session);
  }

  function canManuallyResolve(lock, attemptId, explicitlyConfirmed) {
    return Boolean(lock && lock.attemptId === String(attemptId || "") && explicitlyConfirmed === true);
  }

  root.MellojoyCartAddUncertaintyUtils = Object.freeze({
    STORAGE_KEY, createAttemptRecord, canBegin, matchesSession,
    markUncertain, canResolveByCartVerification, canManuallyResolve
  });
})(globalThis);
