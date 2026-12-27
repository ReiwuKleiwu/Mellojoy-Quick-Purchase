import assert from "node:assert/strict";
import fs from "node:fs";

const content = fs.readFileSync("extension/content.js", "utf8");
const preflight = fs.readFileSync("extension/batch-purchase-preflight-utils.js", "utf8");
const dispatchUtils = fs.readFileSync("extension/detection-dispatch-utils.js", "utf8");
const background = fs.readFileSync("extension/background.js", "utf8");
const communicationTest = fs.readFileSync("scripts/test-batch-communication.mjs", "utf8");

// 回帰条件: 通常時はProduct JSONだけを使い、.js失敗時に限って同一商品のHTMLへフォールバックする。
const batchStart = content.indexOf("async function startBatchPurchase(");
const batchEnd = content.indexOf("\n  chrome.runtime.onMessage.addListener", batchStart);
assert.ok(batchStart >= 0 && batchEnd > batchStart, "メイン一括購入関数を特定できる");
const batchSource = content.slice(batchStart, batchEnd);
assert.ok(batchSource.includes('location.pathname !== "/"'), "一括購入はトップページ起点に限定される");
assert.ok(preflight.includes('shopifyAjaxPath("products/" + encodeURIComponent(handle) + ".js")'), "分離した事前確認モジュールからProduct JSONを取得する");
assert.ok(preflight.includes("loadProductJson(handle, code, inventoryDetectedAt)"), "候補照合からProduct JSON取得処理を呼び出す");
// The only navigation allowed here is direct buy's: straight to the shop's cart link, never to a product page.
const batchNavigations = batchSource.match(/location\.(?:assign|replace)\([^)]*\)|location\.href\s*=[^=][^;]*/g) || [];
assert.ok(!batchSource.includes("tabs.update"), "the batch route does not move the tab itself");
assert.deepEqual(batchNavigations, ["location.assign(directBuyUrl)"], "the batch route must not open a product page");
assert.ok(communicationTest.includes("商品ページ本体へのGETを行わない"), "通信モック回帰テストで商品ページHTMLを除外する");

// 回帰条件: 観測時刻→マージ送信→バックグラウンド→JSON開始の計測情報が連結される。
assert.ok(dispatchUtils.includes("detectionObservedAt: newestSnapshotAt || null"), "検知元ページの観測時刻を保持する");
assert.ok(preflight.includes("if (productJsonStartedAt === null) productJsonStartedAt = Date.now()"), "分離した事前確認モジュールで最初のProduct JSON fetch直前の時刻を記録する");
assert.ok(preflight.includes("productJsonStartedAt - detectionObservedAt"), "分離した事前確認モジュールで検知からJSON開始までの所要時間を算出する");
assert.ok(background.includes("Number(match.page.inventoryDetectedAt) || Number(match.page.detectedAt)"), "一致した商品ごとの最初の在庫検知時刻を購入セッションへ渡す");
assert.ok(background.includes("const candidateMatchedAt = Date.now()") && background.includes("candidateMatchedAt,"), "候補集約完了時刻を記録する");
assert.ok(background.includes("backgroundHandlingMs:"), "背景処理時間を記録する");

// 固定遅延の比較モデル。実ショップへ接続せず、ページ到着差の取りこぼしだけを比較する。
const arrivalGapsMs = [50, 200, 450, 700, 1000];
const windowsMs = [150, 300, 650, 900];
const backgroundHandlingMs = 15;
const productJsonStartupMs = 5;
console.log("検知→Product JSON開始 ベンチマーク（オフライン決定論モデル）");
console.log("ページ間到着差(ms): " + arrivalGapsMs.join(", "));
console.log("集約窓 | JSON開始遅延(ms) | 2ページ統合率");
for (const windowMs of windowsMs) {
  const included = arrivalGapsMs.filter(gap => gap <= windowMs).length;
  const delay = windowMs + backgroundHandlingMs + productJsonStartupMs;
  const rate = included / arrivalGapsMs.length;
  console.log(windowMs + " | " + delay + " | " + (rate * 100).toFixed(0) + "%");
}
const currentIncluded = arrivalGapsMs.filter(gap => gap <= 650).length;
const fasterIncluded = arrivalGapsMs.filter(gap => gap <= 300).length;
assert.equal(currentIncluded, 3, "650ms窓の想定統合率は3/5");
assert.equal(fasterIncluded, 2, "300ms窓では遅れて到着する候補を1件多く取りこぼす");
assert.ok(300 + backgroundHandlingMs + productJsonStartupMs < 650 + backgroundHandlingMs + productJsonStartupMs,
  "短い集約窓はJSON開始を早める");
assert.ok(fasterIncluded < currentIncluded, "短縮でページ間統合率が下がる場合は無条件採用しない");
console.log("判定: 300msへの一律短縮は採用しない。現行650msを維持し、実測ログを蓄積してから調整する。");
console.log("注意: 到着差は仮定値。実店舗の応答速度・在庫確保・購入成立時間を示すものではありません。");


const networkCases = [
  { label: "軽い", cart: 60, products: [90, 85, 95] },
  { label: "標準", cart: 140, products: [180, 160, 175] },
  { label: "混雑", cart: 280, products: [360, 330, 350] },
  { label: "遅延", cart: 520, products: [680, 610, 650] },
  { label: "高遅延", cart: 900, products: [1150, 1080, 1120] }
];
const percentile = (values, p) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)];
};
console.log("\\nカート事前確認とProduct JSONの並列化比較（可変遅延モデル）");
console.log("商品数 | 逐次 p50/p95(ms) | 並列 p50/p95(ms) | p50短縮");
for (const count of [1, 2, 3]) {
  const sequential = networkCases.map(sample =>
    sample.cart + Math.max(...sample.products.slice(0, count))
  );
  const parallel = networkCases.map(sample =>
    Math.max(sample.cart, ...sample.products.slice(0, count))
  );
  assert.ok(parallel.every((value, index) => value <= sequential[index]),
    "並列化が逐次処理より遅くならない");
  assert.ok(parallel.some((value, index) => value < sequential[index]),
    "並列化で少なくとも一部の遅延を短縮する");
  const p50Sequential = percentile(sequential, 0.5);
  const p95Sequential = percentile(sequential, 0.95);
  const p50Parallel = percentile(parallel, 0.5);
  const p95Parallel = percentile(parallel, 0.95);
  console.log(count + " | " + p50Sequential + "/" + p95Sequential +
    " | " + p50Parallel + "/" + p95Parallel +
    " | " + (p50Sequential - p50Parallel));
}
console.log("可変遅延モデルの値も仮定入力であり、実測したショップの通信時間ではありません。");
