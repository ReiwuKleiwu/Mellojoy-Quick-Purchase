// Removes personal data and secrets from everything the checkout recorder stores: field values,
// e-mail, phone, address, card endings, tokens in URLs, and the contents of scripts. The structure of
// the page (elements, field names, labels, buttons) is kept. Shared by the shop tab and the worker.
(() => {
  "use strict";
  const PREFECTURE = "北海道|青森県|岩手県|宮城県|秋田県|山形県|福島県|茨城県|栃木県|群馬県|埼玉県|千葉県|東京都|神奈川県|新潟県|富山県|石川県|福井県|山梨県|長野県|岐阜県|静岡県|愛知県|三重県|滋賀県|京都府|大阪府|兵庫県|奈良県|和歌山県|鳥取県|島根県|岡山県|広島県|山口県|徳島県|香川県|愛媛県|高知県|福岡県|佐賀県|長崎県|熊本県|大分県|宮崎県|鹿児島県|沖縄県";
  const EMAIL = /[^\s@<>"'=;:,()]+@[^\s@<>"'=;:,()]+\.[^\s@<>"'=;:,()]+/g;
  const CARD_END = /[•*·●＊]{2,}[\s•*·●＊]*\d{2,4}/g;
  const POSTAL = /〒\s*\d{3}[-－ー]?\d{4}|(?<!\d)\d{3}[-－]\d{4}(?!\d)/g;
  const PHONE = /(?<!\d|\d[,.])\+?\d[\d\-－() ]{7,}\d(?!\d|[,.]\d)/g;
  const TOKEN = /(?<![A-Za-z0-9])(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{24,}/g;
  const NAME_JA = /[^\s、,。!！>「」]{1,20}(?:様|さん)(?![々子])/g;
  const NAME_EN = /\b(thank you|thanks|hello|hi|welcome back),?\s+[^!！.,\n]{1,40}/gi;
  const ADDRESS_LINE = new RegExp("(?:" + PREFECTURE + ")\\s*\\S");
  const PERSONAL_LINE = new RegExp([EMAIL.source, POSTAL.source, PHONE.source, ADDRESS_LINE.source].join("|"));

  function maskText(value, knownValues = []) {
    let text = String(value ?? "");
    if (!text.trim()) return text;
    for (const known of knownValues) if (known && text.includes(known)) text = text.split(known).join("[entered]");
    text = text.replace(EMAIL, "[email]").replace(CARD_END, "[card end]").replace(PHONE, "[number]")
      .replace(POSTAL, "[postal code]").replace(TOKEN, "[token]").replace(NAME_JA, "[name]").replace(NAME_EN, "$1 [name]");
    return ADDRESS_LINE.test(text) ? "[address]" : text;
  }
  // Path parts that look like ids and every query value are replaced; hosts, routes and keys stay.
  function maskUrl(value) {
    const raw = String(value ?? "");
    if (!raw || raw.startsWith("#")) return raw.startsWith("#") ? "#" : raw;
    if (/^(?:data|blob|javascript|mailto|tel):/i.test(raw)) return raw.slice(0, raw.indexOf(":") + 1) + "[removed]";
    const relative = !/^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(raw);
    let url;
    try { url = new URL(raw, "https://relative.invalid"); } catch { return "[invalid url]"; }
    const path = url.pathname.split("/").map(part => {
      let text = part;
      try { text = decodeURIComponent(part); } catch {}
      const id = /^\d{5,}$/.test(text) || /^[0-9a-f]{8}-[0-9a-f-]{20,}$/i.test(text) ||
        (/^[A-Za-z0-9_]{16,}$/.test(text) && /\d/.test(text)) || /^(?=.*\d)(?=.*[A-Z])[A-Za-z0-9_-]{20,}$/.test(text);
      return id ? "[id]" : maskText(text).replace(/\s/g, "%20");
    }).join("/");
    const query = [...url.searchParams.keys()].slice(0, 40).map(key => maskText(key) + "=[value]").join("&");
    return (relative ? "" : url.protocol + "//" + url.host) + path + (query ? "?" + query : "") + (url.hash ? "#" : "");
  }
  // The keys and types of a JSON value, without its contents.
  function jsonShape(value, depth = 0) {
    if (value === null) return "null";
    if (Array.isArray(value)) return depth > 12 ? "array" : { array: value.length, item: value.length ? jsonShape(value[0], depth + 1) : null };
    if (typeof value === "object") {
      if (depth > 12) return "object";
      return Object.fromEntries(Object.entries(value).slice(0, 200).map(([key, item]) =>
        [/^\d{5,}$/.test(key) ? "[id]" : maskText(key), jsonShape(item, depth + 1)]));
    }
    return typeof value === "string" ? "string(" + value.length + ")" : typeof value;
  }
  function shapeOfText(text) {
    try { return JSON.stringify(jsonShape(JSON.parse(text))).slice(0, 60000); } catch { return ""; }
  }

  const URL_ATTRIBUTES = new Set(["href", "src", "action", "formaction", "poster", "data-src", "data-href", "data-url", "xlink:href"]);
  const KEEP_TEXT = "h1,h2,h3,h4,h5,h6,label,legend,button,th,dt,option,summary,[role=button],[role=heading]";
  const PERSONAL_PAGE = /\/thank[_-]?you(?:\/|$)|\/orders?(?:\/|$)|\/account(?:\/|$)/i;

  function fieldValues(root) {
    const values = new Set();
    for (const field of root.querySelectorAll("input, textarea")) {
      const type = String(field.type || "").toLowerCase();
      if (["hidden", "password", "checkbox", "radio", "submit", "button", "image", "file"].includes(type) ||
          /^cc-/.test(field.getAttribute("autocomplete") || "")) continue;
      const value = String(field.value || "").trim();
      if (value.length >= 2) values.add(value);
    }
    return [...values];
  }
  function sanitizeTree(root, options) {
    for (const element of [...root.querySelectorAll("*")]) {
      const tag = element.localName;
      if (tag === "script") {
        const text = element.textContent || "";
        if (text) {
          const shape = /json/i.test(element.getAttribute("type") || "") ? shapeOfText(text) : "";
          element.textContent = "";
          element.setAttribute("data-recorder-removed", text.length + " characters");
          if (shape) element.setAttribute("data-recorder-json", shape);
        }
      } else if (tag === "style") {
        const length = (element.textContent || "").length;
        element.textContent = "";
        element.setAttribute("data-recorder-removed", length + " characters");
      } else if (tag === "textarea") {
        element.textContent = "";
      } else if (tag === "template" && element.content) {
        sanitizeTree(element.content, options);
      }
      for (const { name, value } of [...element.attributes]) {
        const key = name.toLowerCase();
        if (key.startsWith("data-recorder-") || key === "class" || key === "style") continue;
        if (key.startsWith("on") || key === "nonce" || key === "integrity" || key === "srcdoc" || key === "selected" || key === "checked") {
          element.removeAttribute(name);
        } else if (key === "value") {
          const buttonLabel = (tag === "input" && /^(?:submit|button)$/i.test(element.getAttribute("type") || "")) || tag === "button";
          // The value of a choice names the option (e.g. a payment method), not something typed.
          const choice = tag === "input" && /^(?:radio|checkbox)$/i.test(element.getAttribute("type") || "");
          if (buttonLabel || choice || tag === "option") element.setAttribute(name, maskText(value, options.known));
          else element.setAttribute(name, value ? "[value]" : "");
        } else if (key === "content" && tag === "meta") {
          const shape = /^\s*[[{]/.test(value) ? shapeOfText(value) : "";
          element.setAttribute(name, shape || (/token|serialized|session|csrf|email|customer/i.test(element.getAttribute("name") || "")
            ? "[value]" : /^https?:/.test(value) ? maskUrl(value) : maskText(value, options.known)));
        } else if (key === "srcset") {
          element.setAttribute(name, "[removed]");
        } else if (URL_ATTRIBUTES.has(key)) {
          element.setAttribute(name, maskUrl(value));
        } else if (/^\s*[[{]/.test(value)) {
          element.setAttribute(name, shapeOfText(value) || "[value]");
        } else {
          element.setAttribute(name, /^https?:/.test(value) ? maskUrl(value) : maskText(value, options.known));
        }
      }
    }
    // Text: a name usually stands next to an address, phone or e-mail, so the whole block is masked.
    const texts = [];
    const collect = node => {
      for (const child of [...node.childNodes]) {
        if (child.nodeType === 8) child.remove();
        else if (child.nodeType === 3) { if (child.data.trim()) texts.push(child); }
        else if (child.nodeType === 1) collect(child);
      }
    };
    collect(root);
    const blocks = new Set();
    for (const text of texts) {
      if (text.parentElement?.closest("option,label")) continue;
      const personal = PERSONAL_LINE.test(text.data) || options.known.some(value => value.length >= 3 && text.data.includes(value));
      if (!personal) continue;
      let block = text.parentElement?.closest("address") || text.parentElement;
      for (let up = 0; up < 3 && block?.parentElement; up += 1) {
        if (block.parentElement.querySelectorAll("*").length > 14 || block.parentElement.querySelector("input,select,textarea,form")) break;
        block = block.parentElement;
      }
      if (block) blocks.add(block);
    }
    for (const text of texts) {
      const parent = text.parentElement;
      const kept = parent?.closest(KEEP_TEXT);
      if (!kept && (options.personalPage || [...blocks].some(block => block.contains(text)))) {
        text.data = "[text " + text.data.trim().length + "]";
      } else text.data = maskText(text.data, options.known);
    }
  }
  // Copies the page into an inert document (nothing is loaded or run) including shadow roots.
  function copyTree(source, target) {
    const originals = [...source.querySelectorAll("*")];
    const copies = [...target.querySelectorAll("*")];
    originals.forEach((element, index) => {
      let shadow = null;
      try { shadow = globalThis.chrome?.dom?.openOrClosedShadowRoot?.(element) || element.shadowRoot; } catch { shadow = element.shadowRoot; }
      if (!shadow || !copies[index]) return;
      const template = target.ownerDocument.createElement("template");
      template.setAttribute("data-recorder-shadow", shadow.mode || "open");
      for (const child of shadow.childNodes) template.content.appendChild(target.ownerDocument.importNode(child, true));
      copyTree(shadow, { ownerDocument: target.ownerDocument, querySelectorAll: selector => template.content.querySelectorAll(selector) });
      copies[index].prepend(template);
    });
  }
  function sanitizedHtml(doc, { known = [], pathname = "" } = {}) {
    const inert = doc.implementation.createHTMLDocument("");
    const copy = inert.importNode(doc.documentElement, true);
    copyTree(doc.documentElement, copy);
    const holder = inert.createElement("div");
    holder.appendChild(copy);
    holder.querySelector("#mellojoy-quick-purchase-status")?.remove();
    const values = [...new Set([...known, ...fieldValues(doc)])].filter(value => value.length >= 2).sort((a, b) => b.length - a.length);
    sanitizeTree(holder, { known: values, personalPage: PERSONAL_PAGE.test(pathname) });
    return "<!doctype html>\n" + holder.innerHTML;
  }

  globalThis.MellojoyCheckoutRecorderUtils = Object.freeze({
    maskText, maskUrl, jsonShape, fieldValues, sanitizedHtml, PERSONAL_PAGE
  });
})();
