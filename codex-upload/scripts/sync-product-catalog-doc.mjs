import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const catalogPath = path.join(root, "extension", "catalog.json");
const markdownPath = path.join(root, "docs", "product-catalog.md");
const START = "<!-- AUTO-GENERATED: PRODUCT-CATALOG-TABLE:START -->";
const END = "<!-- AUTO-GENERATED: PRODUCT-CATALOG-TABLE:END -->";

function cell(value) {
  return String(value ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

export function renderProductCatalogTable(catalog) {
  if (!Array.isArray(catalog)) throw new TypeError("商品カタログは配列である必要があります。");
  const codes = new Set(catalog.map(item => String(item?.code || "")));
  const parentCodes = new Set(catalog.map(item => item?.parentCode).filter(Boolean));
  const sorted = [...catalog].sort((a, b) => String(a.code).localeCompare(String(b.code), "en", { numeric: true }));
  const rows = sorted.map(item => {
    const code = String(item.code || "");
    const parentCode = String(item.parentCode || "");
    const options = Array.isArray(item.textureOptions) ? item.textureOptions.filter(Boolean) : [];
    const texture = options.length
      ? options.join("／")
      : item.texture === "複数" ? "" : String(item.texture || "");
    const kind = parentCode
      ? "バリエーション（親：" + parentCode + (codes.has(parentCode) ? "" : "・親情報未登録") + "）"
      : parentCodes.has(code) || options.length
        ? "シリーズ／親商品"
        : "単独商品・候補";
    return "| " + cell(code) + " | " + cell(item.name) + " | " + cell(texture) + " | " +
      cell(kind) + " | " + cell(item.status) + " | " + (item.enabledForPurchase === true ? "ON" : "OFF") + " |";
  });
  return [
    "| 商品コード | 商品名 | 手触り | 登録区分・親コード | ステータス | 購入 |",
    "|---|---|---|---|---|---|",
    ...rows
  ].join("\n");
}

export function replaceProductCatalogTable(markdown, catalog) {
  const headingMatches = [...markdown.matchAll(/^## 商品一覧（全\d+レコード）$/gm)];
  if (headingMatches.length !== 1) throw new Error("商品一覧の見出しが一意に見つかりません。");
  const startCount = markdown.split(START).length - 1;
  const endCount = markdown.split(END).length - 1;
  if (startCount !== 1 || endCount !== 1) throw new Error("商品一覧テーブルの自動生成マーカーが不正です。");
  const startIndex = markdown.indexOf(START) + START.length;
  const endIndex = markdown.indexOf(END);
  if (endIndex <= startIndex) throw new Error("商品一覧テーブルのマーカー順序が不正です。");
  const updatedHeading = markdown.replace(/^## 商品一覧（全\d+レコード）$/m, "## 商品一覧（全" + catalog.length + "レコード）");
  const updatedStart = updatedHeading.indexOf(START) + START.length;
  const updatedEnd = updatedHeading.indexOf(END);
  const prefix = updatedHeading.slice(0, updatedStart).replace(/\s*$/, "");
  const suffix = updatedHeading.slice(updatedEnd + END.length).replace(/^\s*/, "");
  return prefix + "\n\n" + renderProductCatalogTable(catalog) + "\n\n" + END + "\n\n" + suffix;
}

export function validateVariantIdDocumentation(catalog, markdown) {
  const sectionIndex = markdown.indexOf("## 観測済みvariant ID");
  if (sectionIndex < 0) throw new Error("観測済みvariant IDの節が見つかりません。");
  const section = markdown.slice(sectionIndex);
  const documented = new Map();
  for (const line of section.split("\n")) {
    const match = line.match(/^\|\s*([ADZ]\d{3}(?:-\d{1,2})?)（[^|]*）\s*\|\s*(\d+)\s*\|/);
    if (!match) continue;
    const [, code, idText] = match;
    if (documented.has(code)) throw new Error("variant IDの記載が重複しています: " + code);
    documented.set(code, Number(idText));
  }
  const catalogByCode = new Map(catalog.map(item => [item.code, item]));
  for (const [code, id] of documented) {
    const item = catalogByCode.get(code);
    if (!item) throw new Error("variant IDの記載先商品がカタログにありません: " + code);
    if (Number(item.variantId) !== id) throw new Error("variant IDがカタログと一致しません: " + code);
  }
  for (const item of catalog.filter(entry => entry.variantId != null)) {
    if (documented.get(item.code) !== Number(item.variantId)) {
      throw new Error("カタログのvariant IDがMarkdownにありません、または不一致です: " + item.code);
    }
  }
  return { documentedCount: documented.size };
}

async function main() {
  const mode = process.argv[2];
  if (mode !== "--check" && mode !== "--write") {
    throw new Error("使い方: node scripts/sync-product-catalog-doc.mjs --check|--write");
  }
  const catalog = JSON.parse(fs.readFileSync(catalogPath, "utf8"));
  const current = fs.readFileSync(markdownPath, "utf8");
  const updated = replaceProductCatalogTable(current, catalog);
  const variantSummary = validateVariantIdDocumentation(catalog, updated);
  if (mode === "--write") {
    fs.writeFileSync(markdownPath, updated, "utf8");
    process.stdout.write("商品一覧を更新しました: " + catalog.length + "件、variant ID " + variantSummary.documentedCount + "件\n");
    return;
  }
  if (updated !== current) {
    throw new Error("docs/product-catalog.md の商品一覧が extension/catalog.json と一致しません。--write で更新してください。");
  }
  process.stdout.write("商品一覧整合性OK: " + catalog.length + "件、variant ID " + variantSummary.documentedCount + "件\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => {
    process.stderr.write(String(error.stack || error) + "\n");
    process.exitCode = 1;
  });
}
