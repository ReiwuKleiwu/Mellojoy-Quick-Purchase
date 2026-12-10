import assert from "node:assert/strict";
import fs from "node:fs";

const popupHtml = fs.readFileSync("extension/popup.html", "utf8");
const popup = fs.readFileSync("extension/popup.js", "utf8");
const background = fs.readFileSync("extension/background.js", "utf8");
const contentScript = fs.readFileSync("extension/content.js", "utf8");

assert.match(popupHtml, /id="cancelPurchase"/,
  "購入進行中に使える手動キャンセル操作をPopupへ置く");
assert.match(popup, /\$\("#cancelPurchase"\)\.addEventListener\("click"/,
  "Popupのキャンセル操作をclick handlerへ接続する");
assert.match(popup, /type:\s*"CANCEL_PURCHASE"/,
  "PopupからBackgroundへCANCEL_PURCHASEを送る");
assert.match(background, /message\?\.type\s*===\s*"CANCEL_PURCHASE"/,
  "Backgroundで手動キャンセルmessageを受ける");
assert.match(background, /status:\s*"stopped"[\s\S]{0,300}reason/,
  "購入セッションへ停止状態と理由を保存する");
assert.match(background, /purchaseSession\.status\s*===?\s*["']stopped["']|purchaseSession\.status\s*!==?\s*["']stopped["']/,
  "停止済みセッションへの遅延結果を拒否する");
assert.match(contentScript, /message\?\.type\s*===\s*"CANCEL_PURCHASE"/,
  "Content Scriptで実行中の一括購入をキャンセルする");
assert.match(contentScript, /manualCancelRequested|activeBatchPurchase/,
  "遅延したProduct JSON完了後もPOST前に手動キャンセル状態を確認する");

console.log("Batch manual cancellation path contract: PASS");
