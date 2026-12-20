/**
 * Tolerant administrative-hierarchy resolver matching URL parameters
 * (`state`, `district`, `tehsil`/`block`, or `stateId`, `districtId`, `blockId`)
 * against the CoRE Stack `statesData` tree (from `getStates()` / `locations.json`).
 *
 * Strategy:
 *  1. Exact / ID / punctuation-normalized match (`matchesItem`) first.
 *  2. Historical India alias + Indic phonetic/typo fuzzy fallback (`scoreFuzzyMatch`),
 *     while rejecting ambiguous close ties so wrong locations are never forced.
 */

import {
  STATE_ABBREVIATIONS,
  normalizeIndicToponym,
  scoreFuzzyMatch,
} from "../utils/fuzzySearch";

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

function fuzzyMatchItem(items, queryName, { minScore = 0.78, allowStateAbbr = false } = {}) {
  if (!Array.isArray(items) || !queryName || !String(queryName).trim()) return null;
  const qNorm = normalizeIndicToponym(queryName);
  if (!qNorm) return null;

  if (allowStateAbbr && STATE_ABBREVIATIONS[qNorm]) {
    const abbrName = STATE_ABBREVIATIONS[qNorm];
    const direct = items.find((item) => normalizeIndicToponym(item?.label) === abbrName);
    if (direct) return direct;
  }

  let best = null;
  let bestScore = 0;
  let secondScore = 0;

  for (const item of items) {
    if (!item?.label) continue;
    const score = scoreFuzzyMatch(queryName, item.label);
    if (score > bestScore) {
      secondScore = bestScore;
      bestScore = score;
      best = item;
    } else if (score > secondScore) {
      secondScore = score;
    }
  }

  if (!best || bestScore < minScore) return null;
  // Guard against near-tie ambiguity below alias/exact tier
  if (bestScore < 0.94 && bestScore - secondScore < 0.025) return null;
  return best;
}

function findItemOrFuzzy(items, { name, id, idKey, allowFuzzy = true, allowStateAbbr = false }) {
  if (!Array.isArray(items) || items.length === 0) return null;
  const exact = items.find((item) => matchesItem(item, { name, id, idKey }));
  if (exact) return exact;
  if (!allowFuzzy || !name) return null;
  return fuzzyMatchItem(items, name, { allowStateAbbr });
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
 *  - High-confidence historical aliases & Indic fuzzy typos when exact match is absent
 *
 * Never throws; returns nulls for unmatched levels.
 */
export function resolveAdminHierarchy(statesData, query = {}, options = {}) {
  const empty = { state: null, district: null, block: null };
  if (!Array.isArray(statesData) || statesData.length === 0) return empty;
  const allowFuzzy = options.fuzzy !== false;

  const stateName = query.state || "";
  const districtName = query.district || "";
  const blockName = query.tehsil || query.block || "";
  const stateId = query.stateId || "";
  const districtId = query.districtId || "";
  const blockId = query.blockId || query.tehsilId || "";

  // 1. Direct top-down resolution when state is specified.
  if (stateName || stateId) {
    const matchedState = findItemOrFuzzy(statesData, {
      name: stateName,
      id: stateId,
      idKey: "state_id",
      allowFuzzy,
      allowStateAbbr: true,
    });
    if (!matchedState) return empty;

    const districts = Array.isArray(matchedState.district) ? matchedState.district : [];
    const matchedDistrict =
      districtName || districtId
        ? findItemOrFuzzy(districts, {
            name: districtName,
            id: districtId,
            idKey: "district_id",
            allowFuzzy,
          })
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
        ? findItemOrFuzzy(blocks, {
            name: blockName,
            id: blockId,
            idKey: "block_id",
            allowFuzzy,
          })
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
    const exactCandidates = [];
    for (const s of statesData) {
      for (const d of s.district || []) {
        if (!matchesItem(d, { name: districtName, id: districtId, idKey: "district_id" })) {
          continue;
        }
        if (blockName || blockId) {
          const b = findItemOrFuzzy(d.blocks || [], {
            name: blockName,
            id: blockId,
            idKey: "block_id",
            allowFuzzy,
          });
          if (b) exactCandidates.push({ state: s, district: d, block: b });
        } else {
          exactCandidates.push({ state: s, district: d, block: null });
        }
      }
    }
    if (exactCandidates.length === 1) return exactCandidates[0];

    // Fuzzy/alias reverse lookup ONLY when exact lookup found zero matches
    if (allowFuzzy && exactCandidates.length === 0 && districtName) {
      const fuzzyCandidates = [];
      for (const s of statesData) {
        for (const d of s.district || []) {
          const distScore = d?.label ? scoreFuzzyMatch(districtName, d.label) : 0;
          if (distScore < 0.8) continue;
          if (blockName || blockId) {
            const b = findItemOrFuzzy(d.blocks || [], {
              name: blockName,
              id: blockId,
              idKey: "block_id",
              allowFuzzy: true,
            });
            if (b) fuzzyCandidates.push({ state: s, district: d, block: b, score: distScore });
          } else {
            fuzzyCandidates.push({ state: s, district: d, block: null, score: distScore });
          }
        }
      }
      if (fuzzyCandidates.length === 1) {
        const { state: s, district: d, block: b } = fuzzyCandidates[0];
        return { state: s, district: d, block: b };
      }
    }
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
