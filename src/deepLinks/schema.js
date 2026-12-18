/**
 * Canonical route & query-parameter contract for deep links across all levels
 * of the CoRE Stack Landscape Explorer application.
 *
 * Hierarchy of deep-link levels:
 *   Level 0 — Route / surface (`/`, `/explore_data`, `/kyl_dashboard`, …)
 *   Level 1 — Administrative or organization scope (`state`, `district`, `tehsil`, `orgId`, `projectId`)
 *   Level 2 — Entity / feature selection (`mws`, `village`, `waterbody`, `farm`, `plan`, `steward`, `site`)
 *   Level 3 — Panel / tab / sub-view / language (`tab`, `subtab`, `view`, `lang`)
 *   Level 4 — Map camera & active layers/overlays (`lat`, `lng`, `zoom`, `bearing`, `pitch`, `bbox`, `layers`, `layer`, `overlays`, `year`)
 *   Level 5 — Presentation options (`basemap`, `hover`, `mwsBoundary`, `villagesBoundary`)
 */

export const ROUTES = Object.freeze({
  HOME: "/",
  EXPLORE_DATA: "/explore_data",
  KYL_DASHBOARD: "/kyl_dashboard",
  STEWARDSHIP: "/landscape-stewardship",
  PLAN_VIEW: "/landscape-stewardship/plan-view",
  STEWARD_VIEW: "/landscape-stewardship/steward-view",
  RWB: "/rwb",
  AGROHORTICULTURE: "/agrohorticulture",
  DASHBOARD: "/dashboard",
});

export const EXPLORE_DATA_LAYERS_NONE = "none";

export const KYL_TABS = Object.freeze(["mws", "village", "farm", "waterbody"]);
export const KYL_PANEL_VIEWS = Object.freeze(["overview", "analyze"]);
export const KYL_OVERLAYS = Object.freeze([
  "waterbodies",
  "farms",
  "plans",
  "stewards",
  "connectivity",
]);

export const KYL_OVERLAY_ALIASES = Object.freeze({
  wb: "waterbodies",
  waterbody: "waterbodies",
  waterbodies: "waterbodies",
  farm: "farms",
  farms: "farms",
  farm_boundaries: "farms",
  plan: "plans",
  plans: "plans",
  steward: "stewards",
  stewards: "stewards",
  connectivity: "connectivity",
});

export const STEWARDSHIP_VIEWS = Object.freeze(["plans", "stewards"]);
export const PLAN_VIEW_TABS = Object.freeze([
  "settlement",
  "wells",
  "waterbodies",
  "works",
  "livelihood",
]);
export const PLAN_VIEW_WORK_SUBTABS = Object.freeze([
  "nrm",
  "gw",
  "agri",
  "swb",
  "swb_rs",
]);
export const PLAN_VIEW_LANGUAGES = Object.freeze(["en", "hi"]);
export const RWB_TYPES = Object.freeze(["project", "tehsil"]);
export const RWB_VIEWS = Object.freeze(["map", "table"]);
export const AGRO_VIEWS = Object.freeze(["table", "map"]);

export const CAMERA_LIMITS = Object.freeze({
  minLat: -90,
  maxLat: 90,
  minLng: -180,
  maxLng: 180,
  minZoom: 0,
  maxZoom: 22,
  minPitch: 0,
  maxPitch: 85,
  coordDecimals: 5,
  zoomDecimals: 2,
  angleDecimals: 1,
});

/**
 * Declarative metadata for every route's supported deep-link parameters.
 * Used for introspection, documentation, and preserving unknown third-party
 * query parameters (e.g., UTM tags) when syncing URL state.
 */
export const ROUTE_SPECS = Object.freeze({
  [ROUTES.HOME]: {
    levels: ["admin"],
    params: ["state", "district", "tehsil", "stateId", "districtId", "blockId"],
  },
  [ROUTES.EXPLORE_DATA]: {
    levels: ["admin", "layers", "camera", "presentation"],
    params: [
      "state",
      "district",
      "tehsil",
      "block",
      "stateId",
      "districtId",
      "blockId",
      "layers",
      "lat",
      "lng",
      "lon",
      "zoom",
      "z",
      "bearing",
      "pitch",
      "bbox",
      "basemap",
      "hover",
      "code",
      "olc",
      "digipin",
      "q",
    ],
  },
  [ROUTES.KYL_DASHBOARD]: {
    levels: ["admin", "entity", "panel", "layers", "camera"],
    params: [
      "state",
      "district",
      "tehsil",
      "block",
      "stateId",
      "districtId",
      "blockId",
      "mws",
      "mwsId",
      "village",
      "villageId",
      "waterbody",
      "waterbodyId",
      "farm",
      "farmId",
      "tab",
      "view",
      "year",
      "layer",
      "overlays",
      "mwsBoundary",
      "villagesBoundary",
      "lat",
      "lng",
      "lon",
      "zoom",
      "z",
      "code",
      "olc",
      "digipin",
      "q",
    ],
  },
  [ROUTES.STEWARDSHIP]: {
    levels: ["view", "org", "admin"],
    params: ["view", "org", "orgId", "state", "stateName", "district", "districtName"],
  },
  [ROUTES.PLAN_VIEW]: {
    levels: ["entity", "panel", "presentation", "admin"],
    params: [
      "id",
      "planId",
      "tab",
      "subtab",
      "lang",
      "completed",
      "dpr_reviewed",
      "dpr_generated",
      "dpr_approved",
      "stateId",
      "stateName",
      "districtId",
      "districtName",
    ],
  },
  [ROUTES.STEWARD_VIEW]: {
    levels: ["entity", "admin"],
    pathParams: ["organization", "facilitator"],
    params: ["stateId", "stateName", "districtId", "districtName"],
  },
  [ROUTES.RWB]: {
    levels: ["mode", "org", "admin", "entity", "panel"],
    params: [
      "type",
      "orgId",
      "projectId",
      "project_name",
      "state",
      "district",
      "block",
      "tehsil",
      "waterbody",
      "view",
    ],
  },
  [ROUTES.AGROHORTICULTURE]: {
    levels: ["org", "entity", "panel"],
    params: ["orgId", "projectId", "site", "view"],
  },
  [ROUTES.DASHBOARD]: {
    levels: ["org"],
    pathParams: ["dashboardType"],
    params: ["orgId", "orgName"],
  },
});
