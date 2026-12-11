(() => {
  "use strict";
  function renderDiscoveredProducts({
    document, host, discoveries, candidates, series, discoveryUtils, viewUtils, thumbnailUtils, dialogs,
    onHold, onIgnore, onDelete, onLink, onRegister
  }) {
  host.replaceChildren();
  const textureChoices = ["もちもちもち", "ぱんぱんパンケーキ", "ムースクリーム", "ねっとりヨーグルト", "クリーミークリーム", "その他", "未分類"];
  for (const item of discoveries.slice(0, 40)) {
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
    link.href = item.url; link.target = "_blank"; link.rel = "noopener noreferrer";
    const viewModel = viewUtils.buildDiscoveryCardViewModel(item, candidates, MellojoyDiscoveryUtils);
    link.textContent = viewModel.linkText;
    const detail = document.createElement("small");
    detail.className = "discovery-state";
    detail.textContent = viewModel.detailText;
    const evidence = document.createElement("small");
    evidence.className = "discovery-state";
    evidence.textContent = viewModel.evidenceText;
    evidence.dataset.risk = viewModel.evidenceRisk;
    body.append(link, detail, evidence);

    const controls = document.createElement("div");
    controls.className = "discovery-controls discovery-workflow";
    const section = (labelText) => {
      const wrap = document.createElement("div");
      wrap.className = "discovery-field";
      const label = document.createElement("label");
      label.textContent = labelText;
      wrap.append(label);
      return wrap;
    };
    const kindField = section("登録方法");
    const kind = document.createElement("select");
    kind.className = "discovery-kind";
    kind.innerHTML = '<option value="single">単品登録</option><option value="series">シリーズ元登録</option><option value="variant">シリーズ子登録</option>';
    kindField.append(kind);

    const codeField = section("商品コード");
    const codeInput = document.createElement("input");
    codeInput.className = "discovery-code";
    codeInput.value = item.code || "";
    codeInput.placeholder = "例：Z089 / Z089-1";
    codeInput.autocomplete = "off";
    codeField.append(codeInput);

    const nameField = section("商品名");
    const nameInput = document.createElement("input");
    nameInput.className = "discovery-name";
    nameInput.value = item.name || "";
    nameInput.placeholder = "商品名";
    nameField.append(nameInput);

    const matchField = section("既存カタログとの照合候補");
    const matchList = document.createElement("div");
    matchList.className = "discovery-picker";
    matchList.hidden = true;
    const selectedMatch = document.createElement("p");
    selectedMatch.className = "discovery-selected";
    selectedMatch.textContent = "コードまたは商品名を入力すると、既存商品を候補表示します。";
    matchField.append(selectedMatch, matchList);

    const targetField = section("統合先（既存商品）");
    const targetPicker = document.createElement("div");
    targetPicker.className = "discovery-picker";
    const targetSummary = document.createElement("button");
    targetSummary.type = "button";
    targetSummary.className = "discovery-picker-trigger";
    targetSummary.textContent = "既存商品を選択";
    const targetOptions = document.createElement("div");
    targetOptions.className = "discovery-picker-options";
    targetOptions.hidden = true;
    targetPicker.append(targetSummary, targetOptions);
    targetField.append(targetPicker);

    const parentField = section("シリーズ元");
    const parentPicker = document.createElement("div");
    parentPicker.className = "discovery-picker";
    const parentSummary = document.createElement("button");
    parentSummary.type = "button";
    parentSummary.className = "discovery-picker-trigger";
    parentSummary.textContent = "シリーズ元を選択";
    const parentOptions = document.createElement("div");
    parentOptions.className = "discovery-picker-options";
    parentOptions.hidden = true;
    parentPicker.append(parentSummary, parentOptions);
    parentField.append(parentPicker);

    const parentNameField = section("シリーズ名");
    const parentNameInput = document.createElement("input");
    parentNameInput.className = "discovery-parent-name";
    parentNameInput.placeholder = "シリーズ名";
    parentNameField.append(parentNameInput);

    const branchField = section("商品CDの枝番");
    const branchRow = document.createElement("div");
    branchRow.className = "discovery-branch-row";
    const branchSelect = document.createElement("select");
    branchSelect.className = "discovery-branch-select";
    branchSelect.hidden = true;
    const manualBranch = document.createElement("input");
    manualBranch.className = "discovery-branch-manual";
    manualBranch.type = "number";
    manualBranch.min = "0"; manualBranch.max = "99"; manualBranch.step = "1";
    manualBranch.placeholder = "枝番（例：0）";
    branchRow.append(branchSelect, manualBranch);
    branchField.append(branchRow);

    const textureField = section("種類・手触り");
    const textureSelect = document.createElement("select");
    textureSelect.className = "discovery-texture-select";
    textureSelect.innerHTML = '<option value="">種類を選択（任意）</option>' + textureChoices.map(value => '<option value="' + value + '">' + value + '</option>').join("");
    const textureManual = document.createElement("input");
    textureManual.className = "discovery-texture-manual";
    textureManual.placeholder = "一覧にない種類は入力";
    textureField.append(textureSelect, textureManual);

    const applyImageLabel = document.createElement("label");
    applyImageLabel.className = "discovery-image-option";
    const applyImage = document.createElement("input");
    applyImage.type = "checkbox";
    applyImage.checked = Boolean(item.imageUrl && thumbnailUtils.isOfficialImageUrl(item.imageUrl));
    applyImage.disabled = !item.imageUrl || !thumbnailUtils.isOfficialImageUrl(item.imageUrl);
    applyImageLabel.append(applyImage, document.createTextNode("検出画像も割り当てる"));

    const candidatesByCode = new Map(candidates.map(candidate => [candidate.code, candidate]));
    const seriesEntries = new Map((series || []).map(entry => [entry.code, entry]));
    for (const candidate of candidates) {
      const parent = candidate.parentCode || candidate.code;
      if (candidate.parentCode && !seriesEntries.has(parent)) seriesEntries.set(parent, { code: parent, name: candidate.name.replace(/\s+[A-Z]?\d{3}-\d+$/, ""), inferred: true });
    }
    const seriesImage = code => {
      const parentCandidate = candidatesByCode.get(code);
      if (parentCandidate?.imageUrl) return parentCandidate.imageUrl;
      return candidates.find(candidate => candidate.parentCode === code && candidate.imageUrl)?.imageUrl || "";
    };
    const makeChoice = (entry, imageUrl, meta, onChoose) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "discovery-choice";
      const image = document.createElement("img");
      image.alt = ""; image.loading = "lazy"; image.src = imageUrl || ""; image.hidden = !imageUrl;
      const copy = document.createElement("span");
      const strong = document.createElement("strong");
      strong.textContent = entry.code + " · " + entry.name;
      const small = document.createElement("small");
      small.textContent = meta || "";
      copy.append(strong, small); button.append(image, copy);
      button.addEventListener("click", onChoose);
      return button;
    };
    let selectedTarget = "";
    let selectedParent = "";
    const setTarget = code => {
      selectedTarget = code;
      linkButton.disabled = !code;
      const candidate = candidatesByCode.get(code);
      targetSummary.textContent = candidate ? code + " · " + candidate.name : "既存商品を選択";
      targetOptions.hidden = true;
    };
    const setParent = code => {
      selectedParent = code;
      const entry = seriesEntries.get(code);
      parentSummary.textContent = entry ? code + " · " + entry.name : "シリーズ元を選択";
      parentOptions.hidden = true;
      const prefix = code + "-";
      const used = new Set(candidates.filter(candidate => candidate.parentCode === code || candidate.code.startsWith(prefix)).map(candidate => Number(candidate.code.split("-").at(-1))).filter(Number.isInteger));
      const currentSuffix = codeInput.value.startsWith(prefix) ? Number(codeInput.value.slice(prefix.length)) : 0;
      const options = Array.from({length:20}, (_, index) => index + 1).filter(number => !used.has(number) || number === currentSuffix);
      branchSelect.replaceChildren();
      const blankOption = document.createElement("option"); blankOption.value = ""; blankOption.textContent = "枝番を選択"; branchSelect.append(blankOption);
      for (const number of options) {
        const option = document.createElement("option"); option.value = String(number); option.textContent = String(number).padStart(2,"0") + (used.has(number) ? "（入力中）" : "（未使用）"); branchSelect.append(option);
      }
      branchSelect.value = currentSuffix && options.includes(currentSuffix) ? String(currentSuffix) : "";
      if (branchSelect.value) manualBranch.value = "";
      if (!codeInput.value || !codeInput.value.includes("-")) codeInput.value = code + (branchSelect.value ? "-" + branchSelect.value : "");
    };
    const existingChoices = candidates.map(candidate => makeChoice(
      { code: candidate.code, name: candidate.name }, candidate.imageUrl,
      (candidate.parentCode ? "親：" + candidate.parentCode + " ／ " : "") + (candidate.texture || "種類未登録"),
      () => { setTarget(candidate.code); setParent(candidate.parentCode || candidate.code); }
    ));
    for (const choice of existingChoices) targetOptions.append(choice);
    targetSummary.addEventListener("click", () => { targetOptions.hidden = !targetOptions.hidden; });
    for (const entry of [...seriesEntries.values()].sort((a,b) => a.code.localeCompare(b.code,"en",{numeric:true}))) {
      parentOptions.append(makeChoice(entry, seriesImage(entry.code), "親シリーズ", () => setParent(entry.code)));
    }
    parentSummary.addEventListener("click", () => { parentOptions.hidden = !parentOptions.hidden; });

    const refreshMatches = () => {
      const query = (codeInput.value + " " + nameInput.value).trim();
      const terms = query.split(/\s+/).map(value => discoveryUtils.normalizeKeyword(value)).filter(value => value.length >= 2);
      const matches = candidates.filter(candidate => terms.some(term =>
        discoveryUtils.normalizeKeyword(candidate.code).includes(term) ||
        discoveryUtils.normalizeName(candidate.name).includes(term)
      )).slice(0, 8);
      matchList.replaceChildren();
      for (const candidate of matches) {
        matchList.append(makeChoice({code:candidate.code,name:candidate.name}, candidate.imageUrl, candidate.texture || "種類未登録", () => {
          setTarget(candidate.code);
          selectedMatch.textContent = "統合候補：" + candidate.code + " · " + candidate.name;
          matchList.hidden = true;
        }));
      }
      matchList.hidden = !matches.length;
      if (!matches.length) selectedMatch.textContent = query ? "一致する既存商品はありません。新規登録できます。" : "コードまたは商品名を入力すると、既存商品を候補表示します。";
      else if (matches.length > 1) selectedMatch.textContent = "複数の既存商品が一致しています。必ず対象を選択してから統合してください。";
    };
    codeInput.addEventListener("input", () => {
      if (kind.value === "variant" && codeInput.value.includes("-") && !selectedParent) {
        const inferredParent = codeInput.value.split("-")[0].toUpperCase();
        if (seriesEntries.has(inferredParent)) setParent(inferredParent);
      }
      refreshMatches();
    });
    nameInput.addEventListener("input", refreshMatches);
    const updateBranchCode = value => {
      const prefix = selectedParent || codeInput.value.trim().toUpperCase().split("-")[0];
      if (prefix && value) { codeInput.value = prefix + "-" + value; refreshMatches(); }
    };
    branchSelect.addEventListener("change", () => updateBranchCode(branchSelect.value));
    manualBranch.addEventListener("input", () => updateBranchCode(manualBranch.value));
    manualBranch.addEventListener("change", () => updateBranchCode(manualBranch.value));

    const syncFields = () => {
      const isVariant = kind.value === "variant";
      const isSeries = kind.value === "series";
      parentField.hidden = !isVariant;
      parentNameField.hidden = !isSeries;
      branchField.hidden = !isVariant;
      textureField.hidden = true;
      if (isVariant && !selectedParent && codeInput.value.includes("-")) {
        const inferred = codeInput.value.split("-")[0].toUpperCase();
        if (seriesEntries.has(inferred)) setParent(inferred);
      }
      if (isVariant && !branchSelect.options.length) {
        const blank = document.createElement("option"); blank.value = ""; blank.textContent = "枝番を選択"; branchSelect.append(blank);
        for (let number = 0; number <= 99; number++) {
          const option = document.createElement("option"); option.value = String(number); option.textContent = String(number).padStart(2,"0"); branchSelect.append(option);
        }
      }
      if (isSeries) codeInput.placeholder = "シリーズ元の商品CD（例：Z000）";
      else if (isVariant) codeInput.placeholder = "親CDから自動生成（例：Z000-0）";
      else codeInput.placeholder = "単品コード（例：Z089）";
    };
    kind.addEventListener("change", syncFields);
    syncFields();

    const linkButton = document.createElement("button");
    linkButton.type = "button"; linkButton.textContent = "選択した既存商品に統合";
    linkButton.className = "discovery-primary";
    linkButton.disabled = true;
    const updateLinkState = () => { linkButton.disabled = !selectedTarget; };
    targetSummary.addEventListener("click", updateLinkState);
    // Keep the selected target explicit; typing a possible duplicate never auto-merges it.
    const hold = document.createElement("button");
    hold.type = "button"; hold.textContent = "保留";
    hold.addEventListener("click", async () => onHold(item));
    const ignore = document.createElement("button");
    ignore.type = "button"; ignore.textContent = "対象外";
    ignore.addEventListener("click", async () => {
      if (dialogs.confirm("この検出商品を対象外にしますか？")) await onIgnore(item);
    });
    const deleteDiscovery = document.createElement("button");
    deleteDiscovery.type = "button"; deleteDiscovery.textContent = "履歴から削除";
    deleteDiscovery.addEventListener("click", async () => {
      if (!dialogs.confirm("この検出履歴を削除しますか？同じ商品が再検出されても自動で一覧に戻しません。")) return;
      await onDelete(item);
    });
    linkButton.addEventListener("click", async () => {
      if (!selectedTarget) { dialogs.alert("統合先の商品を選択してください。"); return; }
      await onLink({ item, selectedTarget, applyImage: applyImage.checked });
    });

    const register = document.createElement("button");
    register.type = "button"; register.textContent = "新規登録";
    register.className = "discovery-primary";
    register.addEventListener("click", async () => {
      await onRegister({ item, code: codeInput.value.trim().toUpperCase(), name: nameInput.value.trim(), parentName: parentNameInput.value.trim(), kind: kind.value, selectedParent });
    });
    const group = (heading, description) => {
      const section = document.createElement("section");
      section.className = "discovery-step";
      const title = document.createElement("strong");
      title.className = "discovery-step-title";
      title.textContent = heading;
      section.append(title);
      if (description) {
        const hint = document.createElement("small");
        hint.className = "discovery-step-hint";
        hint.textContent = description;
        section.append(hint);
      }
      return section;
    };
    const productInfoGroup = group("検出された商品情報", "コード・商品名を確認してください。必要なら修正できます。");
    productInfoGroup.append(codeField, nameField);
    const matchGroup = group("① 既存商品に統合", "同じ商品が登録済みなら、こちらから選択します。");
    matchGroup.append(matchField, targetField, linkButton);
    const registerGroup = group("② 新しい商品として登録", "既存商品にない場合だけ、新規登録します。");
    registerGroup.append(kindField, parentField, parentNameField, branchField, applyImageLabel, register);
    const actionGroup = group("その他");
    actionGroup.classList.add("discovery-secondary-actions");
    actionGroup.append(hold, ignore, deleteDiscovery);
    controls.append(productInfoGroup, matchGroup, registerGroup, actionGroup);
    row.append(thumb, body, controls);
    host.append(row);
    refreshMatches();
  }
  }
  globalThis.MellojoyPopupDiscoveryUI = Object.freeze({ renderDiscoveredProducts });
})();
