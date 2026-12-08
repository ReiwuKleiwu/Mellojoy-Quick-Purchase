import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const context={console};vm.runInNewContext(fs.readFileSync("extension/catalog-migration-utils.js","utf8"),context);
const migrate=context.MellojoyCatalogMigrationUtils.migrateLegacyZ089;
const catalog=JSON.parse(fs.readFileSync("extension/catalog.json","utf8"));
const mochi=catalog.find(x=>x.code==="Z089-1"),mousse=catalog.find(x=>x.code==="Z089-2");
assert.ok(mochi&&mousse);
const state={candidates:[
 {code:"A089-1",name:"チョコレコード",parentCode:"A089",texture:"ムースクリーム",status:"確認済み",variantName:"A089-1 ムースクリーム",variantId:111,productUrl:"https://old.invalid",officialTitle:"旧",userMemo:"old"},
 {code:"A089-2",name:"チョコレコード",parentCode:"A089",texture:"もちもちもち",variantName:"A089-2 もちもちもち",variantId:222},
 {...mousse,manualImageUrl:"manual-new",userMemo:"target"},
 {code:"A042",name:"別商品"}],
 prioritySlots:[{groupCode:"A089",variantCode:"A089-1"},"A089-2",{groupCode:"Z001",variantCode:"Z001-1"}],
 productSeries:[{code:"A089",name:"チョコレコード"},{code:"Z001",name:"贅沢スフレ"}],
 enabled:true,dailyConfirmedDate:"2026-12-08",communicationLogs:[{keep:true}]};
const out=migrate(state,catalog);
assert.equal(out.candidates.some(x=>x.code==="A089-1"||x.code==="A089-2"),false);
assert.equal(out.candidates.filter(x=>x.code==="Z089-1").length,1);
assert.equal(out.candidates.filter(x=>x.code==="Z089-2").length,1);
const m=out.candidates.find(x=>x.code==="Z089-2");
assert.equal(out.candidates.find(x=>x.code==="Z089-1").texture,"もちもちもち");
assert.equal(m.texture,"ムースクリーム");
assert.equal(m.variantId,mousse.variantId);
assert.equal(m.productUrl,mousse.productUrl);
assert.equal(m.officialTitle,mousse.officialTitle);
assert.equal(m.status,"確認済み");
assert.equal(m.manualImageUrl,"manual-new");
assert.equal(m.userMemo,"target");
assert.equal(out.prioritySlots[0].groupCode,"Z089");
assert.equal(out.prioritySlots[0].variantCode,"Z089-2");
assert.equal(out.prioritySlots[1],"Z089-1");
assert.equal(out.prioritySlots[2].variantCode,"Z001-1");
assert.equal(out.productSeries[0].code,"Z089");
assert.equal(out.candidates.find(x=>x.code==="A042").name,"別商品");
assert.equal(out.requiresReconfirmation,false);
assert.equal(state.enabled,true);
assert.deepEqual(state.communicationLogs,[{keep:true}]);
const unknown=migrate({candidates:[{code:"A089-1",texture:"不明"}],prioritySlots:[{groupCode:"A089",variantCode:"A089-1"}]},catalog);
assert.equal(unknown.candidates.some(x=>x.code.startsWith("A089")),false);
assert.deepEqual(unknown.prioritySlots[0],{groupCode:"",variantCode:""});
assert.equal(unknown.requiresReconfirmation,true);
const conflict=migrate({candidates:[{code:"A089-1",texture:"ムースクリーム"},{code:"A089-1",texture:"もちもちもち"}],prioritySlots:["A089-1"]},catalog);
assert.equal(conflict.candidates.some(x=>["Z089-1","Z089-2"].includes(x.code)),false);
assert.equal(conflict.prioritySlots[0],"");
assert.equal(conflict.requiresReconfirmation,true);
const again=migrate({candidates:out.candidates,prioritySlots:out.prioritySlots,productSeries:out.productSeries},catalog);
assert.equal(again.changed,false);
console.log("Z089 local migration: PASS (texture remap, canonical fields, deduplication, priority slots, preservation, ambiguity guard, idempotency)");