import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const source = fs.readFileSync("extension/background.js", "utf8");

async function detect({ candidates, prioritySlots, items }) {
  const state = {
    enabled: true,
    monitorStart: "11:55",
    candidates,
    prioritySlots,
    lastDetections: {},
    discoveredProducts: [],
    purchaseSession: { status: "idle" },
    communicationLogs: []
  };
  const tabUpdates = [];
  const listeners = {};
  const chrome = {
    runtime: {
      onInstalled: { addListener(fn) { listeners.installed = fn; } },
      onStartup: { addListener(fn) { listeners.startup = fn; } },
      onMessage: { addListener(fn) { listeners.message = fn; } },
      getURL(path) { return "chrome-extension://test/" + path; }
    },
    alarms: {
      onAlarm: { addListener(fn) { listeners.alarm = fn; } },
      clear: async () => true,
      create: () => {}
    },
    storage: {
      local: {
        get: async keys => {
          if (keys == null) return { ...state };
          if (Array.isArray(keys)) return Object.fromEntries(keys.map(key => [key, state[key]]));
          if (typeof keys === "string") return { [keys]: state[keys] };
          return { ...state };
        },
        set: async values => Object.assign(state, values)
      }
    },
    tabs: {
      query: async () => [],
      create: async () => ({ id: 99 }),
      reload: async () => {},
      update: async (id, change) => { tabUpdates.push({ id, ...change }); },
      sendMessage: async () => {}
    },
    notifications: { create: async () => "notification-id" }
  };
  class FakeDateTimeFormat {
    constructor(locale, options = {}) { this.options = options; }
    format() { return this.options.hour ? "12:00" : "2026-12-02"; }
    formatToParts() {
      return [
        { type: "year", value: "2026" },
        { type: "month", value: "12" },
        { type: "day", value: "02" }
      ];
    }
  }
  const context = {
    chrome, console, Date, Map, Set, Object, Array, String, Number, Promise,
    Intl: { DateTimeFormat: FakeDateTimeFormat }
  };
  vm.runInNewContext(source, context, { filename: "background.js" });
  let response;
  await new Promise(resolve => {
    const keepAlive = listeners.message(
      { type: "PRODUCT_DETECTIONS", items, sentAt: Date.now() },
      { tab: { id: 7, url: "https://www.mellojoyjapan.com/collections/all" } },
      value => { response = value; resolve(); }
    );
    assert.equal(keepAlive, true, "商品検知メッセージは非同期応答を維持する");
  });
  assert.equal(response?.ok, true, "商品検知処理が正常終了する");
  return { state, tabUpdates };
}

const variants = [
  { code: "Z078-1", parentCode: "Z078", name: "ふわふわ肉球ミルクパフ", texture: "ねっとりヨーグルト" },
  { code: "Z078-3", parentCode: "Z078", name: "ふわふわ肉球ミルクパフ", texture: "もちもちもち" }
];
const slots = [
  { groupCode: "Z078", variantCode: "Z078-3" },
  { groupCode: "Z078", variantCode: "Z078-1" },
  { groupCode: "", variantCode: "" }
];

const wrongVariant = await detect({
  candidates: variants,
  prioritySlots: [slots[0], { groupCode: "", variantCode: "" }, { groupCode: "", variantCode: "" }],
  items: [{
    code: "Z078-1", name: "ふわふわ肉球ミルクパフ", url: "https://www.mellojoyjapan.com/products/variant-one",
    state: "available", isProductPage: false
  }]
});
assert.equal(wrongVariant.tabUpdates.length, 0, "別SKUは同じ商品名でも希望バリエーションに誤一致しない");
assert.equal(wrongVariant.state.purchaseSession.status, "idle", "別SKU検出時は購入フローを開始しない");

const parentCode = await detect({
  candidates: variants,
  prioritySlots: slots,
  items: [{
    code: "Z078", name: "ふわふわ肉球ミルクパフ", url: "https://www.mellojoyjapan.com/products/paw-puff",
    state: "available", isProductPage: false
  }]
});
assert.equal(parentCode.tabUpdates[0]?.url, "https://www.mellojoyjapan.com/products/paw-puff", "親シリーズコードは選択したSKUの候補ページとして扱う");
assert.equal(parentCode.state.purchaseSession.code, "Z078-3", "同一シリーズでは第1希望SKUを優先する");

const exactCode = await detect({
  candidates: variants,
  prioritySlots: slots,
  items: [{
    code: "Z078-3", name: "ふわふわ肉球ミルクパフ", url: "https://www.mellojoyjapan.com/products/variant-three",
    state: "available", isProductPage: false
  }]
});
assert.equal(exactCode.tabUpdates[0]?.url, "https://www.mellojoyjapan.com/products/variant-three", "希望SKUの完全一致を検知する");
assert.equal(exactCode.state.purchaseSession.code, "Z078-3", "完全一致した希望SKUを購入セッションに保存する");

const noSku = await detect({
  candidates: variants,
  prioritySlots: slots,
  items: [{
    code: "", name: "ふわふわ肉球ミルクパフ", url: "https://www.mellojoyjapan.com/products/no-sku",
    state: "available", isProductPage: false
  }]
});
assert.equal(noSku.tabUpdates[0]?.url, "https://www.mellojoyjapan.com/products/no-sku", "SKUが表示されない場合は商品名で補完する");

const soldOut = await detect({
  candidates: variants,
  prioritySlots: slots,
  items: [{
    code: "Z078-3", name: "ふわふわ肉球ミルクパフ", url: "https://www.mellojoyjapan.com/products/sold-out",
    state: "sold-out", isProductPage: false
  }]
});
assert.equal(soldOut.tabUpdates.length, 0, "売り切れ商品では商品ページ遷移を開始しない");
assert.equal(soldOut.state.purchaseSession.status, "idle", "売り切れ商品では購入セッションを開始しない");

console.log("検知シナリオテストOK: 別SKU誤一致防止 / 親SKU / 完全一致 / SKUなし名称補完 / 希望順位 / 売り切れ除外");
