(function (root) {
  "use strict";
  const MAX_BODY_PREVIEW_CHARS = 512;

  function normalizePreview(value, limit = MAX_BODY_PREVIEW_CHARS) {
    const text = String(value || "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, " ")
      .replace(/\s+/g, " ").trim();
    return {
      preview: text.slice(0, Math.max(0, limit)),
      truncated: text.length > limit
    };
  }

  async function readBoundedBody(response, limit) {
    if (!response || typeof response.clone !== "function") return { text: "", truncated: false };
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
        return { text: text.slice(0, limit), truncated: !finished || text.length > limit };
      }
      return { text: await clone.text(), truncated: false };
    } catch {
      return { text: "", truncated: false };
    }
  }

  async function createFailureMetric(input = {}) {
    const response = input.response || null;
    const body = await readBoundedBody(response, MAX_BODY_PREVIEW_CHARS);
    const normalized = normalizePreview(body.text);
    let responseUrl = "";
    try {
      responseUrl = response?.url ? new URL(response.url).href : "";
    } catch {
      responseUrl = String(response?.url || "").slice(0, 2048);
    }
    const contentType = response?.headers?.get?.("content-type") || "";
    const status = Number(response?.status);
    return {
      source: "product-json-fetch",
      productCode: String(input.productCode || "").slice(0, 32),
      productHandle: String(input.handle || "").slice(0, 512),
      requestUrl: String(input.requestUrl || "").slice(0, 2048),
      responseUrl,
      status: Number.isFinite(status) && status > 0 ? status : null,
      contentType: String(contentType).slice(0, 160),
      responseBodyPreview: normalized.preview,
      responseBodyTruncated: body.truncated || normalized.truncated,
      errorName: String(input.error?.name || "").slice(0, 80),
      errorMessage: String(input.error?.message || input.error || "").slice(0, 240),
      error: String(input.error?.message || input.error || "").slice(0, 240),
      elapsedMs: Number.isFinite(Number(input.elapsedMs)) ? Math.max(0, Number(input.elapsedMs)) : null
    };
  }

  root.MellojoyProductJsonDiagnostics = Object.freeze({
    MAX_BODY_PREVIEW_CHARS,
    normalizePreview,
    createFailureMetric
  });
})(globalThis);
