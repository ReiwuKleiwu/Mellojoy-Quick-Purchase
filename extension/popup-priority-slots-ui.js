(() => {
  "use strict";

  function renderPrioritySlots({
    document, host, candidates, slots, productSeries = [], isOfficialImageUrl,
    buildProductGroups, normalizePrioritySlots, productGroupSearchText,
    onGroupChange, onVariantChange, onMoveUp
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
      const title = document.createElement("h3");
      title.textContent = "Choice " + (index + 1);
      const search = document.createElement("input");
      search.className = "priority-search";
      search.type = "search";
      search.placeholder = slot.groupCode ? "Change: search name or code" : "Search name or code";
      search.setAttribute("aria-label", "Search a product for choice " + (index + 1));
      const suggestions = document.createElement("div");
      suggestions.className = "priority-suggestions";
      suggestions.hidden = true;
      suggestions.setAttribute("role", "listbox");
      const groupSelect = document.createElement("select");
      groupSelect.className = "priority-group";
      groupSelect.hidden = true; // Holds the picked series; the search list with pictures is what the user sees.
      const error = document.createElement("p");
      error.className = "priority-error error";
      error.setAttribute("role", "alert");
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
      const safeImageOf = item => typeof isOfficialImageUrl === "function" && isOfficialImageUrl(item?.imageUrl) ? item.imageUrl : "";
      let active = 0;
      const markActive = step => {
        const options = [...suggestions.children].filter(child => child.className.startsWith("priority-suggestion") && child.tagName !== "DIV");
        if (!options.length) return null;
        active = (active + step + options.length) % options.length;
        options.forEach((option, position) => option.setAttribute("aria-selected", String(position === active)));
        if (step) options[active].scrollIntoView?.({ block: "nearest" });
        return options[active];
      };
      const renderSuggestions = () => {
        const query = search.value.trim().toLocaleLowerCase("ja");
        suggestions.replaceChildren();
        active = 0;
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
            const picture = document.createElement("img");
            picture.alt = "";
            picture.loading = "lazy";
            picture.src = safeImageOf(item.variants.find(entry => safeImageOf(entry)));
            const copy = document.createElement("span");
            copy.append(name, meta);
            option.append(picture, copy);
            option.addEventListener("mousedown", event => event.preventDefault());
            option.addEventListener("click", () => {
              search.blur?.();
              suggestions.hidden = true;
              groupSelect.value = item.code;
              groupSelect.dispatchEvent(new Event("change", { bubbles: true }));
            });
            suggestions.append(option);
          }
        }
        suggestions.hidden = false;
        markActive(0);
      };
      search.addEventListener("input", () => {
        const selected = groupSelect.value;
        const matchingSelected = groups.some(item => item.code === selected &&
          productGroupSearchText(item).includes(search.value.trim().toLocaleLowerCase("ja")));
        renderGroupOptions(search.value, matchingSelected ? selected : "");
        renderSuggestions();
      });
      search.addEventListener("focus", renderSuggestions);
      // Leaving the search without a pick keeps the saved choice.
      search.addEventListener("blur", () => {
        suggestions.hidden = true;
        search.value = "";
        renderGroupOptions("", slot.groupCode);
      });
      suggestions.addEventListener("mousedown", event => event.preventDefault());
      search.addEventListener("keydown", event => {
        if (event.key === "Escape") suggestions.hidden = true;
        if (event.key === "Enter" && !suggestions.hidden) {
          const picked = markActive(0);
          if (picked) { event.preventDefault(); picked.click(); }
        }
        if ((event.key === "ArrowDown" || event.key === "ArrowUp") && !suggestions.hidden) {
          event.preventDefault();
          markActive(event.key === "ArrowDown" ? 1 : -1);
        }
      });
      const variant = document.createElement("select");
      variant.className = "priority-variant";
      variant.setAttribute("aria-label", "Variation for choice " + (index + 1));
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
        // Nothing to pick when the series has a single product and it is already chosen.
        variant.hidden = !chosen || (chosen.variants.length === 1 && Boolean(selectedCode));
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
      const safeImageUrl = safeImageOf(selectedItem);
      image.src = safeImageUrl;
      image.hidden = !safeImageUrl;
      const captionName = document.createElement("strong");
      captionName.textContent = selectedItem ? selectedItem.customName || selectedItem.name :
        (group ? "Select a variation" : "Nothing chosen yet");
      const captionMeta = document.createElement("small");
      captionMeta.textContent = selectedItem ? [selectedItem.code, selectedItem.variantName, selectedItem.texture].filter(Boolean).join(" · ") :
        (group ? group.code + " · " + group.name : "Search below");
      caption.append(captionName, captionMeta);
      const picture = document.createElement("div");
      picture.className = "priority-picture";
      picture.append(image);
      preview.append(picture, caption);
      groupSelect.addEventListener("change", async () => {
        const chosen = groups.find(item => item.code === groupSelect.value);
        groupSelect.setCustomValidity("");
        error.textContent = "";
        const autoVariant = chosen?.variants.length === 1 ? chosen.variants[0].code : "";
        const result = await onGroupChange({
          index, groupCode: chosen?.code || "", autoVariant, previousGroupCode: slot.groupCode || ""
        });
        if (result?.ok === false) {
          groupSelect.setCustomValidity(result.message || "This product is already selected in another priority slot.");
          groupSelect.reportValidity();
          error.textContent = result.message || "This product is already selected in another priority slot.";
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
      const head = document.createElement("div");
      head.className = "priority-head";
      head.append(title);
      const headButton = (text, label, onClick) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "text-button";
        button.textContent = text;
        button.setAttribute("aria-label", label);
        button.addEventListener("click", onClick);
        head.append(button);
      };
      if (index > 0 && slot.groupCode && typeof onMoveUp === "function") headButton("Move up", "Move choice " + (index + 1) + " up", () => onMoveUp(index));
      if (slot.groupCode) headButton("Clear", "Clear choice " + (index + 1), () => {
        groupSelect.value = "";
        groupSelect.dispatchEvent(new Event("change", { bubbles: true }));
      });
      const picker = document.createElement("div");
      picker.className = "priority-picker";
      picker.append(search, suggestions);
      wrap.append(head, preview, variant, picker, groupSelect, error);
      host.append(wrap);
    });
  }

  globalThis.MellojoyPopupPrioritySlotsUI = Object.freeze({ renderPrioritySlots });
})();
