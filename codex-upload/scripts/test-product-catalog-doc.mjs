import assert from "node:assert/strict";
import fs from "node:fs";
import { renderProductCatalogTable, replaceProductCatalogTable, validateVariantIdDocumentation } from "./sync-product-catalog-doc.mjs";

const fixture = [
  { code: "A001", name: "単独商品", texture: "もちもちもち", status: "未確認", enabledForPurchase: false },
  { code: "A002", name: "親シリーズ", texture: "複数", textureOptions: ["ムースクリーム", "もちもちもち"], status: "要確認", enabledForPurchase: false },
  { code: "A002-1", name: "子商品", texture: "ムースクリーム", parentCode: "A002", status: "確認済み", enabledForPurchase: false },
  { code: "A003-1", name: "親未登録の子", texture: "その他", parentCode: "A003", status: "未確認", enabledForPurchase: false }
];
const table = renderProductCatalogTable(fixture);
assert.match(table, /\| A002 \| 親シリーズ \| ムースクリーム／もちもちもち \| シリーズ／親商品 \| 要確認 \| OFF \|/);
assert.match(table, /\| A002-1 \| 子商品 \| ムースクリーム \| バリエーション（親：A002） \| 確認済み \| OFF \|/);
assert.match(table, /\| A003-1 \| 親未登録の子 \| その他 \| バリエーション（親：A003・親情報未登録） \| 未確認 \| OFF \|/);
assert.match(table, /\| A001 \| 単独商品 \| もちもちもち \| 単独商品・候補 \| 未確認 \| OFF \|/);
assert.ok(table.indexOf("A002-1") < table.indexOf("A003-1"), "枝番を数値順で並べること");

const markdown = `# Test

## 商品一覧（全0レコード）

説明文は維持する。

<!-- AUTO-GENERATED: PRODUCT-CATALOG-TABLE:START -->

old table

<!-- AUTO-GENERATED: PRODUCT-CATALOG-TABLE:END -->

## 注意事項

ユーザー提供の補足文は維持する。
`;
const updated = replaceProductCatalogTable(markdown, fixture);
assert.match(updated, /## 商品一覧（全4レコード）/);
assert.match(updated, /説明文は維持する。/);
assert.match(updated, /ユーザー提供の補足文は維持する。/);
assert.ok(!updated.includes("old table"));
assert.ok(updated.includes("<!-- AUTO-GENERATED: PRODUCT-CATALOG-TABLE:END -->"));
assert.equal(replaceProductCatalogTable(updated, fixture), updated, "生成処理が冪等であること");

const actualCatalog = JSON.parse(fs.readFileSync("extension/catalog.json", "utf8"));
const actualMarkdown = fs.readFileSync("docs/product-catalog.md", "utf8");
const actualUpdated = replaceProductCatalogTable(actualMarkdown, actualCatalog);
assert.equal(actualUpdated, actualMarkdown, "現行110商品の一覧を完全に再現できること");
const variantSummary = validateVariantIdDocumentation(actualCatalog, actualMarkdown);
assert.equal(variantSummary.documentedCount, actualCatalog.filter(item => item.variantId != null).length);
assert.throws(() => validateVariantIdDocumentation(
  [{ code: "A035", variantId: 1 }],
  "## 観測済みvariant ID\n| A035（テスト） | 2 | 観測値 |"
), /一致しません/);

console.log("Product catalog documentation tests passed");
