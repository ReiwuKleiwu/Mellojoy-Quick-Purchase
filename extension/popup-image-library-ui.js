(() => {
  function renderImageLibrary({ document, dialogs, images, candidates, isOfficialImageUrl, onAssign }) {
    const host = document.querySelector("#imageLibraryList");
    const count = document.querySelector("#imageLibraryCount");
    if (!host || !count) return;
    host.replaceChildren();
    count.textContent = images.length + "件";
    if (!images.length) {
      const empty = document.createElement("p");
      empty.className = "hint";
      empty.textContent = "まだ画像がありません。「公式画像を取得・更新」を実行すると、取得した画像がここに保存されます。";
      host.append(empty);
      return;
    }
    for (const image of images) {
      const card = document.createElement("article");
      card.className = "image-library-item";
      const preview = document.createElement("img");
      const safeImageUrl = isOfficialImageUrl(image.url) ? image.url : "";
      preview.src = safeImageUrl;
      preview.hidden = !safeImageUrl;
      preview.alt = "";
      const info = document.createElement("div");
      info.className = "image-library-info";
      const title = document.createElement("strong");
      title.textContent = image.title || image.alt || "商品名未確認";
      const meta = document.createElement("small");
      meta.textContent = (image.sourceCode || "SKU未判定") + " · " + (image.source || "公式画像");
      info.append(title, meta);
      const select = document.createElement("select");
      select.className = "image-assignment-target";
      const blank = document.createElement("option");
      blank.value = "";
      blank.textContent = "割り当てる商品を選択";
      select.append(blank);
      for (const candidate of candidates) {
        const option = document.createElement("option");
        option.value = candidate.code;
        option.textContent = candidate.code + " · " + candidate.name;
        if (candidate.manualImageUrl === image.url) option.selected = true;
        select.append(option);
      }
      const assign = document.createElement("button");
      assign.type = "button";
      assign.textContent = "この画像を割り当て";
      assign.disabled = !image.url || !isOfficialImageUrl(image.url);
      assign.addEventListener("click", async () => {
        if (!select.value) {
          dialogs.alert("割り当て先の商品を選択してください。");
          return;
        }
        await onAssign(image, select.value);
      });
      card.append(preview, info, select, assign);
      host.append(card);
    }
  }
  globalThis.MellojoyPopupImageLibraryUI = Object.freeze({ renderImageLibrary });
})();