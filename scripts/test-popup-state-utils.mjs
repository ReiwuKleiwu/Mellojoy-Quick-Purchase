import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const source = fs.readFileSync("extension/popup-state-utils.js", "utf8");
const utils = vm.runInNewContext(source + "\\nglobalThis.MellojoyPopupStateUtils");
const { productGroupSearchText, buildProductGroups, normalizePrioritySlots, purchaseProgressState } = utils;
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
const slots=normalizePrioritySlots(["A001-2",{groupCode:"Z001",variantCode:"Z001"}],candidates);
assert.deepEqual(JSON.parse(JSON.stringify(slots)),[
 {groupCode:"A001",variantCode:"A001-2"},{groupCode:"Z001",variantCode:"Z001"},{groupCode:"",variantCode:""}
]);
assert.equal(purchaseProgressState({candidateResults:[{code:"A001-1",status:"verified"}]},"a001-1",null).label,"在庫確認済み");
assert.equal(purchaseProgressState({candidateResults:[{code:"A001-1",status:"stopped",reason:"Variant不一致"}]},"A001-1",null).detail,"Variant不一致");
assert.equal(purchaseProgressState({status:"checkout-opening",batchCandidates:[{code:"A001-1"}]},"A001-1",null).label,"Checkoutへ移動中");
assert.equal(purchaseProgressState({},"A001-1",{candidates:[{code:"A001-1"}]}).label,"検知済み（テスト）");
assert.equal(purchaseProgressState({},"A001-1",null).label,"未検出");
process.stdout.write("Popup state utility tests passed.\\n");
