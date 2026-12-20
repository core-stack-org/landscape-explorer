import {
  AGRO_VIEWS,
  CAMERA_LIMITS,
  EXPLORE_DATA_LAYERS_NONE,
  KYL_OVERLAY_ALIASES,
  KYL_PANEL_VIEWS,
  KYL_TABS,
  PLAN_VIEW_LANGUAGES,
  PLAN_VIEW_TABS,
  PLAN_VIEW_WORK_SUBTABS,
  ROUTES,
  RWB_TYPES,
  RWB_VIEWS,
} from "./schema";
import { adminLabelsFromSelection } from "./locationResolver";
import { parseLocationSearchInput } from "../utils/locationCodes";

// ── Primitive helpers ────────────────────────────────────────────────────────

export function toSearchParams(input) {
  if (input instanceof URLSearchParams) {
    return new URLSearchParams(input.toString());
  }
  if (typeof input === "string") {
    const trimmed = input.trim();
    if (!trimmed) return new URLSearchParams();
    if (/^https?:\/\//i.test(trimmed)) {
      try {
        return new URL(trimmed).searchParams;
      } catch {
        return new URLSearchParams();
      }
    }
    const queryIndex = trimmed.indexOf("?");
    const queryString = queryIndex >= 0 ? trimmed.slice(queryIndex + 1) : trimmed;
    const hashIndex = queryString.indexOf("#");
    return new URLSearchParams(
      hashIndex >= 0 ? queryString.slice(0, hashIndex) : queryString
    );
  }
  if (input && typeof input === "object") {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(input)) {
      if (value !== undefined && value !== null && String(value).trim() !== "") {
        params.set(key, String(value).trim());
      }
    }
    return params;
  }
  return new URLSearchParams();
}

export function cleanString(value) {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

export function parseFiniteNumber(raw, { min = -Infinity, max = Infinity } = {}) {
  const text = cleanString(raw);
  if (!text) return null;
  const num = Number(text);
  if (!Number.isFinite(num)) return null;
  if (num < min || num > max) return null;
  return num;
}

export function roundNumber(value, decimals = 4) {
  if (!Number.isFinite(value)) return null;
  const factor = 10 ** decimals;
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function parseBooleanParam(raw) {
  const text = cleanString(raw).toLowerCase();
  if (!text) return null;
  if (["1", "true", "yes", "on"].includes(text)) return true;
  if (["0", "false", "no", "off"].includes(text)) return false;
  return null;
}

export function parseListParam(raw) {
  const text = cleanString(raw);
  if (!text) return [];
  const seen = new Set();
  const items = [];
  for (const part of text.split(",")) {
    const item = part.trim();
    if (!item || seen.has(item)) continue;
    seen.add(item);
    items.push(item);
  }
  return items;
}

export function formatListParam(items) {
  if (!Array.isArray(items) || items.length === 0) return "";
  const seen = new Set();
  const clean = [];
  for (const raw of items) {
    const item = cleanString(raw);
    if (!item || seen.has(item)) continue;
    seen.add(item);
    clean.push(item);
  }
  return clean.join(",");
}

export function parseEnumParam(raw, allowed, aliases = null) {
  const text = cleanString(raw).toLowerCase();
  if (!text) return null;
  const mapped = aliases && aliases[text] ? aliases[text] : text;
  return allowed.includes(mapped) ? mapped : null;
}

export function parseSafeHttpUrl(raw) {
  const text = cleanString(raw);
  if (!text) return "";
  try {
    const parsed = new URL(text);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return "";
    }
    return parsed.toString();
  } catch {
    return "";
  }
}

export function slugifyFacilitator(name) {
  return cleanString(name)
    .replace(/[().]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
}

export function normalizeGeoLibreLayerSlug(raw) {
  const text = cleanString(raw);
  if (!text) return "";
  return text.startsWith("corestack-") ? text.slice("corestack-".length) : text;
}

// ── Camera & Bounds ──────────────────────────────────────────────────────────

export function parseBboxParam(raw) {
  const text = cleanString(raw);
  if (!text) return null;
  const parts = text.split(",").map((part) => Number(part.trim()));
  if (parts.length !== 4 || !parts.every(Number.isFinite)) return null;
  const [west, south, east, north] = parts;
  if (
    west < CAMERA_LIMITS.minLng ||
    east > CAMERA_LIMITS.maxLng ||
    south < CAMERA_LIMITS.minLat ||
    north > CAMERA_LIMITS.maxLat ||
    west >= east ||
    south >= north
  ) {
    return null;
  }
  return [west, south, east, north];
}

export function parseCameraParams(input) {
  const params = toSearchParams(input);
  const lat = parseFiniteNumber(params.get("lat"), {
    min: CAMERA_LIMITS.minLat,
    max: CAMERA_LIMITS.maxLat,
  });
  const lng = parseFiniteNumber(params.get("lng") ?? params.get("lon"), {
    min: CAMERA_LIMITS.minLng,
    max: CAMERA_LIMITS.maxLng,
  });
  const zoom = parseFiniteNumber(params.get("zoom") ?? params.get("z"), {
    min: CAMERA_LIMITS.minZoom,
    max: CAMERA_LIMITS.maxZoom,
  });
  const bearing = parseFiniteNumber(params.get("bearing"), {
    min: -360,
    max: 360,
  });
  const pitch = parseFiniteNumber(params.get("pitch"), {
    min: CAMERA_LIMITS.minPitch,
    max: CAMERA_LIMITS.maxPitch,
  });
  const bbox = parseBboxParam(params.get("bbox"));

  const hasCenterZoom = lat !== null && lng !== null && zoom !== null;
  if (hasCenterZoom) {
    return {
      mode: "camera",
      lat,
      lng,
      center: [lng, lat],
      zoom,
      bearing: bearing ?? 0,
      pitch: pitch ?? 0,
      bbox,
    };
  }
  if (bbox) {
    return {
      mode: "bbox",
      lat: null,
      lng: null,
      center: null,
      zoom: null,
      bearing: 0,
      pitch: 0,
      bbox,
    };
  }
  return null;
}

export function formatCameraParams(camera) {
  if (!camera) return {};
  if (camera.mode === "bbox" && Array.isArray(camera.bbox) && camera.bbox.length === 4) {
    const rounded = camera.bbox.map((v) =>
      roundNumber(Number(v), CAMERA_LIMITS.coordDecimals)
    );
    if (rounded.every((v) => v !== null)) {
      return { bbox: rounded.join(",") };
    }
    return {};
  }

  const lng =
    camera.lng !== undefined && camera.lng !== null
      ? Number(camera.lng)
      : Array.isArray(camera.center)
        ? Number(camera.center[0])
        : NaN;
  const lat =
    camera.lat !== undefined && camera.lat !== null
      ? Number(camera.lat)
      : Array.isArray(camera.center)
        ? Number(camera.center[1])
        : NaN;
  const zoom = camera.zoom !== undefined && camera.zoom !== null ? Number(camera.zoom) : NaN;

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    !Number.isFinite(zoom) ||
    lat < CAMERA_LIMITS.minLat ||
    lat > CAMERA_LIMITS.maxLat ||
    lng < CAMERA_LIMITS.minLng ||
    lng > CAMERA_LIMITS.maxLng ||
    zoom < CAMERA_LIMITS.minZoom ||
    zoom > CAMERA_LIMITS.maxZoom
  ) {
    return {};
  }

  const out = {
    lat: String(roundNumber(lat, CAMERA_LIMITS.coordDecimals)),
    lng: String(roundNumber(lng, CAMERA_LIMITS.coordDecimals)),
    zoom: String(roundNumber(zoom, CAMERA_LIMITS.zoomDecimals)),
  };

  const bearing = roundNumber(Number(camera.bearing ?? 0), CAMERA_LIMITS.angleDecimals);
  if (bearing !== null && Math.abs(bearing) >= 0.1) {
    out.bearing = String(bearing);
  }
  const pitch = roundNumber(Number(camera.pitch ?? 0), CAMERA_LIMITS.angleDecimals);
  if (pitch !== null && Math.abs(pitch) >= 0.1) {
    out.pitch = String(pitch);
  }
  return out;
}

// ── Admin scope ──────────────────────────────────────────────────────────────

export function parseAdminScopeParams(input) {
  const params = toSearchParams(input);
  return {
    state: cleanString(params.get("state")),
    district: cleanString(params.get("district")),
    tehsil: cleanString(params.get("tehsil") || params.get("block")),
    stateId: cleanString(params.get("stateId")),
    districtId: cleanString(params.get("districtId")),
    blockId: cleanString(params.get("blockId") || params.get("tehsilId")),
  };
}

export function parseSpatialCodeParams(input) {
  const params = toSearchParams(input);
  const code = cleanString(params.get("code"));
  const olc = cleanString(params.get("olc"));
  const digipin = cleanString(params.get("digipin"));
  const q = cleanString(params.get("q"));
  const primaryToken = code || olc || digipin || q;
  const parsedCode = primaryToken ? parseLocationSearchInput(primaryToken) : null;
  return {
    code,
    olc,
    digipin,
    q,
    parsedCode,
  };
}

// ── Route parsers ────────────────────────────────────────────────────────────

export function parseExploreDataDeepLink(input) {
  const params = toSearchParams(input);
  const scope = parseAdminScopeParams(params);
  const spatial = parseSpatialCodeParams(params);
  const hasLayersParam = params.has("layers");
  const rawLayers = cleanString(params.get("layers"));
  let layers = null;

  if (hasLayersParam) {
    if (!rawLayers || rawLayers.toLowerCase() === EXPLORE_DATA_LAYERS_NONE) {
      layers = [];
    } else {
      layers = parseListParam(rawLayers)
        .map(normalizeGeoLibreLayerSlug)
        .filter(Boolean);
    }
  }

  return {
    scope,
    hasExplicitLayers: hasLayersParam,
    layers,
    camera: parseCameraParams(params),
    basemap: parseSafeHttpUrl(params.get("basemap")),
    hover: parseBooleanParam(params.get("hover")),
    ...spatial,
  };
}

export function parseKylDashboardDeepLink(input) {
  const params = toSearchParams(input);
  const scope = parseAdminScopeParams(params);
  const spatial = parseSpatialCodeParams(params);

  const mwsRaw = params.get("mws") || params.get("mwsId") || "";
  const mwsIds = parseListParam(mwsRaw);
  const villageId = cleanString(params.get("village") || params.get("villageId"));
  const waterbodyId = cleanString(
    params.get("waterbody") || params.get("waterbodyId")
  );
  const farmId = cleanString(params.get("farm") || params.get("farmId"));
  const tab = parseEnumParam(params.get("tab"), KYL_TABS);
  const view = parseEnumParam(params.get("view"), KYL_PANEL_VIEWS);
  const rawYear = cleanString(params.get("year"));
  const year = /^\d{2}_\d{2}$/.test(rawYear) ? rawYear : "";
  const layer = cleanString(params.get("layer"));

  const overlaysRaw = parseListParam(params.get("overlays"));
  const overlays = [];
  for (const token of overlaysRaw) {
    const normalized = KYL_OVERLAY_ALIASES[token.toLowerCase()];
    if (normalized && !overlays.includes(normalized)) {
      overlays.push(normalized);
    }
  }

  return {
    scope,
    mwsIds,
    villageId,
    waterbodyId,
    farmId,
    tab,
    view,
    year,
    layer,
    overlays,
    hasExplicitOverlays: params.has("overlays"),
    mwsBoundary: parseBooleanParam(params.get("mwsBoundary")),
    villagesBoundary: parseBooleanParam(params.get("villagesBoundary")),
    camera: parseCameraParams(params),
    ...spatial,
  };
}

export function parseStewardshipDeepLink(input) {
  const params = toSearchParams(input);
  const rawView = cleanString(params.get("view")).toLowerCase();
  const view =
    rawView === "steward" || rawView === "stewards"
      ? "stewards"
      : rawView === "plans"
        ? "plans"
        : null;
  return {
    view,
    orgId: cleanString(params.get("org") || params.get("orgId")),
    state: cleanString(params.get("state") || params.get("stateId")),
    stateName: cleanString(params.get("stateName")),
    district: cleanString(params.get("district") || params.get("districtId")),
    districtName: cleanString(params.get("districtName")),
  };
}

export function parsePlanViewDeepLink(input) {
  const params = toSearchParams(input);
  const tab = parseEnumParam(params.get("tab"), PLAN_VIEW_TABS);
  const subtab = parseEnumParam(params.get("subtab"), PLAN_VIEW_WORK_SUBTABS);
  const lang = parseEnumParam(params.get("lang"), PLAN_VIEW_LANGUAGES);
  return {
    planId: cleanString(params.get("id") || params.get("planId")),
    tab,
    subtab,
    lang,
    completed: params.get("completed") === "true",
    dprReviewed: params.get("dpr_reviewed") === "true",
    dprGenerated: params.get("dpr_generated") === "true",
    dprApproved: params.get("dpr_approved") === "true",
    returnContext: {
      stateId: cleanString(params.get("stateId")),
      stateName: cleanString(params.get("stateName")),
      districtId: cleanString(params.get("districtId")),
      districtName: cleanString(params.get("districtName")),
    },
  };
}

export function parseRwbDeepLink(input) {
  const params = toSearchParams(input);
  const scope = parseAdminScopeParams(params);
  return {
    type: parseEnumParam(params.get("type"), RWB_TYPES),
    orgId: cleanString(params.get("orgId") || params.get("org")),
    projectId: cleanString(params.get("projectId")),
    projectName: cleanString(
      params.get("project_name") || params.get("projectName")
    ),
    scope,
    waterbodyId: cleanString(
      params.get("waterbody") || params.get("waterbodyId")
    ),
    view: parseEnumParam(params.get("view"), RWB_VIEWS),
  };
}

export function parseAgroHorticultureDeepLink(input) {
  const params = toSearchParams(input);
  return {
    orgId: cleanString(params.get("orgId") || params.get("org")),
    projectId: cleanString(params.get("projectId")),
    siteId: cleanString(params.get("site") || params.get("siteId")),
    view: parseEnumParam(params.get("view"), AGRO_VIEWS),
  };
}

// ── Merge helper (preserves unknown query parameters like UTM tags) ──────────

export function mergeSearchParams(currentSearch, patch = {}, { removeKeys = [] } = {}) {
  const params = toSearchParams(currentSearch);
  for (const key of removeKeys) {
    params.delete(key);
  }
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (value === null || value === "") {
      params.delete(key);
    } else {
      params.set(key, String(value));
    }
  }
  return params;
}

// ── Canonical URL builders ───────────────────────────────────────────────────

export function buildRouteUrl(pathname, params = {}, { origin = "" } = {}) {
  const searchParams = toSearchParams(params);
  const query = searchParams.toString();
  const relative = query ? `${pathname}?${query}` : pathname;
  if (!origin) return relative;
  return `${String(origin).replace(/\/$/, "")}${relative}`;
}

export function buildHomeUrl(selection = {}, options = {}) {
  const { state, district, tehsil } = adminLabelsFromSelection(selection);
  return buildRouteUrl(
    ROUTES.HOME,
    {
      state,
      district: state ? district : "",
      tehsil: state && district ? tehsil : "",
    },
    options
  );
}

export function buildExploreDataUrl(
  { state, district, tehsil, block, layers, camera, basemap, hover, code, olc, digipin, q } = {},
  options = {}
) {
  const labels = adminLabelsFromSelection({ state, district, tehsil, block });
  const params = {
    state: labels.state,
    district: labels.district,
    tehsil: labels.tehsil,
  };

  if (Array.isArray(layers)) {
    const normalized = layers.map(normalizeGeoLibreLayerSlug).filter(Boolean);
    params.layers = normalized.length
      ? formatListParam(normalized)
      : EXPLORE_DATA_LAYERS_NONE;
  }

  Object.assign(params, formatCameraParams(camera));

  const safeBasemap = parseSafeHttpUrl(basemap);
  if (safeBasemap) params.basemap = safeBasemap;
  if (hover === true) params.hover = "1";
  if (cleanString(code)) params.code = cleanString(code);
  if (cleanString(olc)) params.olc = cleanString(olc);
  if (cleanString(digipin)) params.digipin = cleanString(digipin);
  if (cleanString(q)) params.q = cleanString(q);

  return buildRouteUrl(ROUTES.EXPLORE_DATA, params, options);
}

export function buildKylDashboardUrl(
  {
    state,
    district,
    tehsil,
    block,
    mwsIds,
    villageId,
    waterbodyId,
    farmId,
    tab,
    view,
    year,
    layer,
    overlays,
    mwsBoundary,
    villagesBoundary,
    camera,
    code,
    olc,
    digipin,
    q,
  } = {},
  options = {}
) {
  const labels = adminLabelsFromSelection({ state, district, tehsil, block });
  const params = {
    state: labels.state,
    district: labels.state ? labels.district : "",
    tehsil: labels.state && labels.district ? labels.tehsil : "",
  };

  const mwsParam = formatListParam(
    Array.isArray(mwsIds) ? mwsIds : mwsIds ? [mwsIds] : []
  );
  if (mwsParam) params.mws = mwsParam;
  if (cleanString(villageId)) params.village = cleanString(villageId);
  if (cleanString(waterbodyId)) params.waterbody = cleanString(waterbodyId);
  if (cleanString(farmId)) params.farm = cleanString(farmId);

  const validTab = parseEnumParam(tab, KYL_TABS);
  if (validTab) params.tab = validTab;
  const validView = parseEnumParam(view, KYL_PANEL_VIEWS);
  if (validView && validView !== "overview") params.view = validView;

  if (/^\d{2}_\d{2}$/.test(cleanString(year))) {
    params.year = cleanString(year);
  }
  if (cleanString(layer)) params.layer = cleanString(layer);

  if (Array.isArray(overlays) && overlays.length > 0) {
    const canonical = overlays
      .map((item) => KYL_OVERLAY_ALIASES[cleanString(item).toLowerCase()])
      .filter(Boolean);
    const formatted = formatListParam(canonical);
    if (formatted) params.overlays = formatted;
  }

  if (mwsBoundary === false) params.mwsBoundary = "0";
  if (villagesBoundary === false) params.villagesBoundary = "0";

  Object.assign(params, formatCameraParams(camera));

  if (cleanString(code)) params.code = cleanString(code);
  if (cleanString(olc)) params.olc = cleanString(olc);
  if (cleanString(digipin)) params.digipin = cleanString(digipin);
  if (cleanString(q)) params.q = cleanString(q);

  return buildRouteUrl(ROUTES.KYL_DASHBOARD, params, options);
}

export function buildStewardshipUrl(
  { view, orgId, state, stateName, district, districtName } = {},
  options = {}
) {
  const params = {};
  if (view === "stewards" || view === "steward") params.view = "steward";
  if (cleanString(orgId)) params.org = cleanString(orgId);
  if (cleanString(state)) params.state = cleanString(state);
  if (cleanString(stateName)) params.stateName = cleanString(stateName);
  if (cleanString(district)) params.district = cleanString(district);
  if (cleanString(districtName)) params.districtName = cleanString(districtName);
  return buildRouteUrl(ROUTES.STEWARDSHIP, params, options);
}

export function buildPlanViewUrl(
  {
    id,
    tab,
    subtab,
    lang,
    completed,
    dprReviewed,
    dprGenerated,
    dprApproved,
    stateId,
    stateName,
    districtId,
    districtName,
  } = {},
  options = {}
) {
  const params = {};
  if (cleanString(id)) params.id = cleanString(id);
  const validTab = parseEnumParam(tab, PLAN_VIEW_TABS);
  if (validTab && validTab !== "settlement") params.tab = validTab;
  const validSubtab = parseEnumParam(subtab, PLAN_VIEW_WORK_SUBTABS);
  if (validTab === "works" && validSubtab && validSubtab !== "nrm") {
    params.subtab = validSubtab;
  }
  const validLang = parseEnumParam(lang, PLAN_VIEW_LANGUAGES);
  if (validLang && validLang !== "en") params.lang = validLang;
  if (typeof completed === "boolean") params.completed = String(completed);
  if (typeof dprReviewed === "boolean") params.dpr_reviewed = String(dprReviewed);
  if (typeof dprGenerated === "boolean") params.dpr_generated = String(dprGenerated);
  if (typeof dprApproved === "boolean") params.dpr_approved = String(dprApproved);
  if (cleanString(stateId)) params.stateId = cleanString(stateId);
  if (cleanString(stateName)) params.stateName = cleanString(stateName);
  if (cleanString(districtId)) params.districtId = cleanString(districtId);
  if (cleanString(districtName)) params.districtName = cleanString(districtName);
  return buildRouteUrl(ROUTES.PLAN_VIEW, params, options);
}

export function buildStewardViewUrl(
  {
    organizationId,
    facilitatorName,
    facilitatorSlug,
    stateId,
    stateName,
    districtId,
    districtName,
  } = {},
  options = {}
) {
  const org = encodeURIComponent(cleanString(organizationId));
  const slug = encodeURIComponent(
    cleanString(facilitatorSlug) || slugifyFacilitator(facilitatorName)
  );
  const pathname = `${ROUTES.STEWARD_VIEW}/${org}/${slug}`;
  return buildRouteUrl(
    pathname,
    {
      stateId: cleanString(stateId),
      stateName: cleanString(stateName),
      districtId: cleanString(districtId),
      districtName: cleanString(districtName),
    },
    options
  );
}

export function buildRwbUrl(
  {
    type,
    orgId,
    projectId,
    projectName,
    state,
    district,
    block,
    tehsil,
    waterbody,
    view,
  } = {},
  options = {}
) {
  const labels = adminLabelsFromSelection({ state, district, tehsil, block });
  const params = {};
  const validType = parseEnumParam(type, RWB_TYPES);
  if (validType) params.type = validType;
  if (cleanString(orgId)) params.orgId = cleanString(orgId);
  if (cleanString(projectId)) params.projectId = cleanString(projectId);
  if (cleanString(projectName)) params.project_name = cleanString(projectName);
  if (labels.state) params.state = labels.state;
  if (labels.district) params.district = labels.district;
  if (labels.tehsil) params.block = labels.tehsil;
  if (cleanString(waterbody)) params.waterbody = cleanString(waterbody);
  const validView = parseEnumParam(view, RWB_VIEWS);
  if (validView) params.view = validView;
  return buildRouteUrl(ROUTES.RWB, params, options);
}

export function buildAgroHorticultureUrl(
  { orgId, projectId, siteId, view } = {},
  options = {}
) {
  const params = {};
  if (cleanString(orgId)) params.orgId = cleanString(orgId);
  if (cleanString(projectId)) params.projectId = cleanString(projectId);
  if (cleanString(siteId)) params.site = cleanString(siteId);
  const validView = parseEnumParam(view, AGRO_VIEWS);
  if (validView && validView !== "table") params.view = validView;
  return buildRouteUrl(ROUTES.AGROHORTICULTURE, params, options);
}

export function buildEmbedDashboardUrl(
  { dashboardType, orgId, orgName } = {},
  options = {}
) {
  const pathname = `${ROUTES.DASHBOARD}/${encodeURIComponent(
    cleanString(dashboardType)
  )}`;
  return buildRouteUrl(
    pathname,
    {
      orgId: cleanString(orgId),
      orgName: cleanString(orgName),
    },
    options
  );
}
