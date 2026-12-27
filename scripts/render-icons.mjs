// Renders extension/icon.svg to the PNG sizes the browser needs for the toolbar and extension list.
// Usage: node scripts/render-icons.mjs
import fs from "node:fs";
import { chromium } from "playwright";
const svg = fs.readFileSync("extension/icon.svg", "utf8");
const browser = await chromium.launch();
fs.mkdirSync("extension/icons", { recursive: true });
for (const size of [16, 32, 48, 128]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  await page.screenshot({ path: `extension/icons/icon-${size}.png`, omitBackground: true });
}
await browser.close();
