(() => {
  function renderProductSeries({ document, dialogs, series, candidates, buildEntries, onRename, onRemove }) {
    const host = document.querySelector("#seriesList");
    if (!host) return;
    host.replaceChildren();
    const entries = buildEntries(series, candidates);
    if (!entries.length) {
      const empty = document.createElement("p");
      empty.className = "hint";
      empty.textContent = "No parent series registered yet. You can create one when a new product is fetched, via \"Register as parent series\" or child product registration.";
      host.append(empty);
      return;
    }
    for (const entry of entries) {
      const row = document.createElement("div");
      row.className = "series-row";
      const label = document.createElement("span");
      const children = candidates.filter(item => item.parentCode === entry.code);
      label.textContent = entry.code + " · " + entry.name + " (child products: " + children.length + ")";
      const rename = document.createElement("button");
      rename.type = "button";
      rename.textContent = "Rename";
      rename.addEventListener("click", async () => {
        const name = await dialogs.prompt("Enter the parent series name", entry.name);
        if (name === null) return;
        if (!name.trim()) {
          dialogs.alert("The series name cannot be empty.");
          return;
        }
        await onRename(entry, name.trim());
      });
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "Delete";
      remove.disabled = children.length > 0;
      remove.title = children.length ? "A series with child products cannot be deleted" : "Delete parent series";
      remove.addEventListener("click", async () => {
        if (children.length || !await dialogs.confirm(entry.code + " - delete this parent series information?")) return;
        await onRemove(entry);
      });
      row.append(label, rename, remove);
      host.append(row);
    }
  }
  globalThis.MellojoyPopupSeriesUI = Object.freeze({ renderProductSeries });
})();