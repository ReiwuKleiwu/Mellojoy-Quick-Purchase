import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync("extension/popup-image-library-storage-utils.js", "utf8");
const thumbnailSource = fs.readFileSync("extension/thumbnail-utils.js", "utf8");
const context = vm.createContext({ URL });
vm.runInContext(thumbnailSource, context, { timeout: 1000 });
vm.runInContext(source, context, { timeout: 1000 });
const storageUtils = context.MellojoyPopupImageLibraryStorageUtils;
const thumbnailUtils = context.MellojoyThumbnailUtils;

const assignedImage = { url: "https://cdn.shopify.com/s/files/1/official-a.png", title: "A画像" };
const otherImage = { url: "https://cdn.shopify.com/s/files/1/official-b.png", title: "B画像" };
const state = {
  candidates: [{ code: "A001", name: "商品A" }, { code: "A002", name: "商品B" }],
  imageLibrary: [assignedImage, otherImage]
};
// Simulate a user edit made after the last popup render but before clicking Assign.
state.candidates.push({ code: "A003", name: "後から追加された商品" });
const writes = [];
let refreshCount = 0;
const storage = {
  async get(keys) {
    assert.deepEqual(Array.from(keys), ["candidates", "imageLibrary"]);
    return {
      candidates: state.candidates.map(item => ({ ...item })),
      imageLibrary: state.imageLibrary.map(item => ({ ...item }))
    };
  },
  async set(value) {
    writes.push(value);
    Object.assign(state, value);
  }
};
const result = await storageUtils.assignImage({
  storage, image: assignedImage, code: "A001", thumbnailUtils,
  onMissingTarget: () => assert.fail("存在する割当先でmissing callbackを呼ばない"),
  refreshPopup: async () => { refreshCount += 1; }
});
assert.deepEqual(JSON.parse(JSON.stringify(result)), { ok: true });
assert.equal(writes.length, 1, "候補更新と画像ライブラリ整理を1回のStorage writeにまとめる");
assert.equal(state.candidates[0].manualImageUrl, assignedImage.url);
assert.equal(state.candidates[0].thumbnailSource, "manual-library");
assert.equal(state.candidates.some(candidate => candidate.code === "A003"), true,
  "popup描画後に追加された最新の候補を上書きしない");
assert.deepEqual(state.imageLibrary.map(image => image.url), [otherImage.url]);
assert.equal(refreshCount, 1);

const beforeMissing = writes.length;
let missingAlertCount = 0;
const missing = await storageUtils.assignImage({
  storage, image: otherImage, code: "MISSING", thumbnailUtils,
  onMissingTarget: () => { missingAlertCount += 1; }
});
assert.deepEqual(JSON.parse(JSON.stringify(missing)), { ok: false, reason: "target-not-found" });
assert.equal(missingAlertCount, 1);
assert.equal(writes.length, beforeMissing, "割当先不明ならStorageを変更しない");

const beforeUnofficial = writes.length;
const unofficial = await storageUtils.assignImage({
  storage, image: { url: "https://example.invalid/not-official.png" }, code: "A002", thumbnailUtils
});
assert.deepEqual(JSON.parse(JSON.stringify(unofficial)), { ok: false, reason: "unofficial-image" });
assert.equal(writes.length, beforeUnofficial, "非公式画像ならStorageを変更しない");

const concurrentImages = [
  { url: "https://cdn.shopify.com/s/files/1/concurrent-a.png", title: "同時A" },
  { url: "https://cdn.shopify.com/s/files/1/concurrent-b.png", title: "同時B" }
];
const concurrentState = {
  candidates: [{ code: "B001", name: "同時商品A" }, { code: "B002", name: "同時商品B" }],
  imageLibrary: [...concurrentImages]
};
const concurrentStorage = {
  async get() {
    return {
      candidates: concurrentState.candidates.map(item => ({ ...item })),
      imageLibrary: concurrentState.imageLibrary.map(item => ({ ...item }))
    };
  },
  async set(value) { Object.assign(concurrentState, value); }
};
await Promise.all([
  storageUtils.assignImage({ storage: concurrentStorage, image: concurrentImages[0], code: "B001", thumbnailUtils }),
  storageUtils.assignImage({ storage: concurrentStorage, image: concurrentImages[1], code: "B002", thumbnailUtils })
]);
assert.equal(concurrentState.candidates.find(item => item.code === "B001").manualImageUrl, concurrentImages[0].url,
  "同時割当Aを保持する");
assert.equal(concurrentState.candidates.find(item => item.code === "B002").manualImageUrl, concurrentImages[1].url,
  "同時割当BでAの更新を上書きしない");
assert.equal(concurrentState.imageLibrary.length, 0, "同時割当後は両方の割当済み画像だけをpruneする");

const popupSource = fs.readFileSync("extension/popup.js", "utf8");
const renderStart = popupSource.indexOf("function renderImageLibrary(");
const renderEnd = popupSource.indexOf("function renderCommunication(", renderStart);
assert.ok(renderStart >= 0 && renderEnd > renderStart, "画像ライブラリ描画関数を特定できる");
const renderSource = popupSource.slice(renderStart, renderEnd);
assert.ok(!renderSource.includes("chrome.storage.local.set"), "描画中にStorageへ非同期書き込みしない");
assert.ok(renderSource.includes("MellojoyPopupImageLibraryStorageUtils.assignImage"),
  "割当処理はStorage orchestration utilityへ委譲する");
console.log("Popup image library Storage orchestration test: PASS");
