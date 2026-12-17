// Runs the production DOM collector in a real browser DOM against markup modelled on the live
// shop homepage (2026-12-17): products appear in the menu drawer (li, no stock tag), in promo
// rows and in the "mj-hot" grid, where each card is a single <a class="mj-card"> link that
// carries the sold-out tag. No network access: the page is a blank local document.
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";

const card = (code, slug, soldOut) => `<a href="/products/${slug}" class="mj-card mj-card--grid">
  <div class="mj-card__media"><img src="//www.mellojoyjapan.com/cdn/shop/files/${slug}.jpg" alt="Mellojoy【${code}】">
  <div class="mj-tags">${soldOut ? '<span class="mj-tag mj-tag--sold-out">売り切れ</span>' : ""}</div></div>
  <div class="mj-card__body"><div class="mj-card__meta"><p class="mj-card__title">Mellojoy - 商品【${code}】【 開封後のキャンセルができません】</p></div>
  <div class="mj-card__price"><div><span class="price"><span class="notranslate ht-money">¥2,799 JPY</span></span></div></div></div></a>`;
const html = `<!doctype html><html><body>
<ul class="menu-drawer__featured-content-list">
  <li class="menu-drawer__featured-content-list-item"><product-card-link><div class="resource-card" href="/products/z095-2">
    <a class="resource-card__link" href="/products/z095-2"><span class="visually-hidden">Mellojoy【Z095-2】</span></a></div></product-card-link></li>
</ul>
<section class="section-mj-hot"><div class="mj mj-hot"><div class="mj-container"><div class="mj-hot__grid">
${card("Z095-2", "z095-2", true)}
${card("A043", "a043", true)}
${card("B002", "b002", false)}
</div></div></div></section>
<section class="section-mj-promo"><div class="mj-promo__row"><a href="/products/a043" class="mj-promo__link">Mellojoy【A043】</a></div></section>
</body></html>`;

const collectorSource = fs.readFileSync("extension/dom-product-collector.js", "utf8");
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || "chromium" });
try {
  const page = await browser.newPage();
  await page.route("**/*", route => route.request().resourceType() === "document"
    ? route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><html><body></body></html>" })
    : route.abort());
  await page.goto("https://www.mellojoyjapan.com/");
  const items = await page.evaluate(({ html, collectorSource }) => {
    (0, eval)(collectorSource);
    const doc = new DOMParser().parseFromString(html, "text/html");
    return globalThis.MellojoyDomProductCollector.collect(doc, "https://www.mellojoyjapan.com/", {}, {
      codeRegex: /\b(?:A|B|D|Z)\d{3}(?:-\d{1,2})?\b/g, soldOutRegex: /売り切れ|在庫切れ|sold\s*out|out\s*of\s*stock/i,
      addLabelRegex: /カートに追加|add\s*to\s*cart|購入する/i, visible: () => true,
      buttonText: button => button.textContent || "", officialImageUrl: () => "",
      expectedOrigin: "https://www.mellojoyjapan.com", documentRef: document, cssEscape: value => CSS.escape(value)
    }).map(item => ({ code: item.code, state: item.state, url: item.url }));
  }, { html, collectorSource });
  const byCode = Object.fromEntries(items.map(item => [item.code, item]));
  assert.deepEqual(Object.keys(byCode).sort(), ["A043", "B002", "Z095-2"], "every mj-card product is collected");
  assert.equal(byCode["Z095-2"].state, "sold-out", "the grid's sold-out tag wins over the untagged menu entry");
  assert.equal(byCode.A043.state, "sold-out", "an untagged promo link must not turn a sold-out product into unknown");
  assert.equal(byCode.B002.state, "unknown", "an in-stock card has no tag and no buy button: unknown, not sold-out");
  assert.equal(byCode.B002.url, "https://www.mellojoyjapan.com/products/b002");
  console.log("mj-card collector test passed:", JSON.stringify(items.map(item => item.code + ":" + item.state)));
} finally {
  await browser.close();
}
