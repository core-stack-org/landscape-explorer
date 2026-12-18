/**
 * Tolerant administrative-hierarchy resolver matching URL parameters
 * (`state`, `district`, `tehsil`/`block`, or `stateId`, `districtId`, `blockId`)
 * against the CoRE Stack `statesData` tree (from `getStates()` / `locations.json`).
 */

/**
 * Normalizes a place label or URL slug into a canonical comparison key.
 * Handles spaces, underscores, hyphens, punctuation, and casing.
 *
 * Examples:
 *   "South Garo Hills"  -> "south_garo_hills"
 *   "south_garo_hills"  -> "south_garo_hills"
 *   "South-Garo (Hills)" -> "south_garo_hills"
 */
export function normalizePlaceKey(value) {
  if (value === null || value === undefined) return "";
  return String(value)
    .trim()
    .replace(/[().]/g, "")
    .replace(/[\s-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .toLowerCase();
}

function matchesItem(item, { name, id, idKey }) {
  if (!item) return false;
  if (id !== null && id !== undefined && String(id).trim() !== "") {
    const targetId = String(id).trim();
    if (
      (item[idKey] !== undefined && String(item[idKey]) === targetId) ||
      (item.value !== undefined && String(item.value) === targetId && !item[idKey])
    ) {
      return true;
    }
  }
  if (name !== null && name !== undefined && String(name).trim() !== "") {
    const key = normalizePlaceKey(name);
    if (!key) return false;
    if (normalizePlaceKey(item.label) === key) return true;
    // Also allow passing a numeric ID in the `state`/`district`/`tehsil` param.
    if (item[idKey] !== undefined && String(item[idKey]) === String(name).trim()) {
      return true;
    }
  }
  return false;
}

/**
 * Resolves state, district, and block/tehsil objects from `statesData`.
 *
 * Supports partial hierarchies:
 *  - State only -> `{ state, district: null, block: null }`
 *  - State + District -> `{ state, district, block: null }`
 *  - State + District + Tehsil -> `{ state, district, block }`
 *  - District + Tehsil (without state) -> uniquely resolves parent state if unambiguous
 *  - Tehsil ID (`blockId`) alone -> uniquely resolves parent state + district if found
 *
 * Never throws; returns nulls for unmatched levels.
 */
export function resolveAdminHierarchy(statesData, query = {}) {
  const empty = { state: null, district: null, block: null };
  if (!Array.isArray(statesData) || statesData.length === 0) return empty;

  const stateName = query.state || "";
  const districtName = query.district || "";
  const blockName = query.tehsil || query.block || "";
  const stateId = query.stateId || "";
  const districtId = query.districtId || "";
  const blockId = query.blockId || query.tehsilId || "";

  // 1. Direct top-down resolution when state is specified.
  if (stateName || stateId) {
    const matchedState =
      statesData.find((s) =>
        matchesItem(s, { name: stateName, id: stateId, idKey: "state_id" })
      ) || null;
    if (!matchedState) return empty;

    const districts = Array.isArray(matchedState.district) ? matchedState.district : [];
    const matchedDistrict =
      districtName || districtId
        ? districts.find((d) =>
            matchesItem(d, { name: districtName, id: districtId, idKey: "district_id" })
          ) || null
        : null;

    if (!matchedDistrict) {
      // If blockId was given under a known state, locate its district+block.
      if (blockId) {
        for (const d of districts) {
          const blocks = Array.isArray(d.blocks) ? d.blocks : [];
          const foundBlock = blocks.find((b) =>
            matchesItem(b, { id: blockId, idKey: "block_id" })
          );
          if (foundBlock) {
            return { state: matchedState, district: d, block: foundBlock };
          }
        }
      }
      return { state: matchedState, district: null, block: null };
    }

    const blocks = Array.isArray(matchedDistrict.blocks) ? matchedDistrict.blocks : [];
    const matchedBlock =
      blockName || blockId
        ? blocks.find((b) =>
            matchesItem(b, { name: blockName, id: blockId, idKey: "block_id" })
          ) || null
        : null;

    return { state: matchedState, district: matchedDistrict, block: matchedBlock };
  }

  // 2. Reverse lookup by blockId (globally unique across CoRE Stack).
  if (blockId) {
    for (const s of statesData) {
      for (const d of s.district || []) {
        const b = (d.blocks || []).find((item) =>
          matchesItem(item, { id: blockId, idKey: "block_id" })
        );
        if (b) return { state: s, district: d, block: b };
      }
    }
  }

  // 3. Reverse lookup by districtId (or unambiguous district + tehsil pair).
  if (districtId || districtName) {
    const candidates = [];
    for (const s of statesData) {
      for (const d of s.district || []) {
        if (!matchesItem(d, { name: districtName, id: districtId, idKey: "district_id" })) {
          continue;
        }
        if (blockName || blockId) {
          const b = (d.blocks || []).find((item) =>
            matchesItem(item, { name: blockName, id: blockId, idKey: "block_id" })
          );
          if (b) candidates.push({ state: s, district: d, block: b });
        } else {
          candidates.push({ state: s, district: d, block: null });
        }
      }
    }
    if (candidates.length === 1) return candidates[0];
  }

  return empty;
}

/**
 * Extracts canonical `{ state, district, tehsil }` string labels from a
 * resolved admin selection (either Recoil atoms or plain string scope).
 */
export function adminLabelsFromSelection({ state, district, block, tehsil } = {}) {
  const extract = (item) =>
    typeof item === "string" ? item.trim() : item?.label ? String(item.label).trim() : "";
  return {
    state: extract(state),
    district: extract(district),
    tehsil: extract(tehsil ?? block),
  };
}
