import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const context = { URL };
context.globalThis = context;
vm.runInNewContext(fs.readFileSync("extension/collection-json-utils.js", "utf8"), context);
const { readProducts, createStockRace } = context.MellojoyCollectionJsonUtils;
const plain = value => JSON.parse(JSON.stringify(value));
const options = { codeRegex: /\b(?:A|B|D|Z)\d{3}(?:-\d{1,2})?\b/g, isOfficialImageUrl: url => url.startsWith("https://cdn.shopify.com/") };
const product = (handle, title, availability, extra = {}) => ({ handle, title, variants: availability.map((available, id) => ({ id, available })), ...extra });

const items = plain(readProducts({ products: [
  product("donut", "Mellojoy -  Donut 【A041】", [false, true], { images: [{ src: "https://cdn.shopify.com/a.png" }] }),
  product("sakura", "Sakura", [false], { images: [{ src: "https://evil.example/a.png" }] }),
  product("no-stock-data", "Unknown", [undefined]), product("bad/handle", "Bad", [true]), null
] }, options));
assert.deepEqual(items, [
  { code: "A041", name: "Mellojoy - Donut 【A041】", productTitle: "Mellojoy - Donut 【A041】", url: "https://www.mellojoyjapan.com/products/donut",
    variantId: null, imageUrl: "https://cdn.shopify.com/a.png", available: true, state: "available", isProductPage: false },
  { code: "", name: "Sakura", productTitle: "Sakura", url: "https://www.mellojoyjapan.com/products/sakura",
    variantId: null, imageUrl: "", available: false, state: "sold-out", isProductPage: false }
]);
assert.equal(plain(readProducts({ products: [product("x", "X", ["true"]), product("y", "Y", [false])] }, options)).length, 1, "only a real yes or no counts");
for (const broken of [null, {}, { products: [] }, { products: [product("x", "X", [undefined])] }]) assert.throws(() => readProducts(broken, options));

// Which list showed the product first?
const race = createStockRace();
const at = (state, url = "https://www.mellojoyjapan.com/products/donut") => ({ code: "A041", url, state });
assert.equal(race.record("collection", [at("sold-out")], 1000).length, 0);
assert.equal(race.record("collection-json", [], 1000).length, 0);
const [first] = race.record("collection-json", [at("available")], 1500, 1290);
assert.deepEqual([first.firstPageType, first.behindFirstMs, first.atFirstLook, first.requestStartedAt], ["collection-json", 0, false, 1290]);
const [second] = race.record("collection", [at("unknown", "https://www.mellojoyjapan.com/products/donut?variant=1")], 1900);
assert.deepEqual([second.pageType, second.firstPageType, second.behindFirstMs], ["collection", "collection-json", 400]);
assert.equal(race.record("collection", [at("unknown")], 2900).length, 0, "reported once");
assert.equal(race.record("homepage", [at("available")], 3000)[0].atFirstLook, true);

const scripts = JSON.parse(fs.readFileSync("extension/manifest.json", "utf8")).content_scripts.find(entry => entry.js.includes("content.js")).js;
assert.ok(scripts.indexOf("collection-json-utils.js") >= 0 && scripts.indexOf("collection-json-utils.js") < scripts.indexOf("content.js"));
console.log("Product data list tests passed.");
