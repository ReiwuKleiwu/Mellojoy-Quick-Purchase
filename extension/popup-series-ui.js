(() => {
  function renderProductSeries({ document, dialogs, series, candidates, buildEntries, onRename, onRemove }) {
    const host = document.querySelector("#seriesList");
    if (!host) return;
    host.replaceChildren();
    const entries = buildEntries(series, candidates);
    if (!entries.length) {
      const empty = document.createElement("p");
      empty.className = "hint";
      empty.textContent = "親シリーズはまだ登録されていません。新商品取得時に「親シリーズとして登録」または派生商品登録から作成できます。";
      host.append(empty);
      return;
    }
    for (const entry of entries) {
      const row = document.createElement("div");
      row.className = "series-row";
      const label = document.createElement("span");
      const children = candidates.filter(item => item.parentCode === entry.code);
      label.textContent = entry.code + " · " + entry.name + "（派生商品 " + children.length + "件）";
      const rename = document.createElement("button");
      rename.type = "button";
      rename.textContent = "名前変更";
      rename.addEventListener("click", async () => {
        const name = dialogs.prompt("親シリーズ名を入力してください", entry.name);
        if (name === null) return;
        if (!name.trim()) {
          dialogs.alert("シリーズ名を空欄にはできません。");
          return;
        }
        await onRename(entry, name.trim());
      });
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "削除";
      remove.disabled = children.length > 0;
      remove.title = children.length ? "派生商品があるシリーズは削除できません" : "親シリーズを削除";
      remove.addEventListener("click", async () => {
        if (children.length || !dialogs.confirm(entry.code + " の親シリーズ情報を削除しますか？")) return;
        await onRemove(entry);
      });
      row.append(label, rename, remove);
      host.append(row);
    }
  }
  globalThis.MellojoyPopupSeriesUI = Object.freeze({ renderProductSeries });
})();