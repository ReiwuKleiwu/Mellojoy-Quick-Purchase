(function (root) {
  "use strict";
  const MAX_BODY_CLASSIFY_CHARS = 512;

  function classifyProductJsonUrl(value) {
    let url;
    try { url = new URL(String(value || "")); }
    catch { return { hostClass: "unknown", routeClass: "unknown" }; }
    const official = url.protocol === "https:" && url.hostname === "www.mellojoyjapan.com" &&
      !url.port && !url.username && !url.password;
    return {
      hostClass: official ? "official" : "external",
      routeClass: official && /^\/products\/[^/]+\.js$/.test(url.pathname) ? "product-json" : "other"
    };
  }

  function classifyResponseBody(value) {
    const text = String(value || "").normalize("NFKC").replace(/[\u0000-\u001F\u007F]/g, " ").trim();
    if (!text) return "empty";
    if (/product\s+not\s+found|商品が見つかりません|not\s+found/i.test(text)) return "not-found";
    if (/too many requests|rate limit|\b429\b/i.test(text)) return "rate-limited";
    if (/access denied|forbidden|\b403\b/i.test(text)) return "access-denied";
    if (/captcha|cloudflare|verify (?:that )?you are human|security check/i.test(text)) return "access-challenge";
    if (/internal server error|\b502\b|\b503\b|\b504\b/i.test(text)) return "server-error";
    if (/^\s*(?:<!doctype\s+html|<html\b)/i.test(text)) return "html";
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === "object" && ("error" in parsed || "errors" in parsed)) return "json-error";
      return "json";
    } catch {
      return "text";
    }
  }

  async function readBoundedBody(response, limit) {
    if (!response || typeof response.clone !== "function") return { text: "", length: 0, truncated: false };
    try {
      const clone = response.clone();
      const reader = clone.body?.getReader?.();
      if (reader) {
        const decoder = new TextDecoder();
        let text = "";
        let finished = false;
        while (text.length <= limit) {
          const part = await reader.read();
          if (part.done) {
            finished = true;
            break;
          }
          text += decoder.decode(part.value, { stream: true });
          if (text.length > limit) {
            await reader.cancel().catch(() => {});
            break;
          }
        }
        text += decoder.decode();
        return { text: text.slice(0, limit), length: text.length, truncated: !finished || text.length > limit };
      }
      const text = await clone.text();
      return { text: text.slice(0, limit), length: text.length, truncated: text.length > limit };
    } catch {
      return { text: "", length: 0, truncated: false };
    }
  }

  function classifyError(error, status) {
    const code = Number(status);
    if (Number.isInteger(code) && code >= 400) return "http-error";
    const name = String(error?.name || "");
    const message = String(error?.message || error || "");
    if (name === "AbortError") return "aborted";
    if (/timeout|timed out/i.test(name + " " + message)) return "timeout";
    if (name === "TypeError" || /failed to fetch|network error/i.test(message)) return "network-error";
    return error ? "other" : "";
  }

  function normalizeContentType(value) {
    const mime = String(value || "").split(";")[0].trim().toLowerCase();
    return /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/.test(mime) ? mime : "";
  }

  async function createFailureMetric(input = {}) {
    const response = input.response || null;
    const body = await readBoundedBody(response, MAX_BODY_CLASSIFY_CHARS);
    const status = Number(response?.status);
    const safeStatus = Number.isFinite(status) && status > 0 ? status : null;
    const requestLocation = classifyProductJsonUrl(input.requestUrl);
    const responseLocation = classifyProductJsonUrl(response?.url);
    const contentType = normalizeContentType(response?.headers?.get?.("content-type"));
    return {
      source: "product-json-fetch",
      productCode: String(input.productCode || "").slice(0, 32),
      productHandle: String(input.handle || "").replace(/[^a-zA-Z0-9-]/g, "").slice(0, 120),
      requestHostClass: requestLocation.hostClass,
      requestRouteClass: requestLocation.routeClass,
      responseHostClass: responseLocation.hostClass,
      responseRouteClass: responseLocation.routeClass,
      status: safeStatus,
      contentType,
      responseBodyClass: classifyResponseBody(body.text),
      responseBodyLength: body.length,
      responseBodyTruncated: body.truncated,
      error: Boolean(input.error) || (safeStatus !== null && safeStatus >= 400),
      errorClass: classifyError(input.error, safeStatus),
      elapsedMs: Number.isFinite(Number(input.elapsedMs)) ? Math.max(0, Number(input.elapsedMs)) : null
    };
  }

  root.MellojoyProductJsonDiagnostics = Object.freeze({
    MAX_BODY_CLASSIFY_CHARS,
    classifyProductJsonUrl,
    classifyResponseBody,
    classifyError,
    normalizeContentType,
    createFailureMetric
  });
})(globalThis);
