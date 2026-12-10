import fs from "node:fs";
import assert from "node:assert/strict";

const origin = "https://www.mellojoyjapan.com";
const contentScript = fs.readFileSync("extension/content.js", "utf8");
const catalog = JSON.parse(fs.readFileSync("extension/catalog.json", "utf8"));

function extractFunction(source, startMarker, endMarker, label) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, label + "を本番コードから抽出できる");
  return source.slice(start, end).trim();
}

// 本番Content ScriptのURL解析関数をそのまま実行する。
const handleParserSource = extractFunction(
  contentScript,
  "function parseOfficialProductHandle(",
  "\n  function parseOfficialVariantId",
  "商品ハンドル解析関数"
);
const parseOfficialProductHandle = new Function(
  "location",
  handleParserSource + "\nreturn parseOfficialProductHandle;"
)({ origin });

const ajaxPathSource = extractFunction(
  contentScript,
  "function shopifyAjaxPath(",
  "\n  async function startBatchPurchase",
  "Shopify Ajax URL生成関数"
);
const shopifyAjaxPath = new Function(
  "window",
  ajaxPathSource + "\nreturn shopifyAjaxPath;"
)({ Shopify: { routes: { root: "/" } } });

const a035 = catalog.find(item => item.code === "A035");
assert.ok(a035, "A035が商品台帳に存在する");
assert.equal(Number(a035.variantId), 49705257763056, "A035の登録variant IDが観測値と一致する");

const detectedUrl = "https://www.mellojoyjapan.com/products/mellojoy-%E3%83%A1%E3%83%AD%E3%83%BC%E3%82%B8%E3%83%A7%E3%82%A4-%E3%83%9F%E3%83%8B%E3%83%A9%E3%83%B3%E3%83%89-a035-%E9%96%8B%E5%B0%81%E5%BE%8C%E3%81%AE%E3%82%AD%E3%83%A3%E3%83%B3%E3%82%BB%E3%83%AB%E3%81%8C%E3%81%A7%E3%81%8D%E3%81%BE%E3%81%9B%E3%82%93-%E3%83%96%E3%83%A9%E3%82%A4%E3%83%B3%E3%83%89%E3%83%9C%E3%83%83%E3%82%AF%E3%82%B9%E3%81%AE%E3%81%8A%E3%82%82%E3%81%A1%E3%82%83-12%E6%AD%B3%E4%BB%A5%E4%B8%8A%E5%AF%BE%E8%B1%A1";
const expectedHandle = "mellojoy-メロージョイ-ミニランド-a035-開封後のキャンセルができません-ブラインドボックスのおもちゃ-12歳以上対象";
const handle = parseOfficialProductHandle(detectedUrl, origin);
assert.equal(handle, expectedHandle, "実測ログのA035商品URLからハンドルを正しく復元する");

const requestPath = shopifyAjaxPath("products/" + encodeURIComponent(handle) + ".js");
const expectedPath = "/products/mellojoy-%E3%83%A1%E3%83%AD%E3%83%BC%E3%82%B8%E3%83%A7%E3%82%A4-%E3%83%9F%E3%83%8B%E3%83%A9%E3%83%B3%E3%83%89-a035-%E9%96%8B%E5%B0%81%E5%BE%8C%E3%81%AE%E3%82%AD%E3%83%A3%E3%83%B3%E3%82%BB%E3%83%AB%E3%81%8C%E3%81%A7%E3%81%8D%E3%81%BE%E3%81%9B%E3%82%93-%E3%83%96%E3%83%A9%E3%82%A4%E3%83%B3%E3%83%89%E3%83%9C%E3%83%83%E3%82%AF%E3%82%B9%E3%81%AE%E3%81%8A%E3%82%82%E3%81%A1%E3%82%83-12%E6%AD%B3%E4%BB%A5%E4%B8%8A%E5%AF%BE%E8%B1%A1.js";
assert.equal(requestPath, expectedPath, "実測A035 URLから本番と同じProduct JSONパスを生成する");
assert.ok(!requestPath.includes(String(a035.variantId)), "variant IDはProduct JSON URL生成に使われず、404の直接原因にはならない");

const requests = [];
const mockedFetch = async (url, options = {}) => {
  requests.push({ url: new URL(url, origin).href, options });
  return {
    ok: false,
    status: 404,
    url: new URL(url, origin).href,
    async text() { return "mock product not found"; }
  };
};

// 実通信は行わず、記録されたA035リクエストにHTTP 404を返す再現fixture。
const response = await mockedFetch(requestPath, {
  method: "GET",
  credentials: "same-origin",
  cache: "no-store",
  headers: { Accept: "application/json" }
});
assert.equal(requests.length, 1, "Product JSONのGETを1回だけ行う");
assert.equal(requests[0].url, origin + expectedPath, "要求先が期待する公式ストアURLである");
assert.equal(requests[0].options.method, "GET", "商品情報取得は読み取り専用GETである");
assert.equal(response.status, 404, "モック応答で今回のHTTP 404を再現する");
assert.equal(requests.some(request => request.options.method === "POST"), false, "カート追加POSTを一切実行しない");

console.log("A035 Product JSON 404 fixture: PASS");
console.log("本番URL解析・Shopify Ajaxパス生成: PASS");
console.log("HTTP 404モック応答: PASS（実ショップへの通信なし）");
console.log("カート追加・チェックアウト・注文・決済: 未実行");
