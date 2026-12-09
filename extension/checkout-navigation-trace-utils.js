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
  function appendNavigationTrace(entries, event, limit = 40) {
    const next = [...(Array.isArray(entries) ? entries : []), event];
    return next.slice(-Math.max(1, Math.min(100, Number(limit) || 40)));
  }
  globalThis.MellojoyCheckoutNavigationTraceUtils = Object.freeze({
    classifyNavigationUrl, appendNavigationTrace
  });
})();
