(function (root) {
  "use strict";

  const LEGACY_CODES = new Set(["A089-1", "A089-2"]);
  const CANONICAL_FIELDS = [
    "code", "name", "parentCode", "texture", "variantName",
    "productUrl", "officialTitle", "variantId"
  ];

  function normalize(value) {
    return String(value || "").normalize("NFKC").replace(/\s+/g, "").toLocaleLowerCase("ja");
  }

  function targetFromEvidence(item) {
    const texture = normalize(item?.texture);
    if (texture === normalize("ムースクリーム")) return "Z089-2";
    if (texture === normalize("もちもちもち")) return "Z089-1";

    const variantName = normalize(item?.variantName);
    const hasMousse = variantName.includes(normalize("ムースクリーム"));
    const hasMochi = variantName.includes(normalize("もちもちもち"));
    return hasMousse !== hasMochi ? (hasMousse ? "Z089-2" : "Z089-1") : "";
  }

  function applyCanonicalFields(candidate, canonical) {
    const next = { ...candidate };
    for (const field of CANONICAL_FIELDS) {
      if (canonical[field] !== undefined) next[field] = canonical[field];
    }
    return next;
  }

  function migrateLegacyZ089(state = {}, seed = []) {
    const candidates = Array.isArray(state.candidates) ? state.candidates : [];
    const catalogByCode = new Map((Array.isArray(seed) ? seed : []).map(item => [item.code, item]));
    const legacyTargetByCode = new Map();
    let ambiguousLegacyCount = 0;

    // First resolve each old code as a whole. Conflicting duplicate records must not
    // be split across two new products merely because their suffix happens to differ.
    for (const item of candidates) {
      const code = String(item?.code || "").toUpperCase();
      if (!LEGACY_CODES.has(code)) continue;

      const targetCode = targetFromEvidence(item);
      const previous = legacyTargetByCode.get(code);
      if (!targetCode || !catalogByCode.has(targetCode) ||
          (previous !== undefined && previous !== targetCode)) {
        legacyTargetByCode.set(code, null);
      } else if (previous === undefined) {
        legacyTargetByCode.set(code, targetCode);
      }
    }

    for (const targetCode of legacyTargetByCode.values()) {
      if (!targetCode) ambiguousLegacyCount++;
    }

    const groups = new Map();
    candidates.forEach((item, index) => {
      const code = String(item?.code || "").toUpperCase();
      const targetCode = LEGACY_CODES.has(code)
        ? legacyTargetByCode.get(code)
        : (["Z089-1", "Z089-2"].includes(code) ? code : "");
      if (!targetCode || !catalogByCode.has(targetCode)) return;

      if (!groups.has(targetCode)) {
        groups.set(targetCode, { firstIndex: index, legacy: [], current: [] });
      }
      const group = groups.get(targetCode);
      group.firstIndex = Math.min(group.firstIndex, index);
      if (LEGACY_CODES.has(code)) group.legacy.push(item);
      else group.current.push(item);
    });

    const migratedCandidates = [];
    candidates.forEach((item, index) => {
      const code = String(item?.code || "").toUpperCase();

      if (LEGACY_CODES.has(code)) {
        const targetCode = legacyTargetByCode.get(code);
        const group = targetCode && groups.get(targetCode);
        if (group && group.firstIndex === index) {
          // Existing Z089 data wins for user-managed fields; canonical identity
          // fields are then applied from the packaged catalog.
          const merged = Object.assign({}, ...group.legacy, ...group.current);
          migratedCandidates.push(applyCanonicalFields(merged, catalogByCode.get(targetCode)));
        }
        return;
      }

      if (["Z089-1", "Z089-2"].includes(code)) {
        const group = groups.get(code);
        if (group && group.firstIndex === index) {
          const merged = Object.assign({}, ...group.legacy, ...group.current);
          migratedCandidates.push(applyCanonicalFields(merged, catalogByCode.get(code)));
        }
        return;
      }

      migratedCandidates.push(item);
    });

    const originalSlots = Array.isArray(state.prioritySlots) ? state.prioritySlots : ["", "", ""];
    let requiresReconfirmation = false;
    const prioritySlots = originalSlots.map(slot => {
      if (typeof slot === "string") {
        const code = slot.toUpperCase();
        if (LEGACY_CODES.has(code)) {
          const targetCode = legacyTargetByCode.get(code);
          if (targetCode) return targetCode;
          requiresReconfirmation = true;
          return "";
        }
        if (code === "A089") return { groupCode: "Z089", variantCode: "" };
        return slot;
      }

      const variantCode = String(slot?.variantCode || "").toUpperCase();
      const groupCode = String(slot?.groupCode || "").toUpperCase();
      if (LEGACY_CODES.has(variantCode)) {
        const targetCode = legacyTargetByCode.get(variantCode);
        if (!targetCode) {
          requiresReconfirmation = true;
          return { ...slot, groupCode: "", variantCode: "" };
        }
        return {
          ...slot,
          groupCode: groupCode === "A089" ? "Z089" : (slot?.groupCode || "Z089"),
          variantCode: targetCode
        };
      }
      return groupCode === "A089" ? { ...slot, groupCode: "Z089" } : slot;
    });

    const originalVariantMappings = state.variantMappings && typeof state.variantMappings === "object" && !Array.isArray(state.variantMappings)
      ? state.variantMappings : {};
    const variantMappings = { ...originalVariantMappings };
    delete variantMappings["A089-1"];
    delete variantMappings["A089-2"];

    const originalSeries = Array.isArray(state.productSeries) ? state.productSeries : [];
    const seriesByCode = new Map();
    for (const item of originalSeries) {
      const code = String(item?.code || "").toUpperCase();
      const next = code === "A089" ? { ...item, code: "Z089" } : item;
      if (seriesByCode.has(next.code)) {
        seriesByCode.set(next.code, { ...seriesByCode.get(next.code), ...next });
      } else {
        seriesByCode.set(next.code, next);
      }
    }
    const productSeries = [...seriesByCode.values()];

    const changed =
      JSON.stringify(candidates) !== JSON.stringify(migratedCandidates) ||
      JSON.stringify(originalSlots) !== JSON.stringify(prioritySlots) ||
      JSON.stringify(originalSeries) !== JSON.stringify(productSeries) ||
      JSON.stringify(originalVariantMappings) !== JSON.stringify(variantMappings);

    return {
      candidates: migratedCandidates,
      prioritySlots,
      productSeries,
      variantMappings,
      changed,
      slotsChanged: JSON.stringify(originalSlots) !== JSON.stringify(prioritySlots),
      requiresReconfirmation,
      ambiguousLegacyCount
    };
  }

  root.MellojoyCatalogMigrationUtils = { migrateLegacyZ089 };
})(typeof globalThis !== "undefined" ? globalThis : this);
