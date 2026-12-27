(() => {
  "use strict";
  function renderDiscoveredProducts({
    document, host, discoveries, candidates, series, discoveryUtils, preparationUtils, viewUtils, thumbnailUtils, dialogs,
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
    const safeItemImageUrl = thumbnailUtils.isOfficialImageUrl(item.imageUrl) ? item.imageUrl : "";
    thumb.src = safeItemImageUrl;
    thumb.hidden = !safeItemImageUrl;
    const body = document.createElement("div");
    body.className = "discovery-body";
    const link = document.createElement("a");
    link.className = "discovery-link";
    const safeProductUrl = discoveryUtils.normalizeProductUrl(item.url);
    if (safeProductUrl) {
      link.href = safeProductUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    } else {
      link.removeAttribute("href");
      link.setAttribute("aria-disabled", "true");
      link.tabIndex = -1;
    }
    const viewModel = viewUtils.buildDiscoveryCardViewModel(item, candidates, discoveryUtils);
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
    const kindField = section("Registration type");
    const kind = document.createElement("select");
    kind.className = "discovery-kind";
    kind.innerHTML = '<option value="single">Single product</option><option value="series">Parent series</option><option value="variant">Child of series</option>';
    kindField.append(kind);

    const codeField = section("Product code");
    const codeInput = document.createElement("input");
    codeInput.className = "discovery-code";
    codeInput.value = item.code || "";
    codeInput.placeholder = "e.g. Z089 / Z089-1";
    codeInput.autocomplete = "off";
    codeField.append(codeInput);

    const nameField = section("Product name");
    const nameInput = document.createElement("input");
    nameInput.className = "discovery-name";
    nameInput.value = item.name || "";
    nameInput.placeholder = "Product name";
    nameField.append(nameInput);

    const matchField = section("Match candidates in existing catalog");
    const matchList = document.createElement("div");
    matchList.className = "discovery-picker";
    matchList.hidden = true;
    const selectedMatch = document.createElement("p");
    selectedMatch.className = "discovery-selected";
    selectedMatch.textContent = "Enter a code or product name to show matching existing products.";
    matchField.append(selectedMatch, matchList);

    const targetField = section("Merge target (existing product)");
    const targetPicker = document.createElement("div");
    targetPicker.className = "discovery-picker";
    const targetSummary = document.createElement("button");
    targetSummary.type = "button";
    targetSummary.className = "discovery-picker-trigger";
    targetSummary.textContent = "Select existing product";
    const targetOptions = document.createElement("div");
    targetOptions.className = "discovery-picker-options";
    targetOptions.hidden = true;
    targetPicker.append(targetSummary, targetOptions);
    targetField.append(targetPicker);

    const parentField = section("Parent series");
    const parentPicker = document.createElement("div");
    parentPicker.className = "discovery-picker";
    const parentSummary = document.createElement("button");
    parentSummary.type = "button";
    parentSummary.className = "discovery-picker-trigger";
    parentSummary.textContent = "Select parent series";
    const parentOptions = document.createElement("div");
    parentOptions.className = "discovery-picker-options";
    parentOptions.hidden = true;
    parentPicker.append(parentSummary, parentOptions);
    parentField.append(parentPicker);

    const parentNameField = section("Series name");
    const parentNameInput = document.createElement("input");
    parentNameInput.className = "discovery-parent-name";
    parentNameInput.placeholder = "Series name";
    parentNameField.append(parentNameInput);

    const branchField = section("Product code branch number");
    const branchRow = document.createElement("div");
    branchRow.className = "discovery-branch-row";
    const branchSelect = document.createElement("select");
    branchSelect.className = "discovery-branch-select";
    branchSelect.hidden = true;
    const manualBranch = document.createElement("input");
    manualBranch.className = "discovery-branch-manual";
    manualBranch.type = "number";
    manualBranch.min = "0"; manualBranch.max = "99"; manualBranch.step = "1";
    manualBranch.placeholder = "Branch number (e.g. 0)";
    branchRow.append(branchSelect, manualBranch);
    branchField.append(branchRow);

    const textureField = section("Type / texture");
    const textureSelect = document.createElement("select");
    textureSelect.className = "discovery-texture-select";
    textureSelect.innerHTML = '<option value="">Select type (optional)</option>' + textureChoices.map(value => '<option value="' + value + '">' + value + '</option>').join("");
    const textureManual = document.createElement("input");
    textureManual.className = "discovery-texture-manual";
    textureManual.placeholder = "Enter a type not in the list";
    textureField.append(textureSelect, textureManual);

    const applyImageLabel = document.createElement("label");
    applyImageLabel.className = "discovery-image-option";
    const applyImage = document.createElement("input");
    applyImage.type = "checkbox";
    applyImage.checked = Boolean(item.imageUrl && thumbnailUtils.isOfficialImageUrl(item.imageUrl));
    applyImage.disabled = !item.imageUrl || !thumbnailUtils.isOfficialImageUrl(item.imageUrl);
    applyImageLabel.append(applyImage, document.createTextNode("Also assign the detected image"));

    const candidatesByCode = new Map(candidates.map(candidate => [candidate.code, candidate]));
    const seriesEntries = preparationUtils.buildSeriesEntries(candidates, series || []);
    const seriesImage = code => preparationUtils.resolveSeriesImage(code, candidates);
    const makeChoice = (entry, imageUrl, meta, onChoose) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "discovery-choice";
      const image = document.createElement("img");
      const safeImageUrl = thumbnailUtils.isOfficialImageUrl(imageUrl) ? imageUrl : "";
      image.alt = ""; image.loading = "lazy"; image.src = safeImageUrl; image.hidden = !safeImageUrl;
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
      targetSummary.textContent = candidate ? code + " · " + candidate.name : "Select existing product";
      targetOptions.hidden = true;
    };
    const setParent = code => {
      selectedParent = code;
      const entry = seriesEntries.get(code);
      parentSummary.textContent = entry ? code + " · " + entry.name : "Select parent series";
      parentOptions.hidden = true;
      const branchOptions = preparationUtils.buildBranchOptions(code, candidates, codeInput.value);
      branchSelect.replaceChildren();
      const blankOption = document.createElement("option"); blankOption.value = ""; blankOption.textContent = "Select branch number"; branchSelect.append(blankOption);
      for (const number of branchOptions.options) {
        const option = document.createElement("option");
        option.value = String(number);
        option.textContent = String(number).padStart(2,"0") + (branchOptions.usedNumbers.includes(number) ? " (in use)" : " (unused)");
        branchSelect.append(option);
      }
      branchSelect.value = branchOptions.selectedValue;
      if (branchSelect.value) manualBranch.value = "";
      if (!codeInput.value || !codeInput.value.includes("-")) codeInput.value = code + (branchSelect.value ? "-" + branchSelect.value : "");
    };
    const existingChoices = candidates.map(candidate => makeChoice(
      { code: candidate.code, name: candidate.name }, candidate.imageUrl,
      (candidate.parentCode ? "Parent: " + candidate.parentCode + " / " : "") + (candidate.texture || "Type not registered"),
      () => { setTarget(candidate.code); setParent(candidate.parentCode || candidate.code); }
    ));
    for (const choice of existingChoices) targetOptions.append(choice);
    targetSummary.addEventListener("click", () => { targetOptions.hidden = !targetOptions.hidden; });
    for (const entry of [...seriesEntries.values()].sort((a,b) => a.code.localeCompare(b.code,"en",{numeric:true}))) {
      parentOptions.append(makeChoice(entry, seriesImage(entry.code), "Parent series", () => setParent(entry.code)));
    }
    parentSummary.addEventListener("click", () => { parentOptions.hidden = !parentOptions.hidden; });

    const refreshMatches = () => {
      const query = (codeInput.value + " " + nameInput.value).trim();
      const matches = preparationUtils.findCandidateMatches(query, candidates, discoveryUtils);
      matchList.replaceChildren();
      for (const candidate of matches) {
        matchList.append(makeChoice({code:candidate.code,name:candidate.name}, candidate.imageUrl, candidate.texture || "Type not registered", () => {
          setTarget(candidate.code);
          selectedMatch.textContent = "Merge candidate: " + candidate.code + " · " + candidate.name;
          matchList.hidden = true;
        }));
      }
      matchList.hidden = !matches.length;
      if (!matches.length) selectedMatch.textContent = query ? "No matching existing products. You can register it as new." : "Enter a code or product name to show matching existing products.";
      else if (matches.length > 1) selectedMatch.textContent = "Multiple existing products match. Select the target before merging.";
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
        const blank = document.createElement("option"); blank.value = ""; blank.textContent = "Select branch number"; branchSelect.append(blank);
        for (let number = 0; number <= 99; number++) {
          const option = document.createElement("option"); option.value = String(number); option.textContent = String(number).padStart(2,"0"); branchSelect.append(option);
        }
      }
      if (isSeries) codeInput.placeholder = "Parent series product code (e.g. Z000)";
      else if (isVariant) codeInput.placeholder = "Auto-generated from parent code (e.g. Z000-0)";
      else codeInput.placeholder = "Single product code (e.g. Z089)";
    };
    kind.addEventListener("change", syncFields);
    syncFields();

    const linkButton = document.createElement("button");
    linkButton.type = "button"; linkButton.textContent = "Merge into selected existing product";
    linkButton.className = "discovery-primary";
    linkButton.disabled = true;
    const updateLinkState = () => { linkButton.disabled = !selectedTarget; };
    targetSummary.addEventListener("click", updateLinkState);
    // Keep the selected target explicit; typing a possible duplicate never auto-merges it.
    const hold = document.createElement("button");
    hold.type = "button"; hold.textContent = "Hold";
    hold.addEventListener("click", async () => onHold(item));
    const ignore = document.createElement("button");
    ignore.type = "button"; ignore.textContent = "Exclude";
    ignore.addEventListener("click", async () => {
      if (await dialogs.confirm("Exclude this detected product?")) await onIgnore(item);
    });
    const deleteDiscovery = document.createElement("button");
    deleteDiscovery.type = "button"; deleteDiscovery.textContent = "Delete from history";
    deleteDiscovery.addEventListener("click", async () => {
      if (!await dialogs.confirm("Delete this detection history? Even if the same product is detected again, it will not be put back on the list automatically.")) return;
      await onDelete(item);
    });
    linkButton.addEventListener("click", async () => {
      if (!selectedTarget) { dialogs.alert("Select the product to merge into."); return; }
      await onLink({ item, selectedTarget, applyImage: applyImage.checked });
    });

    const register = document.createElement("button");
    register.type = "button"; register.textContent = "Register as new";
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
    const productInfoGroup = group("Detected product information", "Check the code and product name. You can correct them if needed.");
    productInfoGroup.append(codeField, nameField);
    const matchGroup = group("Merge into existing product", "If the same product is already registered, select it here.");
    matchGroup.append(matchField, targetField, linkButton);
    const registerGroup = group("Or register as a new product", "Register as new only if it is not an existing product.");
    registerGroup.append(kindField, parentField, parentNameField, branchField, applyImageLabel, register);
    const actionGroup = document.createElement("div");
    actionGroup.className = "discovery-secondary-actions";
    actionGroup.append(hold, ignore, deleteDiscovery);
    controls.append(productInfoGroup, matchGroup, registerGroup);
    // Closed by default, so a list of finds stays scannable.
    const workflow = document.createElement("details");
    const workflowTitle = document.createElement("summary");
    workflowTitle.textContent = "Add to the catalog";
    workflow.append(workflowTitle, controls);
    row.append(thumb, body, actionGroup, workflow);
    host.append(row);
    refreshMatches();
  }
  }
  globalThis.MellojoyPopupDiscoveryUI = Object.freeze({ renderDiscoveredProducts });
})();
