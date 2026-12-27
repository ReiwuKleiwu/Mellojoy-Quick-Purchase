// Unit test of the interface languages: detection, the one-time first choice, and that Japanese covers what is shown.
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const read = file => fs.readFileSync("extension/" + file, "utf8");
function load({ browserLanguage = "en-US", stored = {} } = {}) {
  const listeners = [], writes = [];
  const context = vm.createContext({
    console,
    chrome: {
      i18n: { getUILanguage: () => browserLanguage },
      storage: {
        local: {
          get: async key => ({ [key]: stored[key] }),
          set: async values => {
            writes.push({ ...values });
            Object.assign(stored, values);
            const changes = Object.fromEntries(Object.entries(values).map(([key, newValue]) => [key, { newValue }]));
            for (const listener of listeners) listener(changes, "local");
          }
        },
        onChanged: { addListener: listener => listeners.push(listener) }
      }
    }
  });
  vm.runInContext(read("i18n-ja.js"), context);
  vm.runInContext(read("i18n.js"), context);
  return { api: context.MellojoyI18n, texts: context.MellojoyTranslations.ja.texts, stored, writes };
}

// Browser language: Japanese stays Japanese, everything else becomes English.
const { api, texts } = load();
for (const [language, expected] of [["ja", "ja"], ["ja-JP", "ja"], ["JA_jp", "ja"], ["en-US", "en"], ["de", "en"], ["zh-CN", "en"], ["jav", "en"], ["", "en"]]) {
  assert.equal(api.detect(language), expected, "browser language " + language);
}

// First start: written once. Afterwards never again, whatever the browser says.
for (const [browserLanguage, expected] of [["ja", "ja"], ["de-DE", "en"]]) {
  const first = load({ browserLanguage });
  await first.api.chooseOnce();
  assert.equal(first.stored.uiLanguage, expected);
  await first.api.chooseOnce();
  assert.equal(first.writes.length, 1, "the first choice is written once");
}
const english = load({ browserLanguage: "ja", stored: { uiLanguage: "en" } });
await english.api.chooseOnce();
await english.api.ready;
assert.equal(english.writes.length, 0, "a Japanese user who wants English keeps English");
assert.equal(english.api.current(), "en");
const japanese = load({ browserLanguage: "de", stored: { uiLanguage: "ja" } });
await japanese.api.chooseOnce();
await japanese.api.ready;
assert.equal(japanese.writes.length, 0);
assert.equal(japanese.api.current(), "ja");
const seen = [];
japanese.api.onChange(language => seen.push(language));
await japanese.api.save("en");
await japanese.api.save("fr");
assert.deepEqual(seen, ["en"], "a change is reported live and unknown languages are ignored");
assert.equal(japanese.stored.uiLanguage, "en");

// Translating
const ja = text => api.translate(text, "ja");
assert.equal(api.translate("Arm today", "en"), "Arm today");
assert.equal(ja("  Arm today\n"), "  今日の監視を予約\n", "white space around a text stays");
assert.equal(ja("Last check 12 s ago."), "最終確認: 12秒前。");
assert.equal(ja("A stray sentence nobody translated."), "A stray sentence nobody translated.");
assert.equal(ja("A089 · ふわふわ"), "A089 · ふわふわ", "product names stay as they are");
assert.equal(ja("Last check 3 s ago. · Detection-only mode (no purchase)"), "最終確認: 3秒前。 · 検出のみモード（購入なし）");
assert.equal(ja("Wake up: Priority product in stock"), "起きてください: 優先商品が入荷しました");
assert.equal(ja("Monitoring stalled – no check for 8 s"), "監視が停止しました（8秒間確認なし）", "the placeholder is translated too");
assert.equal(ja("2 products in stock (verified) (1/3)"), "2商品が入荷（確認済み）（1/3）");
assert.equal(ja("Current window: 11:55–12:10 JST (restock 12:00) · 03:55–04:10 your time (default)"),
  "現在の監視時間: 日本時間 11:55–12:10（入荷 12:00） · 現地時間 03:55–04:10（初期設定）", "a placeholder stays within its part");
assert.equal(ja("Cart add request succeeded — 1 item added. Verifying the whole cart now."), "カートへの追加に成功しました — 1件追加しました。カート全体を確認しています。");
assert.equal(ja('Delete A001 "桜 · 餅" from the product catalog? If it is set in a purchase priority slot, that slot will also be cleared.'),
  "A001「桜 · 餅」をカタログから削除しますか？ 優先商品に設定されている場合は、その枠も解除されます。");
assert.equal(ja("Z095-2: no match (The selected variant is sold out)"), "Z095-2: 一致なし（選択したバリエーションは売り切れです）");
assert.equal(ja("SAT 26.12."), "12月26日(土)");
// Texts that are put together from several parts in the code
for (const text of [
  "Fetched 7 official images (product list 5, registered URLs 2; registered URLs checked 3). Unassigned images: 4 saved to the library. Exact SKU match assigned 1 new images. Existing and manually assigned images were kept. Images with unknown or multiple SKUs: 2. Assign them by hand in the library.",
  "Exported Git catalog update candidates. New candidates: 2 (A001, A002). Review the diff before applying to the official catalog.",
  "The backup will be merged into the current data.\nCandidates: 1 / newly discovered: 2 / images: 3 / measurements: 4.\nProducts with the same code are restored from the backup; products that exist only on this PC are kept. Monitoring and purchasing will be stopped. Continue?",
  "Have you checked the shop's cart and checkout yourself?\nUnlocking without checking can add the same products twice.",
  "Last alarm (test) stopped at 12:00:03 (acknowledged in the extension) · sound failed: no answer from the sound document",
  "Saved: 3 keywords / 1 of one character or less excluded",
  "In queue, about 1 h 5 min", "In queue, about 7 min", "Not bought · Cart check stopped",
  "You took over. The bot buys nothing until you unlock it. A cart add was already sent: check the shop's cart first.",
  "Checkout navigation failed · safety stop",
  "The purchase stopped — The shop's cart could not be read before buying (HTTP 503)"
]) {
  assert.doesNotMatch(ja(text).replace(/Git|SKU|URL|HTTP|PC/g, ""), /[A-Za-z]{3,}/, "fully translated: " + ja(text));
}

// Every translation keeps its placeholders.
const slots = text => [...new Set(text.match(/\{#?\d\}/g) || [])].sort().join();
for (const [source, translated] of Object.entries(texts)) {
  assert.equal(slots(translated), slots(source), "placeholders of: " + source);
  assert.ok(translated.trim(), "empty translation: " + source);
}

// Every fixed text of the pages has a translation. Scripts are separate files and comments hold no ">text<", so neither is read as text.
const decode = text => text.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").trim();
const missing = new Set();
for (const file of ["popup.html", "control.html"]) {
  const html = read(file).replace(/<(\w+) data-no-i18n>[^<]*<\/\1>/g, "");
  const shown = [...html.matchAll(/>([^<>]+)</g), ...html.matchAll(/\s(?:title|placeholder|aria-label)="([^"]+)"/g)].map(match => decode(match[1]));
  for (const text of shown) if (/[A-Za-z]{2,}/.test(text.replace(/Quick Purchase|Discord/g, "")) && !/^https:/.test(text) && ja(text) === text && !(text in texts)) missing.add(file + ": " + text);
}
// Every complete sentence in the code has one, except raw logs, exports and messages for developers.
const RAW = [
  /^(?:Plays the wake-up alarm|Generated from the extension's local data)/,
  /^Ignored a result that did not come|^The purchase session is missing its identity|^Not recorded: the purchase is not waiting/
];
for (const file of fs.readdirSync("extension").filter(name => name.endsWith(".js") && !name.startsWith("i18n"))) {
  for (const line of read(file).split("\n")) {
    if (/^\s*(?:\/\/|\*)|addCommunicationLog|console\./.test(line)) continue;
    for (const match of line.matchAll(/"((?:[^"\\]|\\.)*)"/g)) {
      let text;
      try { text = JSON.parse('"' + match[1] + '"'); } catch { continue; }
      if (!/^[A-Z][^{}<>]* [^{}<>]*[a-z)][.!?…]$/.test(text) || RAW.some(rule => rule.test(text))) continue;
      if (ja(text) === text) missing.add(file + ": " + text);
    }
  }
}
assert.deepEqual([...missing], [], "texts without a Japanese translation (add them to extension/i18n-ja.js)");
console.log("i18n: " + Object.keys(texts).length + " Japanese texts, detection, one-time choice and coverage OK");
