import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const source = fs.readFileSync("extension/popup-state-utils.js", "utf8");
const utils = vm.runInNewContext(source + "\nglobalThis.MellojoyPopupStateUtils");
const { productGroupSearchText, buildProductGroups, normalizePrioritySlots, purchaseProgressState,
  syncPurchaseFlags, canResetPurchase, sessionLabel, buildProductSeriesEntries } = utils;

const flagFixture = [
  { code: "A001", status: "未確認" },
  { code: "A001-1", parentCode: "A001", status: "未確認" },
  { code: "A001-2", parentCode: "A001", status: "コード不一致" },
  { code: "B001", status: "未確認" }
];
const flagResults = JSON.parse(JSON.stringify(syncPurchaseFlags(flagFixture, [
  { groupCode: "A001", variantCode: "A001-1" }
]).map(item => [item.code, item.enabledForPurchase])));
assert.deepEqual(flagResults, [
  ["A001", false], ["A001-1", true], ["A001-2", false], ["B001", false]
], "希望した子Variantだけを購入ONにし、親シリーズ・不一致・未希望商品をOFFにする");
assert.equal(syncPurchaseFlags(flagFixture, ["A001-1"])[1].enabledForPurchase, true,
  "旧形式の希望枠文字列も個別Variantとして処理する");

for (const status of ["checkout-ready", "stopped", "error", "completed", "failed"]) {
  assert.equal(canResetPurchase(status), true, status + "ではセッション解除を許可する");
}
for (const status of ["idle", "opening-product", "adding-to-cart", "cart-added", "checking-cart",
  "checkout-opening", "checkout-arrived", "queue-waiting", "unknown-future-state"]) {
  assert.equal(canResetPurchase(status), false, status + "ではセッション解除を禁止する");
}
assert.equal(sessionLabel({ status: "adding-to-cart", mode: "batch" }), "Adding multiple products to cart / verifying");
assert.equal(sessionLabel({ status: "checkout-ready" }), "Waiting for confirmation on Checkout");
assert.equal(sessionLabel({ status: "future-status" }), "future-status");

const searchText = productGroupSearchText({code:"A001",customName:"カスタム名",name:"公式商品名",
  variants:[{code:"A001-1",name:"トースト",texture:"もちもち",variantName:"1個"}]});
assert.ok(searchText.includes("a001") && searchText.includes("カスタム名") && searchText.includes("トースト") && searchText.includes("もちもち"));
const candidates=[
  {code:"A001",name:"A001（親シリーズ）"},
  {code:"A001-2",name:"A001 Variant 2",parentCode:"A001"},
  {code:"A001-1",name:"A001 Variant 1",parentCode:"A001"},
  {code:"Z001",name:"単独商品"}
];
const groups=buildProductGroups(candidates,[{code:"B001",name:"登録済み・候補なしシリーズ"},{code:"A001",name:"公式シリーズ名"}]);
assert.deepEqual(JSON.parse(JSON.stringify(groups.map(x=>x.code))),["A001","B001","Z001"]);
assert.deepEqual(JSON.parse(JSON.stringify(groups[0].variants.map(x=>x.code))),["A001-1","A001-2"]);
assert.equal(groups[0].name,"A001");
assert.equal(groups[1].variants.length,0);
assert.deepEqual(JSON.parse(JSON.stringify(groups[2].variants.map(x=>x.code))),["Z001"]);

const seriesEntries = buildProductSeriesEntries(
  [{ code: "A001", name: "登録済みシリーズ" }, { code: "Z999", name: "空シリーズ" }],
  [
    { code: "A001-1", parentCode: "A001", name: "A001-1 派生" },
    { code: "Z002-2", parentCode: "Z002", name: "Z002 公式商品 Z002-2" },
    { code: "A002-1", parentCode: "A002", name: "A002 もちもち A002-1" },
    { code: "Z002-1", parentCode: "Z002", name: "Z002 公式商品 Z002-1" }
  ]
);
assert.deepEqual(JSON.parse(JSON.stringify(seriesEntries.map(item => [item.code, item.name, Boolean(item.inferred)]))), [
  ["A001", "登録済みシリーズ", false],
  ["A002", "A002 もちもち", true],
  ["Z002", "Z002 公式商品", true],
  ["Z999", "空シリーズ", false]
], "登録済みシリーズを優先し、候補から未登録親を推定してコード順に並べる");
const slots=normalizePrioritySlots(["A001-2",{groupCode:"Z001",variantCode:"Z001"}],candidates);
assert.deepEqual(JSON.parse(JSON.stringify(slots)),[
 {groupCode:"A001",variantCode:"A001-2"},{groupCode:"Z001",variantCode:"Z001"},{groupCode:"",variantCode:""}
]);
assert.equal(purchaseProgressState({candidateResults:[{code:"A001-1",status:"verified"}]},"a001-1",null).label,"Stock confirmed");
assert.equal(purchaseProgressState({candidateResults:[{code:"A001-1",status:"stopped",reason:"Variant不一致"}]},"A001-1",null).detail,"Variant不一致");
assert.equal(purchaseProgressState({status:"checkout-opening",batchCandidates:[{code:"A001-1"}]},"A001-1",null).label,"Moving to Checkout");
assert.equal(purchaseProgressState({},"A001-1",{candidates:[{code:"A001-1"}]}).label,"Detected (test)");
assert.equal(purchaseProgressState({},"A001-1",null).label,"Not detected");
process.stdout.write("Popup state utility tests passed.\n");
