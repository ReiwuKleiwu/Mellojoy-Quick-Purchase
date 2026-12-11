(() => {
  "use strict";
  function createDiscoveryCardHeader(document, item, viewModel) {
    const row = document.createElement("article");
    row.className = "candidate discovery-card";
    const thumb = document.createElement("img");
    thumb.className = "candidate-thumb";
    thumb.alt = "";
    thumb.loading = "lazy";
    thumb.src = item.imageUrl || "";
    thumb.hidden = !item.imageUrl;
    const body = document.createElement("div");
    body.className = "discovery-body";
    const link = document.createElement("a");
    link.className = "discovery-link";
    link.href = item.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = viewModel.linkText;
    const detail = document.createElement("small");
    detail.className = "discovery-state";
    detail.textContent = viewModel.detailText;
    const evidence = document.createElement("small");
    evidence.className = "discovery-state";
    evidence.textContent = viewModel.evidenceText;
    evidence.dataset.risk = viewModel.evidenceRisk;
    body.append(link, detail, evidence);
    row.append(thumb, body);
    return { row, thumb, body, link, detail, evidence };
  }
  globalThis.MellojoyPopupDiscoveryCardUI = Object.freeze({ createDiscoveryCardHeader });
})();
