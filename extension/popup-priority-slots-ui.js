(() => {
  "use strict";

  function renderPrioritySlots({
    document, host, candidates, slots, productSeries = [], isOfficialImageUrl,
    buildProductGroups, normalizePrioritySlots, productGroupSearchText,
    onGroupChange, onVariantChange
  }) {
    if (!document || !host || typeof buildProductGroups !== "function" ||
        typeof normalizePrioritySlots !== "function" || typeof productGroupSearchText !== "function" ||
        typeof onGroupChange !== "function" || typeof onVariantChange !== "function") {
      throw new TypeError("Priority slot UI dependencies are required");
    }
    const candidateList = Array.isArray(candidates) ? candidates : [];
    const groups = buildProductGroups(candidateList, productSeries);
    const normalized = normalizePrioritySlots(slots, candidateList);
    host.replaceChildren();
    normalized.forEach((slot, index) => {
      const group = groups.find(item => item.code === slot.groupCode);
      const wrap = document.createElement("div");
      wrap.className = "priority-slot";
      const title = document.createElement("label");
      title.textContent = "Choice " + (index + 1);
      const search = document.createElement("input");
      search.className = "priority-search";
      search.type = "search";
      search.placeholder = "Search by series name or code";
      const suggestions = document.createElement("div");
      suggestions.className = "priority-suggestions";
      suggestions.hidden = true;
      suggestions.setAttribute("role", "listbox");
      const groupSelect = document.createElement("select");
      groupSelect.className = "priority-group";
      const renderGroupOptions = (filter = "", selectedCode = "") => {
        groupSelect.replaceChildren();
        const blank = document.createElement("option");
        blank.value = "";
        blank.textContent = "Select series";
        groupSelect.append(blank);
        const query = filter.trim().toLocaleLowerCase("ja");
        for (const item of groups) {
          if (query && !productGroupSearchText(item).includes(query)) continue;
          const option = document.createElement("option");
          option.value = item.code;
          option.textContent = item.code + " · " + item.name;
          groupSelect.append(option);
        }
        groupSelect.value = selectedCode;
      };
      renderGroupOptions("", slot.groupCode);
      const renderSuggestions = () => {
        const query = search.value.trim().toLocaleLowerCase("ja");
        suggestions.replaceChildren();
        if (!query) { suggestions.hidden = true; return; }
        const matches = groups.filter(item => productGroupSearchText(item).includes(query));
        if (!matches.length) {
          const empty = document.createElement("div");
          empty.className = "priority-suggestion-empty";
          empty.textContent = "No matching products";
          suggestions.append(empty);
        } else {
          for (const item of matches) {
            const option = document.createElement("button");
            option.type = "button";
            option.className = "priority-suggestion";
            option.setAttribute("role", "option");
            const name = document.createElement("strong");
            name.textContent = item.name;
            const meta = document.createElement("small");
            meta.textContent = item.code + " · " + [...new Set(item.variants.map(variant => variant.texture))].join(" / ");
            option.append(name, meta);
            option.addEventListener("mousedown", event => event.preventDefault());
            option.addEventListener("click", () => {
              search.value = item.name;
              groupSelect.value = item.code;
              suggestions.hidden = true;
              groupSelect.dispatchEvent(new Event("change", { bubbles: true }));
            });
            suggestions.append(option);
          }
        }
        suggestions.hidden = false;
      };
      search.addEventListener("input", () => {
        const selected = groupSelect.value;
        const matchingSelected = groups.some(item => item.code === selected &&
          productGroupSearchText(item).includes(search.value.trim().toLocaleLowerCase("ja")));
        renderGroupOptions(search.value, matchingSelected ? selected : "");
        renderSuggestions();
      });
      search.addEventListener("focus", renderSuggestions);
      search.addEventListener("keydown", event => {
        if (event.key === "Escape") suggestions.hidden = true;
        if (event.key === "Enter" && !suggestions.hidden) {
          const first = suggestions.querySelector(".priority-suggestion");
          if (first) { event.preventDefault(); first.click(); }
        }
      });
      const variantLabel = document.createElement("label");
      variantLabel.textContent = "Variation";
      const variant = document.createElement("select");
      variant.className = "priority-variant";
      const fillVariants = (chosen, selectedCode = "") => {
        variant.replaceChildren();
        const blank = document.createElement("option");
        blank.value = "";
        blank.textContent = chosen?.variants.length > 1 ? "Select a type" : "Select product";
        variant.append(blank);
        for (const item of chosen?.variants || []) {
          const option = document.createElement("option");
          option.value = item.code;
          option.textContent = item.code + " · " + (item.customName || item.name) + (item.texture ? " (" + item.texture + ")" : "");
          variant.append(option);
        }
        variant.value = selectedCode;
        variant.disabled = !chosen;
      };
      fillVariants(group, slot.variantCode || "");
      const preview = document.createElement("div");
      preview.className = "priority-preview";
      const image = document.createElement("img");
      image.alt = "";
      image.hidden = true;
      const caption = document.createElement("span");
      const selectedItem = candidateList.find(item => item.code === slot.variantCode) ||
        (group?.variants.length === 1 ? group.variants[0] : null);
      const safeImageUrl = typeof isOfficialImageUrl === "function" && isOfficialImageUrl(selectedItem?.imageUrl)
        ? selectedItem.imageUrl : "";
      image.src = safeImageUrl;
      image.hidden = !safeImageUrl;
      caption.textContent = selectedItem ? selectedItem.name + " · " + selectedItem.code :
        (group ? "Select a variation" : "Not selected");
      preview.append(image, caption);
      groupSelect.addEventListener("change", async () => {
        const chosen = groups.find(item => item.code === groupSelect.value);
        groupSelect.setCustomValidity("");
        const autoVariant = chosen?.variants.length === 1 ? chosen.variants[0].code : "";
        const result = await onGroupChange({
          index, groupCode: chosen?.code || "", autoVariant, previousGroupCode: slot.groupCode || ""
        });
        if (result?.ok === false) {
          groupSelect.setCustomValidity(result.message || "This product is already selected in another priority slot.");
          groupSelect.reportValidity();
          groupSelect.value = slot.groupCode || "";
          return;
        }
        groupSelect.setCustomValidity("");
      });
      variant.addEventListener("change", async () => {
        const result = await onVariantChange({
          index, groupCode: groupSelect.value, variantCode: variant.value,
          previousVariantCode: slot.variantCode || ""
        });
        if (result?.ok === false) {
          variant.setCustomValidity(result.message || "Products with the same SKU code cannot be set in multiple priority slots.");
          variant.reportValidity();
          variant.value = slot.variantCode || "";
          return;
        }
        variant.setCustomValidity("");
      });
      wrap.append(title, search, suggestions, groupSelect, variantLabel, variant, preview);
      host.append(wrap);
    });
  }

  globalThis.MellojoyPopupPrioritySlotsUI = Object.freeze({ renderPrioritySlots });
})();
