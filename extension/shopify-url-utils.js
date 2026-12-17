(() => {
  "use strict";

  const DEFAULT_ORIGIN = "https://www.mellojoyjapan.com";

  // Pure URL parsing utility; no network, DOM or purchase state.
  function parseOfficialProductHandle(rawUrl, expectedOrigin = DEFAULT_ORIGIN) {
    let url;
    try { url = new URL(String(rawUrl || "")); } catch { return null; }
    if (url.origin !== expectedOrigin) return null;
    const match = url.pathname.match(/^\/products\/([^/]+)\/?$/);
    if (!match) return null;
    let handle;
    try { handle = decodeURIComponent(match[1]); } catch { return null; }
    if (!handle || handle === "." || handle === ".." ||
        /[\/\\%\u0000-\u001f\u007f]/u.test(handle) ||
        !/^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u.test(handle)) return null;
    return handle;
  }

  function shopifyAjaxPath(path, configuredRoot = "/") {
    const root = typeof configuredRoot === "string" &&
      configuredRoot.startsWith("/") && configuredRoot.endsWith("/") &&
      !configuredRoot.startsWith("//") ? configuredRoot : "/";
    return root + String(path || "").replace(/^\/+/, "");
  }

  globalThis.MellojoyShopifyUrlUtils = Object.freeze({
    parseOfficialProductHandle,
    shopifyAjaxPath
  });
})();
