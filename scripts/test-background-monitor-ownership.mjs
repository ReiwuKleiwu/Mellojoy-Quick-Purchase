import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
const backgroundSource = fs.readFileSync("extension/background.js", "utf8");
const utilitySource = fs.readFileSync("extension/background-monitor-ownership-utils.js", "utf8");
const utilityContext = { URL, Number, Array, Object, String, globalThis: null };
utilityContext.globalThis = utilityContext;
vm.runInNewContext(utilitySource, utilityContext);
const { isAllowedDetectionSender: gate, selectMonitorOwnerTab: choose, canTransferMonitorOwner: canTransfer } =
  utilityContext.MellojoyBackgroundMonitorOwnershipUtils;
const idle = { status: "idle" }, opening = { status: "opening-product", tabId: 11 };
const cases = [
  ["所有者トップ", "https://www.mellojoyjapan.com/", 11, 11, idle, true],
  ["別トップタブ", "https://www.mellojoyjapan.com/", 12, 11, idle, false],
  ["商品一覧直開き", "https://www.mellojoyjapan.com/collections/all", 11, 11, idle, false],
  ["購入遷移中の商品", "https://www.mellojoyjapan.com/products/sample", 11, 11, opening, true],
  ["待機中の商品", "https://www.mellojoyjapan.com/products/sample", 11, 11, idle, false],
  ["外部ホスト", "https://evil.example/", 11, 11, idle, false],
  ["不正URL", "not a url", 11, 11, idle, false]
];
for (const [name, url, tab, owner, session, expected] of cases) assert.equal(gate(url, tab, owner, session), expected, name);
const tabs = [{ id: 19, index: 2 }, { id: 11, index: 0 }, { id: 12, index: 1 }, { id: 5 }];
assert.equal(choose(tabs)?.id, 11, "複数のホームタブから最小indexを決定的に選ぶ");
assert.equal(choose(tabs, 11)?.id, 12, "除外された旧所有者を引き継ぎ候補から外す");
assert.equal(choose([{ id: -1 }, { id: "bad" }]), null, "不正なタブIDを所有者にしない");
const base = { enabled: true, dailyConfirmedDate: "2026-12-03", today: "2026-12-03", purchaseStatus: "idle", ownerTabId: 11, excludedTabId: 11 };
assert.equal(canTransfer(base), true, "通常待機中は所有者を引き継ぐ");
assert.equal(canTransfer({ ...base, ownerTabId: 12 }), false, "古いイベントによる所有者の上書きを拒否");
assert.equal(canTransfer({ ...base, purchaseStatus: "adding-to-cart" }), false, "カート追加中は所有者を切り替えない");
assert.equal(canTransfer({ ...base, purchaseStatus: "checking-cart" }), false, "カート照合中は所有者を切り替えない");
assert.equal(canTransfer({ ...base, purchaseStatus: "checkout-opening" }), false, "Checkout遷移中は所有者を切り替えない");
assert.equal(canTransfer({ ...base, purchaseStatus: "opening-product" }), false, "商品ページ遷移中は所有者を切り替えない");
assert.equal(canTransfer({ ...base, dailyConfirmedDate: "2026-12-02" }), false, "前日の確認状態では引き継がない");
assert.equal(canTransfer({ ...base, enabled: false }), false, "無効時は引き継がない");
const serialStart = backgroundSource.indexOf("function createSerialExecutor()");
const serialEnd = backgroundSource.indexOf("\nconst runMonitorOwnerTransition", serialStart);
assert.ok(serialStart >= 0 && serialEnd > serialStart, "所有者遷移の直列実行器を本番コードから取得できる");
const makeSerial = vm.runInNewContext("(" + backgroundSource.slice(serialStart, serialEnd).trim() + ")", { Promise });
const serial = makeSerial();
const order = [];
let active = 0, maxActive = 0;
const tasks = [1, 2, 3].map(n => serial(async () => {
  active += 1; maxActive = Math.max(maxActive, active); order.push("start" + n);
  await Promise.resolve(); await Promise.resolve();
  order.push("end" + n); active -= 1;
}));
await Promise.all(tasks);
assert.equal(maxActive, 1, "同時の所有者変更処理を並列実行しない");
assert.deepEqual(order, ["start1", "end1", "start2", "end2", "start3", "end3"], "所有者変更を呼出順に直列実行する");
assert.ok(backgroundSource.includes('importScripts("background-monitor-ownership-utils.js"'), "Service Workerで所有者utilityを先に読み込む");
assert.ok(backgroundSource.includes("const { isAllowedDetectionSender"), "Backgroundがutilityの送信元判定を使う");
console.log("Background monitor ownership utility tests: PASS");
console.log("検証: 送信元URL・所有者タブ・状態遷移・日次確認・直列化。実ショップ通信なし。");
