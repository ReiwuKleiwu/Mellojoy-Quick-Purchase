import { performance } from "node:perf_hooks";

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const CONFIG = {
  detectionMergeMs: 650,
  cartPreflightMs: 100,
  productJsonMs: 150,
  cartAddMs: 120,
  cartVerificationMs: 110,
  checkoutNavigationMs: 80
};

async function simulatePurchaseFlow(productCount, parallelPreflight) {
  const started = performance.now();
  await sleep(CONFIG.detectionMergeMs);

  const cartPreflight = async () => {
    await sleep(CONFIG.cartPreflightMs);
    return { empty: true };
  };
  const productValidation = async () => {
    await Promise.all(Array.from({ length: productCount }, () => sleep(CONFIG.productJsonMs)));
    return { allAvailable: true };
  };

  let cart, products;
  if (parallelPreflight) {
    [cart, products] = await Promise.all([cartPreflight(), productValidation()]);
  } else {
    cart = await cartPreflight();
    products = await productValidation();
  }
  if (!cart.empty || !products.allAvailable) throw new Error("preflight rejected");

  await sleep(CONFIG.cartAddMs); // 1回の複数商品 /cart/add.js
  await sleep(CONFIG.cartVerificationMs); // /cart.js 全行・SKU・数量照合
  await sleep(CONFIG.checkoutNavigationMs); // 公式チェックアウト画面の表示完了相当
  return performance.now() - started;
}

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)];
}

console.log("仮想購入フロー計測（実ネットワーク・実ショップには接続しない）");
console.log("前提(ms): " + JSON.stringify(CONFIG));
console.log("各商品数×各方式を3回実行。時間は検知集約開始から公式チェックアウト到達相当まで。");
console.log("商品数 | 旧順序 p50 | 並列化後 p50 | 短縮(ms) | 旧順序範囲 | 並列化後範囲");
for (const count of [1, 2, 3]) {
  const oldRuns = [];
  const newRuns = [];
  for (let i = 0; i < 3; i++) {
    oldRuns.push(await simulatePurchaseFlow(count, false));
    newRuns.push(await simulatePurchaseFlow(count, true));
  }
  const oldMedian = percentile(oldRuns, 0.5);
  const newMedian = percentile(newRuns, 0.5);
  console.log(
    count + " | " + oldMedian.toFixed(1) + " | " + newMedian.toFixed(1) +
    " | " + (oldMedian - newMedian).toFixed(1) +
    " | " + Math.min(...oldRuns).toFixed(1) + "–" + Math.max(...oldRuns).toFixed(1) +
    " | " + Math.min(...newRuns).toFixed(1) + "–" + Math.max(...newRuns).toFixed(1)
  );
}
console.log("注: これは固定遅延を与えた仮想環境の比較値。実店舗の応答速度・在庫確保・注文成立時間を保証しない。");
console.log("最終注文確定・決済は計測対象外。ユーザーが公式チェックアウトで行う。");
