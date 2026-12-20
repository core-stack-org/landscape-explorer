/**
 * Pure ES-module Open Location Code (OLC / Plus Code), India Post DIGIPIN,
 * DMS / geo: / Google Maps coordinate parser, India lon/lat swap detector,
 * and CoRE Stack spatial handle / ID parser for CoRE Stack Landscape Explorer.
 *
 * Matches the backend Python implementation bit-for-bit across all OLC lengths
 * (2..15) and official India Post DIGIPIN levels (1..10, bounds 2.5..38.5 N,
 * 63.5..99.5 E, 3-4-3 space-grouped display format).
 */

export const OLC_ALPHABET = "23456789CFGHJMPQRVWX";
const OLC_BASE = 20;
const OLC_SEPARATOR = "+";
const OLC_SEPARATOR_POS = 8;
const OLC_PAD = "0";
const OLC_PAIR_LEN = 10;
const OLC_MAX_LEN = 15;
const OLC_GRID_ROWS = 5;
const OLC_GRID_COLS = 4;
const OLC_GRID_STEPS = 5;
const OLC_PAIR_PRECISION = 8000;
const OLC_GRID_LAT_MULT = 3125; // 5^5
const OLC_GRID_LNG_MULT = 1024; // 4^5
const OLC_LAT_INT_MULT = OLC_PAIR_PRECISION * OLC_GRID_LAT_MULT; // 25_000_000
const OLC_LNG_INT_MULT = OLC_PAIR_PRECISION * OLC_GRID_LNG_MULT; // 8_192_000
const OLC_PAIR_RESOLUTIONS = [20.0, 1.0, 0.05, 0.0025, 0.000125];
const OLC_CHAR_TO_VAL = Object.fromEntries(
  OLC_ALPHABET.split("").map((ch, idx) => [ch, idx])
);
const OLC_TOKEN_RE = /^[23456789CFGHJMPQRVWX0]+\+[23456789CFGHJMPQRVWX]*$/;

export const DIGIPIN_BOUNDS = Object.freeze({
  minLat: 2.5,
  maxLat: 38.5,
  minLon: 63.5,
  maxLon: 99.5,
});

export const DIGIPIN_GRID = Object.freeze([
  ["F", "C", "9", "8"],
  ["J", "3", "2", "7"],
  ["K", "4", "5", "6"],
  ["L", "M", "P", "T"],
]);

const DIGIPIN_CHAR_MAP = {};
DIGIPIN_GRID.forEach((row, r) => {
  row.forEach((ch, c) => {
    DIGIPIN_CHAR_MAP[ch] = [r, c];
  });
});

const ENTITY_PREFIX_MAP = {
  state: "CS-STATE",
  district: "CS-DIST",
  tehsil: "CS-TEH",
  block: "CS-TEH",
  gram_panchayat: "CS-GP",
  basin: "CS-BASIN",
  sub_basin: "CS-SUBBASIN",
  mws: "CS-MWS",
  village: "CS-VIL",
  waterbody: "CS-WB",
  zoi: "CS-ZOI",
  plan: "CS-PLAN",
  settlement: "CS-SETTLEMENT",
  well: "CS-WELL",
  point: "CS-PT",
};

const PREFIX_TO_ENTITY_TYPE = Object.fromEntries(
  Object.entries(ENTITY_PREFIX_MAP).map(([k, v]) => [v, k])
);

const CS_HANDLE_RE = /^(CS-[A-Z]+)(?::([^@\s]+))?@(.+)$/i;
const CS_ID_ONLY_RE = /^(CS-[A-Z]+):([A-Za-z0-9_.-]+)$/i;
const SHORT_OLC_PHRASE_RE =
  /^([23456789CFGHJMPQRVWX]{2,6}\+[23456789CFGHJMPQRVWX]{2,})(?:[\s,]+(.+))?$/i;
const FULL_OLC_PHRASE_RE =
  /^([23456789CFGHJMPQRVWX0]{8}\+[23456789CFGHJMPQRVWX]*)(?:[\s,]+(.+))?$/i;
const LAT_LON_LABELLED_RE =
  /^\s*(?:lat(?:itude)?)\s*[:=]?\s*([+-]?\d+(?:\.\d+)?)\s*°?\s*([NS])?\s*[,;\s]+\s*(?:lon(?:gitude)?|lng)\s*[:=]?\s*([+-]?\d+(?:\.\d+)?)\s*°?\s*([EW])?\s*$/i;
const LON_LAT_LABELLED_RE =
  /^\s*(?:lon(?:gitude)?|lng)\s*[:=]?\s*([+-]?\d+(?:\.\d+)?)\s*°?\s*([EW])?\s*[,;\s]+\s*(?:lat(?:itude)?)\s*[:=]?\s*([+-]?\d+(?:\.\d+)?)\s*°?\s*([NS])?\s*$/i;
const LAT_LON_RE =
  /^\s*(?:([NSEW])\s*([+-]?\d+(?:\.\d+)?)|([+-]?\d+(?:\.\d+)?)\s*([NSEW])?)\s*[,;\s]\s*(?:([NSEW])\s*([+-]?\d+(?:\.\d+)?)|([+-]?\d+(?:\.\d+)?)\s*([NSEW])?)\s*$/i;
const GEO_URI_RE =
  /^geo:\s*([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)(?:[,;].*?)?(?:\?(.*))?$/i;
const GMAPS_AT_RE =
  /(?:google\.[^/\s]+\/maps|maps\.app\.goo\.gl|^).*?@([+-]?\d+(?:\.\d+)?),\s*([+-]?\d+(?:\.\d+)?)(?:,\s*(\d+(?:\.\d+)?)z)?/i;
const GMAPS_QUERY_RE =
  /^https?:\/\/(?:www\.)?(?:maps\.)?google\.[^/\s]+\/.*[?&](?:q|ll|query)=([+-]?\d+(?:\.\d+)?)(?:%2C|\s*,\s*)([+-]?\d+(?:\.\d+)?)/i;
const GMAPS_SHORT_URL_RE =
  /^https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps)\/[^\s]+/i;
const OSM_URL_HOST_RE = /^https?:\/\/(?:www\.)?(?:openstreetmap|osm)\.org\//i;
const OSM_HASH_MAP_RE = /#map=(\d+(?:\.\d+)?)\/([+-]?\d+(?:\.\d+)?)\/([+-]?\d+(?:\.\d+)?)/i;
const SHRID2_RE = /^(?:shrid2?\s*[:#-]?\s*)?(\d{2}-\d{2,3}-\d{3,5}-\d{5,7})$/i;
const PIN_CODE_RE = /^(?:(?:pin|pin\s*code|pincode)\s*[:#-]?\s*)?([1-8]\d{2})[\s-]?(\d{3})$/i;
const PREFIXED_ENTITY_RE = /^(mws|vil|village|gp|wb|waterbody)\s*:\s*([A-Za-z0-9_.\-/\s]+)$/i;
const SPATIAL_NEAR_RE = /^(.+?)\s+near\s+(.+)$/i;
const DIRECTIONAL_OFFSET_RE =
  /^(\d+(?:\.\d+)?)\s*(km|kms|kilometer|kilometers|kilometre|kilometres|m|meter|meters|metre|metres|mi|mile|miles)\s+(north[\s-]?east|north[\s-]?west|south[\s-]?east|south[\s-]?west|north|south|east|west|nne|ene|ese|sse|ssw|wsw|wnw|nnw|ne|nw|se|sw|n|s|e|w)\s+(?:of|from)\s+(.+)$/i;
const DIGIPIN_LABEL_RE = /^(?:DIGIPIN\s*[:#-]?\s*)/i;
const METERS_PER_DEG_LAT = 111320.0;
const EARTH_RADIUS_KM = 6371.0088;

const DIRECTION_BEARINGS = Object.freeze({
  n: 0, north: 0,
  nne: 22.5,
  ne: 45, northeast: 45, "north-east": 45, "north east": 45,
  ene: 67.5,
  e: 90, east: 90,
  ese: 112.5,
  se: 135, southeast: 135, "south-east": 135, "south east": 135,
  sse: 157.5,
  s: 180, south: 180,
  ssw: 202.5,
  sw: 225, southwest: 225, "south-west": 225, "south west": 225,
  wsw: 247.5,
  w: 270, west: 270,
  wnw: 292.5,
  nw: 315, northwest: 315, "north-west": 315, "north west": 315,
  nnw: 337.5,
});

const BEARING_SHORT_LABELS = Object.freeze({
  0: "N", 22.5: "NNE", 45: "NE", 67.5: "ENE",
  90: "E", 112.5: "ESE", 135: "SE", 157.5: "SSE",
  180: "S", 202.5: "SSW", 225: "SW", 247.5: "WSW",
  270: "W", 292.5: "WNW", 315: "NW", 337.5: "NNW",
});

// ---------------------------------------------------------------------------
// Indic Digits, Script Transliteration, & Indian Address Token Parser
// ---------------------------------------------------------------------------

const INDIC_SCRIPTS = Object.freeze([
  { name: "Devanagari", base: 0x0900, end: 0x097f, schwaDrop: true },
  { name: "Bengali", base: 0x0980, end: 0x09ff, schwaDrop: true },
  { name: "Gurmukhi", base: 0x0a00, end: 0x0a7f, schwaDrop: true },
  { name: "Gujarati", base: 0x0a80, end: 0x0aff, schwaDrop: true },
  { name: "Odia", base: 0x0b00, end: 0x0b7f, schwaDrop: true },
  { name: "Tamil", base: 0x0b80, end: 0x0bff, schwaDrop: false },
  { name: "Telugu", base: 0x0c00, end: 0x0c7f, schwaDrop: false },
  { name: "Kannada", base: 0x0c80, end: 0x0cff, schwaDrop: false },
  { name: "Malayalam", base: 0x0d00, end: 0x0d7f, schwaDrop: false },
]);

const INDIC_VOWEL_OFFSETS = Object.freeze({
  0x04: "a", 0x05: "a", 0x06: "a", 0x07: "i", 0x08: "i",
  0x09: "u", 0x0a: "u", 0x0b: "ri", 0x0c: "l", 0x0d: "e",
  0x0e: "e", 0x0f: "e", 0x10: "ai", 0x11: "o", 0x12: "o",
  0x13: "o", 0x14: "au", 0x60: "ri", 0x61: "l",
});

const INDIC_MATRA_OFFSETS = Object.freeze({
  0x3e: "a", 0x3f: "i", 0x40: "i", 0x41: "u", 0x42: "u",
  0x43: "ri", 0x44: "ri", 0x45: "e", 0x46: "e", 0x47: "e",
  0x48: "ai", 0x49: "o", 0x4a: "o", 0x4b: "o", 0x4c: "au",
  0x62: "l", 0x63: "l",
});

const INDIC_CONSONANT_OFFSETS = Object.freeze({
  0x15: "k", 0x16: "kh", 0x17: "g", 0x18: "gh", 0x19: "ng",
  0x1a: "ch", 0x1b: "chh", 0x1c: "j", 0x1d: "jh", 0x1e: "ny",
  0x1f: "t", 0x20: "th", 0x21: "d", 0x22: "dh", 0x23: "n",
  0x24: "t", 0x25: "th", 0x26: "d", 0x27: "dh", 0x28: "n",
  0x29: "n", 0x2a: "p", 0x2b: "ph", 0x2c: "b", 0x2d: "bh",
  0x2e: "m", 0x2f: "y", 0x30: "r", 0x31: "r", 0x32: "l",
  0x33: "l", 0x34: "zh", 0x35: "v", 0x36: "sh", 0x37: "sh",
  0x38: "s", 0x39: "h",
});

const INDIC_NUKTA_MAP = Object.freeze({
  0x15: "q", 0x16: "kh", 0x17: "gh", 0x1c: "z",
  0x21: "r", 0x22: "rh", 0x2b: "f", 0x2f: "y",
});

const INDIC_SPECIAL_CHARS = Object.freeze({
  // Devanagari precomposed nukta
  0x0958: "q", 0x0959: "kh", 0x095a: "gh", 0x095b: "z",
  0x095c: "r", 0x095d: "rh", 0x095e: "f", 0x095f: "y",
  // Devanagari danda
  0x0964: " ", 0x0965: " ",
  // Bengali extras
  0x09dc: "r", 0x09dd: "rh", 0x09df: "y", 0x09ce: "t",
  0x09f0: "r", 0x09f1: "v",
  // Gurmukhi extras
  0x0a59: "kh", 0x0a5a: "gh", 0x0a5b: "z", 0x0a5c: "r", 0x0a5e: "f",
  // Odia extras
  0x0b5c: "r", 0x0b5d: "rh", 0x0b5f: "y", 0x0b71: "w",
  // Malayalam chillu
  0x0d7a: "n", 0x0d7b: "n", 0x0d7c: "r", 0x0d7d: "l", 0x0d7e: "l", 0x0d7f: "k",
});

const LABIAL_OFFSETS = new Set([0x2a, 0x2b, 0x2c, 0x2d, 0x2e]);

function findIndicScript(codePoint) {
  for (const script of INDIC_SCRIPTS) {
    if (codePoint >= script.base && codePoint <= script.end) return script;
  }
  return null;
}

/**
 * Translates digits across Devanagari, Bengali, Gurmukhi, Gujarati, Odia,
 * Tamil, Telugu, Kannada, and Malayalam into ASCII '0'-'9'.
 */
export function translateIndicDigits(text) {
  if (text === null || text === undefined) return "";
  let out = "";
  for (const ch of String(text)) {
    const cp = ch.codePointAt(0);
    const script = findIndicScript(cp);
    if (script) {
      const off = cp - script.base;
      if (off >= 0x66 && off <= 0x6f) {
        out += String(off - 0x66);
        continue;
      }
    }
    out += ch;
  }
  return out;
}

/**
 * Returns the primary Indic script name present in `text`, or null if none.
 */
export function detectIndicScript(text) {
  if (typeof text !== "string") return null;
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    const script = findIndicScript(cp);
    if (script) {
      const off = cp - script.base;
      // Ignore pure punctuation dandas for script labeling
      if (cp === 0x0964 || cp === 0x0965) continue;
      if (off >= 0x66 && off <= 0x6f) continue;
      return script.name;
    }
  }
  return null;
}

function finalizeIndicWord(segments, schwaDrop) {
  if (segments.length === 0) return "";
  if (schwaDrop) {
    // Drop word-final inherent 'a' on a bare consonant (e.g., नगर -> nagar, अहमदाबाद -> ahmadabad)
    if (segments.length > 1) {
      const last = segments[segments.length - 1];
      if (last.kind === "c" && last.vowel === "a" && last.inherent) {
        last.vowel = "";
      }
    }
    // Simple medial schwa syncope: V + C(inherent 'a') + C(any vowel) -> drop inherent 'a'
    // Handles दुमका -> dumka, पटना -> patna, अहमदनगर -> ahmadnagar
    for (let i = 1; i < segments.length - 1; i += 1) {
      const cur = segments[i];
      const prev = segments[i - 1];
      const next = segments[i + 1];
      if (
        cur.kind === "c" &&
        cur.inherent &&
        cur.vowel === "a" &&
        !cur.nukta &&
        prev.vowel &&
        prev.vowel.length > 0 &&
        next.kind === "c" &&
        next.vowel &&
        next.vowel.length > 0
      ) {
        cur.vowel = "";
      }
    }
  }
  return segments.map((s) => s.text + s.vowel).join("");
}

/**
 * Deterministic, zero-dependency transliterator covering 9 Indic scripts
 * (Devanagari, Bengali, Gurmukhi, Gujarati, Odia, Tamil, Telugu, Kannada, Malayalam)
 * with abugida inherent 'a', matras, virama/halant, anusvara/chandrabindu, nukta,
 * and digits -> ASCII Latin.
 */
export function transliterateIndicScript(text) {
  if (text === null || text === undefined) return "";
  const chars = [...String(text)];
  let out = "";
  let wordSegs = [];
  let wordSchwaDrop = false;

  const flushWord = () => {
    if (wordSegs.length > 0) {
      out += finalizeIndicWord(wordSegs, wordSchwaDrop);
      wordSegs = [];
      wordSchwaDrop = false;
    }
  };

  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];
    const cp = ch.codePointAt(0);
    const script = findIndicScript(cp);

    if (!script) {
      flushWord();
      out += ch;
      continue;
    }

    const off = cp - script.base;

    // Indic digits
    if (off >= 0x66 && off <= 0x6f) {
      flushWord();
      out += String(off - 0x66);
      continue;
    }

    // Dandas
    if (cp === 0x0964 || cp === 0x0965) {
      flushWord();
      out += " ";
      continue;
    }

    // Explicit precomposed extras (e.g., Devanagari/Bengali nukta letters, Malayalam chillu)
    if (INDIC_SPECIAL_CHARS[cp] !== undefined) {
      const mapped = INDIC_SPECIAL_CHARS[cp];
      if (cp >= 0x0d7a && cp <= 0x0d7f) {
        // Malayalam chillu has no inherent vowel
        wordSegs.push({ kind: "c", text: mapped, vowel: "", inherent: false });
      } else {
        wordSchwaDrop = wordSchwaDrop || script.schwaDrop;
        wordSegs.push({ kind: "c", text: mapped, vowel: "a", inherent: true });
      }
      continue;
    }

    // Independent vowels
    if (INDIC_VOWEL_OFFSETS[off] !== undefined) {
      wordSchwaDrop = wordSchwaDrop || script.schwaDrop;
      wordSegs.push({ kind: "v", text: "", vowel: INDIC_VOWEL_OFFSETS[off], inherent: false });
      continue;
    }

    // Consonants (carry inherent 'a')
    if (INDIC_CONSONANT_OFFSETS[off] !== undefined) {
      wordSchwaDrop = wordSchwaDrop || script.schwaDrop;
      let cons = INDIC_CONSONANT_OFFSETS[off];
      let hasNukta = false;
      // Peek ahead for combining nukta (base + 0x3C)
      if (i + 1 < chars.length) {
        const nextCp = chars[i + 1].codePointAt(0);
        if (nextCp === script.base + 0x3c) {
          cons = INDIC_NUKTA_MAP[off] || cons;
          hasNukta = true;
          i += 1;
        }
      }
      wordSegs.push({ kind: "c", text: cons, vowel: "a", inherent: true, nukta: hasNukta });
      continue;
    }

    // Dependent vowel matras replace previous consonant's inherent 'a'
    if (INDIC_MATRA_OFFSETS[off] !== undefined) {
      const matra = INDIC_MATRA_OFFSETS[off];
      if (wordSegs.length > 0 && wordSegs[wordSegs.length - 1].kind === "c") {
        wordSegs[wordSegs.length - 1].vowel = matra;
        wordSegs[wordSegs.length - 1].inherent = false;
      } else {
        wordSegs.push({ kind: "v", text: "", vowel: matra, inherent: false });
      }
      continue;
    }

    // Virama / halant suppresses inherent 'a'
    if (off === 0x4d) {
      if (wordSegs.length > 0 && wordSegs[wordSegs.length - 1].kind === "c") {
        wordSegs[wordSegs.length - 1].vowel = "";
        wordSegs[wordSegs.length - 1].inherent = false;
      }
      continue;
    }

    // Anusvara / Chandrabindu / Gurmukhi Tippi
    if (off === 0x01 || off === 0x02 || cp === 0x0a70) {
      let nasal = "n";
      if (script.name === "Bengali" && off === 0x02) {
        nasal = "ng";
      } else if (i + 1 < chars.length) {
        const nextCp = chars[i + 1].codePointAt(0);
        const nextScript = findIndicScript(nextCp);
        if (nextScript && LABIAL_OFFSETS.has(nextCp - nextScript.base)) {
          nasal = "m";
        }
      }
      wordSegs.push({ kind: "m", text: nasal, vowel: "", inherent: false });
      continue;
    }

    // Gurmukhi Addak (doubles next consonant)
    if (cp === 0x0a71 && i + 1 < chars.length) {
      const nextCp = chars[i + 1].codePointAt(0);
      const nextOff = nextCp - script.base;
      if (INDIC_CONSONANT_OFFSETS[nextOff]) {
        wordSegs.push({
          kind: "c",
          text: INDIC_CONSONANT_OFFSETS[nextOff][0],
          vowel: "",
          inherent: false,
        });
      }
      continue;
    }

    // Visarga
    if (off === 0x03) {
      wordSegs.push({ kind: "m", text: "h", vowel: "", inherent: false });
      continue;
    }

    // Avagraha / standalone nukta ignored
    if (off === 0x3c || off === 0x3d) continue;
  }

  flushWord();
  return out.replace(/\s+/g, " ").trim();
}

const INDIAN_STATE_ABBR_LOOKUP = Object.freeze({
  an: "Andaman and Nicobar Islands",
  ap: "Andhra Pradesh", ar: "Arunachal Pradesh", as: "Assam",
  br: "Bihar", bih: "Bihar",
  cg: "Chhattisgarh", ch: "Chandigarh", ct: "Chhattisgarh",
  dd: "Dadra and Nagar Haveli and Daman and Diu",
  dl: "Delhi",
  dn: "Dadra and Nagar Haveli and Daman and Diu",
  dnh: "Dadra and Nagar Haveli and Daman and Diu",
  ga: "Goa",
  gj: "Gujarat", guj: "Gujarat",
  hr: "Haryana",
  hp: "Himachal Pradesh",
  jh: "Jharkhand", jha: "Jharkhand",
  jk: "Jammu and Kashmir", "j&k": "Jammu and Kashmir",
  ka: "Karnataka", kar: "Karnataka",
  kl: "Kerala",
  la: "Ladakh", ld: "Lakshadweep",
  mh: "Maharashtra", mah: "Maharashtra",
  ml: "Meghalaya", mn: "Manipur",
  mp: "Madhya Pradesh", mz: "Mizoram",
  nl: "Nagaland",
  od: "Odisha", or: "Odisha", odi: "Odisha", ori: "Odisha",
  pb: "Punjab", py: "Puducherry",
  rj: "Rajasthan", raj: "Rajasthan",
  sk: "Sikkim",
  tg: "Telangana", ts: "Telangana",
  tn: "Tamil Nadu", tr: "Tripura",
  ua: "Uttarakhand", uk: "Uttarakhand",
  up: "Uttar Pradesh",
  wb: "West Bengal",
});

function normalizeDottedStateAbbr(token) {
  const cleaned = String(token || "")
    .trim()
    .toLowerCase()
    .replace(/\./g, "")
    .replace(/\s+/g, "");
  return INDIAN_STATE_ABBR_LOOKUP[cleaned] || null;
}

const ADDRESS_PREFIX_RULES = Object.freeze([
  { field: "village", re: /^(?:v\.?p\.?o\.?|at\s*\/\s*po|vill(?:age)?|gaon|gram(?:\s+panchayat)?|gp|ward|mohalla)\s*[.:#-]?\s+(.+)$/i },
  { field: "postOffice", re: /^(?:p\.?o\.?|via|p\.?s\.?)\s*[.:#-]?\s+(.+)$/i },
  { field: "tehsil", re: /^(?:teh(?:sil)?|tal(?:uk|uka)?|prakhand|anchal|hobli|mandal|blk|block|cd\s+block|sub[\s-]?div(?:ision)?)\s*[.:#-]?\s+(.+)$/i },
  { field: "district", re: /^(?:distt?\.?|district|zila|zilla|jilha|jila)\s*[.:#-]?\s+(.+)$/i },
  { field: "pincode", re: /^(?:pin(?:\s*code)?|pincode)\s*[:#-]?\s*([1-8]\d{2})[\s-]?(\d{3})$/i },
]);

/**
 * Extracts structured Indian postal/revenue address tokens (Vill., VPO, PO, PS,
 * At/Po, Via, Teh., Tal., Taluka, Prakhand, Anchal, Hobli, Mandal, Dist., Distt.,
 * Zila, Jilha, Gaon, Gram, Ward, Mohalla, PIN, state abbreviations).
 */
export function parseIndianAddressTokens(rawText) {
  if (typeof rawText !== "string" || !rawText.trim()) return null;
  const digitNorm = translateIndicDigits(rawText).trim();
  const segments = digitNorm.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean);

  const result = {
    village: null,
    postOffice: null,
    tehsil: null,
    district: null,
    state: null,
    stateNormalized: null,
    pincode: null,
    tokens: [],
    hasAddressTokens: false,
    cleanedParts: [],
    cleanedQuery: "",
  };

  for (let seg of segments) {
    // Strip trailing PIN code inside a segment (e.g., "JH 814 141" or "Dumka - 814101")
    const trailingPin = seg.match(/\b(?:(?:pin(?:\s*code)?|pincode)\s*[:#-]?\s*)?([1-8]\d{2})[\s-]?(\d{3})\s*$/i);
    if (trailingPin && seg.length > trailingPin[0].length) {
      result.pincode = `${trailingPin[1]}${trailingPin[2]}`;
      result.tokens.push(`PIN ${result.pincode}`);
      result.hasAddressTokens = true;
      seg = seg.slice(0, trailingPin.index).replace(/[\s,-]+$/, "").trim();
    }

    if (!seg) continue;

    let matched = false;
    for (const rule of ADDRESS_PREFIX_RULES) {
      const m = seg.match(rule.re);
      if (m) {
        if (rule.field === "pincode") {
          result.pincode = `${m[1]}${m[2]}`;
          result.tokens.push(`PIN ${result.pincode}`);
        } else {
          const val = m[1].trim();
          // Avoid overwriting village with a later less-specific field
          if (!result[rule.field]) result[rule.field] = val;
          result.tokens.push(`${rule.field}:${val}`);
          if (rule.field !== "postOffice") result.cleanedParts.push(val);
        }
        result.hasAddressTokens = true;
        matched = true;
        break;
      }
    }

    if (!matched) {
      const stateNorm = normalizeDottedStateAbbr(seg);
      if (stateNorm) {
        result.state = seg.trim();
        result.stateNormalized = stateNorm;
        result.tokens.push(`state:${stateNorm}`);
        result.cleanedParts.push(stateNorm);
      } else {
        result.cleanedParts.push(seg);
      }
    }
  }

  if (!result.hasAddressTokens) return null;
  result.cleanedQuery = result.cleanedParts.filter(Boolean).join(", ");
  return result;
}

/**
 * Computes the exact spherical Earth destination coordinate `(latitude, longitude)`
 * given a starting point, distance in kilometers, and initial bearing in degrees.
 */
export function computeDestinationPoint(lat, lon, distanceKm, bearingDeg) {
  const lat1 = (Number(lat) * Math.PI) / 180;
  const lon1 = (Number(lon) * Math.PI) / 180;
  const brng = (Number(bearingDeg) * Math.PI) / 180;
  const angDist = Number(distanceKm) / EARTH_RADIUS_KM;

  const sinLat2 =
    Math.sin(lat1) * Math.cos(angDist) +
    Math.cos(lat1) * Math.sin(angDist) * Math.cos(brng);
  const lat2 = Math.asin(Math.max(-1, Math.min(1, sinLat2)));
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(brng) * Math.sin(angDist) * Math.cos(lat1),
      Math.cos(angDist) - Math.sin(lat1) * Math.sin(lat2)
    );

  const destLat = (lat2 * 180) / Math.PI;
  let destLon = (lon2 * 180) / Math.PI;
  while (destLon < -180) destLon += 360;
  while (destLon >= 180) destLon -= 360;
  return { latitude: destLat, longitude: destLon };
}

const INDIA_BOUNDS = Object.freeze({
  minLat: 6.0,
  maxLat: 38.5,
  minLon: 68.0,
  maxLon: 98.5,
});

// ---------------------------------------------------------------------------
// Open Location Code (OLC / Plus Code)
// ---------------------------------------------------------------------------

function clipLatitude(lat) {
  return Math.min(90.0, Math.max(-90.0, Number(lat)));
}

function normalizeLongitude(lon) {
  let val = Number(lon);
  while (val < -180.0) val += 360.0;
  while (val >= 180.0) val -= 360.0;
  return val;
}

function olcPrecisionByLength(codeLength) {
  if (codeLength <= OLC_PAIR_LEN) {
    const res = OLC_PAIR_RESOLUTIONS[Math.floor(codeLength / 2) - 1];
    return [res, res];
  }
  const extra = Math.min(codeLength, OLC_MAX_LEN) - OLC_PAIR_LEN;
  const base = OLC_PAIR_RESOLUTIONS[OLC_PAIR_RESOLUTIONS.length - 1];
  return [base / Math.pow(OLC_GRID_ROWS, extra), base / Math.pow(OLC_GRID_COLS, extra)];
}

export function isValidOlc(code) {
  if (typeof code !== "string") return false;
  const cleaned = code.trim().toUpperCase();
  if (!cleaned || !cleaned.includes(OLC_SEPARATOR)) return false;
  const sepIdx = cleaned.indexOf(OLC_SEPARATOR);
  if (cleaned.indexOf(OLC_SEPARATOR, sepIdx + 1) !== -1) return false;
  if (sepIdx === 0 || sepIdx > OLC_SEPARATOR_POS || sepIdx % 2 === 1) return false;
  const afterSep = cleaned.slice(sepIdx + 1);
  if (afterSep.length === 1) return false;
  if (!OLC_TOKEN_RE.test(cleaned)) return false;

  if (cleaned.includes(OLC_PAD)) {
    if (sepIdx < OLC_SEPARATOR_POS || afterSep.length > 0) return false;
    const firstPad = cleaned.indexOf(OLC_PAD);
    if (firstPad === 0 || firstPad % 2 === 1) return false;
    for (let i = firstPad; i < sepIdx; i += 1) {
      if (cleaned[i] !== OLC_PAD) return false;
    }
  }

  if (sepIdx === OLC_SEPARATOR_POS) {
    if (OLC_CHAR_TO_VAL[cleaned[0]] >= 9) return false;
    if (OLC_CHAR_TO_VAL[cleaned[1]] >= 18) return false;
  }
  return true;
}

export function isShortOlc(code) {
  if (!isValidOlc(code)) return false;
  const cleaned = code.trim().toUpperCase();
  const sepIdx = cleaned.indexOf(OLC_SEPARATOR);
  return sepIdx > 0 && sepIdx < OLC_SEPARATOR_POS;
}

export function isFullOlc(code) {
  if (!isValidOlc(code)) return false;
  return code.trim().toUpperCase().indexOf(OLC_SEPARATOR) === OLC_SEPARATOR_POS;
}

export function normalizeOlc(code) {
  if (!isValidOlc(code)) {
    throw new Error(`Invalid Open Location Code: ${code}`);
  }
  return code.trim().toUpperCase();
}

export function encodeOlc(lat, lon, codeLength = OLC_PAIR_LEN) {
  const latNum = Number(lat);
  const lonNum = Number(lon);
  if (!Number.isFinite(latNum) || !Number.isFinite(lonNum)) {
    throw new Error("Latitude and longitude must be finite numbers.");
  }
  let length = Number(codeLength);
  if (length < 2 || (length < OLC_PAIR_LEN && length % 2 === 1)) {
    throw new Error(`Invalid OLC length: ${codeLength}`);
  }
  if (length > OLC_MAX_LEN) length = OLC_MAX_LEN;

  let latC = clipLatitude(latNum);
  const lonC = normalizeLongitude(lonNum);

  if (latC === 90.0) {
    const [latRes] = olcPrecisionByLength(length);
    latC -= latRes * 0.5;
  }

  let latVal = Math.floor((latC + 90.0) * OLC_LAT_INT_MULT + 1e-6);
  let lngVal = Math.floor((lonC + 180.0) * OLC_LNG_INT_MULT + 1e-6);

  const maxLatInt = 180 * OLC_LAT_INT_MULT - 1;
  const maxLngInt = 360 * OLC_LNG_INT_MULT - 1;
  latVal = Math.max(0, Math.min(latVal, maxLatInt));
  lngVal = Math.max(0, Math.min(lngVal, maxLngInt));

  const gridChars = [];
  if (length > OLC_PAIR_LEN) {
    for (let i = 0; i < OLC_GRID_STEPS; i += 1) {
      const latDigit = latVal % OLC_GRID_ROWS;
      const lngDigit = lngVal % OLC_GRID_COLS;
      gridChars.push(OLC_ALPHABET[latDigit * OLC_GRID_COLS + lngDigit]);
      latVal = Math.floor(latVal / OLC_GRID_ROWS);
      lngVal = Math.floor(lngVal / OLC_GRID_COLS);
    }
    gridChars.reverse();
  } else {
    latVal = Math.floor(latVal / OLC_GRID_LAT_MULT);
    lngVal = Math.floor(lngVal / OLC_GRID_LNG_MULT);
  }

  const pairChars = [];
  for (let i = 0; i < OLC_PAIR_LEN / 2; i += 1) {
    const latDigit = latVal % OLC_BASE;
    const lngDigit = lngVal % OLC_BASE;
    pairChars.push(OLC_ALPHABET[lngDigit]);
    pairChars.push(OLC_ALPHABET[latDigit]);
    latVal = Math.floor(latVal / OLC_BASE);
    lngVal = Math.floor(lngVal / OLC_BASE);
  }
  pairChars.reverse();

  if (length < OLC_SEPARATOR_POS) {
    return (
      pairChars.slice(0, length).join("") +
      OLC_PAD.repeat(OLC_SEPARATOR_POS - length) +
      OLC_SEPARATOR
    );
  }
  if (length === OLC_SEPARATOR_POS) {
    return pairChars.slice(0, OLC_SEPARATOR_POS).join("") + OLC_SEPARATOR;
  }
  const suffixPairs = pairChars.slice(OLC_SEPARATOR_POS, OLC_PAIR_LEN).join("");
  const suffixGrid = gridChars.slice(0, Math.max(0, length - OLC_PAIR_LEN)).join("");
  return pairChars.slice(0, OLC_SEPARATOR_POS).join("") + OLC_SEPARATOR + suffixPairs + suffixGrid;
}

export function encodeOlcResolutions(lat, lon, lengths = [2, 4, 6, 8, 10, 11]) {
  const out = {};
  lengths.forEach((len) => {
    out[String(len)] = encodeOlc(lat, lon, len);
  });
  return out;
}

export function decodeOlc(code) {
  const cleaned = normalizeOlc(code);
  if (!isFullOlc(cleaned)) {
    throw new Error(`Cannot decode short OLC without reference coordinates: ${code}`);
  }
  const stripped = cleaned.replace(OLC_SEPARATOR, "").replace(/0/g, "");
  const sigLen = Math.min(stripped.length, OLC_MAX_LEN);

  let latLo = -90.0;
  let lngLo = -180.0;
  let latRes = 400.0;
  let lngRes = 400.0;

  const pairLimit = Math.min(sigLen, OLC_PAIR_LEN);
  for (let i = 0; i < pairLimit; i += 2) {
    latRes /= OLC_BASE;
    lngRes /= OLC_BASE;
    latLo += OLC_CHAR_TO_VAL[stripped[i]] * latRes;
    lngLo += OLC_CHAR_TO_VAL[stripped[i + 1]] * lngRes;
  }

  if (sigLen > OLC_PAIR_LEN) {
    for (let i = OLC_PAIR_LEN; i < sigLen; i += 1) {
      const val = OLC_CHAR_TO_VAL[stripped[i]];
      const row = Math.floor(val / OLC_GRID_COLS);
      const col = val % OLC_GRID_COLS;
      latRes /= OLC_GRID_ROWS;
      lngRes /= OLC_GRID_COLS;
      latLo += row * latRes;
      lngLo += col * lngRes;
    }
  }

  const north = Math.min(90.0, latLo + latRes);
  const east = Math.min(180.0, lngLo + lngRes);
  const latitudeCenter = Math.min(90.0, (latLo + north) * 0.5);
  const longitudeCenter = Math.min(180.0, (lngLo + east) * 0.5);

  return {
    code: cleaned,
    codeLength: sigLen,
    south: latLo,
    west: lngLo,
    north,
    east,
    latitudeCenter,
    longitudeCenter,
    bbox: [lngLo, latLo, east, north],
  };
}

export function shortenOlc(code, refLat, refLon, maxTrim = 4) {
  const cleaned = normalizeOlc(code);
  if (!isFullOlc(cleaned) || cleaned.includes(OLC_PAD)) {
    return cleaned;
  }
  const area = decodeOlc(cleaned);
  if (area.codeLength < 6) return cleaned;

  const rLat = clipLatitude(refLat);
  const rLon = normalizeLongitude(refLon);
  const latDiff = Math.abs(area.latitudeCenter - rLat);
  let lonDiff = Math.abs(area.longitudeCenter - rLon);
  if (lonDiff > 180.0) lonDiff = 360.0 - lonDiff;
  const maxRange = Math.max(latDiff, lonDiff);

  for (const trimLen of [8, 6, 4]) {
    if (trimLen > maxTrim) continue;
    const pairIdx = Math.floor(trimLen / 2) - 1;
    if (maxRange < OLC_PAIR_RESOLUTIONS[pairIdx] * 0.25) {
      return cleaned.slice(trimLen);
    }
  }
  return cleaned;
}

export function recoverNearestOlc(shortCode, refLat, refLon) {
  const cleaned = normalizeOlc(shortCode);
  if (isFullOlc(cleaned)) return cleaned;
  if (!isShortOlc(cleaned)) {
    throw new Error(`Invalid short OLC: ${shortCode}`);
  }
  const rLat = clipLatitude(refLat);
  const rLon = normalizeLongitude(refLon);

  const sepIdx = cleaned.indexOf(OLC_SEPARATOR);
  const padLen = OLC_SEPARATOR_POS - sepIdx;
  const resolution = Math.pow(20.0, 2 - Math.floor(padLen / 2));
  const halfRes = resolution * 0.5;

  const refCode = encodeOlc(rLat, rLon, OLC_PAIR_LEN);
  const area = decodeOlc(refCode.slice(0, padLen) + cleaned);

  let lat = area.latitudeCenter;
  let lon = area.longitudeCenter;
  if (rLat + halfRes < lat && lat - resolution >= -90.0) {
    lat -= resolution;
  } else if (rLat - halfRes > lat && lat + resolution <= 90.0) {
    lat += resolution;
  }
  if (rLon + halfRes < lon) {
    lon -= resolution;
  } else if (rLon - halfRes > lon) {
    lon += resolution;
  }
  return encodeOlc(lat, lon, area.codeLength);
}

export function commonEnclosingOlc(minLat, minLon, maxLat, maxLon) {
  const sw = encodeOlc(minLat, minLon, OLC_PAIR_LEN).replace(OLC_SEPARATOR, "");
  const ne = encodeOlc(maxLat, maxLon, OLC_PAIR_LEN).replace(OLC_SEPARATOR, "");
  let matchedPairs = 0;
  for (let i = 0; i < OLC_PAIR_LEN; i += 2) {
    if (sw.slice(i, i + 2) === ne.slice(i, i + 2)) {
      matchedPairs += 1;
    } else {
      break;
    }
  }
  if (matchedPairs === 0) return null;
  const len = matchedPairs * 2;
  if (len < OLC_SEPARATOR_POS) {
    return sw.slice(0, len) + OLC_PAD.repeat(OLC_SEPARATOR_POS - len) + OLC_SEPARATOR;
  }
  if (len === OLC_SEPARATOR_POS) {
    return sw.slice(0, OLC_SEPARATOR_POS) + OLC_SEPARATOR;
  }
  return sw.slice(0, OLC_SEPARATOR_POS) + OLC_SEPARATOR + sw.slice(OLC_SEPARATOR_POS, len);
}

// ---------------------------------------------------------------------------
// DIGIPIN (Official India Post Final Specification)
// ---------------------------------------------------------------------------

export function inDigipinBounds(lat, lon) {
  const latNum = Number(lat);
  const lonNum = Number(lon);
  if (!Number.isFinite(latNum) || !Number.isFinite(lonNum)) return false;
  return (
    latNum >= DIGIPIN_BOUNDS.minLat &&
    latNum <= DIGIPIN_BOUNDS.maxLat &&
    lonNum >= DIGIPIN_BOUNDS.minLon &&
    lonNum <= DIGIPIN_BOUNDS.maxLon
  );
}

export function normalizeDigipin(code, allowPrefix = true) {
  if (typeof code !== "string") {
    throw new Error("DIGIPIN must be a string.");
  }
  const withoutLabel = code.trim().replace(DIGIPIN_LABEL_RE, "");
  // Only allow dots in grouped DIGIPIN notation (e.g. "39J.49LL.8T4" or "39J.49LL"),
  // never arbitrary decimal strings like "PM2.5".
  if (withoutLabel.includes(".") && !/^[A-Za-z0-9]{3}\.[A-Za-z0-9]{4}(?:\.[A-Za-z0-9]{1,3})?$/.test(withoutLabel)) {
    throw new Error("Invalid DIGIPIN dot grouping.");
  }
  const stripped = withoutLabel.replace(/[\s.-]+/g, "").toUpperCase();
  if (!stripped) throw new Error("DIGIPIN cannot be empty.");
  if (allowPrefix) {
    if (stripped.length < 1 || stripped.length > 10) {
      throw new Error("DIGIPIN length must be between 1 and 10.");
    }
  } else if (stripped.length !== 10) {
    throw new Error("Full DIGIPIN must be 10 characters.");
  }
  for (const ch of stripped) {
    if (!DIGIPIN_CHAR_MAP[ch]) {
      throw new Error(`Invalid DIGIPIN character: ${ch}`);
    }
  }
  return stripped;
}

export function isValidDigipin(code, allowPrefix = true) {
  try {
    normalizeDigipin(code, allowPrefix);
    return true;
  } catch {
    return false;
  }
}

export function formatDigipinDisplay(code) {
  const cleaned = normalizeDigipin(code, true);
  if (cleaned.length <= 3) return cleaned;
  if (cleaned.length <= 7) return `${cleaned.slice(0, 3)} ${cleaned.slice(3)}`;
  return `${cleaned.slice(0, 3)} ${cleaned.slice(3, 7)} ${cleaned.slice(7)}`;
}

export function encodeDigipin(lat, lon, level = 10) {
  const lvl = Number(level);
  if (lvl < 1 || lvl > 10) throw new Error("DIGIPIN level must be 1..10.");
  if (!inDigipinBounds(lat, lon)) return null;

  const latNum = Number(lat);
  const lonNum = Number(lon);
  let minLat = DIGIPIN_BOUNDS.minLat;
  let maxLat = DIGIPIN_BOUNDS.maxLat;
  let minLon = DIGIPIN_BOUNDS.minLon;
  let maxLon = DIGIPIN_BOUNDS.maxLon;
  let out = "";

  for (let i = 0; i < lvl; i += 1) {
    const latDiv = (maxLat - minLat) / 4.0;
    const lonDiv = (maxLon - minLon) / 4.0;
    let row = 3 - Math.floor((latNum - minLat) / latDiv);
    let col = Math.floor((lonNum - minLon) / lonDiv);
    row = Math.max(0, Math.min(row, 3));
    col = Math.max(0, Math.min(col, 3));
    out += DIGIPIN_GRID[row][col];

    const nextMaxLat = minLat + latDiv * (4 - row);
    const nextMinLat = minLat + latDiv * (3 - row);
    const nextMinLon = minLon + lonDiv * col;
    const nextMaxLon = nextMinLon + lonDiv;

    minLat = nextMinLat;
    maxLat = nextMaxLat;
    minLon = nextMinLon;
    maxLon = nextMaxLon;
  }
  return out;
}

export function encodeDigipinResolutions(lat, lon) {
  const full = encodeDigipin(lat, lon, 10);
  if (!full) return null;
  const out = {};
  for (let lvl = 1; lvl <= 10; lvl += 1) {
    out[String(lvl)] = full.slice(0, lvl);
  }
  return out;
}

export function decodeDigipin(code) {
  const cleaned = normalizeDigipin(code, true);
  let minLat = DIGIPIN_BOUNDS.minLat;
  let maxLat = DIGIPIN_BOUNDS.maxLat;
  let minLon = DIGIPIN_BOUNDS.minLon;
  let maxLon = DIGIPIN_BOUNDS.maxLon;

  for (const ch of cleaned) {
    const [ri, ci] = DIGIPIN_CHAR_MAP[ch];
    const latDiv = (maxLat - minLat) / 4.0;
    const lonDiv = (maxLon - minLon) / 4.0;

    const lat1 = maxLat - latDiv * (ri + 1);
    const lat2 = maxLat - latDiv * ri;
    const lon1 = minLon + lonDiv * ci;
    const lon2 = minLon + lonDiv * (ci + 1);

    minLat = lat1;
    maxLat = lat2;
    minLon = lon1;
    maxLon = lon2;
  }

  return {
    code: cleaned,
    display: formatDigipinDisplay(cleaned),
    level: cleaned.length,
    south: minLat,
    west: minLon,
    north: maxLat,
    east: maxLon,
    latitudeCenter: (minLat + maxLat) * 0.5,
    longitudeCenter: (minLon + maxLon) * 0.5,
    bbox: [minLon, minLat, maxLon, maxLat],
  };
}

export function commonEnclosingDigipin(minLat, minLon, maxLat, maxLon) {
  if (!inDigipinBounds(minLat, minLon) || !inDigipinBounds(maxLat, maxLon)) {
    return null;
  }
  const sw = encodeDigipin(minLat, minLon, 10);
  const ne = encodeDigipin(maxLat, maxLon, 10);
  if (!sw || !ne) return null;
  let prefix = "";
  for (let i = 0; i < 10; i += 1) {
    if (sw[i] === ne[i]) prefix += sw[i];
    else break;
  }
  return prefix || null;
}

// ---------------------------------------------------------------------------
// GeoJSON Polygon Anchor & Weighted Multi-Resolution Coverage
// ---------------------------------------------------------------------------

function pointInRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersects =
      ((yi > lat) !== (yj > lat)) &&
      lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-18) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function pointInPolygonCoords(lon, lat, polyCoords) {
  if (!polyCoords?.length) return false;
  if (!pointInRing(lon, lat, polyCoords[0])) return false;
  for (let h = 1; h < polyCoords.length; h += 1) {
    if (pointInRing(lon, lat, polyCoords[h])) return false;
  }
  return true;
}

function pointInGeoJson(lon, lat, geom) {
  if (!geom) return false;
  if (geom.type === "Polygon") {
    return pointInPolygonCoords(lon, lat, geom.coordinates);
  }
  if (geom.type === "MultiPolygon") {
    return (geom.coordinates || []).some((poly) =>
      pointInPolygonCoords(lon, lat, poly)
    );
  }
  return false;
}

function unwrapGeometry(geometryOrFeature) {
  if (!geometryOrFeature) return null;
  if (geometryOrFeature.type === "Feature") return geometryOrFeature.geometry || null;
  return geometryOrFeature;
}

export function extractGeometryAnchorAndBounds(geometryOrFeature) {
  const geom = unwrapGeometry(geometryOrFeature);
  if (!geom || !geom.coordinates) return null;

  if (geom.type === "Point") {
    const [lon, lat] = geom.coordinates;
    return {
      latitude: Number(lat),
      longitude: Number(lon),
      bbox: [Number(lon), Number(lat), Number(lon), Number(lat)],
      areaHa: 0,
    };
  }

  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  let sumLon = 0;
  let sumLat = 0;
  let count = 0;

  const visitRing = (ring) => {
    for (const pt of ring) {
      const lon = Number(pt[0]);
      const lat = Number(pt[1]);
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      sumLon += lon;
      sumLat += lat;
      count += 1;
    }
  };

  if (geom.type === "Polygon") {
    (geom.coordinates || []).forEach(visitRing);
  } else if (geom.type === "MultiPolygon") {
    (geom.coordinates || []).forEach((poly) => (poly || []).forEach(visitRing));
  }

  if (!Number.isFinite(minLon) || count === 0) return null;

  let anchorLat = (minLat + maxLat) * 0.5;
  let anchorLon = (minLon + maxLon) * 0.5;

  if (!pointInGeoJson(anchorLon, anchorLat, geom)) {
    const avgLat = sumLat / count;
    const avgLon = sumLon / count;
    if (pointInGeoJson(avgLon, avgLat, geom)) {
      anchorLat = avgLat;
      anchorLon = avgLon;
    } else {
      // Sample an 8x8 interior grid to find an interior point for concave shapes.
      let found = false;
      for (let i = 1; i <= 7 && !found; i += 1) {
        const candLat = minLat + ((maxLat - minLat) * i) / 8;
        for (let j = 1; j <= 7 && !found; j += 1) {
          const candLon = minLon + ((maxLon - minLon) * j) / 8;
          if (pointInGeoJson(candLon, candLat, geom)) {
            anchorLat = candLat;
            anchorLon = candLon;
            found = true;
          }
        }
      }
    }
  }

  const cosLat = Math.max(Math.cos((Math.abs(anchorLat) * Math.PI) / 180.0), 1e-6);
  const bboxAreaHa =
    ((maxLat - minLat) * METERS_PER_DEG_LAT * ((maxLon - minLon) * METERS_PER_DEG_LAT * cosLat)) /
    10000.0;

  return {
    latitude: anchorLat,
    longitude: anchorLon,
    bbox: [minLon, minLat, maxLon, maxLat],
    areaHa: bboxAreaHa,
  };
}

function naturalResolutionsForAreaHa(areaHa) {
  if (areaHa < 0.1) return { olcCoarse: 10, digipinCoarse: 9 };
  if (areaHa < 15) return { olcCoarse: 8, digipinCoarse: 7 };
  if (areaHa < 400) return { olcCoarse: 6, digipinCoarse: 6 };
  if (areaHa < 3000) return { olcCoarse: 6, digipinCoarse: 5 };
  if (areaHa < 200000) return { olcCoarse: 4, digipinCoarse: 4 };
  return { olcCoarse: 4, digipinCoarse: 3 };
}

export function coverGeoJsonPolygon(
  geometryOrFeature,
  { scheme = "digipin", resolution = null, maxCells = 16 } = {}
) {
  const geom = unwrapGeometry(geometryOrFeature);
  const info = extractGeometryAnchorAndBounds(geom);
  if (!info || !geom || geom.type === "Point") {
    return { scheme, resolution, totalIntersectingCells: 0, cells: [] };
  }

  const [minLon, minLat, maxLon, maxLat] = info.bbox;
  const nat = naturalResolutionsForAreaHa(info.areaHa);
  const res =
    resolution != null
      ? Number(resolution)
      : scheme === "digipin"
      ? nat.digipinCoarse
      : nat.olcCoarse;

  const candidates = [];
  if (scheme === "digipin") {
    const step = 36.0 / Math.pow(4, res);
    const nGrid = Math.pow(4, res);
    const clipMinLat = Math.max(minLat, DIGIPIN_BOUNDS.minLat);
    const clipMaxLat = Math.min(maxLat, DIGIPIN_BOUNDS.maxLat);
    const clipMinLon = Math.max(minLon, DIGIPIN_BOUNDS.minLon);
    const clipMaxLon = Math.min(maxLon, DIGIPIN_BOUNDS.maxLon);
    if (clipMinLat < clipMaxLat && clipMinLon < clipMaxLon) {
      const liMin = Math.max(0, Math.min(nGrid - 1, Math.floor((clipMinLat - DIGIPIN_BOUNDS.minLat) / step)));
      const liMax = Math.max(0, Math.min(nGrid - 1, Math.floor((clipMaxLat - DIGIPIN_BOUNDS.minLat - 1e-12) / step)));
      const ljMin = Math.max(0, Math.min(nGrid - 1, Math.floor((clipMinLon - DIGIPIN_BOUNDS.minLon) / step)));
      const ljMax = Math.max(0, Math.min(nGrid - 1, Math.floor((clipMaxLon - DIGIPIN_BOUNDS.minLon - 1e-12) / step)));
      if ((liMax - liMin + 1) * (ljMax - ljMin + 1) <= 1024) {
        for (let li = liMin; li <= liMax; li += 1) {
          const south = DIGIPIN_BOUNDS.minLat + li * step;
          const north = south + step;
          for (let lj = ljMin; lj <= ljMax; lj += 1) {
            const west = DIGIPIN_BOUNDS.minLon + lj * step;
            const east = west + step;
            const code = encodeDigipin((south + north) * 0.5, (west + east) * 0.5, res);
            if (code) {
              candidates.push({
                code,
                display: formatDigipinDisplay(code),
                south,
                west,
                north,
                east,
              });
            }
          }
        }
      }
    }
  } else {
    const [latStep, lonStep] = olcPrecisionByLength(res);
    const nLat = Math.round(180.0 / latStep);
    const nLon = Math.round(360.0 / lonStep);
    const liMin = Math.max(0, Math.min(nLat - 1, Math.floor((minLat + 90.0) / latStep)));
    const liMax = Math.max(0, Math.min(nLat - 1, Math.floor((maxLat + 90.0 - 1e-12) / latStep)));
    const ljMin = Math.max(0, Math.min(nLon - 1, Math.floor((minLon + 180.0) / lonStep)));
    const ljMax = Math.max(0, Math.min(nLon - 1, Math.floor((maxLon + 180.0 - 1e-12) / lonStep)));
    if ((liMax - liMin + 1) * (ljMax - ljMin + 1) <= 1024) {
      for (let li = liMin; li <= liMax; li += 1) {
        const south = -90.0 + li * latStep;
        const north = Math.min(90.0, south + latStep);
        for (let lj = ljMin; lj <= ljMax; lj += 1) {
          const west = -180.0 + lj * lonStep;
          const east = Math.min(180.0, west + lonStep);
          const code = encodeOlc((south + north) * 0.5, (west + east) * 0.5, res);
          candidates.push({ code, display: code, south, west, north, east });
        }
      }
    }
  }

  // Estimate cell overlap cleanly via 4x4 stratified sub-samples inside each cell.
  const scored = [];
  let totalHits = 0;
  for (const cand of candidates) {
    let hits = 0;
    for (let r = 0; r < 4; r += 1) {
      const sLat = cand.south + ((r + 0.5) / 4.0) * (cand.north - cand.south);
      for (let c = 0; c < 4; c += 1) {
        const sLon = cand.west + ((c + 0.5) / 4.0) * (cand.east - cand.west);
        if (pointInGeoJson(sLon, sLat, geom)) hits += 1;
      }
    }
    const containsAnchor =
      info.latitude >= cand.south &&
      info.latitude <= cand.north &&
      info.longitude >= cand.west &&
      info.longitude <= cand.east;
    if (hits === 0 && !containsAnchor) continue;
    const effHits = Math.max(hits, 0.25);
    totalHits += effHits;
    scored.push({
      ...cand,
      resolution: res,
      cellFill: Number((hits / 16.0).toFixed(4)),
      _hits: effHits,
      containsAnchor,
    });
  }

  if (totalHits <= 0) {
    return { scheme, resolution: res, totalIntersectingCells: 0, cells: [] };
  }

  const normalized = scored
    .map((item) => ({
      code: item.code,
      display: item.display,
      resolution: item.resolution,
      weight: Number((item._hits / totalHits).toFixed(6)),
      cellFill: item.cellFill,
      containsAnchor: item.containsAnchor,
      bbox: [item.west, item.south, item.east, item.north],
    }))
    .sort((a, b) => {
      if (b.weight !== a.weight) return b.weight - a.weight;
      if (b.cellFill !== a.cellFill) return b.cellFill - a.cellFill;
      if (Number(b.containsAnchor) !== Number(a.containsAnchor)) {
        return Number(b.containsAnchor) - Number(a.containsAnchor);
      }
      return a.code.localeCompare(b.code);
    });

  let cum = 0;
  const limited = normalized.slice(0, maxCells).map((c) => {
    cum = Math.min(1.0, cum + c.weight);
    return { ...c, cumulativeWeight: Number(cum.toFixed(6)) };
  });

  return {
    scheme,
    resolution: res,
    totalIntersectingCells: normalized.length,
    cells: limited,
  };
}

// ---------------------------------------------------------------------------
// Extended Coordinate Parsers (DMS, geo: URI, Google Maps URLs, Swap Check)
// ---------------------------------------------------------------------------

const DMS_COMP_RE =
  /([NSEW])?\s*([+-]?\d+(?:\.\d+)?)\s*(?:°|deg|d)\s*(?:(\d+(?:\.\d+)?)\s*(?:'|′|’|m)\s*(?:(\d+(?:\.\d+)?)\s*(?:"|″|”|s)\s*)?)?([NSEW])?/gi;

export function parseDmsCoordinates(input) {
  if (typeof input !== "string" || !input.trim()) return null;
  const normalized = translateIndicDigits(input);
  const matches = [...normalized.matchAll(DMS_COMP_RE)];
  if (matches.length !== 2) return null;

  const remainder = normalized.replace(DMS_COMP_RE, "").replace(/[\s,;]+/g, "");
  if (remainder.length > 0) return null;

  const hasDecimalMinutes =
    Boolean(matches[0][3]?.includes(".") && !matches[0][4]) ||
    Boolean(matches[1][3]?.includes(".") && !matches[1][4]);

  const parsePart = (m) => {
    const hemi = (m[1] || m[5] || "").toUpperCase();
    const deg = Number(m[2]);
    const min = m[3] != null ? Number(m[3]) : 0;
    const sec = m[4] != null ? Number(m[4]) : 0;
    if (!Number.isFinite(deg) || !Number.isFinite(min) || !Number.isFinite(sec)) {
      return null;
    }
    if (min < 0 || min >= 60 || sec < 0 || sec >= 60) return null;
    let dec = Math.abs(deg) + min / 60 + sec / 3600;
    if (deg < 0 || hemi === "S" || hemi === "W") dec = -dec;
    return { dec, hemi };
  };

  const p1 = parsePart(matches[0]);
  const p2 = parsePart(matches[1]);
  if (!p1 || !p2) return null;

  let lat;
  let lon;
  if (p1.hemi === "E" || p1.hemi === "W" || p2.hemi === "N" || p2.hemi === "S") {
    lon = p1.dec;
    lat = p2.dec;
  } else {
    lat = p1.dec;
    lon = p2.dec;
  }

  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return { latitude: lat, longitude: lon, isDdm: hasDecimalMinutes };
}

function isInsideIndiaLatRange(v) {
  return v >= INDIA_BOUNDS.minLat && v <= INDIA_BOUNDS.maxLat;
}

function isInsideIndiaLonRange(v) {
  return v >= INDIA_BOUNDS.minLon && v <= INDIA_BOUNDS.maxLon;
}

// ---------------------------------------------------------------------------
// Human-Readable Bundle, Entity Handles, & Search Bar Parser
// ---------------------------------------------------------------------------

export function buildCoreStackCode(olcCode, entityType = "point", entityId = null) {
  const key = String(entityType || "point").trim().toLowerCase();
  const prefix = ENTITY_PREFIX_MAP[key] || "CS-PT";
  if (entityId !== null && entityId !== undefined && String(entityId).trim()) {
    const cleanId = String(entityId).trim().replace(/\s+/g, "_");
    return `${prefix}:${cleanId}@${olcCode}`;
  }
  return `${prefix}@${olcCode}`;
}

export function buildLocationCodeBundle({
  latitude = null,
  longitude = null,
  geometry = null,
  entityType = null,
  entityId = null,
  entityName = null,
  state = null,
  district = null,
  tehsil = null,
  village = null,
  refLat = null,
  refLon = null,
} = {}) {
  let lat = latitude != null ? Number(latitude) : null;
  let lon = longitude != null ? Number(longitude) : null;
  let geomInfo = null;
  if (geometry) {
    geomInfo = extractGeometryAnchorAndBounds(geometry);
    if (geomInfo && (lat == null || lon == null || !Number.isFinite(lat) || !Number.isFinite(lon))) {
      lat = geomInfo.latitude;
      lon = geomInfo.longitude;
    }
  }
  if (lat == null || lon == null || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    return null;
  }

  const olc = encodeOlc(lat, lon, 10);
  const olcPrecise = encodeOlc(lat, lon, 11);
  const placeParts = [tehsil || district, state].filter(Boolean);
  const localityLabel = placeParts.join(", ");

  const shortOlc =
    refLat != null && refLon != null && localityLabel
      ? shortenOlc(olc, refLat, refLon, 4)
      : olc;
  const olcLocality =
    shortOlc !== olc && localityLabel ? `${shortOlc}, ${localityLabel}` : olc;

  const digipin = encodeDigipin(lat, lon, 10);
  const digipinDisplay = digipin ? formatDigipinDisplay(digipin) : null;
  const coreStackCode = buildCoreStackCode(olc, entityType || "point", entityId);

  const labelParts = [village, tehsil, district, state].filter(Boolean);
  const codeTail = digipinDisplay ? `${olcLocality} · DIGIPIN ${digipinDisplay}` : olcLocality;
  const entityPrefix = entityName
    ? String(entityName).trim()
    : entityType && entityId != null
    ? `${String(entityType).toUpperCase()} ${entityId}`
    : "";
  const humanPhrase = [entityPrefix, labelParts.join(", ")].filter(Boolean).join(" · ");

  const bundle = {
    latitude: Number(lat.toFixed(6)),
    longitude: Number(lon.toFixed(6)),
    olc,
    olcPrecise,
    olcShort: shortOlc,
    olcLocality,
    digipin,
    digipinDisplay,
    coreStackCode,
    humanPhrase: humanPhrase ? `${humanPhrase} (${codeTail})` : codeTail,
    olcResolutions: encodeOlcResolutions(lat, lon),
    digipinResolutions: encodeDigipinResolutions(lat, lon),
    links: {
      geoUri: `geo:${lat.toFixed(6)},${lon.toFixed(6)}`,
      osmUrl: `https://www.openstreetmap.org/?mlat=${lat.toFixed(6)}&mlon=${lon.toFixed(6)}#map=17/${lat.toFixed(6)}/${lon.toFixed(6)}`,
      plusCodesUrl: `https://plus.codes/${olc}`,
    },
  };

  if (geomInfo && geomInfo.areaHa > 0) {
    const [w, s, e, n] = geomInfo.bbox;
    bundle.enclosing = {
      olc: commonEnclosingOlc(s, w, n, e),
      digipin: commonEnclosingDigipin(s, w, n, e),
    };
    bundle.naturalCoverage = {
      digipin: coverGeoJsonPolygon(geometry, { scheme: "digipin", maxCells: 12 }),
      olc: coverGeoJsonPolygon(geometry, { scheme: "olc", maxCells: 12 }),
    };
  }
  return bundle;
}

export function parseLocationSearchInput(
  rawInput,
  localityResolver = null,
  options = {}
) {
  if (typeof rawInput !== "string" || !rawInput.trim()) return null;
  const original = rawInput.trim();
  const baseTrace = [];

  // Normalize Indic digits first (so "८१४१०१", "२४.२८, ८७.२५", "५ km north of ..." work seamlessly)
  const digitsNormalized = translateIndicDigits(original);
  const hadIndicDigits = digitsNormalized !== original;
  if (hadIndicDigits) {
    baseTrace.push(`Indic digits → ${digitsNormalized}`);
  }

  let entityType = null;
  let entityId = null;
  let candidate = digitsNormalized;

  const csMatch = candidate.match(CS_HANDLE_RE);
  if (csMatch) {
    const prefix = csMatch[1].toUpperCase();
    entityType = PREFIX_TO_ENTITY_TYPE[prefix] || prefix.toLowerCase().replace("cs-", "");
    entityId = csMatch[2] || null;
    candidate = csMatch[3].trim();
    baseTrace.push(`CoRE Stack handle ${prefix}${entityId ? `:${entityId}` : ""}`);
  }

  const withTrace = (obj, extra = []) => {
    const trace = [...baseTrace, ...extra].filter(Boolean);
    return trace.length ? { ...obj, parseTrace: trace } : obj;
  };

  // 0a. CS-TYPE:id without @location tail
  if (!csMatch) {
    const csIdOnly = candidate.match(CS_ID_ONLY_RE);
    if (csIdOnly) {
      const prefix = csIdOnly[1].toUpperCase();
      const mappedType = PREFIX_TO_ENTITY_TYPE[prefix] || prefix.toLowerCase().replace("cs-", "");
      return withTrace(
        {
          scheme: "entity_id",
          canonicalCode: `${prefix}:${csIdOnly[2]}`,
          displayCode: `${prefix}:${csIdOnly[2]}`,
          identifier: csIdOnly[2],
          entityType: mappedType,
          entityId: csIdOnly[2],
          latitude: null,
          longitude: null,
          bbox: null,
          isCoarse: false,
          resolution: null,
          localityHint: null,
        },
        [`Entity ID ${prefix}:${csIdOnly[2]}`]
      );
    }
  }

  // 0b. geo:lat,lon URI
  const geoMatch = candidate.match(GEO_URI_RE);
  if (geoMatch) {
    const lat = Number(geoMatch[1]);
    const lon = Number(geoMatch[2]);
    if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
      let zoom = null;
      if (geoMatch[3]) {
        const qp = new URLSearchParams(geoMatch[3]);
        const zVal = Number(qp.get("z"));
        if (Number.isFinite(zVal) && zVal >= 0 && zVal <= 22) zoom = zVal;
      }
      const olc = encodeOlc(lat, lon, 10);
      return withTrace(
        {
          scheme: "latlon",
          sourceFormat: "geo_uri",
          canonicalCode: olc,
          displayCode: `${lat.toFixed(5)}, ${lon.toFixed(5)}`,
          latitude: lat,
          longitude: lon,
          ...(zoom !== null ? { zoom } : {}),
          bbox: [lon, lat, lon, lat],
          isCoarse: false,
          resolution: null,
          entityType,
          entityId,
          localityHint: null,
        },
        [`geo: URI → ${lat.toFixed(4)}, ${lon.toFixed(4)}`]
      );
    }
  }

  // 0c. OpenStreetMap URLs (?mlat=...&mlon=... or ?lat=...&lon=... or #map=z/lat/lon)
  if (OSM_URL_HOST_RE.test(candidate)) {
    let lat = null;
    let lon = null;
    let zoom = null;
    try {
      const parsedUrl = new URL(candidate);
      const qMlat = parsedUrl.searchParams.get("mlat");
      const qMlon = parsedUrl.searchParams.get("mlon");
      const qLat = parsedUrl.searchParams.get("lat");
      const qLon = parsedUrl.searchParams.get("lon");
      if (qMlat !== null && qMlon !== null) {
        lat = Number(qMlat);
        lon = Number(qMlon);
      } else if (qLat !== null && qLon !== null) {
        lat = Number(qLat);
        lon = Number(qLon);
      }
      const hashMatch = parsedUrl.hash.match(OSM_HASH_MAP_RE);
      if (hashMatch) {
        zoom = Number(hashMatch[1]);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
          lat = Number(hashMatch[2]);
          lon = Number(hashMatch[3]);
        }
      }
    } catch {
      const hashMatch = candidate.match(OSM_HASH_MAP_RE);
      if (hashMatch) {
        zoom = Number(hashMatch[1]);
        lat = Number(hashMatch[2]);
        lon = Number(hashMatch[3]);
      }
    }
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lon) &&
      lat >= -90 &&
      lat <= 90 &&
      lon >= -180 &&
      lon <= 180
    ) {
      const olc = encodeOlc(lat, lon, 10);
      return withTrace(
        {
          scheme: "latlon",
          sourceFormat: "osm_url",
          canonicalCode: olc,
          displayCode: `${lat.toFixed(5)}, ${lon.toFixed(5)}`,
          latitude: lat,
          longitude: lon,
          ...(Number.isFinite(zoom) ? { zoom } : {}),
          bbox: [lon, lat, lon, lat],
          isCoarse: false,
          resolution: null,
          entityType,
          entityId,
          localityHint: null,
        },
        [`OpenStreetMap URL → ${lat.toFixed(4)}, ${lon.toFixed(4)}`]
      );
    }
  }

  // 0d. Google Maps @lat,lon or ?q=lat,lon / ll=lat,lon URLs
  const gmAtMatch = candidate.match(GMAPS_AT_RE);
  const gmQueryMatch = !gmAtMatch ? candidate.match(GMAPS_QUERY_RE) : null;
  const gmMatch = gmAtMatch || gmQueryMatch;
  if (gmMatch) {
    const lat = Number(gmMatch[1]);
    const lon = Number(gmMatch[2]);
    const zVal = gmAtMatch && gmAtMatch[3] ? Number(gmAtMatch[3]) : null;
    if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
      const olc = encodeOlc(lat, lon, 10);
      return withTrace(
        {
          scheme: "latlon",
          sourceFormat: "gmaps",
          canonicalCode: olc,
          displayCode: `${lat.toFixed(5)}, ${lon.toFixed(5)}`,
          latitude: lat,
          longitude: lon,
          ...(Number.isFinite(zVal) ? { zoom: zVal } : {}),
          bbox: [lon, lat, lon, lat],
          isCoarse: false,
          resolution: null,
          entityType,
          entityId,
          localityHint: null,
        },
        [`Google Maps URL → ${lat.toFixed(4)}, ${lon.toFixed(4)}`]
      );
    }
  }

  // 0e. WhatsApp / Google Maps short URLs without embedded coordinates
  if (GMAPS_SHORT_URL_RE.test(candidate)) {
    return withTrace(
      {
        scheme: "short_url_hint",
        sourceFormat: "gmaps_short_url",
        canonicalCode: original,
        displayCode: "Short Maps link (expand first)",
        warning:
          "Shortened Maps links (maps.app.goo.gl) cannot be expanded offline. Open the link and paste the full URL, coordinates, or Plus Code.",
        latitude: null,
        longitude: null,
        bbox: null,
        isCoarse: false,
        resolution: null,
        entityType,
        entityId,
        localityHint: null,
      },
      ["Short Maps link — cannot expand offline"]
    );
  }

  // 0f. DMS & DDM coordinates (e.g. 24°16'48"N 87°15'00"E or 24° 16.98' N, 87° 15.08' E)
  const dms = parseDmsCoordinates(candidate);
  if (dms) {
    const olc = encodeOlc(dms.latitude, dms.longitude, 10);
    const fmt = dms.isDdm ? "ddm" : "dms";
    return withTrace(
      {
        scheme: "latlon",
        sourceFormat: fmt,
        canonicalCode: olc,
        displayCode: `${dms.latitude.toFixed(5)}, ${dms.longitude.toFixed(5)}`,
        latitude: dms.latitude,
        longitude: dms.longitude,
        bbox: [dms.longitude, dms.latitude, dms.longitude, dms.latitude],
        isCoarse: false,
        resolution: null,
        entityType,
        entityId,
        localityHint: null,
      },
      [`${fmt.toUpperCase()} → ${dms.latitude.toFixed(4)}, ${dms.longitude.toFixed(4)}`]
    );
  }

  // 0g. SHRID2 identifier (e.g. 10-056-00412-245101)
  const shridMatch = candidate.match(SHRID2_RE);
  if (shridMatch) {
    const shrid = shridMatch[1];
    return withTrace(
      {
        scheme: "shrid2",
        canonicalCode: shrid,
        displayCode: `SHRID2 ${shrid}`,
        identifier: shrid,
        shrid2: shrid,
        entityType: entityType || "village",
        entityId: shrid,
        latitude: null,
        longitude: null,
        bbox: null,
        isCoarse: false,
        resolution: null,
        localityHint: null,
      },
      [`SHRID2 ${shrid}`]
    );
  }

  // 0h. Prefixed entity IDs (mws:, vil:, gp:, wb:)
  const prefMatch = candidate.match(PREFIXED_ENTITY_RE);
  if (prefMatch) {
    const rawPref = prefMatch[1].toLowerCase();
    const idVal = prefMatch[2].trim();
    const mappedType =
      rawPref === "mws"
        ? "mws"
        : rawPref === "gp"
          ? "gram_panchayat"
          : rawPref === "wb" || rawPref === "waterbody"
            ? "waterbody"
            : "village";
    return withTrace(
      {
        scheme: "entity_id",
        prefix: rawPref,
        canonicalCode: `${rawPref}:${idVal}`,
        displayCode: `${rawPref.toUpperCase()}: ${idVal}`,
        identifier: idVal,
        entityType: entityType || mappedType,
        entityId: idVal,
        latitude: null,
        longitude: null,
        bbox: null,
        isCoarse: false,
        resolution: null,
        localityHint: null,
      },
      [`Prefixed ${mappedType} ID`]
    );
  }

  // 0i. 6-digit Indian PIN code (incl. spaced/hyphenated "814 141", "110-001", "PIN: 814 141")
  // Checked BEFORE DIGIPIN unless "DIGIPIN " prefix is explicit
  if (!DIGIPIN_LABEL_RE.test(candidate)) {
    const pinMatch = candidate.match(PIN_CODE_RE);
    if (pinMatch) {
      const pin = `${pinMatch[1]}${pinMatch[2]}`;
      return withTrace(
        {
          scheme: "pincode",
          pincode: pin,
          canonicalCode: pin,
          displayCode: `PIN ${pin}`,
          identifier: pin,
          entityType: "pincode",
          entityId: pin,
          latitude: null,
          longitude: null,
          bbox: null,
          isCoarse: true,
          resolution: null,
          localityHint: null,
        },
        [`PIN code ${pin}`]
      );
    }
  }

  // 1a. Labelled lat/lon ("lat 24.28 lon 87.25", "lat: 24.28, lon: 87.25")
  const lblMatch = candidate.match(LAT_LON_LABELLED_RE);
  const lblRevMatch = !lblMatch ? candidate.match(LON_LAT_LABELLED_RE) : null;
  if (lblMatch || lblRevMatch) {
    let lat;
    let lon;
    let hLat;
    let hLon;
    if (lblMatch) {
      lat = Number(lblMatch[1]);
      hLat = (lblMatch[2] || "").toUpperCase();
      lon = Number(lblMatch[3]);
      hLon = (lblMatch[4] || "").toUpperCase();
    } else {
      lon = Number(lblRevMatch[1]);
      hLon = (lblRevMatch[2] || "").toUpperCase();
      lat = Number(lblRevMatch[3]);
      hLat = (lblRevMatch[4] || "").toUpperCase();
    }
    if (hLat === "S") lat = -Math.abs(lat);
    if (hLon === "W") lon = -Math.abs(lon);
    if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
      const olc = encodeOlc(lat, lon, 10);
      return withTrace(
        {
          scheme: "latlon",
          sourceFormat: "labelled_latlon",
          canonicalCode: olc,
          displayCode: `${lat.toFixed(5)}, ${lon.toFixed(5)}`,
          latitude: lat,
          longitude: lon,
          bbox: [lon, lat, lon, lat],
          isCoarse: false,
          resolution: null,
          entityType,
          entityId,
          localityHint: null,
        },
        [`Labelled coords → ${lat.toFixed(4)}, ${lon.toFixed(4)}`]
      );
    }
  }

  // 1b. Plain or cardinal-prefixed/suffixed "lat, lon" (with India lon/lat swap detection)
  const llMatch = candidate.match(LAT_LON_RE);
  if (llMatch) {
    const h1 = (llMatch[1] || llMatch[4] || "").toUpperCase();
    let val1 = Number(llMatch[2] ?? llMatch[3]);
    const h2 = (llMatch[5] || llMatch[8] || "").toUpperCase();
    let val2 = Number(llMatch[6] ?? llMatch[7]);

    if (h1 === "S" || h1 === "W") val1 = -Math.abs(val1);
    if (h2 === "S" || h2 === "W") val2 = -Math.abs(val2);

    let lat = val1;
    let lon = val2;
    let swappedLonLat = false;

    if (h1 === "E" || h1 === "W" || h2 === "N" || h2 === "S") {
      lon = val1;
      lat = val2;
      swappedLonLat = true;
    } else if (
      !h1 &&
      !h2 &&
      options.indiaSwap !== false &&
      isInsideIndiaLonRange(val1) &&
      isInsideIndiaLatRange(val2)
    ) {
      lat = val2;
      lon = val1;
      swappedLonLat = true;
    }

    if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
      const olc = encodeOlc(lat, lon, 10);
      return withTrace(
        {
          scheme: "latlon",
          ...(swappedLonLat ? { swappedLonLat: true } : {}),
          canonicalCode: olc,
          displayCode: `${lat.toFixed(5)}, ${lon.toFixed(5)}`,
          latitude: lat,
          longitude: lon,
          bbox: [lon, lat, lon, lat],
          isCoarse: false,
          resolution: null,
          entityType,
          entityId,
          localityHint: null,
        },
        swappedLonLat
          ? [`Swapped India lon/lat → ${lat.toFixed(4)}, ${lon.toFixed(4)}`]
          : hadIndicDigits
            ? []
            : [`WGS84 coords → ${lat.toFixed(4)}, ${lon.toFixed(4)}`]
      );
    }
  }

  // 2. Full OLC
  const fullMatch = candidate.match(FULL_OLC_PHRASE_RE);
  if (fullMatch && isFullOlc(fullMatch[1])) {
    const area = decodeOlc(fullMatch[1]);
    return withTrace(
      {
        scheme: "olc",
        canonicalCode: area.code,
        displayCode: area.code,
        latitude: area.latitudeCenter,
        longitude: area.longitudeCenter,
        bbox: area.bbox,
        isCoarse: area.codeLength <= 8,
        resolution: area.codeLength,
        entityType,
        entityId,
        localityHint: (fullMatch[2] || "").trim() || null,
      },
      [`Decoded Plus Code ${area.code}`]
    );
  }

  // 3. Short OLC + locality OR viewport referenceCenter recovery
  const shortMatch = candidate.match(SHORT_OLC_PHRASE_RE);
  if (shortMatch && isShortOlc(shortMatch[1])) {
    const shortToken = normalizeOlc(shortMatch[1]);
    const locality = (shortMatch[2] || "").trim() || null;

    if (locality && typeof localityResolver === "function") {
      const ref = localityResolver(locality);
      if (ref && Number.isFinite(ref.latitude) && Number.isFinite(ref.longitude)) {
        const recovered = recoverNearestOlc(shortToken, ref.latitude, ref.longitude);
        const area = decodeOlc(recovered);
        return withTrace(
          {
            scheme: "olc",
            canonicalCode: area.code,
            displayCode: `${shortToken}, ${ref.label || locality}`,
            latitude: area.latitudeCenter,
            longitude: area.longitudeCenter,
            bbox: area.bbox,
            isCoarse: area.codeLength <= 8,
            resolution: area.codeLength,
            entityType,
            entityId,
            localityHint: ref.label || locality,
          },
          [`Short Plus Code recovered near ${ref.label || locality} → ${area.code}`]
        );
      }
    }

    if (!locality && options?.referenceCenter) {
      const refLat = Number(
        options.referenceCenter.lat ?? options.referenceCenter.latitude
      );
      const refLon = Number(
        options.referenceCenter.lon ?? options.referenceCenter.longitude
      );
      if (Number.isFinite(refLat) && Number.isFinite(refLon)) {
        const recovered = recoverNearestOlc(shortToken, refLat, refLon);
        const area = decodeOlc(recovered);
        const refLabel = options.referenceCenter.label || null;
        return withTrace(
          {
            scheme: "olc",
            recoveredFromViewport: true,
            canonicalCode: area.code,
            displayCode: refLabel ? `${shortToken}, ${refLabel}` : `${area.code} (${shortToken})`,
            latitude: area.latitudeCenter,
            longitude: area.longitudeCenter,
            bbox: area.bbox,
            isCoarse: area.codeLength <= 8,
            resolution: area.codeLength,
            entityType,
            entityId,
            localityHint: refLabel,
            referenceCenter: { lat: refLat, lon: refLon },
          },
          [`Recovered from viewport → ${area.code}`]
        );
      }
    }

    return null;
  }

  // 4. DIGIPIN (supports space, hyphen, and dotted formats like "39J.49LL.8T4")
  let dpCand = candidate;
  let dpLocality = null;
  if (candidate.includes(",")) {
    const [head, ...rest] = candidate.split(",");
    if (isValidDigipin(head, true)) {
      dpCand = head.trim();
      dpLocality = rest.join(",").trim() || null;
    }
  }
  const hasExplicitLabel = DIGIPIN_LABEL_RE.test(dpCand);
  const compact = dpCand.replace(DIGIPIN_LABEL_RE, "").replace(/[\s.-]+/g, "").toUpperCase();
  const hasDigit = /\d/.test(compact);
  if (
    isValidDigipin(dpCand, true) &&
    (hasExplicitLabel || compact.length === 10 || (compact.length >= 4 && hasDigit))
  ) {
    const area = decodeDigipin(dpCand);
    return withTrace(
      {
        scheme: "digipin",
        canonicalCode: area.code,
        displayCode: area.display,
        latitude: area.latitudeCenter,
        longitude: area.longitudeCenter,
        bbox: area.bbox,
        isCoarse: area.level <= 8,
        resolution: area.level,
        entityType,
        entityId,
        localityHint: dpLocality,
      },
      [`Decoded DIGIPIN L${area.level} → ${area.latitudeCenter.toFixed(4)}, ${area.longitudeCenter.toFixed(4)}`]
    );
  }

  // 5. Directional geodesic offset ("5 km north of Jamkhed", "10 km NE of Masalia", "3 km east of 39J-49L-L8T4")
  if (!options._inSpatialRecursion) {
    const offsetMatch = candidate.match(DIRECTIONAL_OFFSET_RE);
    if (offsetMatch) {
      const rawVal = Number(offsetMatch[1]);
      const rawUnit = offsetMatch[2].toLowerCase();
      const rawDir = offsetMatch[3].toLowerCase().replace(/\s+/g, " ");
      const anchorQuery = offsetMatch[4].trim();
      const bearingDeg = DIRECTION_BEARINGS[rawDir] ?? DIRECTION_BEARINGS[rawDir.replace(/[\s-]+/g, "")];
      if (Number.isFinite(rawVal) && rawVal > 0 && bearingDeg !== undefined && anchorQuery.length >= 2) {
        let distanceKm = rawVal;
        let distLabel = `${rawVal} km`;
        if (rawUnit.startsWith("mi")) {
          distanceKm = rawVal * 1.609344;
          distLabel = `${rawVal} mi`;
        } else if (rawUnit === "m" || rawUnit.startsWith("met")) {
          distanceKm = rawVal / 1000;
          distLabel = `${rawVal} m`;
        }
        const dirShort = BEARING_SHORT_LABELS[bearingDeg] || rawDir.toUpperCase();

        const parsedAnchor = parseLocationSearchInput(anchorQuery, localityResolver, {
          ...options,
          _inSpatialRecursion: true,
        });
        const resolvedAnchor =
          parsedAnchor && Number.isFinite(parsedAnchor.latitude) && Number.isFinite(parsedAnchor.longitude)
            ? parsedAnchor
            : typeof localityResolver === "function"
              ? localityResolver(anchorQuery)
              : null;

        if (resolvedAnchor && Number.isFinite(resolvedAnchor.latitude) && Number.isFinite(resolvedAnchor.longitude)) {
          const dest = computeDestinationPoint(
            resolvedAnchor.latitude,
            resolvedAnchor.longitude,
            distanceKm,
            bearingDeg
          );
          const anchorLabel = resolvedAnchor.label || resolvedAnchor.displayCode || anchorQuery;
          const olc = encodeOlc(dest.latitude, dest.longitude, 10);
          return withTrace(
            {
              scheme: "directional_offset",
              sourceFormat: "directional_offset",
              canonicalCode: olc,
              displayCode: `${distLabel} ${dirShort} of ${anchorLabel}`,
              distanceKm: Number(distanceKm.toFixed(4)),
              bearingDegrees: bearingDeg,
              compass: dirShort,
              anchorQuery,
              anchorLatitude: resolvedAnchor.latitude,
              anchorLongitude: resolvedAnchor.longitude,
              latitude: dest.latitude,
              longitude: dest.longitude,
              bbox: [dest.longitude, dest.latitude, dest.longitude, dest.latitude],
              isCoarse: false,
              resolution: null,
              entityType,
              entityId,
              localityHint: anchorLabel,
            },
            [
              ...(parsedAnchor?.parseTrace || []),
              `${distLabel} ${dirShort} of ${anchorLabel} → ${dest.latitude.toFixed(4)}, ${dest.longitude.toFixed(4)}`,
            ]
          );
        }

        return withTrace(
          {
            scheme: "directional_offset",
            sourceFormat: "directional_offset",
            canonicalCode: anchorQuery,
            displayCode: `${distLabel} ${dirShort} of ${anchorQuery}`,
            distanceKm: Number(distanceKm.toFixed(4)),
            bearingDegrees: bearingDeg,
            compass: dirShort,
            anchorQuery,
            latitude: null,
            longitude: null,
            bbox: null,
            isCoarse: true,
            resolution: null,
            entityType,
            entityId,
            localityHint: anchorQuery,
          },
          [`${distLabel} ${dirShort} of "${anchorQuery}"`]
        );
      }
    }
  }

  // 6. Inline "<query> near <anchor>" spatial phrase
  if (!options._inSpatialRecursion) {
    const nearMatch = candidate.match(SPATIAL_NEAR_RE);
    if (nearMatch) {
      const targetQuery = nearMatch[1].trim();
      const anchorQuery = nearMatch[2].trim();
      if (targetQuery.length >= 2 && anchorQuery.length >= 2) {
        const parsedAnchor = parseLocationSearchInput(anchorQuery, localityResolver, {
          ...options,
          _inSpatialRecursion: true,
        });
        const resolvedAnchor =
          parsedAnchor && Number.isFinite(parsedAnchor.latitude) && Number.isFinite(parsedAnchor.longitude)
            ? parsedAnchor
            : typeof localityResolver === "function"
              ? localityResolver(anchorQuery)
              : null;
        return withTrace(
          {
            scheme: "spatial_phrase",
            canonicalCode: resolvedAnchor?.canonicalCode || anchorQuery,
            displayCode: `${targetQuery} near ${resolvedAnchor?.label || anchorQuery}`,
            targetQuery,
            anchorQuery,
            latitude: resolvedAnchor?.latitude ?? null,
            longitude: resolvedAnchor?.longitude ?? null,
            bbox: resolvedAnchor?.bbox ?? null,
            isCoarse: true,
            resolution: null,
            entityType,
            entityId,
            localityHint: resolvedAnchor?.label || anchorQuery,
          },
          [`Nearby search near ${resolvedAnchor?.label || anchorQuery}`]
        );
      }
    }
  }

  // 7. Indian postal/revenue address tokens ("Vill. Masalia, Distt. Dumka, JH 814 141")
  const addrTokens = parseIndianAddressTokens(candidate);
  if (addrTokens && addrTokens.hasAddressTokens) {
    const translitCleaned = detectIndicScript(addrTokens.cleanedQuery)
      ? transliterateIndicScript(addrTokens.cleanedQuery)
      : addrTokens.cleanedQuery;
    const scriptName = detectIndicScript(candidate);
    const trace = [];
    if (scriptName) {
      trace.push(`${scriptName} → ${translitCleaned}`);
    }
    trace.push(`Address tokens: ${addrTokens.tokens.join(", ")}`);
    return withTrace(
      {
        scheme: "indian_address",
        sourceFormat: "indian_address",
        canonicalCode: translitCleaned || addrTokens.pincode || original,
        displayCode: translitCleaned || original,
        cleanedQuery: translitCleaned,
        addressTokens: addrTokens,
        pincode: addrTokens.pincode || null,
        latitude: null,
        longitude: null,
        bbox: null,
        isCoarse: true,
        resolution: null,
        entityType: addrTokens.village ? "village" : addrTokens.tehsil ? "tehsil" : addrTokens.district ? "district" : null,
        entityId: null,
        localityHint: translitCleaned || null,
      },
      trace
    );
  }

  // 8. Pure Indic script place query (e.g., "मासलिया, दुमका", "अहमदनगर", "અમદાવાદ", "দার্জিলিং")
  // Note: plain ASCII text like "Mandalgarh" or "MP" still returns null to preserve caller contracts.
  const indicScript = detectIndicScript(candidate);
  if (indicScript) {
    const transliterated = transliterateIndicScript(candidate);
    if (transliterated && transliterated !== candidate) {
      return withTrace(
        {
          scheme: "transliterated_query",
          sourceFormat: "indic_script",
          script: indicScript,
          canonicalCode: transliterated,
          displayCode: transliterated,
          cleanedQuery: transliterated,
          latitude: null,
          longitude: null,
          bbox: null,
          isCoarse: true,
          resolution: null,
          entityType: null,
          entityId: null,
          localityHint: transliterated,
        },
        [`${indicScript} → ${transliterated}`]
      );
    }
  }

  return null;
}
