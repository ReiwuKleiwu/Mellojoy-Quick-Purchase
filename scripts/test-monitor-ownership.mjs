import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
const source = fs.readFileSync("extension/background.js", "utf8");
const start = source.indexOf("function isAllowedDetectionSender(");
const end = source.indexOf("\nfunction japanDate(", start);
assert.ok(start >= 0 && end > start, "本番の検知送信元ゲートを取得できる");
const gate = vm.runInNewContext("(" + source.slice(start, end).trim() + ")", { URL });
const idle = { status: "idle" }, opening = { status: "opening-product", tabId: 11 };
const cases = [
["所有者トップ", "https://www.mellojoyjapan.com/", 11, 11, idle, true],
["別トップタブ", "https://www.mellojoyjapan.com/", 12, 11, idle, false],
["商品一覧直開き", "https://www.mellojoyjapan.com/collections/all", 11, 11, idle, false],
["商品一覧別パス", "https://www.mellojoyjapan.com/collections/new", 11, 11, idle, false],
["購入遷移中の商品", "https://www.mellojoyjapan.com/products/sample", 11, 11, opening, true],
["待機中の商品", "https://www.mellojoyjapan.com/products/sample", 11, 11, idle, false],
["別タブの商品", "https://www.mellojoyjapan.com/products/sample", 12, 11, opening, false],
["外部サイト", "https://example.com/", 11, 11, idle, false],
["不正URL", "not a url", 11, 11, idle, false]
];
for (const [name, url, tab, owner, session, expected] of cases) assert.equal(gate(url, tab, owner, session), expected, name);
console.log("監視所有者・検知送信元ゲート: " + cases.length + "ケース PASS");
console.log("商品一覧タブ・非所有タブ・待機中の商品ページからの検知を拒否します。");
console.log("オフライン実行: 公式サイト・カート・チェックアウトには接続していません。");
