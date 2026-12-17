(() => {
  function renderImageLibrary({ document, dialogs, images, candidates, isOfficialImageUrl, onAssign }) {
    const host = document.querySelector("#imageLibraryList");
    const count = document.querySelector("#imageLibraryCount");
    if (!host || !count) return;
    host.replaceChildren();
    count.textContent = images.length;
    if (!images.length) {
      const empty = document.createElement("p");
      empty.className = "hint";
      empty.textContent = "No images yet. Fetched images will be saved here after you fetch official images.";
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
      title.textContent = image.title || image.alt || "Product name unverified";
      const meta = document.createElement("small");
      meta.textContent = (image.sourceCode || "SKU undetermined") + " · " + (image.source || "Official image");
      info.append(title, meta);
      const select = document.createElement("select");
      select.className = "image-assignment-target";
      const blank = document.createElement("option");
      blank.value = "";
      blank.textContent = "Select product to assign";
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
      assign.textContent = "Assign this image";
      assign.disabled = !image.url || !isOfficialImageUrl(image.url);
      assign.addEventListener("click", async () => {
        if (!select.value) {
          dialogs.alert("Select the product to assign to.");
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