// Dynamically populated from SEFT GET /v1/patterns:
// production_systems -> observed_stresses -> pathways -> patterns.
export const CATEGORIES = [];
const SUBCATS_BY_CATEGORY = new Map();
const PATHWAYS_BY_KEY = new Map();
const PATTERNS_BY_KEY = new Map();
export const PATTERN_BY_NAME = new Map();
let catalogLoaded = false;

const LEVEL_CODE = { mws: 0, village: 1 };

export const PATTERN_VALUE_MAP = {
  soge_class: {'safe': 0},
  aquifer_class: {'Hard Rock': 0},
  river_available: {'False': 0, 'True': 1},
  canal_available: {'False': 0, 'True': 1},
};

function flattenApiSignals(signals) {
  if (!signals || typeof signals !== 'object') return [];
  return [
    ...(signals.system || []),
    ...(signals.stress || []),
    ...(signals.context || []),
  ];
}

function buildPattern(category, subcategory, stressId, pathwayLabel, p) {
  const flatSignals = flattenApiSignals(p.signals);
  const descriptions = Object.fromEntries(
    flatSignals.filter((s) => s?.id).map((s) => [s.id, s.label ?? s.id])
  );
  return {
    category,
    subcategory,
    pathwayLabel,
    name: p.id,
    stressId,
    patternCategory: p.label,
    patternType: p.type ?? null,
    severeAt: p.severe_at ?? null,
    confidence: p.confidence ?? null,
    characteristics: p.interpretation ?? '',
    comment: p.public_note ?? '',
    signals: p.signals ?? { system: [], stress: [], context: [] },
    level: LEVEL_CODE.mws,
    conditions: [],
    descriptions,
  };
}

export function hasPatternsCatalog() {
  return catalogLoaded;
}

export function setPatternsCatalog(apiData) {
  const systems = apiData?.production_systems;
  if (!Array.isArray(systems)) {
    throw new Error('Invalid SEFT patterns catalog response.');
  }

  CATEGORIES.length = 0;
  SUBCATS_BY_CATEGORY.clear();
  PATHWAYS_BY_KEY.clear();
  PATTERNS_BY_KEY.clear();
  PATTERN_BY_NAME.clear();

  for (const system of systems) {
    const category = system.label || system.id;
    if (!category) continue;
    CATEGORIES.push(category);

    const subcategories = [];
    for (const stress of system.observed_stresses || []) {
      const subcategory = stress.label || stress.id;
      if (!subcategory) continue;
      subcategories.push(subcategory);

      const pathways = (stress.pathways || []).map((pw) => {
        const groupLabel = pw.group_label ?? null;
        const group = pw.group ?? groupLabel;
        const patterns = (pw.patterns || []).map((p) =>
          buildPattern(category, subcategory, stress.id ?? null, groupLabel, p)
        );
        return { group, groupLabel, patterns };
      });

      const key = `${category}::${subcategory}`;
      const flatPatterns = pathways.flatMap((pw) => pw.patterns);
      PATHWAYS_BY_KEY.set(key, pathways);
      PATTERNS_BY_KEY.set(key, flatPatterns);
      for (const pattern of flatPatterns) {
        PATTERN_BY_NAME.set(pattern.name, pattern);
      }
    }
    SUBCATS_BY_CATEGORY.set(category, subcategories);
  }

  catalogLoaded = true;
}

export function getAllPatternTypes() {
  return CATEGORIES;
}

export function getSubcategoriesForCategory(category) {
  return SUBCATS_BY_CATEGORY.get(category) || [];
}

export function getPathwaysForSubcategory(category, subcategory) {
  return PATHWAYS_BY_KEY.get(`${category}::${subcategory}`) || [];
}

export function getPatternsForSubcategory(category, subcategory) {
  return PATTERNS_BY_KEY.get(`${category}::${subcategory}`) || [];
}

export function getFormattedSelectedPatterns(patternSelections) {
  const result = [];
  const collect = (selections) => {
    for (const [name, selectedPattern] of Object.entries(selections || {})) {
      if (!selectedPattern) continue;

      const base = PATTERN_BY_NAME.get(name);
      const pattern = base
        ? {
            ...base,
            ...selectedPattern,
          }
        : selectedPattern;
      if (pattern) result.push(pattern);
    }
  };
  collect(patternSelections.selectedMWSPatterns);
  collect(patternSelections.selectedVillagePatterns);
  return result;
}
