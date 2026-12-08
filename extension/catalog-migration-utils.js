(function(root){"use strict";
const LEGACY=new Set(["A089-1","A089-2"]);
const FIELDS=["code","name","parentCode","texture","variantName","productUrl","officialTitle","variantId"];
const norm=v=>String(v||"").normalize("NFKC").replace(/\s+/g,"").toLocaleLowerCase("ja");
function target(item){
 const t=norm(item?.texture);
 if(t===norm("ムースクリーム"))return "Z089-2";
 if(t===norm("もちもちもち"))return "Z089-1";
 const n=norm(item?.variantName),m=n.includes(norm("ムースクリーム")),c=n.includes(norm("もちもちもち"));
 return m!==c?(m?"Z089-2":"Z089-1"):"";
}
function canonicalize(candidate,canonical){
 const next={...candidate};for(const f of FIELDS)if(canonical[f]!==undefined)next[f]=canonical[f];return next;
}
function migrateLegacyZ089(state={},seed=[]){
 const candidates=Array.isArray(state.candidates)?state.candidates:[];
 const catalog=new Map((Array.isArray(seed)?seed:[]).map(x=>[x.code,x]));
 const targets=new Map();let ambiguousLegacyCount=0;
 for(const item of candidates){
  const code=String(item?.code||"").toUpperCase();if(!LEGACY.has(code))continue;
  const to=target(item),prev=targets.get(code);
  if(!to||!catalog.has(to)||(prev!==undefined&&prev!==to))targets.set(code,null);
  else if(prev===undefined)targets.set(code,to);
 }
 for(const [code,to] of targets)if(!to)ambiguousLegacyCount++;
 const groups=new Map();
 candidates.forEach((item,index)=>{
  const code=String(item?.code||"").toUpperCase();
  const to=LEGACY.has(code)?targets.get(code):(["Z089-1","Z089-2"].includes(code)?code:"");
  if(!to||!catalog.has(to))return;
  if(!groups.has(to))groups.set(to,{first:index,legacy:[],current:[]});
  const g=groups.get(to);g.first=Math.min(g.first,index);
  if(LEGACY.has(code))g.legacy.push(item);else g.current.push(item);
 });
 const migratedCandidates=[];
 candidates.forEach((item,index)=>{
  const code=String(item?.code||"").toUpperCase();
  if(LEGACY.has(code)){
   const to=targets.get(code),g=to&&groups.get(to);
   if(g&&g.first===index)migratedCandidates.push(canonicalize(Object.assign({},...g.legacy,...g.current),catalog.get(to)));
   return;
  }
  if(["Z089-1","Z089-2"].includes(code)){
   const g=groups.get(code);
   if(g&&g.first===index)migratedCandidates.push(canonicalize(Object.assign({},...g.legacy,...g.current),catalog.get(code)));
   return;
  }
  migratedCandidates.push(item);
 });
 const originalSlots=Array.isArray(state.prioritySlots)?state.prioritySlots:["","",""];
 let requiresReconfirmation=false;
 const prioritySlots=originalSlots.map(slot=>{
  if(typeof slot==="string"){
   const code=slot.toUpperCase();
   if(LEGACY.has(code)){const to=targets.get(code);if(to)return to;requiresReconfirmation=true;return "";}
   if(code==="A089")return {groupCode:"Z089",variantCode:""};
   return slot;
  }
  const variant=String(slot?.variantCode||"").toUpperCase(),group=String(slot?.groupCode||"").toUpperCase();
  if(LEGACY.has(variant)){
   const to=targets.get(variant);
   if(!to){requiresReconfirmation=true;return {...slot,groupCode:"",variantCode:""};}
   return {...slot,groupCode:group==="A089"?"Z089":(slot?.groupCode||"Z089"),variantCode:to};
  }
  return group==="A089"?{...slot,groupCode:"Z089"}:slot;
 });
 const originalSeries=Array.isArray(state.productSeries)?state.productSeries:[];
 const bySeries=new Map();
 for(const item of originalSeries){
  const code=String(item?.code||"").toUpperCase(),next=code==="A089"?{...item,code:"Z089"}:item;
  bySeries.set(next.code,bySeries.has(next.code)?{...bySeries.get(next.code),...next}:next);
 }
 const productSeries=[...bySeries.values()];
 const changed=JSON.stringify(candidates)!==JSON.stringify(migratedCandidates)||
  JSON.stringify(originalSlots)!==JSON.stringify(prioritySlots)||JSON.stringify(originalSeries)!==JSON.stringify(productSeries);
 return {candidates:migratedCandidates,prioritySlots,productSeries,changed,
  slotsChanged:JSON.stringify(originalSlots)!==JSON.stringify(prioritySlots),requiresReconfirmation,ambiguousLegacyCount};
}
root.MellojoyCatalogMigrationUtils={migrateLegacyZ089};
})(typeof globalThis!=="undefined"?globalThis:this);