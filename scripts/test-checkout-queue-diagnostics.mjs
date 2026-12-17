import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const source = fs.readFileSync("extension/checkout-progress.js", "utf8");
function extractFunction(name, nextMarker) {
  const start = source.indexOf("  function " + name + "(");
  const end = source.indexOf(nextMarker, start);
  assert.ok(start >= 0 && end > start, name + "を本番コードから抽出できる");
  return source.slice(start, end).trim();
}
const detectQueue = vm.runInNewContext(
  "(" + extractFunction("detectCheckoutQueueIndicator", "\n  // Only queue and access-check screens") + ")",
  { String }
);
const diagnosticsSource = extractFunction("extractCheckoutQueueDiagnostics", "\n  function detectCheckoutError");
const diagnostics = vm.runInNewContext(
  "(" + diagnosticsSource + ")",
  { String, document: { title: "Checkout — Mellojoy" } }
);

assert.equal(detectQueue("順番待ちです。"), "queue-ja");
assert.equal(detectQueue("You are in line"), "queue-en");
assert.equal(detectQueue("Checkout", "キュー - MellojoyJapan - チェックアウト"), "queue-ja",
  "本文より先にdocument.titleへ表示された日本語queue状態を検知する");
assert.equal(detectQueue("Checkout", "Queue - MellojoyJapan"), "queue-en",
  "本文より先にdocument.titleへ表示された英語queue状態を検知する");
assert.equal(detectQueue("queue information", "Checkout - MellojoyJapan"), "",
  "本文に一般的なqueue語があるだけでは待機列と誤判定しない");
assert.equal(detectQueue("Checkoutへようこそ"), "");

const estimateJa = diagnostics("現在の待ち時間：約26分です。順番待ちをしています。");
assert.equal(estimateJa.queueEstimateText, "26分", "日本語の待ち時間表記を抽出する");
assert.equal(estimateJa.accessChallengeIndicator, "", "通常の待機表示をBot判定と誤分類しない");
assert.equal(estimateJa.pageTitle, "Checkout — Mellojoy");

const estimateEn = diagnostics("Estimated wait time: about 14 minutes.");
assert.equal(estimateEn.queueEstimateText, "14 minutes", "英語の待ち時間表記を抽出する");

assert.equal(diagnostics("Please verify that you are human.").accessChallengeIndicator,
  "human-verification", "人間確認チャレンジを識別する");
assert.equal(diagnostics("Unusual traffic detected.").accessChallengeIndicator,
  "unusual-traffic", "通常と異なる通信の表示を識別する");
assert.equal(diagnostics("セキュリティチェック中です").accessChallengeIndicator,
  "security-check", "セキュリティ確認表示を識別する");

assert.ok(source.includes("const signature = [state, indicator, errorCode, diagnostics.queueEstimateText"),
  "同じqueue-waiting状態でも待ち時間表示の更新を再送できる");
assert.ok(source.includes("...diagnostics, observedAt: Date.now()") && !source.includes("pageUrl: location.href"),
  "診断情報を含めつつCheckoutの生URLを送信しない");

console.log("Checkout queue diagnostics tests: PASS");
console.log("検証: 待機列判定・待ち時間抽出・アクセス確認表示・同一状態の表示更新");
console.log("個人情報やCheckout本文は保存せず、実ショップへの通信も行いません。");
