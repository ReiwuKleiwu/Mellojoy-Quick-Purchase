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
  function buildNavigationTraceEvent(type, details = {}, extra = {}) {
    const source = details && typeof details === "object" ? details : {};
    const location = classifyNavigationUrl(source.url || source.redirectUrl || "");
    return {
      type,
      ...location,
      observedAt: Number(source.timeStamp) || Date.now(),
      ...(extra && typeof extra === "object" ? extra : {})
    };
  }
  function appendNavigationTrace(entries, event, limit = 40) {
    const next = [...(Array.isArray(entries) ? entries : []), event];
    return next.slice(-Math.max(1, Math.min(100, Number(limit) || 40)));
  }
  function sanitizeCheckoutProgressDiagnostics(entries) {
    if (!Array.isArray(entries)) return [];
    return entries.map(entry => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return entry;
      const safe = { ...entry };
      const rawRoute = [safe.senderRoute, safe.senderPageUrl, safe.pageUrl, safe.checkoutUrl, safe.url]
        .find(value => typeof value === "string" && value.trim());
      for (const key of [
        "senderRoute", "senderPageUrl", "pageUrl", "checkoutUrl", "url",
        "requestUrl", "responseUrl", "sessionId", "sessionIdentifier",
        "token", "accessToken", "checkoutToken"
      ]) delete safe[key];
      if (rawRoute) {
        const location = classifyNavigationUrl(rawRoute);
        safe.senderHostClass = location.hostClass;
        safe.senderRouteClass = location.routeClass;
      }
      return safe;
    });
  }
  globalThis.MellojoyCheckoutNavigationTraceUtils = Object.freeze({
    classifyNavigationUrl, buildNavigationTraceEvent, appendNavigationTrace, sanitizeCheckoutProgressDiagnostics
  });
})();
