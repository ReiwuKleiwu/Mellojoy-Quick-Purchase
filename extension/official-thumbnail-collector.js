(() => {
async function fetchOfficialThumbnails({ $, chrome, fetch, DOMParser, MellojoyThumbnailUtils, MellojoyDiscoveryUtils, refreshPopup, now = () => Date.now(), setTimeout = globalThis.setTimeout }) {
  const button = $("#fetchThumbnails");
  const status = $("#thumbnailStatus");
  const { enabled, dailyConfirmedDate } = await chrome.storage.local.get(["enabled", "dailyConfirmedDate"]);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(now()));
  if (enabled && dailyConfirmedDate === today) {
    status.textContent = "監視中は通信負荷を抑えるため、公式画像の取得を停止しています。";
    return;
  }
  button.disabled = true;
  button.textContent = "公式画像を取得中…";
  status.textContent = "日本公式ショップの商品一覧を確認しています。画像はライブラリに保存し、SKUが一意に確認できたものだけ自動登録します。";
  try {
    const [{ candidates = [], imageLibrary = [] }, catalogResponse] = await Promise.all([
      chrome.storage.local.get(["candidates", "imageLibrary"]),
      fetch(chrome.runtime.getURL("catalog.json"))
    ]);
    if (!catalogResponse.ok) throw new Error("商品台帳を読み込めませんでした。");
    const seed = await catalogResponse.json();
    const seedCodes = new Set(seed.map(item => String(item.code).toUpperCase()));
    const seedByCode = new Map(seed.map(item => [String(item.code || "").toUpperCase(), item]));
    const imageByCode = new Map();
    const assignedImageUrls = MellojoyThumbnailUtils.assignedImageUrls(candidates);
    const libraryById = new Map(MellojoyThumbnailUtils.pruneAssignedImages(imageLibrary, candidates).map(item => [item.id, item]));
    const seen = new Set();
    let pagesRead = 0;
    let ambiguousCards = 0;
    let collected = 0;
    let collectionCollected = 0;
    let productPagesChecked = 0;
    let productPageImages = 0;

    for (let page = 1; page <= 10; page++) {
      const response = await fetch("https://www.mellojoyjapan.com/collections/all?page=" + page, { credentials: "omit" });
      if (!response.ok) throw new Error("公式商品一覧を読み込めませんでした（HTTP " + response.status + "）。");
      const source = await response.text();
      const doc = new DOMParser().parseFromString(source, "text/html");
      const links = [...doc.querySelectorAll('a[href*="/products/"]')];
      let pageProducts = 0;

      for (const link of links) {
        let href = "";
        try {
          href = MellojoyDiscoveryUtils.normalizeProductUrl(
            new URL(link.getAttribute("href"), "https://www.mellojoyjapan.com").href
          );
        } catch { continue; }
        if (!href || seen.has(href)) continue;
        seen.add(href);

        // Keep the nearest single-image card for the library. Auto-assignment
        // additionally requires exactly one unambiguous SKU in that card.
        let card = link;
        let image = null;
        let cardText = "";
        let codes = [];
        let ambiguous = false;
        for (let depth = 0; depth < 6 && card; depth++, card = card.parentElement) {
          const images = [...card.querySelectorAll("img")];
          if (images.length > 1) break;
          if (images.length !== 1) continue;
          const candidateImage = images[0];
          const candidateText = [card.textContent || "", candidateImage.getAttribute("alt") || "", link.getAttribute("aria-label") || "", link.getAttribute("href") || ""].join(" ");
          const candidateCodes = MellojoyThumbnailUtils.extractProductCodes(candidateText);
          if (!image) { image = candidateImage; cardText = candidateText; }
          if (candidateCodes.length > 1) { ambiguous = true; break; }
          if (candidateCodes.length === 1) {
            image = candidateImage;
            cardText = candidateText;
            codes = candidateCodes;
            break;
          }
        }
        if (!image) continue;

        let raw = image.getAttribute("data-src") || image.getAttribute("data-original") || image.getAttribute("src") || "";
        const srcset = image.getAttribute("data-srcset") || image.getAttribute("srcset") || "";
        if (srcset) {
          const choices = srcset.split(",").map(part => part.trim().split(/\s+/)[0]).filter(Boolean);
          if (choices.length) raw = choices[choices.length - 1];
        }
        if (!raw || raw.startsWith("data:")) continue;
        let imageUrl;
        try { imageUrl = new URL(raw.replace(/^\/\//, "https://"), "https://www.mellojoyjapan.com").href; } catch { continue; }
        if (!MellojoyThumbnailUtils.isOfficialImageUrl(imageUrl)) continue;

        pageProducts++;
        collected++;
        collectionCollected++;
        const sourceCode = !ambiguous && codes.length === 1 ? codes[0] : "";
        if (ambiguous || codes.length !== 1) ambiguousCards++;
        const title = (link.textContent || "").trim() || (image.getAttribute("alt") || "").trim() || "商品名未確認";
        const currentCandidate = sourceCode
          ? candidates.find(candidate => String(candidate.code || "").toUpperCase() === sourceCode)
          : null;
        const catalogItem = sourceCode ? seedByCode.get(sourceCode) : null;
        const codeAlreadyHasImage = Boolean(catalogItem?.imageUrl || currentCandidate?.imageUrl ||
          currentCandidate?.manualImageUrl || currentCandidate?.autoImageUrl);
        if (assignedImageUrls.has(imageUrl) || codeAlreadyHasImage) continue;
        if (sourceCode) imageByCode.set(sourceCode, imageUrl);
        const id = href + "|" + imageUrl;
        const previous = libraryById.get(id) || {};
        libraryById.set(id, {
          ...previous,
          id,
          url: imageUrl,
          sourceCode,
          title,
          alt: image.getAttribute("alt") || "",
          productUrl: href,
          source: "mellojoyjapan.com",
          addedAt: previous.addedAt || now(),
          lastSeenAt: now()
        });
      }

      pagesRead++;
      if (pageProducts === 0 && page >= 2) break;
      await new Promise(resolve => setTimeout(resolve, 250));
    }

    // Some registered products are not reliably represented by a single-image collection card.
    // For catalog entries with an explicit official product URL, use that exact page as a fallback.
    for (const item of seed) {
      const code = String(item.code || "").toUpperCase();
      const productUrlValue = String(item.productUrl || "").trim();
      if (!code || !productUrlValue) continue;
      const current = candidates.find(candidate => String(candidate.code || "").toUpperCase() === code);
      // 既存の公式・自動・手動画像は再取得しない。画像未登録のコードだけ公式商品ページを確認する。
      if (item.imageUrl || current?.imageUrl || current?.manualImageUrl || current?.autoImageUrl) continue;

      try {
        const productUrl = new URL(productUrlValue);
        if (productUrl.protocol !== "https:" || productUrl.port || productUrl.username || productUrl.password ||
            productUrl.hostname !== "www.mellojoyjapan.com" ||
            !MellojoyDiscoveryUtils.normalizeProductUrl(productUrl.href)) continue;
        productUrl.search = "";
        productUrl.hash = "";
        productPagesChecked++;
        const response = await fetch(productUrl.href, { credentials: "omit" });
        if (!response.ok) continue;
        const productHtml = await response.text();
        const productDoc = new DOMParser().parseFromString(productHtml, "text/html");
        const imageUrl = MellojoyThumbnailUtils.extractOfficialProductImage(productDoc, productUrl.href);
        if (!imageUrl) continue;

        imageByCode.set(code, imageUrl);
        collected++;
        productPageImages++;
        const id = productUrl.href + "|" + imageUrl;
        const previous = libraryById.get(id) || {};
        libraryById.set(id, {
          ...previous,
          id,
          url: imageUrl,
          sourceCode: code,
          title: item.officialTitle || item.name || code,
          alt: item.officialTitle || item.name || "",
          productUrl: productUrl.href,
          source: "mellojoyjapan.com",
          addedAt: previous.addedAt || now(),
          lastSeenAt: now()
        });
      } catch {
        // A product-page fallback failure must not interrupt collection-based thumbnail acquisition.
      }
    }

    let updated = 0;
    const next = candidates.map(item => {
      const code = String(item.code || "").toUpperCase();
      if (!seedCodes.has(code)) return item;
      const imageUrl = imageByCode.get(code);
      if (!imageUrl || item.imageUrl || item.manualImageUrl || item.autoImageUrl) return item;
      if (item.imageUrl !== imageUrl || item.autoImageUrl !== imageUrl) updated++;
      return MellojoyThumbnailUtils.applyAuto(item, imageUrl);
    });
    const nextLibrary = MellojoyThumbnailUtils.pruneAssignedImages([...libraryById.values()], next)
      .sort((a, b) => (b.lastSeenAt || b.addedAt || 0) - (a.lastSeenAt || a.addedAt || 0));
    await chrome.storage.local.set({
      candidates: next,
      imageLibrary: nextLibrary,
      thumbnailLastFetchedAt: now()
    });
    status.textContent = "公式画像を" + collected + "件取得（商品一覧 " + collectionCollected +
      "件・登録URL " + productPageImages + "件／登録URL確認 " + productPagesChecked + "件）。未割当画像 " +
      nextLibrary.length + "件をライブラリに保存。SKU完全一致で" + updated +
      "件を新規割当しました。既存画像は再取得・上書きせず、手動割当も保護しています。" +
      (ambiguousCards ? " SKU不明・複数SKUの画像 " + ambiguousCards + "件はライブラリ内で手動選択できます。" : "");
    button.textContent = "未取得の公式画像を取得";
    await refreshPopup();
  } catch (error) {
    status.textContent = "画像取得に失敗しました：" + (error?.message || "不明なエラー");
    button.textContent = "公式画像を再取得";
  } finally {
    button.disabled = false;
  }
}

  globalThis.MellojoyOfficialThumbnailCollector = Object.freeze({
    fetchOfficialThumbnails
  });
})();
