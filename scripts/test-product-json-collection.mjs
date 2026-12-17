import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const context = { URL, Date, JSON, Array, Object, String, Number, RegExp, Math, Map, Set, Error, globalThis: null };
context.globalThis = context;
vm.runInNewContext(fs.readFileSync("extension/product-json-collection-utils.js", "utf8"), context);
const api = context.MellojoyProductJsonCollectionUtils;
const catalog = [
 { code:"Z001", name:"贅沢スフレ" },
 { code:"Z001-1", name:"贅沢スフレ ノーマル", parentCode:"Z001", variantName:"ノーマル" },
 { code:"A040", name:"もこもこ山の野菜＆フルーツパーティー", texture:"ムースクリーム" },
 { code:"Z002", name:"バター", texture:"もちもちもち" },
 { code:"A041", name:"オー！ドーナツ", texture:"ムースクリーム" },
 { code:"D002", name:"スターウィッシュツリー ぬいぐるみブリスターパック", variantId:51281641570544 }
];
const products = [
 { id:1, handle:"mellojoy-souffle", title:"メロジョイ 贅沢スフレ【Z001】", available:true,
   variants:[{id:100,sku:"Z001-1",title:"ノーマル",options:["ノーマル"],available:true},{id:101,sku:"Z001-2",title:"いちご",options:["いちご"],available:true}] },
 { id:2, handle:"mellojoy-a040", title:"もこもこ山の野菜＆フルーツパーティー【A040】", available:true,
   variants:[{id:400,sku:"",title:"ムースクリーム",options:["ムースクリーム"],available:true}] },
 { id:5, handle:"mellojoy-a041", title:"メロジョイ オー！ドーナツ【A041】", available:true,
   variants:[{id:410,sku:"",title:"ムースクリーム",options:["ムースクリーム"],available:true},{id:411,sku:"",title:"クリーミークリーム",options:["クリーミークリーム"],available:true}] },
 { id:4, handle:"mellojoy-z002", title:"メロジョイ バター【Z002】", available:true,
   variants:[{id:200,sku:"",title:"もちもちもち",options:["もちもちもち"],available:true},{id:201,sku:"",title:"ムースクリーム",options:["ムースクリーム"],available:true}] },
 { id:3, handle:"mellojoy-d002", title:"Mellojoy スターウィッシュツリー ぬいぐるみブリスターパック【D002】", available:false,
   variants:[{id:51281641570544,sku:"",title:"Default Title",options:[],available:false}] }
];
const audit = api.auditCatalog(catalog, products);
assert.equal(audit.summary.candidateCount, 5, "親シリーズ行を除外して購入候補だけを監査する");
assert.equal(audit.summary.proceedable, 2, "商品・Variantを特定でき、選択Variantがavailable=trueの商品だけ進行可能にする");
assert.equal(audit.summary.review, 1, "複数VariantでSKU一致がない商品を要確認にする");
assert.equal(audit.summary.stopped, 2, "商品名不一致と在庫なしVariantを停止にする");
assert.equal(audit.summary.publishedProductCount, products.length, "公開Product JSONの総数を監査件数として保持する");
assert.ok(audit.results.find(x=>x.code==="A041").handles.includes("mellojoy-a041"), "曖昧候補の商品Handleを保存対象として返す");
assert.equal(audit.results.find(x=>x.code==="Z002").classification, "stop", "短すぎる商品名だけでは厳格な商品名照合を通過させない");
const z002OfficialEvidence = api.resolveVariant({
  code:"Z002", name:"バター", officialTitle:"Mellojoy-もちもちもち -バター【Z002】【 開封後のキャンセルができません】",
  variantId:47712223985904
}, {
  id:9523683393776, handle:"mellojoy-12歳以上対象",
  title:"Mellojoy-もちもちもち -バター【Z002】【 開封後のキャンセルができません】",
  variants:[{id:47712223985904,sku:"",title:"1 * ボックス",options:["1 * ボックス"],available:true}]
}, 47712223985904);
assert.equal(z002OfficialEvidence.status, "matched", "短い登録名でも、保存済み公式商品名・公式コード・登録Variant IDがすべて一致する場合は厳格照合できる");
assert.equal(audit.results.find(x=>x.code==="D002").availability, "売り切れ", "在庫状態は識別判定と分けて記録する");
assert.equal(audit.results.find(x=>x.code==="D002").classification, "stop", "識別できても選択Variantが売り切れなら進行不可にする");
const unknownAvailabilityAudit = api.auditCatalog(
  [{ code:"A040", name:"もこもこ山の野菜＆フルーツパーティー" }],
  [{ ...products[1], available:true, variants:[{ ...products[1].variants[0], available:undefined }] }]
);
assert.equal(unknownAvailabilityAudit.results[0].availability, "unknown", "商品単位available=trueでもVariant在庫不明は不明のままにする");
assert.equal(unknownAvailabilityAudit.results[0].classification, "要確認", "Variant在庫不明は要確認にする");
assert.equal(api.resolveVariant({code:"A040",name:"もこもこ山の野菜＆フルーツパーティー",texture:"ムースクリーム"}, products[1]).status, "matched");
const missingCodeEvidence = api.resolveVariant({
  code:"A040", name:"もこもこ山の野菜＆フルーツパーティー", texture:"ムースクリーム"
}, { ...products[1], title:"もこもこ山の野菜＆フルーツパーティー", variants:[{...products[1].variants[0],sku:""}] });
assert.equal(missingCodeEvidence.reasonCode, "product-code-unconfirmed", "公式タイトルにもSKUにも登録商品コードがなければ監査でも停止する");
const shortReverseTitle = api.resolveVariant({
  code:"A040", name:"もこもこ山の野菜＆フルーツパーティー"
}, { ...products[1], title:"もこもこ山", variants:[{...products[1].variants[0],sku:"A040"}] });
assert.equal(shortReverseTitle.reasonCode, "product-title-mismatch", "公式商品名が登録名の一部だけの場合は逆方向部分一致で通さない");
const ambiguous = api.resolveVariant({code:"A040",name:"もこもこ山の野菜＆フルーツパーティー",texture:"ムースクリーム"}, {
 ...products[1], variants:[...products[1].variants,{id:401,sku:"",title:"別種",options:["別種"],available:true}]
});
assert.equal(ambiguous.status, "ambiguous", "option名だけで複数Variantを選択しない");
const learnedMismatch = api.auditCatalog(catalog, products, products.length, { A040: { variantId: 999 } });
assert.equal(learnedMismatch.results.find(x=>x.code==="A040").classification, "stop", "学習済みVariant IDが不一致ならSKUや単一Variantへフォールバックせず停止する");
assert.equal(learnedMismatch.results.find(x=>x.code==="A040").reason, "The registered Variant ID is not in the product data", "学習済みVariant IDの不一致理由を表示する");
assert.equal(learnedMismatch.results.find(x=>x.code==="A040").variantId, null, "不一致時に別Variant IDを採用しない");
const a041LearnedMismatch = api.auditCatalog(
  [{ code:"A041", name:"オー！ドーナツ", productUrl:"https://www.mellojoyjapan.com/products/mellojoy-a041" }],
  [{ id:5, handle:"mellojoy-a041", title:"メロジョイ オー！ドーナツ【A041】", available:true,
    variants:[{ id:410, sku:"", title:"ムースクリーム", options:["ムースクリーム"], available:true }] }],
  1,
  { A041: { variantId:999 } }
);
const a041Mismatch = a041LearnedMismatch.results[0];
assert.equal(a041Mismatch.classification, "stop", "A041の学習済みVariant ID不一致は公式Product JSONが単一Variantでも停止する");
assert.equal(a041Mismatch.reason, "The registered Variant ID is not in the product data", "A041の停止理由をVariant ID不一致として明示する");
assert.equal(a041Mismatch.variantId, null, "A041の不一致時に別Variant IDを返さない");
const wrongId = api.resolveVariant({code:"D002",name:"スターウィッシュツリー ぬいぐるみブリスターパック"}, products[4], 999);
assert.equal(wrongId.reasonCode, "variant-id-mismatch", "登録Variant IDの不一致は停止する");
const missing = api.auditCatalog(catalog, products.slice(1));
assert.equal(missing.results.find(x=>x.code==="Z001-1").classification, "stop", "全ページ取得完了時に未公開商品を停止として明示する");
const incomplete = api.auditCatalog(catalog, products.slice(1), products.length, {}, { collectionComplete: false });
assert.equal(incomplete.results.find(x=>x.code==="Z001-1").classification, "要確認", "収集途中終了時は未取得商品を停止と断定しない");
const auditNow = 1797049109000;
const savedSnapshotEntries = [{
  handle: "mellojoy-a040",
  versions: [
    { ...products[1], fetchedAt: auditNow - 400000 },
    { ...products[1], fetchedAt: auditNow - 1000 }
  ]
}];
const preparedSnapshots = api.prepareAuditProducts(savedSnapshotEntries, {
  now: auditNow, maxAgeMs: 5 * 60 * 1000
});
assert.equal(preparedSnapshots.length, 1,
  "collectedHandlesが空でも保存済みsnapshotを監査対象から除外しない");
assert.equal(preparedSnapshots[0].fetchedAt, auditNow - 1000,
  "Handleごとに最も新しいfetchedAtのsnapshotを選ぶ");
assert.equal(preparedSnapshots[0].snapshotFresh, true,
  "5分以内の保存済みsnapshotは新鮮と判定する");
const freshSnapshotAudit = api.auditCatalog(
  [{ code:"A040", name:"もこもこ山の野菜＆フルーツパーティー", texture:"ムースクリーム" }],
  preparedSnapshots, preparedSnapshots.length, {}, { collectionComplete:false }
);
assert.equal(freshSnapshotAudit.summary.publishedProductCount, 1,
  "現在の収集件数が0でも監査対象snapshot数を下回らない");
assert.equal(freshSnapshotAudit.results[0].classification, "proceed",
  "fresh snapshotはVariantの厳格照合結果を維持する");
const staleSnapshots = api.prepareAuditProducts([{
  handle: "mellojoy-a040",
  versions: [{ ...products[1], fetchedAt: auditNow - 6 * 60 * 1000 }]
}], { now: auditNow, maxAgeMs: 5 * 60 * 1000 });
const staleSnapshotAudit = api.auditCatalog(
  [{ code:"A040", name:"もこもこ山の野菜＆フルーツパーティー", texture:"ムースクリーム" }],
  staleSnapshots, staleSnapshots.length, {}, { collectionComplete:false }
);
assert.equal(staleSnapshotAudit.results[0].classification, "要確認",
  "古いsnapshotはavailable=trueでも進行可能にしない");
assert.equal(staleSnapshotAudit.results[0].availability, "unknown",
  "古いsnapshotの在庫を現在在庫として表示しない");
assert.equal(staleSnapshotAudit.results[0].observedAvailability, "available",
  "古いsnapshotで観測された在庫値は履歴として残す");
const completeIdentityAudit = {
  summary: { candidateCount: 2 },
  results: [
    { code:"A040", productTitle:"Official A040", handle:"official-a040", variantId:400,
      matchMode:"unique-variant", matchReason:"registered-product-url", observedAvailability:"available" },
    { code:"D002", productTitle:"Official D002", handle:"official-d002", variantId:51281641570544,
      matchMode:"variant-id", matchReason:"registered-variant-id", observedAvailability:"売り切れ" }
  ]
};
assert.equal(api.assessGlobalCollectionCompletion(completeIdentityAudit).complete, true,
  "全leafの商品・Handle・Variant ID・在庫観測が揃えば、売切れでも情報収集は完了扱いにする");
assert.equal(api.assessGlobalCollectionCompletion({
  summary: { candidateCount: 2 }, results: completeIdentityAudit.results.slice(0, 1)
}).complete, false, "一部商品だけ取得できた状態では全体完了にしない");
assert.deepEqual(
  Array.from(api.assessGlobalCollectionCompletion({
    summary: { candidateCount: 2 },
    results: [completeIdentityAudit.results[0], { code:"A041", productTitle:"", handle:"", variantId:null,
      matchMode:"", matchReason:"multiple-products", observedAvailability:"unknown" }]
  }).unresolvedCodes),
  ["A041"], "曖昧な商品・Variant・在庫不明は未完了としてコードを記録する"
);
console.log("Product JSON collection audit, global completion gate and strict Variant ID mismatch tests passed.");
