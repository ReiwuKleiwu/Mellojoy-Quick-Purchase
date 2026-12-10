import assert from "node:assert/strict";

// Deterministic, offline simulation of the Mellojoy-like purchase flow.
// No browser, network, store account, cart, or payment is accessed.
// Stage durations are controlled fixtures, not measurements of the live store.

const TARGET_MS = 3000;

function simulateFastPurchaseFlow({
  stageMs,
  cart = { itemCount: 1, variantId: 710006, sku: "Z071-6", quantity: 1 },
  expectedVariantId = 710006,
  variantMatches = true,
  inventoryAvailable = true
}) {
  const stages = [];
  let elapsedMs = 0;
  const record = (name, durationMs) => {
    assert.ok(Number.isFinite(durationMs) && durationMs >= 0, `不正な計測値: ${name}`);
    elapsedMs += durationMs;
    stages.push({ name, durationMs, elapsedMs });
  };

  record("商品検知・商品名照合", stageMs.detect);
  if (!expectedVariantId) return { ok: false, stoppedAt: "商品検知・商品名照合", reason: "variant ID不明", elapsedMs, stages };

  record("商品ページ遷移・表示", stageMs.navigate);
  record("商品情報・variant ID照合", stageMs.verifyProduct);
  if (!variantMatches) {
    return { ok: false, stoppedAt: "商品情報・variant ID照合", reason: "variant ID不一致", elapsedMs, stages };
  }
  if (inventoryAvailable !== true) {
    return { ok: false, stoppedAt: "商品情報・variant ID照合", reason: inventoryAvailable === false ? "在庫切れ" : "在庫不明", elapsedMs, stages };
  }

  record("カート投入", stageMs.addToCart);
  record("カート内容照合", stageMs.verifyCart);
  const cartValid = cart.itemCount === 1 && cart.variantId === expectedVariantId && cart.quantity === 1;
  if (!cartValid) {
    return { ok: false, stoppedAt: "カート内容照合", reason: "カート内容不一致", elapsedMs, stages };
  }

  record("チェックアウト画面到達", stageMs.checkout);
  return {
    ok: true,
    elapsedMs,
    withinTarget: elapsedMs <= TARGET_MS,
    targetMs: TARGET_MS,
    stages
  };
}

const fast = simulateFastPurchaseFlow({
  stageMs: { detect: 250, navigate: 450, verifyProduct: 250, addToCart: 350, verifyCart: 250, checkout: 300 }
});
assert.equal(fast.ok, true, "正常な模擬フローはチェックアウト画面まで進む");
assert.equal(fast.elapsedMs, 1850, "模擬所要時間を正しく合算する");
assert.equal(fast.withinTarget, true, "3秒以内の模擬ケースを合格にする");
assert.equal(fast.stages.length, 6, "6段階すべてを計測する");

const slow = simulateFastPurchaseFlow({
  stageMs: { detect: 500, navigate: 900, verifyProduct: 400, addToCart: 600, verifyCart: 400, checkout: 400 }
});
assert.equal(slow.ok, true, "遅延ケースでも安全条件が満たされればチェックアウト到達を模擬する");
assert.equal(slow.elapsedMs, 3200, "遅延ケースの所要時間を正しく合算する");
assert.equal(slow.withinTarget, false, "3秒を超えた模擬ケースは未達と判定する");

const wrongCart = simulateFastPurchaseFlow({
  stageMs: { detect: 200, navigate: 300, verifyProduct: 200, addToCart: 300, verifyCart: 200, checkout: 100 },
  cart: { itemCount: 2, variantId: 710006, sku: "Z071-6", quantity: 1 }
});
assert.equal(wrongCart.ok, false, "余分な商品があるカートは停止する");
assert.equal(wrongCart.stoppedAt, "カート内容照合", "カート照合段階で停止する");
assert.equal(wrongCart.stages.some(stage => stage.name === "チェックアウト画面到達"), false, "不一致カートからチェックアウトへ進まない");

const wrongVariantId = simulateFastPurchaseFlow({
  stageMs: { detect: 200, navigate: 300, verifyProduct: 200, addToCart: 300, verifyCart: 200, checkout: 100 },
  cart: { itemCount: 1, variantId: 710007, sku: "Z071-6", quantity: 1 }
});
assert.equal(wrongVariantId.ok, false, "別variant IDのカートは停止する");
assert.equal(wrongVariantId.stages.some(stage => stage.name === "チェックアウト画面到達"), false, "variant ID不一致でチェックアウトへ進まない");

const mismatchedProductVariant = simulateFastPurchaseFlow({
  stageMs: { detect: 200, navigate: 300, verifyProduct: 200, addToCart: 300, verifyCart: 200, checkout: 100 },
  variantMatches: false
});
assert.equal(mismatchedProductVariant.ok, false, "Product JSON上のvariant ID不一致は停止する");
assert.equal(mismatchedProductVariant.stages.some(stage => stage.name === "カート投入"), false, "variant ID不一致ではカート追加を試みない");

const skuMismatchOnly = simulateFastPurchaseFlow({
  stageMs: { detect: 200, navigate: 300, verifyProduct: 200, addToCart: 300, verifyCart: 200, checkout: 100 },
  cart: { itemCount: 1, variantId: 710006, sku: "Z071-7", quantity: 1 }
});
assert.equal(skuMismatchOnly.ok, true, "variant IDが一致していればSKU不一致だけでは停止しない");

const soldOut = simulateFastPurchaseFlow({
  stageMs: { detect: 200, navigate: 300, verifyProduct: 200, addToCart: 300, verifyCart: 200, checkout: 100 },
  inventoryAvailable: false
});
assert.equal(soldOut.ok, false, "available=falseは商品とvariant IDを特定できても停止する");
assert.equal(soldOut.stages.some(stage => stage.name === "カート投入"), false, "売り切れVariantはカートへ追加しない");
const availabilityUnknown = simulateFastPurchaseFlow({
  stageMs: { detect: 200, navigate: 300, verifyProduct: 200, addToCart: 300, verifyCart: 200, checkout: 100 },
  inventoryAvailable: null
});
assert.equal(availabilityUnknown.ok, false, "在庫不明は停止する");
assert.equal(availabilityUnknown.stages.some(stage => stage.name === "カート投入"), false, "在庫不明Variantはカートへ追加しない");

console.log("3秒以内・高速購入フロー模擬テスト");
console.log(`正常ケース: ${fast.elapsedMs}ms / ${TARGET_MS}ms ${fast.withinTarget ? "PASS" : "FAIL"}`);
console.log(`遅延ケース: ${slow.elapsedMs}ms / ${TARGET_MS}ms ${slow.withinTarget ? "PASS" : "TARGET MISS"}`);
console.log("安全停止テスト: variant ID不一致 / 余分な商品 / 在庫なし・不明をカート追加前に除外 PASS");
console.log("注意: すべて固定遅延によるオフライン模擬値。実サイトの速度を示すものではありません。");
