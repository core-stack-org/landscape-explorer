import { useState, useEffect, useRef, useCallback, useMemo, useContext } from "react";
import {
  Search,
  X,
  MapPin,
  Layers,
  Compass,
  Navigation,
  Sparkles,
  AlertTriangle,
} from "lucide-react";
import { useRecoilState } from "recoil";
import {
  APIProviderContext,
  Map as GoogleMapCanvas,
  useMap,
  useMapsLibrary,
} from "@vis.gl/react-google-maps";
import { stateAtom, districtAtom, blockAtom } from "../store/locationStore";
import { toast } from "react-hot-toast";
import { resolveAdminHierarchy } from "../deepLinks/locationResolver";
import { parseLocationSearchInput } from "../utils/locationCodes";
import {
  buildStatesIndex,
  searchStatesIndex,
  resolveFuzzyLocality,
  buildTehsilEntitiesIndex,
  searchTehsilEntities,
  buildCatalogSearchIndex,
  searchCatalogIndex,
  mergeOmniboxResults,
  createDebouncedOmniboxSearch,
  searchBackendOmnibox,
} from "../utils/fuzzySearch";

const ENTITY_BADGE_MAP = Object.freeze({
  code: { label: "CODE", cls: "bg-indigo-50 text-indigo-700 border-indigo-200" },
  olc: { label: "PLUS CODE", cls: "bg-indigo-50 text-indigo-700 border-indigo-200" },
  digipin: { label: "DIGIPIN", cls: "bg-indigo-50 text-indigo-700 border-indigo-200" },
  latlon: { label: "COORDS", cls: "bg-indigo-50 text-indigo-700 border-indigo-200" },
  shrid2: { label: "SHRID2", cls: "bg-amber-50 text-amber-800 border-amber-200" },
  pincode: { label: "PIN CODE", cls: "bg-amber-50 text-amber-800 border-amber-200" },
  spatial_phrase: { label: "NEARBY", cls: "bg-sky-50 text-sky-700 border-sky-200" },
  directional_offset: { label: "OFFSET", cls: "bg-sky-50 text-sky-700 border-sky-200" },
  short_url_hint: { label: "SHORT LINK", cls: "bg-amber-50 text-amber-800 border-amber-200" },
  indian_address: { label: "ADDRESS", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  transliterated_query: { label: "TRANSLIT", cls: "bg-indigo-50 text-indigo-700 border-indigo-200" },
  state: { label: "STATE", cls: "bg-slate-100 text-slate-700 border-slate-200" },
  district: { label: "DISTRICT", cls: "bg-slate-100 text-slate-700 border-slate-200" },
  block: { label: "TEHSIL", cls: "bg-purple-50 text-purple-700 border-purple-200" },
  tehsil: { label: "TEHSIL", cls: "bg-purple-50 text-purple-700 border-purple-200" },
  gram_panchayat: { label: "GP", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  village: { label: "VILLAGE", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  mws: { label: "MWS", cls: "bg-teal-50 text-teal-700 border-teal-200" },
  waterbody: { label: "WATERBODY", cls: "bg-cyan-50 text-cyan-700 border-cyan-200" },
  basin: { label: "BASIN", cls: "bg-cyan-50 text-cyan-700 border-cyan-200" },
  facility: { label: "FACILITY", cls: "bg-rose-50 text-rose-700 border-rose-200" },
  layer: { label: "LAYER", cls: "bg-violet-50 text-violet-700 border-violet-200" },
  indicator_filter: { label: "INDICATOR", cls: "bg-violet-50 text-violet-700 border-violet-200" },
  seft_pattern: { label: "PATTERN", cls: "bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200" },
  google_place: { label: "PLACE", cls: "bg-gray-100 text-gray-600 border-gray-200" },
});

const CATEGORY_ORDER = [
  { key: "codes", title: "Codes & Coordinates", Icon: Navigation },
  { key: "entities", title: "Loaded Tehsil Features", Icon: MapPin },
  { key: "places", title: "Locations (Local & Pan-India)", Icon: Compass },
  { key: "catalog", title: "Layers, Indicators & Pipelines", Icon: Layers },
  { key: "google", title: "Suggested Places", Icon: Sparkles },
];

/**
 * Isolated helper mounted only when an `@vis.gl/react-google-maps` `<APIProvider>`
 * context is active so calling `OmniboxSearchBar` outside `APIProvider` (e.g.
 * `/explore_data` navbar or headless tests) never throws context errors.
 */
function GooglePlacesBridge({ onServicesChange }) {
  const gmap = useMap();
  const places = useMapsLibrary("places");

  useEffect(() => {
    if (!places) {
      onServicesChange(null, null, null);
      return undefined;
    }
    const auto = new places.AutocompleteService();
    const target = gmap || document.createElement("div");
    const svc = new places.PlacesService(target);
    const token = new places.AutocompleteSessionToken();
    onServicesChange(auto, svc, token);
    return () => onServicesChange(null, null, null);
  }, [gmap, places, onServicesChange]);

  return (
    <GoogleMapCanvas
      style={{ display: "none", width: "1px", height: "1px" }}
      defaultCenter={{ lat: 22.54992, lng: 0 }}
      defaultZoom={3}
      gestureHandling="greedy"
      disableDefaultUI
    />
  );
}

function normalizeScopeLabel(scopeObj) {
  if (!scopeObj) return "";
  if (scopeObj.block?.label) return scopeObj.block.label;
  if (scopeObj.tehsil) return scopeObj.tehsil;
  if (scopeObj.district?.label) return scopeObj.district.label;
  if (scopeObj.district && typeof scopeObj.district === "string") return scopeObj.district;
  if (scopeObj.state?.label) return scopeObj.state.label;
  if (scopeObj.state && typeof scopeObj.state === "string") return scopeObj.state;
  return "";
}

function scopeKeyFromCurrent(scopeObj) {
  if (!scopeObj) return "";
  const s = scopeObj.state?.label || (typeof scopeObj.state === "string" ? scopeObj.state : "");
  const d =
    scopeObj.district?.label || (typeof scopeObj.district === "string" ? scopeObj.district : "");
  const b =
    scopeObj.block?.label ||
    (typeof scopeObj.tehsil === "string" ? scopeObj.tehsil : "") ||
    (typeof scopeObj.block === "string" ? scopeObj.block : "");
  return `${s}|${d}|${b}`;
}

function formatCodeSummary(parsed) {
  if (!parsed) return null;
  if (
    parsed.scheme === "entity_id" ||
    parsed.scheme === "transliterated_query" ||
    parsed.scheme === "indian_address" ||
    parsed.scheme === "short_url_hint"
  ) {
    return null; // Handled directly by entities/places or subtle parse-trace/warning banner
  }

  const hasCoords = Number.isFinite(parsed.latitude) && Number.isFinite(parsed.longitude);
  const subtitleParts = [];

  if (parsed.scheme === "olc") {
    subtitleParts.push(
      parsed.recoveredFromViewport
        ? `Recovered from viewport near ${parsed.localityHint || "active view"}`
        : parsed.localityHint
          ? `Plus Code · ${parsed.localityHint}`
          : "Full Plus Code"
    );
  } else if (parsed.scheme === "digipin") {
    subtitleParts.push(`India Post DIGIPIN (L${parsed.resolution || 10})`);
  } else if (parsed.scheme === "latlon") {
    subtitleParts.push(
      parsed.swappedLonLat
        ? `Detected India lon/lat order · OLC ${parsed.canonicalCode}`
        : parsed.sourceFormat === "osm_url"
          ? `OpenStreetMap URL · OLC ${parsed.canonicalCode}`
          : parsed.sourceFormat === "gmaps"
            ? `Google Maps URL · OLC ${parsed.canonicalCode}`
            : parsed.sourceFormat === "geo_uri"
              ? `geo: URI · OLC ${parsed.canonicalCode}`
              : parsed.sourceFormat === "ddm"
                ? `DDM Coordinates · OLC ${parsed.canonicalCode}`
                : parsed.sourceFormat === "dms"
                  ? `DMS Coordinates · OLC ${parsed.canonicalCode}`
                  : parsed.sourceFormat === "labelled_latlon"
                    ? `Labelled Coordinates · OLC ${parsed.canonicalCode}`
                    : `WGS84 Coordinates · OLC ${parsed.canonicalCode}`
    );
  } else if (parsed.scheme === "directional_offset") {
    subtitleParts.push(
      hasCoords
        ? `Geodesic offset · OLC ${parsed.canonicalCode}`
        : `Resolve anchor "${parsed.anchorQuery}"`
    );
  } else if (parsed.scheme === "pincode") {
    subtitleParts.push("Search Indian postal PIN code pan-India");
  } else if (parsed.scheme === "shrid2") {
    subtitleParts.push("Census / SHRUG Village ID (SHRID2)");
  } else if (parsed.scheme === "spatial_phrase") {
    subtitleParts.push(
      hasCoords
        ? `Anchor: ${parsed.localityHint} (${parsed.latitude.toFixed(3)}, ${parsed.longitude.toFixed(3)})`
        : `Spatial search near "${parsed.anchorQuery}"`
    );
  }

  if (hasCoords && parsed.scheme !== "spatial_phrase") {
    subtitleParts.push(`${parsed.latitude.toFixed(4)}, ${parsed.longitude.toFixed(4)}`);
  }

  return {
    id: `code-${parsed.scheme}-${parsed.canonicalCode}`,
    category: "codes",
    entityType: parsed.scheme,
    label: parsed.displayCode || parsed.canonicalCode,
    subtitle: subtitleParts.join(" · "),
    badge: parsed.recoveredFromViewport ? "VIEWPORT RECOVERED" : null,
    parsed,
  };
}

function mapPipelineMatchesToCatalog(pipelineMatches = [], existingCatalog = []) {
  if (!Array.isArray(pipelineMatches) || !pipelineMatches.length) return [];
  const byId = new Map(existingCatalog.map((entry) => [entry.entityId, entry]));
  return pipelineMatches
    .map((pm) => {
      const id = pm.layer_id || pm.id || pm.slug;
      if (!id) return null;
      const existing = byId.get(id);
      if (existing) {
        return {
          ...existing,
          score: Number(pm.score ?? existing.score ?? 0.72),
          source: "remote",
        };
      }
      return {
        id: `remote-layer-${id}`,
        entityType: "layer",
        entityId: id,
        layerId: id,
        geolibreLayerId: `corestack-${id}`,
        label: pm.label || pm.title || id,
        name: pm.label || pm.title || id,
        subtitle: [pm.group || pm.category, pm.description].filter(Boolean).join(" · "),
        item: { id, label: pm.label || id },
        score: Number(pm.score ?? 0.72),
        source: "remote",
      };
    })
    .filter(Boolean);
}

/**
 * Unified fuzzy + geospatial + code omnibox without hard coupling to Recoil.
 * Supports:
 *  - Admin locations (local `statesData` fuzzy/alias/abbreviation + `/api/v2/search/`)
 *  - Spatial codes & coordinates (OLC, short OLC via viewport or locality, DIGIPIN,
 *    CS-handles, lat/lon + swap check, DMS, geo:, Google Maps URLs, PIN codes, SHRID2,
 *    prefixed entity IDs, `"<target> near <anchor>"` phrases)
 *  - Loaded tehsil entities (MWS, Villages, Waterbodies)
 *  - Catalog layers (incl. SHRUG v2.2 pipelines), KYL indicator filters, & SEFT patterns
 */
export function OmniboxSearchBar({
  statesData = [],
  currentScope = null,
  referenceCenter = null,
  entityData = null,
  layers = null,
  filters = null,
  patterns = null,
  onLocationSelect = null,
  onScopeChange = null,
  setSearchLatLong = null,
  onCodeSelect = null,
  onEntitySelect = null,
  onLayerSelect = null,
  onFilterSelect = null,
  onPatternSelect = null,
  compact = false,
  enableGooglePlaces = undefined,
  placeholder = "Search location, MWS, village, OLC/DIGIPIN, lat,lon, layers…",
  className = "",
}) {
  const [searchQuery, setSearchQuery] = useState(() => normalizeScopeLabel(currentScope));
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [searchScope, setSearchScope] = useState("auto");
  const [quickExploreOpen, setQuickExploreOpen] = useState(false);
  const [remoteResponse, setRemoteResponse] = useState(null);
  const [isRemoteLoading, setIsRemoteLoading] = useState(false);
  const [predictionResults, setPredictionResults] = useState([]);

  const wrapperRef = useRef(null);
  const autocompleteServiceRef = useRef(null);
  const placesServiceRef = useRef(null);
  const sessionTokenRef = useRef(null);
  const latestQueryRef = useRef("");
  const prevExternalScopeRef = useRef(scopeKeyFromCurrent(currentScope));
  const internalSelectLockRef = useRef(false);

  const apiProviderCtx = useContext(APIProviderContext);
  const googlePlacesEnvEnabled =
    process.env.REACT_APP_ENABLE_GOOGLE_PLACES === "true" &&
    process.env.REACT_APP_LOCAL_ONLY !== "true" &&
    Boolean(String(process.env.REACT_APP_GOOGLE_KEY || "").trim());
  const googlePlacesAllowed =
    enableGooglePlaces !== undefined
      ? Boolean(enableGooglePlaces) && googlePlacesEnvEnabled
      : googlePlacesEnvEnabled;
  const shouldMountGooglePlaces = Boolean(apiProviderCtx) && googlePlacesAllowed;

  const debouncedRemoteRef = useMemo(
    () => createDebouncedOmniboxSearch({ delayMs: 200 }),
    []
  );

  useEffect(() => () => debouncedRemoteRef.cancel(), [debouncedRemoteRef]);

  const handleGoogleServicesChange = useCallback((auto, svc, token) => {
    autocompleteServiceRef.current = auto;
    placesServiceRef.current = svc;
    sessionTokenRef.current = token;
  }, []);

  // Precomputed client search indexes
  const statesIndex = useMemo(() => buildStatesIndex(statesData), [statesData]);

  const tehsilIndex = useMemo(
    () => (entityData ? buildTehsilEntitiesIndex(entityData) : []),
    [entityData]
  );

  const catalogIndex = useMemo(() => {
    if (!layers && !filters && !patterns) return [];
    return buildCatalogSearchIndex({
      layers: layers || [],
      filters: filters || [],
      patterns: patterns || [],
    });
  }, [layers, filters, patterns]);

  const localityResolver = useCallback(
    (localityText) => resolveFuzzyLocality(statesIndex, localityText),
    [statesIndex]
  );

  const refLat = Number(referenceCenter?.lat ?? referenceCenter?.latitude);
  const refLon = Number(referenceCenter?.lon ?? referenceCenter?.longitude);
  const hasViewportContext = Number.isFinite(refLat) && Number.isFinite(refLon);
  const hasViewportBbox =
    Array.isArray(referenceCenter?.bbox) &&
    referenceCenter.bbox.length === 4 &&
    referenceCenter.bbox.every((v) => Number.isFinite(Number(v)));

  const scopedReferenceCenter = useMemo(() => {
    if (!referenceCenter) return null;
    return {
      ...referenceCenter,
      searchScope,
    };
  }, [referenceCenter, searchScope]);

  // Compute all instant synchronous client matches on every query / refCenter change
  const parsedInput = useMemo(
    () => parseLocationSearchInput(searchQuery, localityResolver, { referenceCenter: scopedReferenceCenter }),
    [searchQuery, localityResolver, scopedReferenceCenter]
  );

  const effectiveCenter = useMemo(() => {
    if (
      parsedInput?.scheme === "spatial_phrase" &&
      Number.isFinite(parsedInput.latitude) &&
      Number.isFinite(parsedInput.longitude)
    ) {
      return {
        lat: parsedInput.latitude,
        lon: parsedInput.longitude,
        label: parsedInput.localityHint,
        searchScope: "auto",
      };
    }
    return scopedReferenceCenter;
  }, [parsedInput, scopedReferenceCenter]);

  const effectiveEntityQuery = useMemo(() => {
    if (!searchQuery.trim()) return "";
    if (parsedInput?.scheme === "spatial_phrase" && parsedInput.targetQuery) {
      return parsedInput.targetQuery;
    }
    if (
      (parsedInput?.scheme === "indian_address" ||
        parsedInput?.scheme === "transliterated_query") &&
      parsedInput.cleanedQuery
    ) {
      return parsedInput.cleanedQuery;
    }
    return searchQuery;
  }, [searchQuery, parsedInput]);

  const groupedResults = useMemo(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      if ((searchScope === "view" || searchScope === "nearby") && tehsilIndex.length > 0 && isOpen) {
        const nearbyLoaded = searchTehsilEntities(tehsilIndex, "", {
          limit: 6,
          referenceCenter: effectiveCenter,
          searchScope,
        }).map((item) => ({ ...item, category: "entities" }));
        return { codes: [], entities: nearbyLoaded, places: [], catalog: [], google: [] };
      }
      return { codes: [], entities: [], places: [], catalog: [], google: [] };
    }

    const codeItem = formatCodeSummary(parsedInput);
    const codes = codeItem ? [codeItem] : [];

    // Instant entity matches (skip running on raw lat/lon, OLC, DIGIPIN, PIN, or short URL hints)
    const isPureSpatialCoord =
      parsedInput &&
      ["olc", "digipin", "latlon", "pincode", "directional_offset", "short_url_hint"].includes(
        parsedInput.scheme
      );

    const entities =
      !isPureSpatialCoord && tehsilIndex.length > 0
        ? searchTehsilEntities(tehsilIndex, effectiveEntityQuery, {
            limit: 6,
            referenceCenter: effectiveCenter,
            searchScope,
          }).map((item) => ({ ...item, category: "entities" }))
        : [];

    const localPlaces =
      !isPureSpatialCoord && statesIndex.length > 0
        ? searchStatesIndex(statesIndex, effectiveEntityQuery, {
            limit: 5,
            referenceCenter: effectiveCenter,
            searchScope,
          })
        : [];

    const places = mergeOmniboxResults(localPlaces, remoteResponse, effectiveCenter)
      .slice(0, 8)
      .map((item) => ({ ...item, category: "places" }));

    const localCatalog =
      !isPureSpatialCoord && catalogIndex.length > 0
        ? searchCatalogIndex(catalogIndex, effectiveEntityQuery, { limit: 6 })
        : [];

    const remotePipelines = mapPipelineMatchesToCatalog(
      remoteResponse?.pipeline_matches,
      catalogIndex
    );
    const seenCat = new Set(localCatalog.map((c) => c.id));
    const catalog = [
      ...localCatalog,
      ...remotePipelines.filter((p) => !seenCat.has(p.id)),
    ]
      .slice(0, 7)
      .map((item) => ({ ...item, category: "catalog" }));

    const google = (predictionResults || []).slice(0, 4).map((prediction) => ({
      id: `google-${prediction.place_id}`,
      category: "google",
      entityType: "google_place",
      label: prediction.structured_formatting?.main_text || prediction.description,
      subtitle: prediction.structured_formatting?.secondary_text || prediction.description,
      prediction,
    }));

    return { codes, entities, places, catalog, google };
  }, [
    searchQuery,
    parsedInput,
    tehsilIndex,
    statesIndex,
    catalogIndex,
    effectiveCenter,
    effectiveEntityQuery,
    remoteResponse,
    predictionResults,
    searchScope,
    isOpen,
  ]);

  const flatItems = useMemo(
    () =>
      CATEGORY_ORDER.flatMap(({ key }) => groupedResults[key] || []),
    [groupedResults]
  );

  // Sync external state/district/block selection cleanly without stomping custom selections
  useEffect(() => {
    const nextKey = scopeKeyFromCurrent(currentScope);
    if (nextKey === prevExternalScopeRef.current) return;
    prevExternalScopeRef.current = nextKey;
    if (internalSelectLockRef.current) {
      internalSelectLockRef.current = false;
      return;
    }
    setSearchQuery(normalizeScopeLabel(currentScope));
    setIsOpen(false);
    setActiveIndex(-1);
  }, [currentScope]);

  // Trigger Google Places predictions cleanly
  const fetchGooglePredictions = useCallback((value) => {
    const svc = autocompleteServiceRef.current;
    if (!svc || !value || value.trim().length < 2) {
      setPredictionResults([]);
      return;
    }
    try {
      const request = {
        input: value,
        componentRestrictions: { country: "in" },
        ...(sessionTokenRef.current ? { sessionToken: sessionTokenRef.current } : {}),
      };
      const maybePromise = svc.getPlacePredictions(request, (predictions) => {
        if (latestQueryRef.current === value) {
          setPredictionResults(Array.isArray(predictions) ? predictions : []);
        }
      });
      if (maybePromise && typeof maybePromise.then === "function") {
        maybePromise
          .then((res) => {
            if (latestQueryRef.current === value) {
              setPredictionResults(Array.isArray(res?.predictions) ? res.predictions : []);
            }
          })
          .catch(() => {});
      }
    } catch {
      // Non-fatal if Places mock or quota rejects
    }
  }, []);

  const triggerRemoteSearch = useCallback(
    (value, scopeOverride = null) => {
      const trimmed = value.trim();
      const activeScope = scopeOverride || searchScope;
      if (trimmed.length < 2) {
        debouncedRemoteRef.cancel();
        setRemoteResponse(null);
        setIsRemoteLoading(false);
        return;
      }

      const parsedImmediate = parseLocationSearchInput(trimmed, localityResolver, {
        referenceCenter,
      });
      const biasLat =
        Number.isFinite(parsedImmediate?.latitude)
          ? parsedImmediate.latitude
          : referenceCenter?.lat ?? referenceCenter?.latitude ?? null;
      const biasLon =
        Number.isFinite(parsedImmediate?.longitude)
          ? parsedImmediate.longitude
          : referenceCenter?.lon ?? referenceCenter?.longitude ?? null;

      const context = {
        biasLat,
        biasLon,
        zoom: referenceCenter?.zoom ?? null,
        viewBbox: hasViewportBbox ? referenceCenter.bbox : null,
        searchScope: activeScope,
        softScope: true,
        state: currentScope?.state?.label || (typeof currentScope?.state === "string" ? currentScope.state : null),
        district:
          currentScope?.district?.label ||
          (typeof currentScope?.district === "string" ? currentScope.district : null),
        tehsil:
          currentScope?.block?.label ||
          (typeof currentScope?.tehsil === "string" ? currentScope.tehsil : null),
      };

      setIsRemoteLoading(true);
      debouncedRemoteRef.run(trimmed, context).then((res) => {
        if (latestQueryRef.current !== value) return;
        setIsRemoteLoading(false);
        if (res && !res.aborted) {
          setRemoteResponse(res);
        }
      });
    },
    [debouncedRemoteRef, localityResolver, referenceCenter, hasViewportBbox, searchScope, currentScope]
  );

  const handleScopePillChange = useCallback(
    (nextScope) => {
      setSearchScope(nextScope);
      setActiveIndex(-1);
      if (searchQuery.trim().length >= 2) {
        triggerRemoteSearch(searchQuery, nextScope);
      }
    },
    [searchQuery, triggerRemoteSearch]
  );

  const handleQuickExploreChip = useCallback(
    (queryText) => {
      const nextScope = searchScope === "india" ? "nearby" : searchScope;
      if (nextScope !== searchScope) {
        setSearchScope(nextScope);
      }
      latestQueryRef.current = queryText;
      setSearchQuery(queryText);
      setQuickExploreOpen(false);
      setIsOpen(true);
      setActiveIndex(-1);
      triggerRemoteSearch(queryText, nextScope);
    },
    [searchScope, triggerRemoteSearch]
  );

  const onInputChange = useCallback(
    (event) => {
      const value = event.target?.value ?? "";
      latestQueryRef.current = value;
      setSearchQuery(value);
      setActiveIndex(-1);

      if (!value.trim()) {
        setIsOpen(false);
        setQuickExploreOpen(false);
        setRemoteResponse(null);
        setPredictionResults([]);
        debouncedRemoteRef.cancel();
        setIsRemoteLoading(false);
        return;
      }

      setQuickExploreOpen(false);
      setIsOpen(true);
      fetchGooglePredictions(value);
      triggerRemoteSearch(value);
    },
    [fetchGooglePredictions, triggerRemoteSearch, debouncedRemoteRef]
  );

  const handleSelectAdminPlace = useCallback(
    (item) => {
      let nextState = item.state || null;
      let nextDistrict = item.district || null;
      let nextBlock = item.block || null;

      // Remote pan-India places map back onto local `statesData` via fuzzy hierarchy resolver
      if ((!nextState || !nextDistrict || !nextBlock) && item.hierarchy && statesData?.length) {
        const resolved = resolveAdminHierarchy(statesData, {
          state: item.hierarchy.state,
          district: item.hierarchy.district,
          block: item.hierarchy.tehsil,
        });
        nextState = nextState || resolved.state || null;
        nextDistrict = nextDistrict || resolved.district || null;
        nextBlock = nextBlock || resolved.block || null;
      }

      const displayLabel = item.label || item.name?.split(",")[0] || searchQuery;
      setSearchQuery(displayLabel);
      setIsOpen(false);
      setActiveIndex(-1);

      const hasCoords = Number.isFinite(item.latitude) && Number.isFinite(item.longitude);
      if (nextState) {
        const payload = {
          id: item.id,
          name: item.name,
          type: nextBlock ? "block" : nextDistrict ? "district" : "state",
          state: nextState,
          district: nextDistrict,
          block: nextBlock,
          data: nextBlock
            ? { state: nextState, district: nextDistrict, block: nextBlock }
            : nextDistrict
              ? { state: nextState, district: nextDistrict }
              : nextState,
          latitude: item.latitude ?? null,
          longitude: item.longitude ?? null,
          bbox: item.bbox ?? null,
          locationCodes: item.locationCodes ?? null,
        };
        onScopeChange?.({
          state: nextState,
          district: nextDistrict,
          block: nextBlock,
        });
        onLocationSelect?.(payload);
      }

      if (item.entityType === "village" || item.entityType === "mws" || item.entityType === "waterbody") {
        internalSelectLockRef.current = true;
        onEntitySelect?.(item);
      }

      if (hasCoords) {
        internalSelectLockRef.current = true;
        onCodeSelect?.({
          scheme: "place",
          canonicalCode: item.locationCodes?.coreStackCode || item.locationCodes?.core_stack_code || item.locationCodes?.olc || null,
          displayCode: displayLabel,
          entityType: item.entityType || "place",
          entityId: item.entityId ?? null,
          latitude: item.latitude,
          longitude: item.longitude,
          bbox: item.bbox || null,
          label: displayLabel,
          hierarchy: item.hierarchy || {
            state: nextState?.label || null,
            district: nextDistrict?.label || null,
            tehsil: nextBlock?.label || null,
          },
        });
        if (!nextState) {
          setSearchLatLong?.([item.latitude, item.longitude]);
        }
      }
    },
    [statesData, searchQuery, onScopeChange, onLocationSelect, onEntitySelect, onCodeSelect, setSearchLatLong]
  );

  const handleSelectCodeItem = useCallback(
    async (item) => {
      const { parsed } = item;
      internalSelectLockRef.current = true;
      setSearchQuery(item.label);
      setIsOpen(false);
      setActiveIndex(-1);

      if (Number.isFinite(parsed.latitude) && Number.isFinite(parsed.longitude)) {
        if (onCodeSelect) {
          onCodeSelect(parsed);
        } else if (setSearchLatLong) {
          setSearchLatLong([parsed.latitude, parsed.longitude]);
        }
        return;
      }

      if (parsed.scheme === "short_url_hint") {
        toast.error(parsed.warning || "Shortened Maps links cannot be expanded offline.");
        return;
      }

      // PIN code / SHRID2 / unresolved spatial phrase: resolve via backend omnibox
      const res = await searchBackendOmnibox(
        parsed.canonicalCode || parsed.identifier || searchQuery,
        {
          biasLat: referenceCenter?.lat ?? referenceCenter?.latitude ?? null,
          biasLon: referenceCenter?.lon ?? referenceCenter?.longitude ?? null,
        },
        { limit: 5 }
      );
      const top = res?.results?.[0];
      if (top) {
        const merged = mergeOmniboxResults([], { results: [top] }, referenceCenter)[0];
        if (merged) {
          handleSelectAdminPlace(merged);
          return;
        }
      }

      if (parsed.scheme === "pincode") {
        toast.error(`PIN ${parsed.pincode} could not be geocoded offline.`);
      }
    },
    [
      onCodeSelect,
      setSearchLatLong,
      searchQuery,
      referenceCenter,
      handleSelectAdminPlace,
    ]
  );

  const handleGooglePlaceSelect = useCallback(
    (prediction) => {
      const rawDesc = prediction?.description || "";
      const parts = rawDesc
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean);
      if (parts.length > 1 && /^india$/i.test(parts[parts.length - 1])) {
        parts.pop();
      }
      const placeName = parts.join(", ") || rawDesc;
      setSearchQuery(placeName);
      setIsOpen(false);
      setActiveIndex(-1);

      const candidateState = parts.length >= 1 ? parts[parts.length - 1] : null;
      const candidateDistrict = parts.length >= 2 ? parts[parts.length - 2] : null;
      const candidateBlock = parts.length >= 3 ? parts[parts.length - 3] : parts[0] || null;

      // Safe fuzzy admin hierarchy lookup (never throws when state/district is absent)
      const resolved = Array.isArray(statesData)
        ? resolveAdminHierarchy(statesData, {
            state: candidateState,
            district: candidateDistrict,
            block: candidateBlock,
          })
        : { state: null, district: null, block: null };

      if (resolved.state || resolved.district || resolved.block) {
        onScopeChange?.({
          state: resolved.state || null,
          district: resolved.district || null,
          block: resolved.block || null,
        });
      }

      if (placesServiceRef.current) {
        placesServiceRef.current.getDetails(
          {
            placeId: prediction.place_id,
            fields: ["geometry", "name", "address_components"],
            ...(sessionTokenRef.current ? { sessionToken: sessionTokenRef.current } : {}),
          },
          (place, status) => {
            if (status === "OK" && place) {
              const loc = place.geometry?.location;
              const { lat, lng } = loc ? loc.toJSON() : { lat: null, lng: null };
              if (Number.isFinite(lat) && Number.isFinite(lng)) {
                setSearchLatLong?.([lat, lng]);
                onCodeSelect?.({
                  scheme: "google_place",
                  displayCode: place.name || placeName,
                  latitude: lat,
                  longitude: lng,
                  label: place.name || placeName,
                });
              }
              onLocationSelect?.({
                state: resolved.state || null,
                district: resolved.district || null,
                block: resolved.block || null,
                latitude: lat,
                longitude: lng,
              });
            }
          }
        );
      } else if (resolved.state) {
        onLocationSelect?.({
          state: resolved.state || null,
          district: resolved.district || null,
          block: resolved.block || null,
        });
      }
    },
    [statesData, onScopeChange, setSearchLatLong, onCodeSelect, onLocationSelect]
  );

  const handleSelectItem = useCallback(
    (item) => {
      if (!item) return;

      if (item.category === "codes") {
        handleSelectCodeItem(item);
        return;
      }

      if (item.category === "entities") {
        internalSelectLockRef.current = true;
        setSearchQuery(item.label || item.name);
        setIsOpen(false);
        setActiveIndex(-1);
        onEntitySelect?.(item);
        return;
      }

      if (item.category === "places") {
        handleSelectAdminPlace(item);
        return;
      }

      if (item.category === "catalog") {
        internalSelectLockRef.current = true;
        setSearchQuery(item.label || item.name);
        setIsOpen(false);
        setActiveIndex(-1);
        if (item.entityType === "indicator_filter") {
          onFilterSelect?.(item);
        } else if (item.entityType === "seft_pattern") {
          onPatternSelect?.(item);
        } else {
          onLayerSelect?.(item);
        }
        return;
      }

      if (item.category === "google" && item.prediction) {
        handleGooglePlaceSelect(item.prediction);
      }
    },
    [
      handleSelectCodeItem,
      onEntitySelect,
      handleSelectAdminPlace,
      onFilterSelect,
      onPatternSelect,
      onLayerSelect,
      handleGooglePlaceSelect,
    ]
  );

  const handleKeyDown = (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!isOpen && flatItems.length > 0) setIsOpen(true);
      if (flatItems.length > 0) {
        setActiveIndex((prev) => (prev + 1) % flatItems.length);
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (flatItems.length > 0) {
        setActiveIndex((prev) => (prev <= 0 ? flatItems.length - 1 : prev - 1));
      }
    } else if (event.key === "Enter") {
      if (activeIndex >= 0 && flatItems[activeIndex]) {
        event.preventDefault();
        handleSelectItem(flatItems[activeIndex]);
      } else if (flatItems.length > 0) {
        event.preventDefault();
        handleSelectItem(flatItems[0]);
      }
    } else if (event.key === "Escape") {
      setIsOpen(false);
      setQuickExploreOpen(false);
      setActiveIndex(-1);
    }
  };

  const handleClear = () => {
    latestQueryRef.current = "";
    setSearchQuery("");
    setRemoteResponse(null);
    setPredictionResults([]);
    setIsOpen(false);
    setQuickExploreOpen(false);
    setActiveIndex(-1);
    debouncedRemoteRef.cancel();
  };

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target)) {
        setIsOpen(false);
        setQuickExploreOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const hasAnyResults = flatItems.length > 0;
  const parseTraceItems = parsedInput?.parseTrace || [];
  const parseWarning = parsedInput?.warning || null;
  const showTraceBanner =
    parseTraceItems.length > 0 &&
    (parsedInput?.sourceFormat ||
      parsedInput?.swappedLonLat ||
      parsedInput?.recoveredFromViewport ||
      parsedInput?.scheme === "digipin" ||
      parsedInput?.scheme === "olc" ||
      parsedInput?.scheme === "directional_offset" ||
      parsedInput?.scheme === "short_url_hint" ||
      parsedInput?.scheme === "indian_address" ||
      parsedInput?.scheme === "transliterated_query");
  const showQuickExplorePanel =
    hasViewportContext && quickExploreOpen && !searchQuery.trim();
  const showDropdown =
    isOpen &&
    (hasAnyResults ||
      isRemoteLoading ||
      Boolean(parseWarning) ||
      showTraceBanner ||
      showQuickExplorePanel ||
      (hasViewportContext && searchQuery.trim().length >= 2 && searchScope !== "auto"));
  const listboxId = compact ? "omnibox-listbox-compact" : "omnibox-listbox";

  let runningFlatIndex = -1;

  return (
    <div
      ref={wrapperRef}
      className={`relative ${compact ? "w-64 sm:w-80" : "w-[320px] sm:w-[380px]"} ${className}`}
    >
      {shouldMountGooglePlaces && (
        <GooglePlacesBridge onServicesChange={handleGoogleServicesChange} />
      )}

      <div className="relative flex items-center">
        <input
          type="text"
          role="combobox"
          aria-expanded={showDropdown}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={
            activeIndex >= 0 && flatItems[activeIndex]
              ? `omnibox-option-${flatItems[activeIndex].id}`
              : undefined
          }
          value={searchQuery}
          onChange={onInputChange}
          onFocus={() => {
            if (searchQuery.trim()) setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className={`w-full rounded-lg border border-gray-200 bg-white shadow-sm focus:border-purple-400 focus:outline-none focus:ring-2 focus:ring-purple-100 ${
            compact
              ? "px-3 py-1.5 pr-14 text-[13px]"
              : "px-4 py-2.5 pr-14 text-sm"
          }`}
        />

        <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
          {searchQuery && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Clear search"
              className="rounded p-0.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          {hasViewportContext && (
            <button
              type="button"
              onClick={() => {
                if (isOpen && quickExploreOpen && !searchQuery.trim()) {
                  setIsOpen(false);
                  setQuickExploreOpen(false);
                } else {
                  setQuickExploreOpen(true);
                  setIsOpen(true);
                }
              }}
              aria-label="Explore nearby in map view"
              title="Explore places, MWS, waterbodies & facilities in this map view & surroundings"
              className={`rounded p-0.5 transition-colors ${
                searchScope === "view" || searchScope === "nearby" || quickExploreOpen
                  ? "bg-emerald-50 text-emerald-700"
                  : "text-gray-400 hover:bg-gray-100 hover:text-purple-600"
              }`}
            >
              <Compass className="h-3.5 w-3.5" />
            </button>
          )}
          <Search className="h-4 w-4 text-gray-400" />
        </div>
      </div>

      {showDropdown && (
        <div
          id={listboxId}
          role="listbox"
          className="absolute left-0 right-0 top-full z-[90] mt-1 max-h-[380px] overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-xl"
        >
          {hasViewportContext && (
            <div
              data-testid="omnibox-scope-bar"
              className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-100 bg-slate-50/90 px-2.5 py-1.5"
            >
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Scope
              </span>
              <div className="flex items-center gap-1">
                {[
                  { id: "auto", label: "Smart" },
                  { id: "view", label: "In View" },
                  { id: "nearby", label: "Nearby" },
                  { id: "india", label: "All India" },
                ].map((pill) => {
                  const selected = searchScope === pill.id;
                  return (
                    <button
                      key={pill.id}
                      type="button"
                      aria-pressed={selected}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleScopePillChange(pill.id)}
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium transition-colors ${
                        selected
                          ? "bg-purple-700 text-white shadow-sm"
                          : "border border-slate-200 bg-white text-slate-600 hover:border-purple-300 hover:text-purple-700"
                      }`}
                    >
                      {pill.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {showQuickExplorePanel && (
            <div
              data-testid="omnibox-quick-explore"
              className="border-b border-slate-100 bg-emerald-50/40 px-3 py-2"
            >
              <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-800">
                Explore in map view &amp; nearby
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: "MWS", query: "mws" },
                  { label: "Villages", query: "villages" },
                  { label: "Waterbodies", query: "waterbodies" },
                  { label: "Schools", query: "schools" },
                  { label: "Health / PHC", query: "PHC" },
                ].map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleQuickExploreChip(chip.query)}
                    className="rounded-full border border-emerald-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          {parseWarning && (
            <div
              role="alert"
              className="flex items-start gap-2 border-b border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
              <span>{parseWarning}</span>
            </div>
          )}

          {showTraceBanner && !parseWarning && (
            <div
              data-testid="omnibox-parse-trace"
              className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 bg-indigo-50/50 px-3 py-1.5 text-[11px] text-indigo-800"
            >
              {parseTraceItems.map((chip, i) => (
                <span
                  key={`${chip}-${i}`}
                  className="inline-flex items-center rounded-full border border-indigo-200/80 bg-white px-2 py-0.5 font-medium text-indigo-700"
                >
                  {chip}
                </span>
              ))}
            </div>
          )}

          {CATEGORY_ORDER.map(({ key, title, Icon }) => {
            const items = groupedResults[key] || [];
            if (items.length === 0) return null;

            return (
              <div key={key} className="border-b border-gray-100 last:border-b-0">
                <div className="flex items-center gap-1.5 bg-slate-50 px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  <Icon className="h-3 w-3" />
                  <span>{title}</span>
                </div>
                {items.map((item) => {
                  runningFlatIndex += 1;
                  const idx = runningFlatIndex;
                  const isActive = idx === activeIndex;
                  const badgeInfo = ENTITY_BADGE_MAP[item.entityType] || null;
                  const relPhrase = item.matchMeta?.relativePhrase || item.matchMeta?.relative_phrase;
                  const isInView = Boolean(item.matchMeta?.inView || item.matchMeta?.in_view);

                  return (
                    <button
                      key={item.id}
                      id={`omnibox-option-${item.id}`}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => handleSelectItem(item)}
                      className={`w-full px-3 py-2 text-left transition-colors ${
                        isActive ? "bg-purple-50" : "hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-medium text-slate-800">
                          {item.label}
                        </span>
                        <div className="flex shrink-0 items-center gap-1">
                          {isInView && (
                            <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[9px] font-semibold tracking-wide text-emerald-700">
                              IN VIEW
                            </span>
                          )}
                          {relPhrase && (
                            <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-700">
                              {relPhrase}
                            </span>
                          )}
                          {(item.badge || badgeInfo) && (
                            <span
                              className={`rounded border px-1.5 py-0.5 text-[9px] font-semibold tracking-wide ${
                                badgeInfo?.cls || "bg-slate-100 text-slate-600 border-slate-200"
                              }`}
                            >
                              {item.badge || badgeInfo.label}
                            </span>
                          )}
                        </div>
                      </div>
                      {item.subtitle && (
                        <div className="mt-0.5 truncate text-xs text-slate-500">
                          {item.subtitle}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}

          {isRemoteLoading && (
            <div className="px-3 py-1.5 text-[11px] text-slate-400">
              Searching pan-India places…
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Recoil-connected omnibox used on KYL Dashboard (`stateAtom`, `districtAtom`, `blockAtom`).
 */
const KYLLocationSearchBar = (props) => {
  const [state, setState] = useRecoilState(stateAtom);
  const [district, setDistrict] = useRecoilState(districtAtom);
  const [block, setBlock] = useRecoilState(blockAtom);

  const currentScope = useMemo(
    () => props.currentScope || { state, district, block },
    [props.currentScope, state, district, block]
  );

  const handleScopeChange = useCallback(
    (next) => {
      if (next.state !== undefined) setState(next.state);
      if (next.district !== undefined) setDistrict(next.district);
      if (next.block !== undefined) setBlock(next.block);
      props.onScopeChange?.(next);
    },
    [setState, setDistrict, setBlock, props]
  );

  return (
    <OmniboxSearchBar
      {...props}
      currentScope={currentScope}
      onScopeChange={handleScopeChange}
    />
  );
};

export default KYLLocationSearchBar;
