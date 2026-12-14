(() => {
  "use strict";

  function header(response, name) {
    try { return String(response?.headers?.get?.(name) || "").trim(); }
    catch { return ""; }
  }

  function contentEncodingClass(value) {
    const normalized = String(value || "").toLowerCase().trim();
    if (!normalized) return "missing";
    if (normalized.includes("br")) return "br";
    if (normalized.includes("gzip")) return "gzip";
    if (normalized.includes("deflate")) return "deflate";
    if (normalized === "identity") return "identity";
    return "other";
  }

  function cacheControlClass(value) {
    const normalized = String(value || "").toLowerCase();
    if (!normalized) return "missing";
    if (/\bno-store\b/.test(normalized)) return "no-store";
    if (/\bno-cache\b/.test(normalized)) return "no-cache";
    if (/\bmax-age\s*=/.test(normalized)) return "max-age";
    return "other";
  }

  function createValidatorCache() {
    const validators = new Map();

    function buildRequest(url, accept = "text/html") {
      const key = String(url || "");
      const saved = validators.get(key);
      const headers = { Accept: accept };
      if (saved?.etag) headers["If-None-Match"] = saved.etag;
      if (saved?.lastModified) headers["If-Modified-Since"] = saved.lastModified;
      return {
        headers,
        validatorHeaderSent: Boolean(saved?.etag || saved?.lastModified)
      };
    }

    function rememberResponse(url, response) {
      const key = String(url || "");
      if (Number(response?.status) === 304) return validators.has(key);
      const etag = header(response, "etag");
      const lastModified = header(response, "last-modified");
      if (etag || lastModified) validators.set(key, { etag, lastModified });
      else validators.delete(key);
      return validators.has(key);
    }

    function isSameStrongEtag(url, response) {
      const savedEtag = validators.get(String(url || ""))?.etag || "";
      const currentEtag = header(response, "etag");
      const isStrong = value => value.length >= 2 && value[0] === '"' && value[value.length - 1] === '"' && !value.slice(1, -1).includes('"');
      return isStrong(savedEtag) && isStrong(currentEtag) && savedEtag === currentEtag;
    }

    function responseMetrics(response, validatorHeaderSent = false, decodedBodyBytes = 0) {
      const contentLengthRaw = header(response, "content-length");
      const contentLength = /^\d+$/.test(contentLengthRaw) ? Number(contentLengthRaw) : null;
      return {
        validatorHeaderSent: validatorHeaderSent === true,
        responseNotModified: Number(response?.status) === 304,
        responseEtagPresent: Boolean(header(response, "etag")),
        responseLastModifiedPresent: Boolean(header(response, "last-modified")),
        responseContentLengthHeaderBytes: Number.isSafeInteger(contentLength) ? contentLength : null,
        responseContentEncodingClass: contentEncodingClass(header(response, "content-encoding")),
        responseCacheControlClass: cacheControlClass(header(response, "cache-control")),
        decodedResponseBytes: Math.max(0, Number(decodedBodyBytes) || 0),
        responseBytesMeasurement: Number(response?.status) === 304 ? "not-modified" : "decoded-body"
      };
    }

    return Object.freeze({ buildRequest, rememberResponse, isSameStrongEtag, responseMetrics });
  }

  globalThis.MellojoyPollingHttpCacheUtils = Object.freeze({
    createValidatorCache, contentEncodingClass, cacheControlClass
  });
})();
