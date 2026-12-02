import fs from "node:fs";
import assert from "node:assert/strict";

const manifest = JSON.parse(fs.readFileSync("extension/manifest.json", "utf8"));
const catalog = JSON.parse(fs.readFileSync("extension/catalog.json", "utf8"));

assert.equal(manifest.manifest_version, 3, "Manifest V3であること");
assert.equal(manifest.background.service_worker, "background.js");
assert.ok(manifest.host_permissions.includes("https://www.mellojoyjapan.com/*"));
assert.ok(Array.isArray(catalog) && catalog.length > 0, "商品台帳が空でないこと");

const seen = new Set();
for (const item of catalog) {
  assert.match(item.code, /^(A\d{3}|Z\d{3}(?:-\d{1,2})?)$/, `不正な商品コード: ${item.code}`);
  assert.ok(item.name, `商品名が空: ${item.code}`);
  assert.ok(item.status, `確認ステータスが空: ${item.code}`);
  assert.equal(item.enabledForPurchase, false, `初期状態で自動購入対象になっている: ${item.code}`);
  assert.ok(!seen.has(item.code), `商品コード重複: ${item.code}`);
  seen.add(item.code);
}

console.log(`検証OK: Manifest V3 / 商品台帳 ${catalog.length}件 / コード重複なし / 初期自動購入OFF`);
