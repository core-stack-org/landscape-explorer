/**
 * Indic-aware fuzzy, phonetic, and geospatial search engine for CoRE Stack
 * Landscape Explorer.
 *
 * Provides:
 *  - Unicode/Indic toponym normalization, Romanized phonetic folding, and ordinal guards
 *  - Historical/variant Indian place aliases aligned with core-stack-backend
 *  - Damerau-Levenshtein + trigram + token-sort similarity scoring (`scoreFuzzyMatch`)
 *  - Haversine distance/bearing spatial proximity boosting (`haversineKm`, `scoreSpatialFuzzyMatch`)
 *  - Multi-entity client indexers for `statesData`, loaded tehsil entities
 *    (MWS / Villages / Waterbodies), and GeoLibre catalog layers + KYL filters + SEFT patterns
 *  - AbortController-safe, 64-entry LRU-cached `/api/v2/search/` backend omnibox client
 *    with graceful offline degradation
 */

import {
  buildCoreStackCode,
  detectIndicScript,
  encodeDigipin,
  encodeOlc,
  extractGeometryAnchorAndBounds,
  formatDigipinDisplay,
  parseIndianAddressTokens,
  parseLocationSearchInput,
  translateIndicDigits,
  transliterateIndicScript,
} from "./locationCodes";

export {
  detectIndicScript,
  parseIndianAddressTokens,
  translateIndicDigits,
  transliterateIndicScript,
};

const EARTH_RADIUS_KM = 6371.0088;
const LRU_MAX_ENTRIES = 64;

const ROMAN_NUMERALS = Object.freeze({
  i: "1",
  ii: "2",
  iii: "3",
  iv: "4",
  v: "5",
  vi: "6",
  vii: "7",
  viii: "8",
  ix: "9",
  x: "10",
});

// Bidirectional Indian administrative and historical place-name equivalence clusters.
// The first entry of each group serves as the modern/canonical representative.
const ALIAS_GROUPS = [
  ["anantapur", "ananthapur", "ananthapuram", "anantapuramu"],
  ["ahmedabad", "ahmadabad", "amadavad", "amdavad"],
  ["ahmednagar", "ahamadnagar", "ahilyanagar"],
  ["kurseong", "karsiyang"],
  ["darjeeling", "darjiling"],
  ["aizawl", "aizwal"],
  ["bargarh", "baragarh"],
  ["bandipora", "bandipura", "bandipore"],
  ["odisha", "orissa"],
  ["bengaluru", "bangalore", "bengalooru"],
  ["prayagraj", "allahabad"],
  ["gurugram", "gurgaon"],
  ["ayodhya", "faizabad"],
  ["mysuru", "mysore"],
  ["mangaluru", "mangalore"],
  ["thiruvananthapuram", "trivandrum", "tricondrum"],
  ["kochi", "cochin"],
  ["kozhikode", "calicut"],
  ["thrissur", "trichur"],
  ["tiruchirappalli", "tiruchirapalli", "trichy"],
  ["chennai", "madras"],
  ["mumbai", "bombay"],
  ["kolkata", "calcutta"],
  ["pune", "poona"],
  ["varanasi", "benares", "banaras"],
  ["vadodara", "baroda"],
  ["kanpur", "cawnpore"],
  ["puducherry", "pondicherry"],
  ["uttarakhand", "uttaranchal"],
  ["shivamogga", "shimoga"],
  ["belagavi", "belgaum"],
  ["kalaburagi", "gulbarga"],
  ["ballari", "bellary"],
  ["vijayapura", "bijapur"],
  ["hubballi", "hubli"],
  ["hosapete", "hospet"],
  ["tumakuru", "tumkur"],
  ["dharashiv", "osmanabad"],
  ["chhatrapati sambhajinagar", "sambhajinagar", "aurangabad"],
  ["narmadapuram", "hoshangabad"],
  ["jabalpur", "jubbulpore"],
  ["shimla", "simla"],
  ["guwahati", "gauhati"],
  ["jamshedpur", "tatanagar"],
  ["kendujhar", "keonjhar"],
  ["mayurbhanj", "mayurbhanja"],
  ["baleshwar", "balasore", "baleswar"],
  ["cuttack", "katak"],
  ["bardhaman", "burdwan", "purba bardhaman"],
  ["hooghly", "hugli"],
  ["howrah", "haora"],
  ["medinipur", "midnapore"],
  ["purulia", "puruliya"],
  ["alappuzha", "alleppey"],
  ["kollam", "quilon"],
  ["palakkad", "palghat"],
  ["kannur", "cannanore"],
  ["kanniyakumari", "kanyakumari", "cape comorin"],
  ["thoothukudi", "tuticorin", "thoothukkudi"],
  ["thanjavur", "tanjore"],
  ["tirunelveli", "tinnevelly"],
  ["udhagamandalam", "ooty", "ootacamund"],
  ["visakhapatnam", "waltair", "vizag"],
  ["vijayawada", "bezawada"],
  ["rajamahendravaram", "rajahmundry"],
  ["kadapa", "cuddapah", "ysr kadapa"],
  ["nashik", "nasik"],
  ["thane", "thana"],
  ["medininagar", "daltonganj"],
  ["chhattisgarh", "chhatisgarh", "chattisgarh"],
  ["jharkhand", "jarkhand"],
  ["maharashtra", "maharastra"],
  ["telangana", "telengana"],
  ["tamil nadu", "tamilnadu", "tamnadu"],
  ["jammu and kashmir", "jammu & kashmir", "j&k"],
  ["dadra and nagar haveli", "dadra & nagar haveli"],
  ["andaman and nicobar islands", "andaman & nicobar"],
  ["delhi", "new delhi", "nct of delhi", "dilli"],
  ["bhilwara", "bhilwada"],
  ["sikar", "seekar"],
  ["muzaffarpur", "muzafarpur"],
  ["darbhanga", "darbanga"],
];

export const STATE_ABBREVIATIONS = Object.freeze({
  an: "andaman and nicobar islands",
  ap: "andhra pradesh",
  ar: "arunachal pradesh",
  as: "assam",
  br: "bihar",
  bih: "bihar",
  cg: "chhattisgarh",
  ch: "chandigarh",
  ct: "chhattisgarh",
  dd: "dadra and nagar haveli and daman and diu",
  dl: "delhi",
  dn: "dadra and nagar haveli and daman and diu",
  dnh: "dadra and nagar haveli and daman and diu",
  ga: "goa",
  gj: "gujarat",
  guj: "gujarat",
  hr: "haryana",
  hp: "himachal pradesh",
  jh: "jharkhand",
  jha: "jharkhand",
  jk: "jammu and kashmir",
  "j&k": "jammu and kashmir",
  ka: "karnataka",
  kar: "karnataka",
  kl: "kerala",
  la: "ladakh",
  ld: "lakshadweep",
  mh: "maharashtra",
  mah: "maharashtra",
  ml: "meghalaya",
  mn: "manipur",
  mp: "madhya pradesh",
  mz: "mizoram",
  nl: "nagaland",
  od: "odisha",
  or: "odisha",
  odi: "odisha",
  ori: "odisha",
  pb: "punjab",
  py: "puducherry",
  rj: "rajasthan",
  raj: "rajasthan",
  sk: "sikkim",
  tg: "telangana",
  ts: "telangana",
  tn: "tamil nadu",
  tr: "tripura",
  ua: "uttarakhand",
  uk: "uttarakhand",
  up: "uttar pradesh",
  wb: "west bengal",
});

// Two-way alias lookup built from ALIAS_GROUPS.
const _aliasClusterByKey = new Map();
const _canonicalAliasMap = {};
ALIAS_GROUPS.forEach((group) => {
  const canonical = group[0];
  const uniqueGroup = [...new Set(group)];
  uniqueGroup.forEach((term) => {
    _aliasClusterByKey.set(term, uniqueGroup);
    if (term !== canonical) {
      _canonicalAliasMap[term] = canonical;
    }
  });
});

export const INDIA_PLACE_ALIASES = Object.freeze({ ..._canonicalAliasMap });

// Fallback centroids for offline short OLC recovery (`J6F7+46, New Delhi` etc.)
// when block-level coordinates are not present in `locations.json`.
const INDIA_CENTROID_HINTS = Object.freeze([
  { label: "New Delhi, Delhi", aliases: ["delhi", "new delhi", "dilli", "nct of delhi"], latitude: 28.6139, longitude: 77.209 },
  { label: "Mumbai, Maharashtra", aliases: ["mumbai", "bombay"], latitude: 19.076, longitude: 72.8777 },
  { label: "Bengaluru, Karnataka", aliases: ["bengaluru", "bangalore", "bengalooru"], latitude: 12.9716, longitude: 77.5946 },
  { label: "Chennai, Tamil Nadu", aliases: ["chennai", "madras"], latitude: 13.0827, longitude: 80.2707 },
  { label: "Kolkata, West Bengal", aliases: ["kolkata", "calcutta"], latitude: 22.5726, longitude: 88.3639 },
  { label: "Hyderabad, Telangana", aliases: ["hyderabad"], latitude: 17.385, longitude: 78.4867 },
  { label: "Pune, Maharashtra", aliases: ["pune", "poona"], latitude: 18.5204, longitude: 73.8567 },
  { label: "Ahmedabad, Gujarat", aliases: ["ahmedabad", "ahmadabad"], latitude: 23.0225, longitude: 72.5714 },
  { label: "Jaipur, Rajasthan", aliases: ["jaipur", "rajasthan"], latitude: 26.9124, longitude: 75.7873 },
  { label: "Bhilwara, Rajasthan", aliases: ["bhilwara", "bhilwada"], latitude: 25.3407, longitude: 74.6313 },
  { label: "Mandalgarh, Rajasthan", aliases: ["mandalgarh"], latitude: 25.199, longitude: 75.099 },
  { label: "Bhopal, Madhya Pradesh", aliases: ["bhopal", "madhya pradesh"], latitude: 23.2599, longitude: 77.4126 },
  { label: "Indore, Madhya Pradesh", aliases: ["indore"], latitude: 22.7196, longitude: 75.8577 },
  { label: "Lucknow, Uttar Pradesh", aliases: ["lucknow", "uttar pradesh"], latitude: 26.8467, longitude: 80.9462 },
  { label: "Prayagraj, Uttar Pradesh", aliases: ["prayagraj", "allahabad"], latitude: 25.4358, longitude: 81.8463 },
  { label: "Varanasi, Uttar Pradesh", aliases: ["varanasi", "benares", "banaras"], latitude: 25.3176, longitude: 82.9739 },
  { label: "Patna, Bihar", aliases: ["patna", "bihar"], latitude: 25.5941, longitude: 85.1376 },
  { label: "Jamui, Bihar", aliases: ["jamui"], latitude: 24.9277, longitude: 86.2249 },
  { label: "Ranchi, Jharkhand", aliases: ["ranchi", "jharkhand"], latitude: 23.3441, longitude: 85.3096 },
  { label: "Jamtara, Jharkhand", aliases: ["jamtara"], latitude: 23.9628, longitude: 86.8012 },
  { label: "Godda, Jharkhand", aliases: ["godda"], latitude: 24.8255, longitude: 87.2135 },
  { label: "Dumka, Jharkhand", aliases: ["dumka"], latitude: 24.2676, longitude: 87.2485 },
  { label: "Bhubaneswar, Odisha", aliases: ["bhubaneswar", "odisha", "orissa"], latitude: 20.2961, longitude: 85.8245 },
  { label: "Bargarh, Odisha", aliases: ["bargarh", "baragarh"], latitude: 21.3357, longitude: 83.6194 },
  { label: "Raipur, Chhattisgarh", aliases: ["raipur", "chhattisgarh", "chhatisgarh"], latitude: 21.2514, longitude: 81.6296 },
  { label: "Guwahati, Assam", aliases: ["guwahati", "gauhati", "assam"], latitude: 26.1445, longitude: 91.7362 },
  { label: "Shillong, Meghalaya", aliases: ["shillong", "meghalaya"], latitude: 25.5788, longitude: 91.8933 },
  { label: "Baghmara, Meghalaya", aliases: ["baghmara", "south garo hills"], latitude: 25.1973, longitude: 90.6352 },
  { label: "Aizawl, Mizoram", aliases: ["aizawl", "aizwal", "mizoram"], latitude: 23.7271, longitude: 92.7176 },
  { label: "Darjeeling, West Bengal", aliases: ["darjeeling", "darjiling"], latitude: 27.041, longitude: 88.2663 },
  { label: "Kurseong, West Bengal", aliases: ["kurseong", "karsiyang"], latitude: 26.8821, longitude: 88.2789 },
  { label: "Anantapur, Andhra Pradesh", aliases: ["anantapur", "ananthapur", "andhra pradesh"], latitude: 14.6819, longitude: 77.6006 },
  { label: "Gurugram, Haryana", aliases: ["gurugram", "gurgaon", "haryana"], latitude: 28.4595, longitude: 77.0266 },
  { label: "Dehradun, Uttarakhand", aliases: ["dehradun", "uttarakhand", "uttaranchal"], latitude: 30.3165, longitude: 78.0322 },
  { label: "Shimla, Himachal Pradesh", aliases: ["shimla", "simla", "himachal pradesh"], latitude: 31.1048, longitude: 77.1734 },
  { label: "Chandigarh", aliases: ["chandigarh", "punjab"], latitude: 30.7333, longitude: 76.7794 },
  { label: "Thiruvananthapuram, Kerala", aliases: ["thiruvananthapuram", "trivandrum", "kerala"], latitude: 8.5241, longitude: 76.9366 },
  { label: "Panaji, Goa", aliases: ["panaji", "goa"], latitude: 15.4909, longitude: 73.8278 },
  { label: "Ahmednagar, Maharashtra", aliases: ["ahmednagar", "ahamadnagar", "ahilyanagar"], latitude: 19.0948, longitude: 74.748 },
  { label: "Bandipora, Jammu and Kashmir", aliases: ["bandipora", "bandipura", "jammu and kashmir"], latitude: 34.4178, longitude: 74.6373 },
]);

// ---------------------------------------------------------------------------
// Text Normalization, Phonetic Folding, & Ordinal Guards
// ---------------------------------------------------------------------------

/**
 * Normalizes Indic / Revenue / Census Romanized place names by transliterating
 * Indic scripts & digits, decomposing diacritics, standardizing punctuation &
 * ampersands, and lowercasing.
 */
export function normalizeIndicToponym(text) {
  if (text === null || text === undefined) return "";
  let raw = String(text);
  // Only invoke Indic transliterator when characters fall inside the Brahmic block range
  if (/[\u0900-\u0d7f]/.test(raw)) {
    raw = transliterateIndicScript(raw);
  }
  return raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\bst\.\s*/g, "saint ")
    .replace(/['’`]/g, "")
    .replace(/[_.,/\\()\-:;]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function lookupStateAbbrToken(rawToken) {
  if (!rawToken) return null;
  const cleaned = String(rawToken)
    .trim()
    .toLowerCase()
    .replace(/\./g, "")
    .replace(/\s+/g, "");
  return STATE_ABBREVIATIONS[cleaned] || null;
}

/**
 * Expands Indian state abbreviations in comma- or space-separated queries
 * including dotted forms ("M.H.", "W.B."), informal ("Raj", "Mah"), and
 * ampersand forms ("J&K").
 */
export function expandStateAbbreviationsInQuery(text) {
  if (text === null || text === undefined) return "";
  const raw = String(text).trim();
  if (!raw) return "";

  const single = lookupStateAbbrToken(raw);
  if (single) return single;

  // Handle comma-separated parts ("Jamkhed, Ahmednagar, MH", "Srinagar, J&K", "Dumka, JH")
  if (raw.includes(",")) {
    return raw
      .split(",")
      .map((part) => {
        const trimmed = part.trim();
        const expanded = lookupStateAbbrToken(trimmed);
        return expanded || trimmed;
      })
      .filter(Boolean)
      .join(", ");
  }

  // Handle space-separated trailing state abbreviation ("Badlapur UP", "Mandalgarh Raj", "Pune M.H.")
  const parts = raw.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    const lastExpanded = lookupStateAbbrToken(parts[parts.length - 1]);
    if (lastExpanded) {
      return [...parts.slice(0, -1), lastExpanded].join(" ");
    }
  }
  return raw;
}

/**
 * Folds common Indian place-name suffixes and honorific/variant spellings for parity:
 *   gadh->garh, gunj->ganj, palli->halli, gram->gaon, pura/pora->pur,
 *   peta->pet, shri->sri, buzurg->bujurg
 */
export function foldIndianSuffix(text) {
  const norm = normalizeIndicToponym(text);
  if (!norm) return "";
  return norm
    .split(" ")
    .map((w) =>
      w
        .replace(/^shri$/, "sri")
        .replace(/^buzurg$/, "bujurg")
        .replace(/gadh$/, "garh")
        .replace(/gunj$/, "ganj")
        .replace(/palli$/, "halli")
        .replace(/gram$/, "gaon")
        .replace(/(?:pura|pora)$/, "pur")
        .replace(/peta$/, "pet")
    )
    .join(" ");
}

/**
 * Builds a phonetic consonant skeleton (dropping interior vowels while retaining
 * initial vowels) so vowel-drop typos like `Sugapahri`/`Sugapahari` or
 * `Mandlgarh`/`Mandalgarh` align cleanly.
 */
export function consonantSkeleton(text) {
  const phon = foldIndicPhonetic(foldIndianSuffix(text));
  if (!phon) return "";
  return phon
    .split(" ")
    .map((w) => {
      if (w.length <= 2) return w;
      const first = w[0];
      const rest = w.slice(1).replace(/[aeiou]/g, "");
      return (first + rest).replace(/([a-z])\1+/g, "$1");
    })
    .join(" ");
}

/**
 * Strips spaces and non-alphanumeric characters after toponym normalization.
 */
export function compactKey(text) {
  return normalizeIndicToponym(text).replace(/[^a-z0-9]/g, "");
}

/**
 * Returns normalized alias equivalents for a place string (including the string itself).
 */
export function getPlaceAliases(text) {
  const norm = normalizeIndicToponym(text);
  if (!norm) return [];
  const results = new Set([norm]);
  const directCluster = _aliasClusterByKey.get(norm);
  if (directCluster) {
    directCluster.forEach((a) => results.add(a));
  }
  const parenStripped = norm.replace(/\s+/g, " ").trim();
  const compact = compactKey(norm);
  for (const [key, cluster] of _aliasClusterByKey.entries()) {
    if (compactKey(key) === compact) {
      cluster.forEach((a) => results.add(a));
    }
  }
  // Word-level alias substitution for multi-word strings like "Ananthapur District"
  const words = parenStripped.split(" ");
  if (words.length > 1) {
    const mappedWords = words.map((w) => INDIA_PLACE_ALIASES[w] || w);
    const joined = mappedWords.join(" ");
    if (joined !== parenStripped) results.add(joined);
  }
  return [...results];
}

/**
 * Collapses common Romanized Indic spelling & phonetic ambiguities so variant
 * spellings (Ananthapur/Anantapur, Darjiling/Darjeeling, Bargarh/Baragarh, etc.)
 * map onto compatible phonetic skeletons.
 */
export function foldIndicPhonetic(text) {
  const norm = normalizeIndicToponym(text);
  if (!norm) return "";
  return norm
    .replace(/chh/g, "ch")
    .replace(/sch|sh/g, "s")
    .replace(/ph/g, "f")
    .replace(/bh/g, "b")
    .replace(/dh/g, "d")
    .replace(/th/g, "t")
    .replace(/kh/g, "k")
    .replace(/gh/g, "g")
    .replace(/jh/g, "j")
    .replace(/zh/g, "z")
    .replace(/ee|ea/g, "i")
    .replace(/oo|ou/g, "u")
    .replace(/aa/g, "a")
    .replace(/au/g, "o")
    .replace(/ai|ei|ae/g, "e")
    .replace(/q/g, "k")
    .replace(/w/g, "v")
    .replace(/z/g, "j")
    .replace(/c(?=[eiy])/g, "s")
    .replace(/c/g, "k")
    .replace(/vara\b|vada\b/g, "wara")
    .replace(/([a-z0-9])\1+/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Extracts ordinal / numeric tokens (Arabic integers & standalone Roman numerals)
 * so fuzzy scoring can avoid confusing distinct numbered entities like
 * `Ward 1` vs `Ward 2` or `12_1001` vs `12_1002`.
 */
export function extractNumericTokens(text) {
  const norm = normalizeIndicToponym(text);
  if (!norm) return [];
  const tokens = [];
  for (const part of norm.split(" ")) {
    if (!part) continue;
    if (/^\d+$/.test(part)) {
      tokens.push(String(Number(part)));
    } else if (ROMAN_NUMERALS[part]) {
      tokens.push(ROMAN_NUMERALS[part]);
    } else {
      const digitRuns = part.match(/\d+/g);
      if (digitRuns) {
        digitRuns.forEach((d) => tokens.push(String(Number(d))));
      }
    }
  }
  return tokens;
}

function hasOrdinalConflict(query, candidate) {
  const qNums = extractNumericTokens(query);
  const cNums = extractNumericTokens(candidate);
  if (qNums.length === 0 || cNums.length === 0) return false;
  const cSet = new Set(cNums);
  return qNums.some((n) => !cSet.has(n));
}

// ---------------------------------------------------------------------------
// Core String Similarity (Damerau-Levenshtein + Trigram + Token-Sort)
// ---------------------------------------------------------------------------

/**
 * Computes Optimal String Alignment / restricted Damerau-Levenshtein edit distance.
 */
export function damerauLevenshtein(a, b) {
  const s = typeof a === "string" ? a : String(a ?? "");
  const t = typeof b === "string" ? b : String(b ?? "");
  const m = s.length;
  const n = t.length;
  if (m === 0) return n;
  if (n === 0) return m;
  if (s === t) return 0;

  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i += 1) dp[i][0] = i;
  for (let j = 0; j <= n; j += 1) dp[0][j] = j;

  for (let i = 1; i <= m; i += 1) {
    const chS = s[i - 1];
    for (let j = 1; j <= n; j += 1) {
      const chT = t[j - 1];
      const cost = chS === chT ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && chS === t[j - 2] && s[i - 2] === chT) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
    }
  }
  return dp[m][n];
}

function buildTrigrams(str) {
  const padded = `  ${str}  `;
  const counts = new Map();
  for (let i = 0; i <= padded.length - 3; i += 1) {
    const gram = padded.slice(i, i + 3);
    counts.set(gram, (counts.get(gram) || 0) + 1);
  }
  return counts;
}

/**
 * Computes multiset Dice coefficient over padded character trigrams (`0..1`).
 */
export function trigramSimilarity(a, b) {
  const s = normalizeIndicToponym(a);
  const t = normalizeIndicToponym(b);
  if (!s && !t) return 1;
  if (!s || !t) return 0;
  if (s === t) return 1;

  const gA = buildTrigrams(s);
  const gB = buildTrigrams(t);
  let totalA = 0;
  let totalB = 0;
  let overlap = 0;

  for (const count of gA.values()) totalA += count;
  for (const count of gB.values()) totalB += count;
  for (const [gram, countA] of gA.entries()) {
    const countB = gB.get(gram);
    if (countB) overlap += Math.min(countA, countB);
  }
  return totalA + totalB === 0 ? 0 : (2 * overlap) / (totalA + totalB);
}

function tokenSortString(normText) {
  if (!normText) return "";
  return normText.split(" ").filter(Boolean).sort().join(" ");
}

function scoreSinglePair(queryRaw, candidateRaw, options = {}) {
  const qNorm = normalizeIndicToponym(queryRaw);
  const cNorm = normalizeIndicToponym(candidateRaw);
  if (!qNorm || !cNorm) {
    return { score: 0, tier: "none", matchedText: candidateRaw, matchedAlias: null, phoneticMatch: false, ordinalConflict: false };
  }

  const ordinalConflict = options.ordinalGuard !== false && hasOrdinalConflict(queryRaw, candidateRaw);

  if (qNorm === cNorm) {
    return { score: 1.0, tier: "exact", matchedText: candidateRaw, matchedAlias: null, phoneticMatch: false, ordinalConflict: false };
  }

  // Alias match (bidirectional equivalence clusters)
  const qAliases = getPlaceAliases(qNorm);
  const cAliases = new Set(getPlaceAliases(cNorm));
  for (const qAlias of qAliases) {
    if (cAliases.has(qAlias)) {
      return {
        score: ordinalConflict ? 0.35 : 0.96,
        tier: "alias",
        matchedText: candidateRaw,
        matchedAlias: qAlias !== qNorm ? qAlias : cNorm,
        phoneticMatch: false,
        ordinalConflict,
      };
    }
  }

  const qCompact = compactKey(qNorm);
  const cCompact = compactKey(cNorm);
  if (qCompact && cCompact && qCompact === cCompact) {
    return {
      score: ordinalConflict ? 0.35 : 0.95,
      tier: "compact",
      matchedText: candidateRaw,
      matchedAlias: null,
      phoneticMatch: false,
      ordinalConflict,
    };
  }

  // Prefix / substring tiers
  const qTokens = qNorm.split(" ").filter(Boolean);
  const cTokens = cNorm.split(" ").filter(Boolean);

  if (!ordinalConflict && cNorm.startsWith(qNorm)) {
    const ratio = qNorm.length / cNorm.length;
    return {
      score: Number((0.90 + 0.05 * ratio).toFixed(4)),
      tier: "prefix",
      matchedText: candidateRaw,
      matchedAlias: null,
      phoneticMatch: false,
      ordinalConflict: false,
    };
  }

  if (!ordinalConflict && cCompact && qCompact.length >= 2 && cCompact.startsWith(qCompact)) {
    const ratio = qCompact.length / cCompact.length;
    return {
      score: Number((0.88 + 0.04 * ratio).toFixed(4)),
      tier: "prefix",
      matchedText: candidateRaw,
      matchedAlias: null,
      phoneticMatch: false,
      ordinalConflict: false,
    };
  }

  // Word-prefix alignment for multi-word queries ("South Garo", "baghmara gasu")
  if (!ordinalConflict && qTokens.length >= 1) {
    const allTokensMatchWord = qTokens.every((qt) =>
      cTokens.some((ct) => ct.startsWith(qt))
    );
    if (allTokensMatchWord && qNorm.length >= 2) {
      const coverage = Math.min(1, qTokens.length / Math.max(cTokens.length, 1));
      return {
        score: Number((0.85 + 0.05 * coverage).toFixed(4)),
        tier: qTokens.length > 1 && tokenSortString(qNorm) === tokenSortString(cNorm) ? "token_exact" : "word_prefix",
        matchedText: candidateRaw,
        matchedAlias: null,
        phoneticMatch: false,
        ordinalConflict: false,
      };
    }
  }

  // Phonetic + suffix-folded exact match
  const qSuffix = foldIndianSuffix(qNorm);
  const cSuffix = foldIndianSuffix(cNorm);
  if (qSuffix && cSuffix && qSuffix === cSuffix) {
    return {
      score: ordinalConflict ? 0.34 : 0.92,
      tier: "suffix_fold",
      matchedText: candidateRaw,
      matchedAlias: null,
      phoneticMatch: true,
      ordinalConflict,
    };
  }

  const qPhon = foldIndicPhonetic(qSuffix);
  const cPhon = foldIndicPhonetic(cSuffix);
  const qPhonCompact = qPhon.replace(/\s+/g, "");
  const cPhonCompact = cPhon.replace(/\s+/g, "");
  if (qPhonCompact && cPhonCompact && qPhonCompact === cPhonCompact) {
    return {
      score: ordinalConflict ? 0.32 : 0.90,
      tier: "phonetic",
      matchedText: candidateRaw,
      matchedAlias: null,
      phoneticMatch: true,
      ordinalConflict,
    };
  }

  // Consonant-skeleton exact match (e.g. "Sugapahri" -> "sgphr" === "Sugapahari")
  const qSkel = consonantSkeleton(qNorm).replace(/\s+/g, "");
  const cSkel = consonantSkeleton(cNorm).replace(/\s+/g, "");
  if (
    !ordinalConflict &&
    qSkel.length >= 4 &&
    cSkel.length >= 4 &&
    qSkel === cSkel
  ) {
    return {
      score: 0.86,
      tier: "consonant_skeleton",
      matchedText: candidateRaw,
      matchedAlias: null,
      phoneticMatch: true,
      ordinalConflict: false,
    };
  }

  // Also check phonetic equality against aliases (e.g. "darjiling" -> "darjeeling")
  for (const qAlias of qAliases) {
    const qaPhon = foldIndicPhonetic(qAlias).replace(/\s+/g, "");
    if (qaPhon && qaPhon === cPhonCompact) {
      return {
        score: ordinalConflict ? 0.32 : 0.89,
        tier: "alias_phonetic",
        matchedText: candidateRaw,
        matchedAlias: qAlias,
        phoneticMatch: true,
        ordinalConflict,
      };
    }
  }

  if (!ordinalConflict && cNorm.includes(qNorm) && qNorm.length >= 2) {
    const ratio = qNorm.length / cNorm.length;
    return {
      score: Number((0.80 + 0.05 * ratio).toFixed(4)),
      tier: "substring",
      matchedText: candidateRaw,
      matchedAlias: null,
      phoneticMatch: false,
      ordinalConflict: false,
    };
  }

  if (!ordinalConflict && qCompact.length >= 3 && cCompact.includes(qCompact)) {
    const ratio = qCompact.length / cCompact.length;
    return {
      score: Number((0.77 + 0.05 * ratio).toFixed(4)),
      tier: "substring",
      matchedText: candidateRaw,
      matchedAlias: null,
      phoneticMatch: false,
      ordinalConflict: false,
    };
  }

  // Blended Damerau-Levenshtein + Phonetic DL + Trigram + Token-Sort
  const sortedQ = tokenSortString(qNorm);
  const sortedC = tokenSortString(cNorm);
  const dlRaw = 1 - damerauLevenshtein(qCompact, cCompact) / Math.max(qCompact.length, cCompact.length, 1);
  const dlSorted =
    qTokens.length > 1 || cTokens.length > 1
      ? 1 - damerauLevenshtein(sortedQ, sortedC) / Math.max(sortedQ.length, sortedC.length, 1)
      : 0;
  const dlPhon =
    1 -
    damerauLevenshtein(qPhonCompact, cPhonCompact) /
      Math.max(qPhonCompact.length, cPhonCompact.length, 1);

  // Best token-to-token similarity when searching a single word against a longer label
  let bestTokenSim = 0;
  if (qTokens.length === 1 && cTokens.length > 1) {
    for (const ct of cTokens) {
      if (ct.length < 2) continue;
      const tDl = 1 - damerauLevenshtein(qCompact, ct) / Math.max(qCompact.length, ct.length, 1);
      const tPhon =
        1 -
        damerauLevenshtein(qPhonCompact, foldIndicPhonetic(ct)) /
          Math.max(qPhonCompact.length, foldIndicPhonetic(ct).length, 1);
      bestTokenSim = Math.max(bestTokenSim, tDl, tPhon * 0.96);
    }
  }

  const tri = trigramSimilarity(qNorm, cNorm);
  const triPhon = trigramSimilarity(qPhon, cPhon);

  // Prefix boost on phonetic match for partial queries
  const phonPrefixBoost =
    !ordinalConflict && qPhonCompact.length >= 4 && cPhonCompact.startsWith(qPhonCompact) ? 0.84 : 0;

  let blended = Math.max(
    Math.max(dlRaw, dlSorted, dlPhon * 0.97) * 0.68 + Math.max(tri, triPhon * 0.95) * 0.32,
    bestTokenSim * 0.88,
    phonPrefixBoost
  );

  // Scale fuzzy matches cleanly below exact/substring tiers
  blended = Math.min(0.86, Math.max(0, blended * 0.95));

  if (ordinalConflict) {
    blended *= 0.35;
  }

  return {
    score: Number(blended.toFixed(4)),
    tier: "fuzzy",
    matchedText: candidateRaw,
    matchedAlias: null,
    phoneticMatch: dlPhon > dlRaw,
    ordinalConflict,
  };
}

/**
 * Evaluates a fuzzy match between `query` and a candidate string or array of candidate strings,
 * returning rich metadata `{ score, tier, matchedText, matchedAlias, phoneticMatch, ordinalConflict }`.
 */
export function evaluateFuzzyMatch(query, candidateOrList, options = {}) {
  const candidates = Array.isArray(candidateOrList) ? candidateOrList : [candidateOrList];
  const extraAliases = Array.isArray(options.aliases) ? options.aliases : [];
  const all = [...candidates, ...extraAliases].filter(
    (item) => item !== null && item !== undefined && String(item).trim() !== ""
  );

  let best = {
    score: 0,
    tier: "none",
    matchedText: null,
    matchedAlias: null,
    phoneticMatch: false,
    ordinalConflict: false,
  };
  for (const cand of all) {
    const res = scoreSinglePair(query, String(cand), options);
    if (res.score > best.score) {
      best = res;
    }
  }
  return best;
}

/**
 * Returns a normalized fuzzy similarity score in `[0, 1]` between `query` and
 * `candidateOrList`.
 */
export function scoreFuzzyMatch(query, candidateOrList, options = {}) {
  return evaluateFuzzyMatch(query, candidateOrList, options).score;
}

// ---------------------------------------------------------------------------
// Geospatial Distance, Bearing & Proximity Booster
// ---------------------------------------------------------------------------

/**
 * Computes great-circle Haversine distance in kilometers between two WGS84 coordinates.
 */
export function haversineKm(lat1, lon1, lat2, lon2) {
  const la1 = Number(lat1);
  const lo1 = Number(lon1);
  const la2 = Number(lat2);
  const lo2 = Number(lon2);
  if (![la1, lo1, la2, lo2].every(Number.isFinite)) return null;

  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(la2 - la1);
  const dLon = toRad(lo2 - lo1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(la1)) * Math.cos(toRad(la2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return EARTH_RADIUS_KM * c;
}

/**
 * Computes initial great-circle bearing in degrees `[0, 360)` from point 1 to point 2.
 */
export function bearingDegrees(lat1, lon1, lat2, lon2) {
  const la1 = Number(lat1);
  const lo1 = Number(lon1);
  const la2 = Number(lat2);
  const lo2 = Number(lon2);
  if (![la1, lo1, la2, lo2].every(Number.isFinite)) return null;

  const toRad = (deg) => (deg * Math.PI) / 180;
  const y = Math.sin(toRad(lo2 - lo1)) * Math.cos(toRad(la2));
  const x =
    Math.cos(toRad(la1)) * Math.sin(toRad(la2)) -
    Math.sin(toRad(la1)) * Math.cos(toRad(la2)) * Math.cos(toRad(lo2 - lo1));
  const deg = (Math.atan2(y, x) * 180) / Math.PI;
  return (deg + 360) % 360;
}

export function compassBearing(deg) {
  if (!Number.isFinite(deg)) return null;
  const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return dirs[Math.round(deg / 45) % 8];
}

export function formatRelativePhrase(distanceKm, bearingDeg, anchorLabel = null) {
  if (!Number.isFinite(distanceKm)) return null;
  const distText =
    distanceKm < 0.1
      ? "<0.1 km"
      : distanceKm < 10
      ? `${distanceKm.toFixed(1)} km`
      : `${Math.round(distanceKm)} km`;
  const dir = compassBearing(bearingDeg);
  const base = dir ? `${distText} ${dir}` : distText;
  return anchorLabel ? `${base} of ${anchorLabel}` : base;
}

function extractPoint(obj) {
  if (!obj) return null;
  if (Array.isArray(obj) && obj.length >= 2) {
    const lon = Number(obj[0]);
    const lat = Number(obj[1]);
    if (Number.isFinite(lat) && Number.isFinite(lon)) return { lat, lon };
  }
  const lat = Number(obj.latitude ?? obj.lat ?? obj.centroid?.lat ?? obj.centroid?.latitude);
  const lon = Number(obj.longitude ?? obj.lon ?? obj.lng ?? obj.centroid?.lon ?? obj.centroid?.longitude);
  if (Number.isFinite(lat) && Number.isFinite(lon)) {
    return { lat, lon };
  }
  if (obj.geometry) {
    const info = extractGeometryAnchorAndBounds(obj.geometry);
    if (info) return { lat: info.latitude, lon: info.longitude };
  }
  if (Array.isArray(obj.bbox) && obj.bbox.length === 4 && obj.bbox.every(Number.isFinite)) {
    return {
      lat: (obj.bbox[1] + obj.bbox[3]) * 0.5,
      lon: (obj.bbox[0] + obj.bbox[2]) * 0.5,
    };
  }
  return null;
}

function isValidBbox(bbox) {
  return (
    Array.isArray(bbox) &&
    bbox.length === 4 &&
    bbox.every((v) => Number.isFinite(Number(v))) &&
    Number(bbox[0]) <= Number(bbox[2]) &&
    Number(bbox[1]) <= Number(bbox[3])
  );
}

export function bboxContainsPoint(bbox, lat, lon) {
  if (!isValidBbox(bbox) || !Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  return (
    lon >= Number(bbox[0]) &&
    lon <= Number(bbox[2]) &&
    lat >= Number(bbox[1]) &&
    lat <= Number(bbox[3])
  );
}

export function bboxesIntersect(a, b) {
  if (!isValidBbox(a) || !isValidBbox(b)) return false;
  return (
    Number(a[2]) >= Number(b[0]) &&
    Number(a[0]) <= Number(b[2]) &&
    Number(a[3]) >= Number(b[1]) &&
    Number(a[1]) <= Number(b[3])
  );
}

export function expandViewportBbox(bbox, factor = 1.75, minPadDeg = 0.06, maxSpanDeg = 1.5) {
  if (!isValidBbox(bbox)) return null;
  const minx = Number(bbox[0]);
  const miny = Number(bbox[1]);
  const maxx = Number(bbox[2]);
  const maxy = Number(bbox[3]);
  const cx = (minx + maxx) * 0.5;
  const cy = (miny + maxy) * 0.5;
  const halfW = Math.min(
    maxSpanDeg * 0.5,
    Math.max((maxx - minx) * 0.5 * factor, (maxx - minx) * 0.5 + minPadDeg)
  );
  const halfH = Math.min(
    maxSpanDeg * 0.5,
    Math.max((maxy - miny) * 0.5 * factor, (maxy - miny) * 0.5 + minPadDeg)
  );
  return [
    Math.max(-180, cx - halfW),
    Math.max(-90, cy - halfH),
    Math.min(180, cx + halfW),
    Math.min(90, cy + halfH),
  ];
}

function candidateMatchesBbox(candidate, bbox) {
  if (!isValidBbox(bbox) || !candidate) return false;
  if (isValidBbox(candidate.bbox)) {
    return bboxesIntersect(bbox, candidate.bbox);
  }
  const pt = extractPoint(candidate);
  return pt ? bboxContainsPoint(bbox, pt.lat, pt.lon) : false;
}

function extractPointAndBbox(obj) {
  if (!obj) return { pt: null, bbox: null };
  let bbox = isValidBbox(obj.bbox) ? obj.bbox.map(Number) : null;
  let pt = extractPoint(obj);

  if (obj.geometry) {
    const info = extractGeometryAnchorAndBounds(obj.geometry);
    if (info) {
      if (!pt && Number.isFinite(info.latitude) && Number.isFinite(info.longitude)) {
        pt = { lat: info.latitude, lon: info.longitude };
      }
      if (!bbox && isValidBbox(info.bbox)) {
        bbox = info.bbox.map(Number);
      }
    }
  } else if (typeof obj.getGeometry === "function") {
    try {
      const geom = obj.getGeometry();
      const extent = geom?.getExtent?.();
      if (Array.isArray(extent) && extent.length === 4 && extent.every(Number.isFinite)) {
        const looksLikeLonLat =
          Math.abs(extent[0]) <= 180 &&
          Math.abs(extent[2]) <= 180 &&
          Math.abs(extent[1]) <= 90 &&
          Math.abs(extent[3]) <= 90;
        if (looksLikeLonLat) {
          bbox = bbox || extent.map(Number);
          pt = pt || { lat: (extent[1] + extent[3]) * 0.5, lon: (extent[0] + extent[2]) * 0.5 };
        }
      }
    } catch {
      // Ignore OpenLayers extent failures on headless fixtures
    }
  }

  return { pt, bbox };
}

function buildEntityLocationCodes(pt, entityType, entityId) {
  if (!pt || !Number.isFinite(pt.lat) || !Number.isFinite(pt.lon)) return null;
  try {
    const olc = encodeOlc(pt.lat, pt.lon, 10);
    const digipin = encodeDigipin(pt.lat, pt.lon, 10) || null;
    const digipinDisplay = digipin ? formatDigipinDisplay(digipin) : null;
    const coreStackCode = olc ? buildCoreStackCode(olc, entityType, entityId) : null;
    return { olc: olc || null, digipin, digipinDisplay, coreStackCode };
  } catch {
    return null;
  }
}

function viewportFallbackRadiusKm(zoom, isNearby = false) {
  const z = Number(zoom);
  const base = !Number.isFinite(z)
    ? 12
    : z >= 15
      ? 4
      : z >= 13
        ? 10
        : z >= 11
          ? 22
          : z >= 9
            ? 45
            : 80;
  return isNearby ? Math.max(8, Math.min(35, base * 1.75)) : base;
}

function passesViewportScope(candidate, referenceCenter, searchScope) {
  if (!referenceCenter || !searchScope || searchScope === "auto" || searchScope === "india") {
    return true;
  }
  const refPt = extractPoint(referenceCenter);
  const viewBbox = isValidBbox(referenceCenter.bbox) ? referenceCenter.bbox : null;
  if (searchScope === "view") {
    if (viewBbox) {
      if (isValidBbox(candidate.bbox) || extractPoint(candidate)) {
        return candidateMatchesBbox(candidate, viewBbox);
      }
      return false;
    }
    if (refPt) {
      const candPt = extractPoint(candidate);
      if (!candPt) return false;
      return haversineKm(refPt.lat, refPt.lon, candPt.lat, candPt.lon) <= viewportFallbackRadiusKm(referenceCenter.zoom, false);
    }
    return true;
  }
  if (searchScope === "nearby") {
    const halo = viewBbox ? expandViewportBbox(viewBbox, 1.75, 0.08, 1.5) : null;
    if (halo) {
      if (isValidBbox(candidate.bbox) || extractPoint(candidate)) {
        return candidateMatchesBbox(candidate, halo);
      }
      return false;
    }
    if (refPt) {
      const candPt = extractPoint(candidate);
      if (!candPt) return false;
      return haversineKm(refPt.lat, refPt.lon, candPt.lat, candPt.lon) <= viewportFallbackRadiusKm(referenceCenter.zoom, true);
    }
    return true;
  }
  return true;
}

const LOCAL_ENTITY_CATEGORY_RE = /^(?:(?<cat>mws|micro[\s-]*watersheds?|watersheds?|villages?|waterbodies|water\s*bodies|ponds?|lakes?|tanks?|talabs?))(?:\s+(?:near(?:by)?(?:\s+(?:here|me))?|around\s+here|in\s+(?:this\s+)?(?:map(?:\s*view)?|view|area)|on\s+(?:this\s+)?map|aas[\s-]*paas))?$/i;
const LOCAL_DEICTIC_ALL_RE = /^(?:near(?:by)?(?:\s+(?:here|me))?|around\s+here|in\s+(?:this\s+)?(?:map(?:\s*view)?|view|area)|on\s+(?:this\s+)?map|aas[\s-]*paas)$/i;

function parseLocalViewportCategoryQuery(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return null;
  if (LOCAL_DEICTIC_ALL_RE.test(trimmed)) {
    return { entityTypes: null, isDeictic: true };
  }
  const m = LOCAL_ENTITY_CATEGORY_RE.exec(trimmed);
  if (!m?.groups?.cat) return null;
  const cat = m.groups.cat.toLowerCase();
  if (cat.startsWith("mws") || cat.includes("watershed")) {
    return { entityTypes: ["mws"], isDeictic: true };
  }
  if (cat.startsWith("village")) {
    return { entityTypes: ["village"], isDeictic: true };
  }
  return { entityTypes: ["waterbody"], isDeictic: true };
}

/**
 * Scores a candidate with both fuzzy text similarity and Haversine spatial proximity
 * relative to `referenceCenter` (`{ lat, lon, zoom, bbox, searchScope }` or `{ latitude, longitude }`).
 */
export function scoreSpatialFuzzyMatch(query, candidate, referenceCenter = null, options = {}) {
  const {
    spatialWeight = 0.2,
    spatialScaleKm = 50,
    minTextScore = 0.38,
    anchorLabel = null,
    ...textOptions
  } = options;

  const isStringCandidate = typeof candidate === "string" || Array.isArray(candidate);
  const textCandidates = isStringCandidate
    ? candidate
    : candidate?.searchStrings || [candidate?.label, candidate?.name, candidate?.title, candidate?.entityId, candidate?.id].filter(Boolean);

  const hasQuery = Boolean(normalizeIndicToponym(query));
  const detail = hasQuery
    ? evaluateFuzzyMatch(query, textCandidates, textOptions)
    : { score: 0.7, tier: "nearby", matchedText: Array.isArray(textCandidates) ? textCandidates[0] : textCandidates, matchedAlias: null, phoneticMatch: false, ordinalConflict: false };

  const searchScope = options.searchScope || referenceCenter?.searchScope || "auto";
  const effectiveRef = searchScope === "india" ? null : referenceCenter;
  const candPt = extractPoint(candidate);
  const refPt = extractPoint(effectiveRef);
  const viewBbox = isValidBbox(effectiveRef?.bbox) ? effectiveRef.bbox : null;
  const zoom = Number(effectiveRef?.zoom);
  const hasZoom = Number.isFinite(zoom);

  const inView = Boolean(viewBbox && !isStringCandidate && candidateMatchesBbox(candidate, viewBbox));

  let distanceKm = null;
  let bearingDeg = null;
  let compass = null;
  let relativePhrase = null;
  let spatialBonus = 0;

  if (candPt && refPt) {
    distanceKm = Number(haversineKm(refPt.lat, refPt.lon, candPt.lat, candPt.lon).toFixed(2));
    bearingDeg = bearingDegrees(candPt.lat, candPt.lon, refPt.lat, refPt.lon);
    // Direction *from* anchor/referenceCenter *to* candidate for relative phrase:
    const fromAnchorDeg = bearingDegrees(refPt.lat, refPt.lon, candPt.lat, candPt.lon);
    compass = compassBearing(fromAnchorDeg);
    relativePhrase = formatRelativePhrase(distanceKm, fromAnchorDeg, anchorLabel);

    if ((!hasQuery || detail.score >= minTextScore) && !detail.ordinalConflict) {
      let effWeight = spatialWeight;
      let effScale = spatialScaleKm;
      let inViewBonus = 0;
      if (hasZoom && zoom >= 13) {
        effWeight = Math.max(spatialWeight, 0.28);
        effScale = Math.min(spatialScaleKm, 18);
        inViewBonus = inView ? 0.12 : 0;
      } else if (hasZoom && zoom >= 10) {
        effWeight = Math.max(spatialWeight, 0.22);
        effScale = Math.min(spatialScaleKm, 38);
        inViewBonus = inView ? 0.07 : 0;
      } else if (inView) {
        inViewBonus = 0.06;
      }
      spatialBonus = effWeight * Math.exp(-distanceKm / Math.max(effScale, 1)) + inViewBonus;
    }
  } else if (inView && (!hasQuery || detail.score >= minTextScore) && !detail.ordinalConflict) {
    spatialBonus = hasZoom && zoom >= 13 ? 0.12 : 0.07;
  }

  const combined = Number((detail.score + spatialBonus).toFixed(4));
  return {
    score: combined,
    textScore: detail.score,
    spatialBonus: Number(spatialBonus.toFixed(4)),
    inView,
    in_view: inView,
    tier: detail.tier,
    confidence: Number(Math.min(1, detail.score).toFixed(3)),
    matchedAlias: detail.matchedAlias,
    matched_alias: detail.matchedAlias,
    matchedText: detail.matchedText,
    phoneticMatch: detail.phoneticMatch,
    ordinalConflict: detail.ordinalConflict,
    distanceKm,
    distance_km: distanceKm,
    bearing: compass,
    bearingDegrees: bearingDeg,
    compass,
    relativePhrase,
    relative_phrase: relativePhrase,
  };
}

// ---------------------------------------------------------------------------
// 1. Admin Tree Index (`statesData`: states, districts, blocks + numeric IDs)
// ---------------------------------------------------------------------------

/**
 * Flattens and indexes `statesData` into a searchable array of state, district,
 * and block/tehsil records (including numeric IDs and coordinates when available).
 */
export function buildStatesIndex(statesData) {
  if (!Array.isArray(statesData)) return [];
  const entries = [];

  for (const state of statesData) {
    if (!state?.label) continue;
    const stateLat = Number(state.latitude ?? state.lat);
    const stateLon = Number(state.longitude ?? state.lon);
    entries.push({
      id: `state-${state.state_id ?? state.value ?? state.label}`,
      entityType: "state",
      type: "state",
      entityId: state.state_id != null ? String(state.state_id) : null,
      label: state.label,
      name: state.label,
      searchStrings: [
        state.label,
        ...(state.state_id != null ? [String(state.state_id)] : []),
      ],
      state,
      district: null,
      block: null,
      data: state,
      latitude: Number.isFinite(stateLat) ? stateLat : null,
      longitude: Number.isFinite(stateLon) ? stateLon : null,
    });

    for (const district of state.district || []) {
      if (!district?.label) continue;
      const distLat = Number(district.latitude ?? district.lat);
      const distLon = Number(district.longitude ?? district.lon);
      entries.push({
        id: `district-${district.district_id ?? district.value ?? district.label}`,
        entityType: "district",
        type: "district",
        entityId: district.district_id != null ? String(district.district_id) : null,
        label: district.label,
        name: `${district.label}, ${state.label}`,
        searchStrings: [
          district.label,
          `${district.label}, ${state.label}`,
          ...(district.district_id != null ? [String(district.district_id)] : []),
        ],
        state,
        district,
        block: null,
        data: { state, district },
        latitude: Number.isFinite(distLat) ? distLat : null,
        longitude: Number.isFinite(distLon) ? distLon : null,
      });

      for (const block of district.blocks || []) {
        if (!block?.label) continue;
        const blkLat = Number(block.latitude ?? block.lat);
        const blkLon = Number(block.longitude ?? block.lon);
        entries.push({
          id: `block-${block.block_id ?? block.value ?? block.label}`,
          entityType: "block",
          type: "block",
          entityId: block.block_id != null ? String(block.block_id) : null,
          label: block.label,
          name: `${block.label}, ${district.label}, ${state.label}`,
          searchStrings: [
            block.label,
            `${block.label}, ${district.label}`,
            `${block.label}, ${district.label}, ${state.label}`,
            ...(block.block_id != null ? [String(block.block_id)] : []),
          ],
          state,
          district,
          block,
          data: { state, district, block },
          latitude: Number.isFinite(blkLat) ? blkLat : null,
          longitude: Number.isFinite(blkLon) ? blkLon : null,
        });
      }
    }
  }

  return entries;
}

/**
 * Searches `statesData` (or a prebuilt index) using Indic fuzzy + phonetic + alias + ID
 * matching and optional spatial proximity biasing.
 */
export function searchStatesIndex(
  indexOrStatesData,
  query,
  { limit = 8, minScore = 0.52, referenceCenter = null, searchScope = null } = {}
) {
  const expandedQuery = expandStateAbbreviationsInQuery(query);
  const q = normalizeIndicToponym(expandedQuery);
  if (!q) return [];
  const effectiveScope = searchScope || referenceCenter?.searchScope || "auto";
  const entries =
    Array.isArray(indexOrStatesData) &&
    indexOrStatesData.length > 0 &&
    indexOrStatesData[0]?.searchStrings
      ? indexOrStatesData
      : buildStatesIndex(indexOrStatesData);

  const abbrTarget = lookupStateAbbrToken(query);
  const rawTrimmed = String(query || "").trim();
  const isPureNumeric = /^\d+$/.test(translateIndicDigits(rawTrimmed));
  const rawNumeric = isPureNumeric ? translateIndicDigits(rawTrimmed) : rawTrimmed;
  const scored = [];

  for (const entry of entries) {
    if (
      (effectiveScope === "view" || effectiveScope === "nearby") &&
      referenceCenter &&
      !passesViewportScope(entry, referenceCenter, effectiveScope)
    ) {
      continue;
    }
    // Check numeric ID exact match first
    if (isPureNumeric && entry.entityId && entry.entityId === rawNumeric) {
      scored.push({
        ...entry,
        score: 0.99,
        matchMeta: { score: 0.99, tier: "id_exact", confidence: 1, matchedAlias: null },
      });
      continue;
    }

    // Whole-word state abbreviation (e.g. "MP", "M.H.", "W.B.", "J&K", "Raj")
    if (abbrTarget && entry.entityType === "state" && normalizeIndicToponym(entry.label) === abbrTarget) {
      scored.push({
        ...entry,
        score: 0.95,
        matchMeta: { score: 0.95, tier: "abbreviation", confidence: 0.95, matchedAlias: rawTrimmed.toUpperCase() },
      });
      continue;
    }

    const res = scoreSpatialFuzzyMatch(expandedQuery, entry, referenceCenter, {
      minTextScore: minScore,
      searchScope: effectiveScope,
    });
    if (res.textScore >= minScore) {
      // Slightly prefer finer hierarchy (block > district > state) only on near-ties
      const typeNudge = entry.entityType === "block" ? 0.008 : entry.entityType === "district" ? 0.004 : 0;
      scored.push({
        ...entry,
        score: Number((res.score + typeNudge).toFixed(4)),
        matchMeta: res,
      });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return scored.slice(0, limit);
}

/**
 * Resolves a free-text locality suffix (for short OLC recovery or spatial phrases)
 * using fuzzy + alias matching against `statesData` (when items carry coordinates)
 * and a built-in Indian state/major-city centroid lookup fallback.
 */
export function resolveFuzzyLocality(indexOrStatesData, localityText) {
  if (!localityText || !String(localityText).trim()) return null;

  const tokens = String(localityText)
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  const candidatesToTry = [localityText.trim(), ...tokens];

  if (indexOrStatesData) {
    for (const cand of candidatesToTry) {
      const hits = searchStatesIndex(indexOrStatesData, cand, { limit: 5, minScore: 0.68 });
      for (const hit of hits) {
        if (Number.isFinite(hit.latitude) && Number.isFinite(hit.longitude)) {
          return {
            latitude: hit.latitude,
            longitude: hit.longitude,
            label: hit.name,
            state: hit.state,
            district: hit.district,
            block: hit.block,
            score: hit.score,
          };
        }
      }
    }
  }

  let bestHint = null;
  let bestScore = 0;
  for (const hint of INDIA_CENTROID_HINTS) {
    for (const cand of candidatesToTry) {
      const detail = evaluateFuzzyMatch(cand, [hint.label, ...(hint.aliases || [])]);
      if (detail.score >= 0.72 && detail.score > bestScore) {
        bestScore = detail.score;
        bestHint = hint;
      }
    }
  }
  if (bestHint) {
    return {
      latitude: bestHint.latitude,
      longitude: bestHint.longitude,
      label: bestHint.label,
      score: bestScore,
    };
  }
  return null;
}

// ---------------------------------------------------------------------------
// 2. Loaded Tehsil Entity Index (`MWS`, `Villages`, `Waterbodies`)
// ---------------------------------------------------------------------------

function extractWaterbodyVillages(props = {}) {
  const raw = props.intersecting_villages || props.covering_village_names || props.village_name || "";
  if (!raw || String(raw).trim().toUpperCase() === "NA") return [];
  const text = String(raw).trim();
  if (text.startsWith("[")) {
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) return parsed.map((v) => String(v).trim()).filter(Boolean);
    } catch {
      // fall through
    }
  }
  return text
    .split(/[|,]/)
    .map((v) => v.trim())
    .filter((v) => v && v.toUpperCase() !== "NA");
}

/**
 * Indexes loaded tehsil MWS, Village, and Waterbody datasets (either raw JSON
 * arrays or GeoJSON features) into one searchable list.
 */
export function buildTehsilEntitiesIndex({
  dataJson = null,
  villageJson = null,
  waterbodyJson = null,
  mwsFeatures = null,
  boundaryFeatures = null,
  waterbodyFeatures = null,
} = {}) {
  const entries = [];
  const seenKeys = new Set();

  const pushUnique = (key, entry) => {
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    entries.push(entry);
  };

  // Micro-watersheds
  const mwsList = Array.isArray(dataJson)
    ? dataJson
    : Array.isArray(mwsFeatures)
    ? mwsFeatures
    : [];
  for (const raw of mwsList) {
    const props = typeof raw?.getProperties === "function" ? raw.getProperties() : raw?.properties || raw || {};
    const uid = props.uid ?? props.UID ?? props.MWS_UID ?? props.mws_id;
    if (uid == null || String(uid).trim() === "") continue;
    const uidStr = String(uid).trim();
    const gpName = props.gp_name || props.panchayat_name || props.Gram_panchayat || "";
    const { pt, bbox } = extractPointAndBbox(raw);
    const locationCodes = buildEntityLocationCodes(pt, "mws", uidStr);
    const codeTokens = locationCodes
      ? [locationCodes.olc, locationCodes.digipin, locationCodes.digipinDisplay, locationCodes.coreStackCode].filter(Boolean)
      : [];
    const subtitleParts = [gpName ? `GP: ${gpName}` : "Micro-watershed", locationCodes?.digipinDisplay || null].filter(Boolean);
    pushUnique(`mws:${uidStr}`, {
      id: `mws-${uidStr}`,
      entityType: "mws",
      entityId: uidStr,
      label: `MWS ${uidStr}`,
      name: gpName ? `MWS ${uidStr} (${gpName})` : `Micro-watershed ${uidStr}`,
      subtitle: subtitleParts.join(" · "),
      primarySearchStrings: [uidStr, `mws:${uidStr}`, `mws ${uidStr}`, ...codeTokens],
      searchStrings: [uidStr, `mws:${uidStr}`, `mws ${uidStr}`, gpName, ...codeTokens].filter(Boolean),
      raw,
      properties: props,
      latitude: pt?.lat ?? null,
      longitude: pt?.lon ?? null,
      bbox: bbox || null,
      locationCodes,
    });
  }

  // Villages (villageJson + vector boundary features)
  const vList = [
    ...(Array.isArray(villageJson) ? villageJson : []),
    ...(Array.isArray(boundaryFeatures) ? boundaryFeatures : []),
  ];
  for (const raw of vList) {
    const props = typeof raw?.getProperties === "function" ? raw.getProperties() : raw?.properties || raw || {};
    const vId = props.village_id ?? props.vill_ID ?? props.villageId ?? props.id ?? "";
    const vName = props.vill_name || props.village_name || props.villageName || props.name || "";
    const gpName = props.gp_name || props.panchayat_name || props.Gram_panchayat || "";
    const shrid2 = props.shrid2 || props.shrid || "";
    if (!vName && !vId && !shrid2) continue;
    const vIdStr = vId !== "" && vId !== null && vId !== undefined ? String(vId).trim() : "";
    const key = vIdStr ? `vil:${vIdStr}` : `vil:${normalizeIndicToponym(vName)}`;
    const { pt, bbox } = extractPointAndBbox(raw);
    const locationCodes = buildEntityLocationCodes(pt, "village", vIdStr || vName);
    const codeTokens = locationCodes
      ? [locationCodes.olc, locationCodes.digipin, locationCodes.digipinDisplay, locationCodes.coreStackCode].filter(Boolean)
      : [];
    pushUnique(key, {
      id: `vil-${vIdStr || compactKey(vName)}`,
      entityType: "village",
      entityId: vIdStr || vName,
      shrid2: shrid2 || null,
      label: vName || `Village ${vIdStr}`,
      name: vName || `Village ${vIdStr}`,
      subtitle: [vIdStr ? `ID ${vIdStr}` : null, gpName ? `GP ${gpName}` : null, shrid2 || null, locationCodes?.digipinDisplay || null]
        .filter(Boolean)
        .join(" · ") || "Village",
      primarySearchStrings: [
        vName,
        vIdStr,
        vIdStr ? `vil:${vIdStr}` : null,
        shrid2,
        ...codeTokens,
      ].filter(Boolean),
      searchStrings: [
        vName,
        vIdStr,
        vIdStr ? `vil:${vIdStr}` : null,
        gpName,
        gpName ? `gp:${gpName}` : null,
        shrid2,
        ...codeTokens,
      ].filter(Boolean),
      raw,
      properties: props,
      latitude: pt?.lat ?? null,
      longitude: pt?.lon ?? null,
      bbox: bbox || null,
      locationCodes,
    });
  }

  // Waterbodies
  const wbList = [
    ...(Array.isArray(waterbodyJson) ? waterbodyJson : []),
    ...(Array.isArray(waterbodyFeatures) ? waterbodyFeatures : []),
  ];
  for (const raw of wbList) {
    const props = typeof raw?.getProperties === "function" ? raw.getProperties() : raw?.properties || raw || {};
    const wbId = props.UID ?? props.wb_id ?? props.id ?? "";
    if (wbId === "" || wbId === null || wbId === undefined) continue;
    const wbIdStr = String(wbId).trim();
    const wbOwnName =
      props.waterbody_type_name && String(props.waterbody_type_name).trim().toUpperCase() !== "NA"
        ? String(props.waterbody_type_name).trim()
        : "";
    const wbType =
      props.waterbody_type && String(props.waterbody_type).trim().toUpperCase() !== "NA"
        ? String(props.waterbody_type).trim()
        : "Waterbody";
    const basin =
      props.basin && String(props.basin).trim().toUpperCase() !== "NA"
        ? String(props.basin).trim()
        : "";
    const villages = extractWaterbodyVillages(props);
    const { pt, bbox } = extractPointAndBbox(raw);
    const locationCodes = buildEntityLocationCodes(pt, "waterbody", wbIdStr);
    const codeTokens = locationCodes
      ? [locationCodes.olc, locationCodes.digipin, locationCodes.digipinDisplay, locationCodes.coreStackCode].filter(Boolean)
      : [];
    pushUnique(`wb:${wbIdStr}`, {
      id: `wb-${wbIdStr}`,
      entityType: "waterbody",
      entityId: wbIdStr,
      label: wbOwnName || `Waterbody ${wbIdStr}`,
      name: wbOwnName ? `${wbOwnName} (${wbIdStr})` : `Waterbody ${wbIdStr}`,
      subtitle: [wbType, villages.length ? villages.slice(0, 2).join(", ") : null, basin || null, locationCodes?.digipinDisplay || null]
        .filter(Boolean)
        .join(" · "),
      primarySearchStrings: [wbIdStr, `wb:${wbIdStr}`, wbOwnName, ...codeTokens].filter(Boolean),
      searchStrings: [
        wbIdStr,
        `wb:${wbIdStr}`,
        wbOwnName,
        wbType,
        basin,
        ...villages,
        ...codeTokens,
      ].filter(Boolean),
      raw,
      properties: props,
      latitude: pt?.lat ?? null,
      longitude: pt?.lon ?? null,
      bbox: bbox || null,
      locationCodes,
    });
  }

  return entries;
}

/**
 * Searches indexed tehsil entities (MWS, Villages, Waterbodies), supporting prefixed
 * queries (`mws:`, `vil:`, `gp:`, `wb:`), `shrid2`, OLC/DIGIPIN/CS-* handles,
 * bare/deictic viewport categories ("mws", "villages in view", "waterbodies near here"),
 * spatial bias, and fuzzy matching.
 */
export function searchTehsilEntities(
  index,
  query,
  { limit = 10, minScore = 0.48, referenceCenter = null, entityTypes = null, searchScope = null } = {}
) {
  if (!Array.isArray(index) || index.length === 0) return [];
  const raw = String(query || "").trim();
  const effectiveScope = searchScope || referenceCenter?.searchScope || "auto";
  if (!raw) {
    if (effectiveScope !== "view" && effectiveScope !== "nearby") return [];
  }

  const parsed = raw ? parseLocationSearchInput(raw, null, { referenceCenter }) : null;
  let effectiveQuery = raw;
  let typeFilter = Array.isArray(entityTypes) ? new Set(entityTypes) : null;
  let gpHint = null;
  let isViewportCategoryBrowse = !raw && (effectiveScope === "view" || effectiveScope === "nearby");

  const localCat = raw ? parseLocalViewportCategoryQuery(raw) : null;
  if (localCat && effectiveScope !== "india") {
    isViewportCategoryBrowse = true;
    effectiveQuery = "";
    if (!typeFilter && localCat.entityTypes) {
      typeFilter = new Set(localCat.entityTypes);
    }
  } else if (parsed?.scheme === "entity_id" || parsed?.scheme === "prefixed_id") {
    effectiveQuery = parsed.entityId ?? parsed.identifier ?? raw;
    if (parsed.entityType === "gram_panchayat") {
      gpHint = normalizeIndicToponym(effectiveQuery);
    } else if (parsed.entityType) {
      typeFilter = new Set([parsed.entityType]);
    }
  } else if (parsed?.scheme === "shrid2") {
    effectiveQuery = parsed.shrid2 ?? parsed.identifier ?? parsed.canonicalCode ?? raw;
    typeFilter = new Set(["village"]);
  } else if (parsed?.scheme === "spatial_phrase") {
    effectiveQuery = parsed.targetQuery ?? raw;
  }

  const results = [];
  for (const entry of index) {
    if (typeFilter && !typeFilter.has(entry.entityType)) continue;
    if (
      (effectiveScope === "view" || effectiveScope === "nearby") &&
      referenceCenter &&
      !passesViewportScope(entry, referenceCenter, effectiveScope)
    ) {
      continue;
    }
    if (isViewportCategoryBrowse) {
      const meta = scoreSpatialFuzzyMatch("", entry, referenceCenter, {
        minTextScore: 0,
        searchScope: effectiveScope,
      });
      results.push({
        ...entry,
        score: meta.score,
        matchMeta: meta,
      });
      continue;
    }
    if (gpHint) {
      const gpVal = entry.properties?.gp_name || entry.properties?.panchayat_name || entry.properties?.Gram_panchayat || "";
      if (!gpVal) continue;
      const gpMatch = evaluateFuzzyMatch(gpHint, gpVal);
      if (gpMatch.score < minScore) continue;
    }
    const primaryList = entry.primarySearchStrings?.length
      ? entry.primarySearchStrings
      : entry.searchStrings;
    const primaryMeta = scoreSpatialFuzzyMatch(
      effectiveQuery,
      { ...entry, searchStrings: primaryList },
      referenceCenter,
      { minTextScore: minScore, searchScope: effectiveScope }
    );
    const fullMeta = scoreSpatialFuzzyMatch(effectiveQuery, entry, referenceCenter, {
      minTextScore: minScore,
      searchScope: effectiveScope,
    });
    const usePrimary = primaryMeta.textScore >= fullMeta.textScore * 0.9;
    const chosenMeta = usePrimary
      ? primaryMeta
      : {
          ...fullMeta,
          score: Number((fullMeta.textScore * 0.9 + fullMeta.spatialBonus).toFixed(4)),
          textScore: Number((fullMeta.textScore * 0.9).toFixed(4)),
        };

    if (chosenMeta.textScore >= minScore) {
      results.push({
        ...entry,
        score: chosenMeta.score,
        matchMeta: chosenMeta,
      });
    }
  }

  results.sort((a, b) => {
    if (isViewportCategoryBrowse) {
      const inViewDiff = Number(Boolean(b.matchMeta?.inView)) - Number(Boolean(a.matchMeta?.inView));
      if (inViewDiff !== 0) return inViewDiff;
      const dA = a.matchMeta?.distanceKm ?? Infinity;
      const dB = b.matchMeta?.distanceKm ?? Infinity;
      if (dA !== dB) return dA - dB;
    }
    return b.score - a.score || String(a.label).localeCompare(String(b.label));
  });
  return results.slice(0, limit);
}

// ---------------------------------------------------------------------------
// 3. Catalog Index (`GeoLibre layers`, `KYL filters`, `SEFT stress patterns`)
// ---------------------------------------------------------------------------

/**
 * Indexes GeoLibre catalog layers, KYL left-sidebar indicator filters, and SEFT
 * stress patterns for instant omnibox discovery.
 */
export function buildCatalogSearchIndex({
  layers = [],
  filters = [],
  patterns = [],
  layerGroups = {},
} = {}) {
  const entries = [];

  for (const layer of layers) {
    if (!layer?.id) continue;
    const groupName = layer.groupName || layerGroups[layer.loadGroup] || layer.domain || "";
    const unitSourceFields = Array.isArray(layer.searchFields) ? layer.searchFields : [];
    entries.push({
      id: `layer-${layer.id}`,
      entityType: "layer",
      entityId: layer.id,
      layerId: layer.id,
      geolibreLayerId: `corestack-${layer.id}`,
      label: layer.label || layer.name || layer.id,
      name: layer.label || layer.name || layer.id,
      subtitle: [groupName, layer.workspace, layer.description].filter(Boolean).join(" · "),
      searchStrings: [
        layer.label,
        layer.name,
        layer.id,
        layer.workspace,
        layer.category && layer.category !== "NA" ? layer.category : null,
        groupName,
        layer.description,
        ...unitSourceFields,
      ].filter(Boolean),
      item: layer,
    });
  }

  for (const filter of filters) {
    if (!filter?.name) continue;
    entries.push({
      id: `filter-${filter.name}`,
      entityType: "indicator_filter",
      entityId: filter.name,
      label: filter.label || filter.name,
      name: filter.label || filter.name,
      subtitle: [filter.namespace, filter.category].filter(Boolean).join(" · "),
      searchStrings: [
        filter.label,
        filter.name,
        filter.category,
        filter.namespace,
        ...(Array.isArray(filter.values) ? filter.values.map((v) => v.label) : []),
      ].filter(Boolean),
      item: filter,
    });
  }

  for (const pattern of patterns) {
    const patternId = pattern?.name || pattern?.id;
    const patternLabel = pattern?.patternCategory || pattern?.label || patternId;
    if (!patternId && !patternLabel) continue;
    entries.push({
      id: `pattern-${patternId}`,
      entityType: "seft_pattern",
      entityId: patternId,
      label: patternLabel,
      name: patternLabel,
      subtitle: [pattern.category, pattern.subcategory].filter(Boolean).join(" · "),
      searchStrings: [
        patternLabel,
        patternId,
        pattern.category,
        pattern.subcategory,
        pattern.characteristics,
        ...(pattern.descriptions ? Object.values(pattern.descriptions) : []),
      ].filter(Boolean),
      item: pattern,
    });
  }

  return entries;
}

export function searchCatalogIndex(
  index,
  query,
  { limit = 8, minScore = 0.5, entityTypes = null } = {}
) {
  if (!Array.isArray(index) || index.length === 0) return [];
  const q = normalizeIndicToponym(query);
  if (!q) return [];
  const allowedTypes = Array.isArray(entityTypes) ? new Set(entityTypes) : null;

  const scored = [];
  for (const entry of index) {
    if (allowedTypes && !allowedTypes.has(entry.entityType)) continue;
    const detail = evaluateFuzzyMatch(query, entry.searchStrings);
    if (detail.score >= minScore) {
      scored.push({
        ...entry,
        score: detail.score,
        matchMeta: detail,
      });
    }
  }
  scored.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
  return scored.slice(0, limit);
}

// ---------------------------------------------------------------------------
// 4. Backend Omnibox Client (`/api/v2/search/`) with 64-entry LRU & Offline Fallback
// ---------------------------------------------------------------------------

/**
 * Resolves the CoRE Stack backend host root from `REACT_APP_API_URL`, stripping
 * trailing `/api/v1` or `/api/v2` suffixes cleanly.
 */
export function resolveApiRoot(apiUrl = process.env.REACT_APP_API_URL || "") {
  const raw = String(apiUrl || "").trim().replace(/\/+$/, "");
  if (!raw) return "";
  return raw.replace(/\/api\/v\d+$/i, "");
}

const _omniboxCache = new Map();

export function clearOmniboxSearchCache() {
  _omniboxCache.clear();
}

function lruGet(key) {
  if (!_omniboxCache.has(key)) return undefined;
  const val = _omniboxCache.get(key);
  _omniboxCache.delete(key);
  _omniboxCache.set(key, val);
  return val;
}

function lruSet(key, value) {
  if (_omniboxCache.has(key)) _omniboxCache.delete(key);
  _omniboxCache.set(key, value);
  if (_omniboxCache.size > LRU_MAX_ENTRIES) {
    const oldestKey = _omniboxCache.keys().next().value;
    _omniboxCache.delete(oldestKey);
  }
}

/**
 * Queries `/api/v2/search/` with viewport/scope context, 64-entry LRU caching,
 * and AbortController cancellation. Always resolves gracefully (never throws)
 * when offline or on HTTP error.
 */
export async function searchBackendOmnibox(query, context = {}, options = {}) {
  const q = String(query || "").trim();
  const emptyResult = (status, extra = {}) => ({
    status,
    parsed_query: null,
    results: [],
    nearby: [],
    pipeline_matches: [],
    fromCache: false,
    ...extra,
  });

  if (q.length < 2) return emptyResult("skipped");

  const apiRoot = resolveApiRoot(options.apiUrl ?? process.env.REACT_APP_API_URL);
  if (!apiRoot) return emptyResult("offline");

  const {
    biasLat = null,
    biasLon = null,
    zoom = null,
    viewBbox = null,
    searchScope = "auto",
    softScope = true,
    state = null,
    district = null,
    tehsil = null,
  } = context || {};
  const limit = Number(options.limit || 12);

  const params = new URLSearchParams({
    q,
    limit: String(limit),
    include_codes: "true",
  });
  if (
    searchScope !== "india" &&
    biasLat !== null &&
    biasLon !== null &&
    Number.isFinite(Number(biasLat)) &&
    Number.isFinite(Number(biasLon))
  ) {
    params.set("bias_lat", Number(biasLat).toFixed(3));
    params.set("bias_lon", Number(biasLon).toFixed(3));
  }
  if (searchScope !== "india" && zoom !== null && Number.isFinite(Number(zoom))) {
    const qZoom = Math.round(Number(zoom) * 2) / 2;
    params.set("zoom", String(qZoom));
  }
  if (searchScope !== "india" && isValidBbox(viewBbox)) {
    params.set(
      "view_bbox",
      viewBbox.map((v) => Number(v).toFixed(3)).join(",")
    );
  }
  if (searchScope && searchScope !== "auto") {
    params.set("search_scope", String(searchScope));
  }
  if (softScope !== false) {
    params.set("soft_scope", "true");
  }
  if (state) params.set("state", String(state));
  if (district) params.set("district", String(district));
  if (tehsil) params.set("tehsil", String(tehsil));

  const cacheKey = `${apiRoot}|${params.toString()}`;
  const cached = !options.bypassCache ? lruGet(cacheKey) : undefined;
  if (cached) {
    return { ...cached, fromCache: true };
  }

  const fetchImpl = options.fetch || (typeof fetch === "function" ? fetch : null);
  if (!fetchImpl) return emptyResult("offline");

  const controller = new AbortController();
  const callerSignal = options.signal;
  if (callerSignal?.aborted) {
    return emptyResult("aborted", { aborted: true });
  }
  const onCallerAbort = () => controller.abort();
  callerSignal?.addEventListener?.("abort", onCallerAbort, { once: true });

  const timeoutMs = Number(options.timeoutMs ?? 6000);
  const timer =
    timeoutMs > 0
      ? setTimeout(() => controller.abort(), timeoutMs)
      : null;

  try {
    const response = await fetchImpl(`${apiRoot}/api/v2/search/?${params.toString()}`, {
      method: "GET",
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "ngrok-skip-browser-warning": "1",
      },
    });
    if (!response.ok) {
      return emptyResult("fallback", { httpStatus: response.status });
    }
    const payload = await response.json();
    const data = payload?.data || payload || {};
    const normalized = {
      status: payload?.status || "success",
      parsed_query: data.parsed_query || null,
      results: Array.isArray(data.results) ? data.results : [],
      nearby: Array.isArray(data.nearby) ? data.nearby : [],
      pipeline_matches: Array.isArray(data.pipeline_matches) ? data.pipeline_matches : [],
      fromCache: false,
    };
    lruSet(cacheKey, normalized);
    return normalized;
  } catch (err) {
    if (callerSignal?.aborted || err?.name === "AbortError") {
      return emptyResult("aborted", { aborted: true });
    }
    return emptyResult("fallback", { error: err?.message || "network_error" });
  } finally {
    if (timer) clearTimeout(timer);
    callerSignal?.removeEventListener?.("abort", onCallerAbort);
  }
}

/**
 * Merges and deduplicates instant local hits with remote `/api/v2/search/` results.
 */
export function mergeOmniboxResults(localResults = [], remoteResponse = null, referenceCenter = null) {
  const merged = [];
  const seen = new Set();

  const dedupeKey = (item) => {
    const type = item.entity_type || item.entityType || "place";
    const id = item.entity_id || item.entityId || "";
    const hierarchy = item.hierarchy || {};
    if (id && type !== "state" && type !== "district" && type !== "block") {
      return `${type}:id:${id}`;
    }
    return `${type}:name:${compactKey(item.name || item.label)}:${compactKey(hierarchy.state || item.state?.label || "")}:${compactKey(hierarchy.district || item.district?.label || "")}:${compactKey(hierarchy.tehsil || item.block?.label || "")}`;
  };

  for (const local of localResults) {
    const key = dedupeKey(local);
    seen.add(key);
    merged.push({ ...local, source: local.source || "local" });
  }

  const remoteList = [
    ...(remoteResponse?.results || []),
    ...(remoteResponse?.nearby || []),
  ];

  for (const remote of remoteList) {
    const key = dedupeKey(remote);
    if (seen.has(key)) continue;
    seen.add(key);

    const pt = extractPoint(remote);
    let distanceKm = remote.match_meta?.distance_km ?? null;
    let relativePhrase = remote.match_meta?.relative_phrase ?? null;
    const viewBbox =
      referenceCenter?.searchScope !== "india" && isValidBbox(referenceCenter?.bbox)
        ? referenceCenter.bbox
        : null;
    const inView = Boolean(
      remote.match_meta?.in_view ??
        remote.match_meta?.inView ??
        (viewBbox && candidateMatchesBbox({ bbox: remote.bbox, centroid: pt }, viewBbox))
    );
    if (distanceKm == null && pt && referenceCenter && referenceCenter.searchScope !== "india") {
      const ref = extractPoint(referenceCenter);
      if (ref) {
        distanceKm = Number(haversineKm(ref.lat, ref.lon, pt.lat, pt.lon).toFixed(2));
        const deg = bearingDegrees(ref.lat, ref.lon, pt.lat, pt.lon);
        relativePhrase = formatRelativePhrase(distanceKm, deg);
      }
    }

    const hier = remote.hierarchy || {};
    const subtitle = [
      remote.entity_type ? String(remote.entity_type).toUpperCase() : null,
      hier.tehsil,
      hier.district,
      hier.state,
      remote.location_codes?.digipin || null,
      relativePhrase,
    ]
      .filter(Boolean)
      .join(" · ");

    const candidateObj = {
      id: `remote-${remote.entity_type || "place"}-${remote.entity_id || compactKey(remote.name || remote.display_title)}`,
      source: "remote",
      entityType: remote.entity_type || "place",
      entityId: remote.entity_id ?? null,
      label: remote.display_title || remote.name || "Location",
      name: remote.display_title || remote.name || "Location",
      subtitle,
      hierarchy: hier,
      centroid: pt ? { lat: pt.lat, lon: pt.lon } : remote.centroid || null,
      latitude: pt?.lat ?? null,
      longitude: pt?.lon ?? null,
      bbox: remote.bbox || null,
      locationCodes: remote.location_codes || null,
      matchMeta: {
        ...(remote.match_meta || {}),
        inView,
        in_view: inView,
        distanceKm,
        relativePhrase,
      },
      links: remote.links || null,
      score: Number(remote.match_meta?.score ?? 0.65),
    };
    if (
      referenceCenter?.searchScope &&
      (referenceCenter.searchScope === "view" || referenceCenter.searchScope === "nearby") &&
      !passesViewportScope(candidateObj, referenceCenter, referenceCenter.searchScope)
    ) {
      continue;
    }
    merged.push(candidateObj);
  }

  return merged.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
}

/**
 * Creates a debounced, AbortController-cancelling remote search dispatcher.
 */
export function createDebouncedOmniboxSearch({ delayMs = 200, ...defaultOptions } = {}) {
  let timer = null;
  let activeController = null;

  const cancel = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (activeController) {
      activeController.abort();
      activeController = null;
    }
  };

  const run = (query, context = {}, options = {}) => {
    cancel();
    return new Promise((resolve) => {
      timer = setTimeout(async () => {
        timer = null;
        activeController = new AbortController();
        const controller = activeController;
        const result = await searchBackendOmnibox(query, context, {
          ...defaultOptions,
          ...options,
          signal: controller.signal,
        });
        if (activeController === controller) {
          activeController = null;
        }
        resolve(result);
      }, delayMs);
    });
  };

  return { run, cancel };
}
