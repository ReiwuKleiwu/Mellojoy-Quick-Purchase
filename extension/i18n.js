// Language of the interface: English or Japanese.
// English is the source language. The code, storage, logs and exports only ever contain English; a text is
// translated at the moment it is shown (page, shop badge, notification, Discord). So a translation can never
// change what the bot decides, and stored texts follow a later change of the language.
// The browser's language picks the first setting once. After that only the user changes it.
(() => {
  "use strict";
  const STORAGE_KEY = "uiLanguage";
  const LANGUAGES = Object.freeze(["en", "ja"]);
  const isLanguage = value => LANGUAGES.includes(value);

  function detect(browserLanguage) {
    let language = browserLanguage;
    if (language === undefined) {
      try { language = globalThis.chrome?.i18n?.getUILanguage?.(); } catch {}
      language = language || globalThis.navigator?.language;
    }
    return /^ja(?:[-_]|$)/i.test(String(language || "")) ? "ja" : "en";
  }

  // Translations (i18n-ja.js): "{0}" stands for any text, "{#0}" for a number. What a placeholder caught is translated too.
  const compiled = new Map();
  function dictionary(language) {
    if (compiled.has(language)) return compiled.get(language);
    const source = globalThis.MellojoyTranslations?.[language];
    if (!source) return null;
    const exact = new Map(), patterns = [];
    for (const [english, translated] of Object.entries(source.texts)) {
      if (!/\{#?\d\}/.test(english)) { exact.set(english, translated); continue; }
      const slots = [];
      const body = english.split(/(\{#?\d\})/).map(part => {
        const slot = /^\{(#?)(\d)\}$/.exec(part);
        if (!slot) return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        slots.push(slot[2]);
        return slot[1] ? "([\\d.,]+)" : "([\\s\\S]+?)";
      }).join("");
      patterns.push({ regex: new RegExp("^" + body + "$"), slots, translated, weight: english.replace(/\{#?\d\}/g, "").length });
    }
    // The most specific pattern wins.
    patterns.sort((a, b) => b.weight - a.weight);
    const result = { exact, patterns, rules: source.rules || [], cache: new Map() };
    compiled.set(language, result);
    return result;
  }
  function lookUp(text, entry, language, depth, acrossParts = false) {
    const exact = entry.exact.get(text);
    if (exact !== undefined) return exact;
    for (const [regex, write] of entry.rules) {
      const match = regex.exec(text);
      if (match) return write(match);
    }
    for (const { regex, slots, translated } of entry.patterns) {
      const match = regex.exec(text);
      // "{0}" ends where the next part of a list begins; it may run on only if nothing else fits.
      if (!match || (!acrossParts && match.slice(1).some(value => /\n| · | — /.test(value)))) continue;
      const values = Object.fromEntries(slots.map((slot, index) => [slot, translateText(match[index + 1], entry, language, depth + 1)]));
      return translated.replace(/\{#?(\d)\}/g, (whole, slot) => values[slot] ?? whole);
    }
    return null;
  }
  // Texts are often put together from parts: lines, lists with " · " or " / ", "title — message", sentences, "code: reason".
  const SEPARATORS = [/(\n+)/, /( · )/, /( — )/, /( \/ )/, /((?<=[.!?…])\s+)/, /(: )/];
  function translateText(text, entry, language, depth = 0) {
    const [, before, core, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
    if (!core || depth > 6 || !/[A-Za-z]/.test(core)) return text;
    const found = lookUp(core, entry, language, depth);
    if (found !== null) return before + found + after;
    for (const separator of SEPARATORS) {
      const parts = core.split(separator);
      if (parts.length < 3) continue;
      let result = "";
      for (let start = 0; start < parts.length; start += 2) {
        // Several parts may be known as one text: the longest known run wins.
        let end = parts.length, known = null;
        while (end > start + 1 && (known = lookUp(parts.slice(start, end).join(""), entry, language, depth)) === null) end -= 2;
        // Japanese sentences follow each other without a space.
        if (start) result += parts[start - 1] === " " && /[。！？]$/.test(result) ? "" : parts[start - 1];
        result += known ?? translateText(parts[start], entry, language, depth + 1);
        if (known !== null) start = end - 1; // The last part of the run; the loop goes on after it.
      }
      if (result !== core) return before + result + after;
    }
    return before + (lookUp(core, entry, language, depth, true) ?? core) + after;
  }
  function translate(value, language = current) {
    const text = String(value ?? "");
    if (language === "en" || !text) return text;
    const entry = dictionary(language);
    if (!entry) return text;
    if (entry.cache.has(text)) return entry.cache.get(text);
    const result = translateText(text, entry, language);
    if (entry.cache.size > 5000) entry.cache.clear();
    entry.cache.set(text, result);
    return result;
  }

  let current = detect();
  const listeners = new Set();
  function apply(value) {
    const next = isLanguage(value) ? value : detect();
    if (isExtensionPage) { try { localStorage.setItem(STORAGE_KEY, next); } catch {} }
    if (next === current) return;
    current = next;
    for (const listener of listeners) listener(next);
  }

  const isExtensionPage = typeof document !== "undefined" && globalThis.location?.protocol === "chrome-extension:";
  if (isExtensionPage) {
    // The cached choice is there before the first paint; storage follows a moment later.
    try { const cached = localStorage.getItem(STORAGE_KEY); if (isLanguage(cached)) current = cached; } catch {}
    translatePage();
  }
  let ready = Promise.resolve();
  if (globalThis.chrome?.storage?.local) {
    ready = Promise.resolve(chrome.storage.local.get(STORAGE_KEY)).then(state => apply(state?.[STORAGE_KEY])).catch(() => {});
    chrome.storage.onChanged?.addListener((changes, area) => {
      if (area === "local" && changes[STORAGE_KEY]) apply(changes[STORAGE_KEY].newValue);
    });
  }

  // Called by the background only: writes the browser's language once and never touches an existing choice.
  async function chooseOnce() {
    const { [STORAGE_KEY]: stored } = await chrome.storage.local.get(STORAGE_KEY);
    if (!isLanguage(stored)) await chrome.storage.local.set({ [STORAGE_KEY]: detect() });
  }

  // Popup and Control room: every text the page shows passes through here before the browser paints it. The
  // English original is remembered per node, so the language can change at any time without a reload.
  function translatePage() {
    const ATTRIBUTES = ["title", "placeholder", "aria-label"];
    const SKIP = "script, style, textarea, .communication-entry, [data-no-i18n]"; // The raw log stays as it was written.
    const texts = new WeakMap(), attributes = new WeakMap();
    const show = (known, value) => {
      const source = known && known.shown === value ? known.source : value;
      return { source, shown: translate(source) };
    };
    function translateNode(node) {
      if (current === "en" && !texts.has(node)) return;
      if (!node.parentElement || node.parentElement.closest(SKIP)) return;
      const next = show(texts.get(node), node.data);
      texts.set(node, next);
      if (node.data !== next.shown) node.data = next.shown;
    }
    function translateAttribute(element, name) {
      const known = attributes.get(element) || {};
      if (!element.hasAttribute(name) || (current === "en" && !known[name]) || element.closest("[data-no-i18n]")) return;
      const value = element.getAttribute(name), next = show(known[name], value);
      attributes.set(element, { ...known, [name]: next });
      if (value !== next.shown) element.setAttribute(name, next.shown);
    }
    function translateTree(root) {
      if (root.nodeType === Node.TEXT_NODE) return translateNode(root);
      if (root.nodeType !== Node.ELEMENT_NODE) return;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
      for (let node = root; node; node = walker.nextNode()) {
        if (node.nodeType === Node.TEXT_NODE) translateNode(node);
        else for (const name of ATTRIBUTES) if (node.hasAttribute(name)) translateAttribute(node, name);
      }
    }
    const translateAll = () => {
      document.documentElement.lang = current;
      translateTree(document.documentElement);
    };
    new MutationObserver(records => {
      for (const record of records) {
        if (record.type === "characterData") translateNode(record.target);
        else if (record.type === "attributes") translateAttribute(record.target, record.attributeName);
        else for (const node of record.addedNodes) translateTree(node);
      }
    }).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTES });
    listeners.add(translateAll);
    translateAll();
  }

  globalThis.MellojoyI18n = Object.freeze({
    STORAGE_KEY, LANGUAGES, detect, translate, chooseOnce, ready,
    current: () => current,
    onChange: listener => { listeners.add(listener); },
    save: value => isLanguage(value) ? chrome.storage.local.set({ [STORAGE_KEY]: value }) : Promise.resolve()
  });
})();
