(function (root) {
  "use strict";

  function createCartAddAttemptGuard() {
    // A cart POST is never retried for the same purchase-session generation:
    // even a lost response may mean the server already accepted the request.
    const attemptedSessionKeys = new Set();

    function getSessionKey(sessionId, startedAt) {
      const id = String(sessionId || "").trim();
      const timestamp = Number(startedAt);
      if (!Number.isFinite(timestamp) || timestamp <= 0) return "";
      // Older stored sessions may not have a sessionId; startedAt still gives
      // them a stable generation key and preserves one-shot POST behavior.
      return id ? id + ":" + timestamp : "started:" + timestamp;
    }

    function claim(sessionId, startedAt) {
      const key = getSessionKey(sessionId, startedAt);
      if (!key || attemptedSessionKeys.has(key)) return false;
      attemptedSessionKeys.add(key);
      return true;
    }

    function hasAttempted(sessionId, startedAt) {
      const key = getSessionKey(sessionId, startedAt);
      return Boolean(key && attemptedSessionKeys.has(key));
    }

    return Object.freeze({ claim, hasAttempted });
  }

  root.MellojoyCartAddAttemptGuardUtils = Object.freeze({ createCartAddAttemptGuard });
})(globalThis);
