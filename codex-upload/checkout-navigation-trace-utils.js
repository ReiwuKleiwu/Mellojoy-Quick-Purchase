(() => {
  function classifyNavigationUrl(value) {
    let url;
    try { url = new URL(String(value || "")); } catch { return { hostClass: "unknown", routeClass: "unknown" }; }
    const hostClass = url.hostname === "www.mellojoyjapan.com" ? "official" : "external";
    const path = url.pathname.toLocaleLowerCase("en");
    const routeClass = /checkout/.test(path) ? "checkout" :
      /queue|waiting|line|waiting-room/.test(path) ? "waiting-room" :
      path === "/" ? "home" : "other";
    return { hostClass, routeClass };
  }
  function nullableFiniteNumber(value) {
    if (value === null || value === undefined || (typeof value === "string" && !value.trim())) return null;
    if (typeof value !== "number" && typeof value !== "string") return null;
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 ? number : null;
  }
  function elapsedBetween(start, end) {
    const startAt = nullableFiniteNumber(start);
    const endAt = nullableFiniteNumber(end);
    return startAt === null || endAt === null || endAt < startAt ? null : endAt - startAt;
  }
  function formatDuration(value) {
    const ms = nullableFiniteNumber(value);
    if (ms === null) return "計測不可";
    return ms < 1000 ? Math.round(ms) + "ms" : (ms / 1000).toFixed(1) + "秒";
  }
  function sanitizeNavigationTraceEvent(event) {
    const source = event && typeof event === "object" ? event : {};
    const type = ["navigation-start", "redirect", "navigation-committed", "navigation-completed", "navigation-error", "http-response-headers"]
      .includes(source.type) ? source.type : "navigation-event";
    const hostClass = ["official", "external", "unknown"].includes(source.hostClass) ? source.hostClass : "unknown";
    const routeClass = ["checkout", "waiting-room", "home", "other", "unknown"].includes(source.routeClass) ? source.routeClass : "unknown";
    const observedAt = nullableFiniteNumber(source.observedAt);
    const sanitized = { type, hostClass, routeClass, observedAt };
    for (const key of ["elapsedFromRequestMs", "responseMs", "statusCode"]) {
      if (Object.hasOwn(source, key)) sanitized[key] = nullableFiniteNumber(source[key]);
    }
    if (Object.hasOwn(source, "method")) {
      sanitized.method = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"].includes(String(source.method).toUpperCase())
        ? String(source.method).toUpperCase() : "other";
    }
    if (Object.hasOwn(source, "error")) {
      const error = String(source.error || "");
      sanitized.error = /^(?:net::)?ERR_[A-Z0-9_]+$/.test(error) ? error.slice(0, 64) : "navigation-error";
    }
    return sanitized;
  }
  function appendNavigationTrace(entries, event, limit = 40) {
    const next = [...(Array.isArray(entries) ? entries : []), event];
    return next.slice(-Math.max(1, Math.min(100, Number(limit) || 40)));
  }
  globalThis.MellojoyCheckoutNavigationTraceUtils = Object.freeze({
    classifyNavigationUrl, nullableFiniteNumber, elapsedBetween, formatDuration,
    sanitizeNavigationTraceEvent, appendNavigationTrace
  });
})();
