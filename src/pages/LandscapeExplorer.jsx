import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useRecoilState } from "recoil";
import getStates from "../actions/getStates";
import GeoLibreFrame from "../components/geolibre/GeoLibreFrame";
import { applyMissingDataStyle } from "../components/geolibre/geolibreStyleUtils";
import {
  activeGeoLibreLegends,
  applyProjectSurfaceAppearance,
  buildGeoLibreProject,
  hydrateGeoLibreVectorLayer,
  sanitizeGeoLibreProjectPlugins,
} from "../components/geolibre/geolibreProject";
import {
  isDarkSurfaceBasemap,
  matchBasemapIdFromStyleUrl,
  resolveGeoLibreBasemapStyle,
} from "../config/basemaps.config";
import { GEOLIBRE_CONFIG } from "../config/geolibre.config";
import { setBasemapSelection, useAppearance } from "../theme/appearanceStore";
import LandingNavbar from "../components/landing_navbar";
import { GEOLIBRE_LAYERS } from "../config/geolibreLayers";
import { resolveApiRoot } from "../utils/fuzzySearch";
import {
  blockAtom,
  districtAtom,
  stateAtom,
  stateDataAtom,
} from "../store/locationStore";
import {
  initializeAnalytics,
  trackPageView,
} from "../services/analytics";
import {
  EXPLORE_DATA_LAYERS_NONE,
  buildExploreDataUrl,
  formatCameraParams,
  formatListParam,
  normalizeGeoLibreLayerSlug,
  parseExploreDataDeepLink,
  resolveAdminHierarchy,
  useDeepLinkWriter,
} from "../deepLinks";

const labelOf = (selection) => selection?.label || "";

const scopeKeyOf = (project) => {
  const scope = project?.metadata?.scope;
  return scope ? [scope.state, scope.district, scope.tehsil].join("|") : "";
};

const mergeHydratedVectorLayers = (viewerProject, hydratedLayers) => ({
  ...viewerProject,
  layers: viewerProject.layers.map((layer) => {
    const hydrated = hydratedLayers.get(layer.id);
    if (!hydrated) return layer;
    return {
      ...layer,
      geojson: hydrated.geojson,
      popup: hydrated.popup,
      style: layer.metadata?.loadState !== "loaded" && !layer.style?.vectorStyleStops?.length
        ? hydrated.style : layer.style,
      metadata: {
        ...layer.metadata,
        ...hydrated.metadata,
        corestack: {
          ...layer.metadata?.corestack,
          ...hydrated.metadata?.corestack,
        },
      },
    };
  }),
});

const rememberHydratedVectorLayers = (project, hydratedLayers) => {
  project.layers.forEach((layer) => {
    if (
      layer.type === "geojson" &&
      layer.metadata?.loadState === "loaded"
    ) {
      hydratedLayers.set(layer.id, layer);
    }
  });
};

const visibleLayerSlugsOf = (project) =>
  (project?.layers || [])
    .filter((layer) => layer.visible)
    .map((layer) => normalizeGeoLibreLayerSlug(layer.id))
    .filter(Boolean);

const LandscapeExplorer = () => {
  const {
    resolvedTheme,
    basemapId,
    customBasemapUrl,
    userSelectedBasemap,
  } = useAppearance();
  const [statesData, setStatesData] = useRecoilState(stateDataAtom);
  const [selectedState, setSelectedState] = useRecoilState(stateAtom);
  const [selectedDistrict, setSelectedDistrict] = useRecoilState(districtAtom);
  const [selectedTehsil, setSelectedTehsil] = useRecoilState(blockAtom);
  const routeLocation = useLocation();
  const { patchParams } = useDeepLinkWriter();
  const [project, setProject] = useState(null);
  const [legends, setLegends] = useState([]);
  const [error, setError] = useState("");
  const [retryKey, setRetryKey] = useState(0);
  const [resolvingScope, setResolvingScope] = useState(false);
  const currentScopeKeyRef = useRef("");
  const lazyQueueRef = useRef(Promise.resolve());
  const lazyStateSequenceRef = useRef(0);
  const hydratedLayersRef = useRef(new Map());
  const hydrationDirtyRef = useRef(false);
  const lazyAbortRef = useRef(null);
  const workspaceReadyRef = useRef(false);
  const viewReaderRef = useRef(null);
  const commandRef = useRef(null);
  const latestViewerProjectRef = useRef(null);
  const initialDeepLinkRef = useRef({ scopeKey: "", parsed: null });
  const initialCodeFocusedRef = useRef("");
  const pendingFocusRef = useRef(null);
  const [liveMapView, setLiveMapView] = useState(null);
  const [activeLocationCode, setActiveLocationCode] = useState(null);
  const [resolvedFromSpatial, setResolvedFromSpatial] = useState(null);

  const activeBasemapStyleUrl = useMemo(
    () =>
      resolveGeoLibreBasemapStyle(basemapId, resolvedTheme, {
        customUrl: customBasemapUrl,
        useEnvOverride: !userSelectedBasemap,
      }),
    [basemapId, customBasemapUrl, resolvedTheme, userSelectedBasemap]
  );
  const darkSurface = useMemo(
    () => isDarkSurfaceBasemap(basemapId, resolvedTheme),
    [basemapId, resolvedTheme]
  );
  const viewerConfig = useMemo(
    () => ({ ...GEOLIBRE_CONFIG, theme: resolvedTheme }),
    [resolvedTheme]
  );
  const appearanceRef = useRef({
    basemapId,
    resolvedTheme,
    activeBasemapStyleUrl,
    darkSurface,
  });
  appearanceRef.current = {
    basemapId,
    resolvedTheme,
    activeBasemapStyleUrl,
    darkSurface,
  };

  const parsedDeepLink = useMemo(
    () => parseExploreDataDeepLink(routeLocation.search),
    [routeLocation.search]
  );

  const hasSpatialToken = Boolean(
    parsedDeepLink.code ||
      parsedDeepLink.olc ||
      parsedDeepLink.digipin ||
      parsedDeepLink.q
  );

  const needsAdminLookup = Boolean(
    !(
      parsedDeepLink.scope.state &&
      parsedDeepLink.scope.district &&
      parsedDeepLink.scope.tehsil
    ) &&
      (parsedDeepLink.scope.stateId ||
        parsedDeepLink.scope.districtId ||
        parsedDeepLink.scope.blockId ||
        parsedDeepLink.scope.district ||
        parsedDeepLink.scope.tehsil)
  );

  useEffect(() => {
    if (needsAdminLookup || !hasSpatialToken || !Array.isArray(statesData)) {
      return undefined;
    }
    if (
      parsedDeepLink.scope.state &&
      parsedDeepLink.scope.district &&
      parsedDeepLink.scope.tehsil
    ) {
      return undefined;
    }
    const apiRoot = resolveApiRoot(process.env.REACT_APP_API_URL);
    const parsedCode = parsedDeepLink.parsedCode;
    if (!apiRoot || typeof fetch !== "function" || !parsedCode) return undefined;

    const queryUrl = Number.isFinite(parsedCode.latitude) && Number.isFinite(parsedCode.longitude)
      ? `${apiRoot}/api/v2/get_admin_details_by_latlon/?code=${encodeURIComponent(
          parsedCode.canonicalCode || ""
        )}&latitude=${parsedCode.latitude}&longitude=${parsedCode.longitude}`
      : `${apiRoot}/api/v2/search/?q=${encodeURIComponent(
          parsedDeepLink.code || parsedDeepLink.olc || parsedDeepLink.digipin || parsedDeepLink.q
        )}&limit=1`;

    let cancelled = false;
    setResolvingScope(true);
    fetch(queryUrl)
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        if (cancelled) return;
        const adm =
          body?.data?.admin_details ||
          body?.data?.results?.[0]?.hierarchy ||
          null;
        if (!adm) return;
        const matched = resolveAdminHierarchy(statesData, {
          state: adm.state || adm.State,
          district: adm.district || adm.District,
          block: adm.tehsil || adm.Tehsil || adm.block || adm.Block,
        });
        if (matched.state && matched.district && matched.block) {
          setResolvedFromSpatial(matched);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setResolvingScope(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    hasSpatialToken,
    needsAdminLookup,
    parsedDeepLink.code,
    parsedDeepLink.digipin,
    parsedDeepLink.olc,
    parsedDeepLink.parsedCode,
    parsedDeepLink.q,
    parsedDeepLink.scope.district,
    parsedDeepLink.scope.state,
    parsedDeepLink.scope.tehsil,
    statesData,
  ]);

  useEffect(() => {
    if (statesData !== null) return undefined;
    let cancelled = false;
    if (needsAdminLookup) setResolvingScope(true);
    getStates()
      .then((data) => {
        if (!cancelled) setStatesData(data);
      })
      .finally(() => {
        if (!cancelled) setResolvingScope(false);
      });
    return () => {
      cancelled = true;
    };
  }, [needsAdminLookup, setStatesData, statesData]);

  const resolvedFromIds = useMemo(() => {
    if (!needsAdminLookup || !Array.isArray(statesData)) return null;
    return resolveAdminHierarchy(statesData, parsedDeepLink.scope);
  }, [needsAdminLookup, parsedDeepLink.scope, statesData]);

  const scope = useMemo(
    () => ({
      state:
        parsedDeepLink.scope.state ||
        labelOf(resolvedFromIds?.state) ||
        labelOf(resolvedFromSpatial?.state) ||
        labelOf(selectedState),
      district:
        parsedDeepLink.scope.district ||
        labelOf(resolvedFromIds?.district) ||
        labelOf(resolvedFromSpatial?.district) ||
        labelOf(selectedDistrict),
      tehsil:
        parsedDeepLink.scope.tehsil ||
        labelOf(resolvedFromIds?.block) ||
        labelOf(resolvedFromSpatial?.block) ||
        labelOf(selectedTehsil),
    }),
    [
      parsedDeepLink.scope.district,
      parsedDeepLink.scope.state,
      parsedDeepLink.scope.tehsil,
      resolvedFromIds,
      resolvedFromSpatial,
      selectedDistrict,
      selectedState,
      selectedTehsil,
    ]
  );

  const hasLocation = Boolean(scope.state && scope.district && scope.tehsil);
  const scopeKey = [scope.state, scope.district, scope.tehsil].join("|");

  // Capture initial deep-link options once per tehsil scope so live URL sync
  // (layer toggles / camera pans) never rebuilds the GeoLibre project.
  if (initialDeepLinkRef.current.scopeKey !== scopeKey) {
    initialDeepLinkRef.current = { scopeKey, parsed: parsedDeepLink };
  }
  const initialDeepLink = initialDeepLinkRef.current.parsed || parsedDeepLink;

  // Keep the URL canonical as soon as a valid tehsil scope is known (e.g., when
  // arriving from `/` with Recoil state or via legacy `?block=` / ID-only params).
  useEffect(() => {
    if (!hasLocation) return;
    patchParams(
      {
        state: scope.state,
        district: scope.district,
        tehsil: scope.tehsil,
      },
      {
        replace: true,
        removeKeys: ["block", "stateId", "districtId", "blockId", "tehsilId"],
      }
    );
  }, [hasLocation, patchParams, scope.district, scope.state, scope.tehsil]);

  // Hydrate Recoil location atoms when landing on a direct `/explore_data` URL
  // so navigating back to `/` or `/kyl_dashboard` preserves the selected tehsil.
  useEffect(() => {
    if (!hasLocation || !Array.isArray(statesData)) return;
    if (
      labelOf(selectedState) === scope.state &&
      labelOf(selectedDistrict) === scope.district &&
      labelOf(selectedTehsil) === scope.tehsil
    ) {
      return;
    }
    const matched = resolveAdminHierarchy(statesData, scope);
    if (matched.state && matched.district && matched.block) {
      setSelectedState(matched.state);
      setSelectedDistrict(matched.district);
      setSelectedTehsil(matched.block);
    }
  }, [
    hasLocation,
    scope,
    selectedDistrict,
    selectedState,
    selectedTehsil,
    setSelectedDistrict,
    setSelectedState,
    setSelectedTehsil,
    statesData,
  ]);

  useEffect(() => {
    lazyAbortRef.current?.abort();
    lazyAbortRef.current = new AbortController();
    currentScopeKeyRef.current = scopeKey;
    lazyStateSequenceRef.current += 1;
    lazyQueueRef.current = Promise.resolve();
    hydratedLayersRef.current = new Map();
    hydrationDirtyRef.current = false;
    workspaceReadyRef.current = false;
    latestViewerProjectRef.current = null;
    setLiveMapView(null);
    setLegends([]);
    return () => lazyAbortRef.current?.abort();
  }, [scopeKey, retryKey]);

  useEffect(() => {
    initializeAnalytics();
    trackPageView("/explore_data");
  }, []);

  useEffect(() => {
    if (!hasLocation) return undefined;
    const controller = new AbortController();
    const initialOptions = initialDeepLinkRef.current.parsed || parsedDeepLink;
    setProject(null);
    setError("");

    const fallbackSpatialCamera =
      !initialOptions.camera &&
      initialOptions.parsedCode &&
      Number.isFinite(initialOptions.parsedCode.latitude) &&
      Number.isFinite(initialOptions.parsedCode.longitude)
        ? initialOptions.parsedCode.bbox
          ? { mode: "bbox", bbox: initialOptions.parsedCode.bbox }
          : {
              mode: "camera",
              center: [
                initialOptions.parsedCode.longitude,
                initialOptions.parsedCode.latitude,
              ],
              zoom:
                initialOptions.parsedCode.zoom ||
                (initialOptions.parsedCode.isCoarse ? 13 : 15),
            }
        : null;

    buildGeoLibreProject({
      state: scope.state,
      district: scope.district,
      tehsil: scope.tehsil,
      basemapId: appearanceRef.current.basemapId,
      basemapStyleUrl:
        (!userSelectedBasemap && initialOptions.basemap) ||
        appearanceRef.current.activeBasemapStyleUrl,
      theme: appearanceRef.current.resolvedTheme,
      initialVisibleLayers: initialOptions.hasExplicitLayers
        ? initialOptions.layers
        : null,
      initialCamera: initialOptions.camera || fallbackSpatialCamera,
      signal: controller.signal,
      viewport: {
        width: Math.max(window.innerWidth - 340, 320),
        height: Math.max(window.innerHeight - 100, 320),
      },
    })
      .then((nextProject) => {
        if (controller.signal.aborted) return;
        setProject(nextProject);
        setLegends(activeGeoLibreLegends(nextProject));
      })
      .catch((buildError) => {
        if (controller.signal.aborted) return;
        setError(
          buildError instanceof Error
            ? buildError.message
            : "The tehsil project could not be generated."
        );
      });

    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasLocation, retryKey, scope.state, scope.district, scope.tehsil]);

  const syncProjectToUrl = useCallback(
    (viewerProject, { debounceMs = 300 } = {}) => {
      if (!viewerProject || scopeKeyOf(viewerProject) !== currentScopeKeyRef.current) {
        return;
      }
      const visibleSlugs = visibleLayerSlugsOf(viewerProject);
      const cameraParams = formatCameraParams(viewerProject.mapView);
      const patch = {
        layers: visibleSlugs.length
          ? formatListParam(visibleSlugs)
          : EXPLORE_DATA_LAYERS_NONE,
        ...cameraParams,
      };
      const removeKeys = ["bbox", "lon", "z"];
      if (!cameraParams.bearing) removeKeys.push("bearing");
      if (!cameraParams.pitch) removeKeys.push("pitch");
      patchParams(patch, { replace: true, debounceMs, removeKeys });
    },
    [patchParams]
  );

  const updateLiveMapViewIfMoved = useCallback((nextMapView) => {
    if (!nextMapView || typeof nextMapView !== "object") return;
    const center = Array.isArray(nextMapView.center) && nextMapView.center.length >= 2
      ? [Number(nextMapView.center[0]), Number(nextMapView.center[1])]
      : null;
    const zoom = Number.isFinite(Number(nextMapView.zoom)) ? Number(nextMapView.zoom) : null;
    const bbox =
      Array.isArray(nextMapView.bbox) &&
      nextMapView.bbox.length === 4 &&
      nextMapView.bbox.every((v) => Number.isFinite(Number(v)))
        ? nextMapView.bbox.map(Number)
        : null;
    if (!center || !center.every(Number.isFinite)) return;
    setLiveMapView((prev) => {
      if (prev) {
        const sameCenter =
          Math.abs(prev.center[0] - center[0]) < 0.002 &&
          Math.abs(prev.center[1] - center[1]) < 0.002;
        const sameZoom =
          prev.zoom == null && zoom == null
            ? true
            : prev.zoom != null && zoom != null && Math.abs(prev.zoom - zoom) < 0.25;
        const sameBbox =
          (!prev.bbox && !bbox) ||
          (prev.bbox &&
            bbox &&
            prev.bbox.every((v, idx) => Math.abs(v - bbox[idx]) < 0.002));
        if (sameCenter && sameZoom && sameBbox) return prev;
      }
      return { center, zoom, bbox };
    });
  }, []);

  const handleWorkspaceReady = useCallback(() => {
    workspaceReadyRef.current = true;
    if (latestViewerProjectRef.current) {
      syncProjectToUrl(latestViewerProjectRef.current, { debounceMs: 0 });
      updateLiveMapViewIfMoved(latestViewerProjectRef.current.mapView);
    }
    if (typeof viewReaderRef.current === "function") {
      Promise.resolve(viewReaderRef.current())
        .then((view) => {
          if (view) updateLiveMapViewIfMoved(view);
        })
        .catch(() => {});
    }
    const pending = pendingFocusRef.current;
    if (pending && pending.scopeKey === scopeKey) {
      pendingFocusRef.current = null;
      const target = pending.parsed;
      const label = target.label || target.displayCode || target.canonicalCode;
      const targetZoom = target.zoom || (target.isCoarse ? 13 : 15);
      commandRef.current?.focusLocation?.({
        lat: target.latitude,
        lon: target.longitude,
        zoom: targetZoom,
        bbox: target.bbox || undefined,
        geojson: target.geojson || undefined,
        label,
      });
      setActiveLocationCode({
        latitude: target.latitude,
        longitude: target.longitude,
        entityType: target.entityType || "point",
        entityId: target.entityId || null,
        entityName: label,
        state: scope.state,
        district: scope.district,
        tehsil: scope.tehsil,
        code: target.canonicalCode || label,
      });
      return;
    }
    const parsedCode = initialDeepLink.parsedCode;
    if (
      parsedCode &&
      Number.isFinite(parsedCode.latitude) &&
      Number.isFinite(parsedCode.longitude) &&
      initialCodeFocusedRef.current !== `${scopeKey}:${parsedCode.canonicalCode}`
    ) {
      initialCodeFocusedRef.current = `${scopeKey}:${parsedCode.canonicalCode}`;
      const label = parsedCode.displayCode || parsedCode.canonicalCode;
      commandRef.current?.focusLocation?.({
        lat: parsedCode.latitude,
        lon: parsedCode.longitude,
        zoom: parsedCode.zoom || (parsedCode.isCoarse ? 13 : 15),
        bbox: parsedCode.bbox || undefined,
        label,
      });
      setActiveLocationCode({
        latitude: parsedCode.latitude,
        longitude: parsedCode.longitude,
        entityType: parsedCode.entityType || "point",
        entityId: parsedCode.entityId || null,
        entityName: label,
        state: scope.state,
        district: scope.district,
        tehsil: scope.tehsil,
        code: parsedCode.canonicalCode || label,
      });
    }
  }, [initialDeepLink.parsedCode, scope.district, scope.state, scope.tehsil, scopeKey, syncProjectToUrl, updateLiveMapViewIfMoved]);

  const handleSearchLocationSelect = useCallback(
    (loc) => {
      if (!loc?.state) return;
      const nextState = loc.state;
      const nextDistrict = loc.district || null;
      const nextBlock = loc.block || null;
      const nextScopeKey = [
        nextState?.label || "",
        nextDistrict?.label || "",
        nextBlock?.label || "",
      ].join("|");
      const scopeChanging = Boolean(
        nextState?.label && nextDistrict?.label && nextBlock?.label && nextScopeKey !== scopeKey
      );
      setSelectedState(nextState);
      setSelectedDistrict(nextDistrict);
      setSelectedTehsil(nextBlock);
      if (scopeChanging) {
        setActiveLocationCode(null);
      }

      if (nextState?.label && nextDistrict?.label && nextBlock?.label) {
        const hasCoords = Number.isFinite(loc.latitude) && Number.isFinite(loc.longitude);
        const focusCode =
          loc.locationCodes?.coreStackCode ||
          loc.locationCodes?.core_stack_code ||
          loc.locationCodes?.olc ||
          null;
        if (scopeChanging && hasCoords) {
          pendingFocusRef.current = {
            scopeKey: nextScopeKey,
            parsed: {
              latitude: loc.latitude,
              longitude: loc.longitude,
              bbox: loc.bbox || null,
              zoom: loc.bbox ? 14 : 15,
              canonicalCode: focusCode,
              displayCode: loc.name || focusCode,
              label: loc.name || focusCode,
              entityType: loc.type || "place",
              entityId: loc.id || null,
            },
          };
        }
        patchParams(
          {
            state: nextState.label,
            district: nextDistrict.label,
            tehsil: nextBlock.label,
            ...(scopeChanging && hasCoords
              ? {
                  ...(focusCode ? { code: focusCode } : {}),
                  ...formatCameraParams({
                    lat: loc.latitude,
                    lng: loc.longitude,
                    zoom: loc.bbox ? 14 : 15,
                  }),
                }
              : {}),
          },
          { replace: false }
        );
      }
    },
    [patchParams, scopeKey, setSelectedDistrict, setSelectedState, setSelectedTehsil]
  );

  const handleSearchCodeSelect = useCallback(
    (parsed) => {
      if (!parsed || !Number.isFinite(parsed.latitude) || !Number.isFinite(parsed.longitude)) {
        return;
      }
      const label = parsed.label || parsed.displayCode || parsed.canonicalCode;
      const targetZoom = parsed.zoom || (parsed.isCoarse ? 13 : 15);
      if (
        pendingFocusRef.current &&
        pendingFocusRef.current.scopeKey !== scopeKey &&
        parsed.scheme === "place"
      ) {
        pendingFocusRef.current = {
          scopeKey: pendingFocusRef.current.scopeKey,
          parsed: {
            ...pendingFocusRef.current.parsed,
            ...parsed,
            label,
            zoom: targetZoom,
          },
        };
        return;
      }
      commandRef.current?.focusLocation?.({
        lat: parsed.latitude,
        lon: parsed.longitude,
        zoom: targetZoom,
        bbox: parsed.bbox || undefined,
        geojson: parsed.geojson || undefined,
        label,
      });
      setActiveLocationCode({
        latitude: parsed.latitude,
        longitude: parsed.longitude,
        entityType: parsed.entityType || "point",
        entityId: parsed.entityId || null,
        entityName: label,
        state: scope.state || parsed.hierarchy?.state || null,
        district: scope.district || parsed.hierarchy?.district || null,
        tehsil: scope.tehsil || parsed.hierarchy?.tehsil || null,
        code: parsed.canonicalCode || label,
      });
      if (hasLocation) {
        patchParams(
          {
            code: parsed.canonicalCode || label,
            ...formatCameraParams({
              lat: parsed.latitude,
              lng: parsed.longitude,
              zoom: targetZoom,
            }),
          },
          { replace: true, removeKeys: ["olc", "digipin"] }
        );
      }
    },
    [hasLocation, patchParams, scope.district, scope.state, scope.tehsil, scopeKey]
  );

  const handleSearchEntitySelect = useCallback(
    (item) => {
      if (!item) return;
      const lat = Number(item.latitude ?? item.centroid?.lat);
      const lon = Number(item.longitude ?? item.centroid?.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
      const code =
        item.locationCodes?.coreStackCode ||
        item.locationCodes?.core_stack_code ||
        item.locationCodes?.olc ||
        item.label;
      handleSearchCodeSelect({
        scheme: item.entityType || "entity",
        canonicalCode: code,
        displayCode: item.label || item.name || code,
        label: item.label || item.name || code,
        entityType: item.entityType || "entity",
        entityId: item.entityId ?? null,
        latitude: lat,
        longitude: lon,
        bbox: item.bbox || null,
        geojson: item.raw?.geometry ? item.raw : undefined,
        zoom: 14,
      });
    },
    [handleSearchCodeSelect]
  );

  const handleSearchLayerSelect = useCallback(
    (item) => {
      const layerId =
        item?.geolibreLayerId ||
        (item?.layerId?.startsWith("corestack-")
          ? item.layerId
          : `corestack-${item?.layerId}`);
      if (!layerId) return;
      commandRef.current?.setVisibility?.(layerId, true);
    },
    []
  );

  const exploreEntityData = useMemo(() => {
    const layers = project?.layers;
    if (!Array.isArray(layers) || layers.length === 0) return null;
    const featuresByLayerIds = (ids) => {
      for (const id of ids) {
        const layer = layers.find((l) => l.id === id);
        if (layer?.geojson?.features?.length) {
          return layer.geojson.features;
        }
      }
      return [];
    };
    const mwsFeatures = featuresByLayerIds([
      "corestack-mws_layers",
      "corestack-hydrological_boundaries",
    ]);
    const boundaryFeatures = featuresByLayerIds([
      "corestack-administrative_boundaries",
      "corestack-demographics",
    ]);
    const waterbodyFeatures = featuresByLayerIds([
      "corestack-remote_sensed_waterbodies",
      "corestack-waterbodies",
    ]);
    if (!mwsFeatures.length && !boundaryFeatures.length && !waterbodyFeatures.length) {
      return null;
    }
    return { mwsFeatures, boundaryFeatures, waterbodyFeatures };
  }, [project?.layers]);

  const referenceCenter = useMemo(() => {
    const activeView = liveMapView || project?.mapView;
    const center = activeView?.center;
    if (Array.isArray(center) && center.length >= 2 && center.every(Number.isFinite)) {
      return {
        lon: center[0],
        lat: center[1],
        zoom: Number.isFinite(Number(activeView?.zoom)) ? Number(activeView.zoom) : null,
        bbox:
          Array.isArray(activeView?.bbox) &&
          activeView.bbox.length === 4 &&
          activeView.bbox.every(Number.isFinite)
            ? activeView.bbox
            : null,
        label: scope.tehsil || scope.district,
      };
    }
    return null;
  }, [liveMapView, project?.mapView, scope.district, scope.tehsil]);

  const exploreSearchConfig = useMemo(
    () => ({
      statesData: statesData || [],
      currentScope: {
        state: selectedState || scope.state,
        district: selectedDistrict || scope.district,
        block: selectedTehsil || scope.tehsil,
      },
      entityData: exploreEntityData,
      layers: GEOLIBRE_LAYERS,
      referenceCenter,
      onLocationSelect: handleSearchLocationSelect,
      onCodeSelect: handleSearchCodeSelect,
      onEntitySelect: handleSearchEntitySelect,
      onLayerSelect: handleSearchLayerSelect,
    }),
    [
      exploreEntityData,
      handleSearchCodeSelect,
      handleSearchEntitySelect,
      handleSearchLayerSelect,
      handleSearchLocationSelect,
      referenceCenter,
      scope.district,
      scope.state,
      scope.tehsil,
      selectedDistrict,
      selectedState,
      selectedTehsil,
      statesData,
    ]
  );

  const resolveShareUrl = useCallback(async () => {
    if (!hasLocation) return window.location.href;
    const liveView =
      (await viewReaderRef.current?.()) ||
      latestViewerProjectRef.current?.mapView ||
      project?.mapView ||
      null;
    const activeProject = latestViewerProjectRef.current || project;
    const visibleSlugs = activeProject ? visibleLayerSlugsOf(activeProject) : null;
    const cameraParams = formatCameraParams(liveView);
    const patch = {
      state: scope.state,
      district: scope.district,
      tehsil: scope.tehsil,
      ...(visibleSlugs !== null
        ? {
            layers: visibleSlugs.length
              ? formatListParam(visibleSlugs)
              : EXPLORE_DATA_LAYERS_NONE,
          }
        : {}),
      ...cameraParams,
    };
    const removeKeys = ["block", "bbox", "lon", "z"];
    if (!cameraParams.bearing) removeKeys.push("bearing");
    if (!cameraParams.pitch) removeKeys.push("pitch");
    patchParams(patch, { replace: true, debounceMs: 0, removeKeys });

    return buildExploreDataUrl(
      {
        ...scope,
        layers: visibleSlugs ?? undefined,
        camera: liveView,
        basemap: initialDeepLink.basemap,
        hover: initialDeepLink.hover === true,
        code: activeLocationCode?.code || initialDeepLink.code,
        olc: activeLocationCode?.code ? "" : initialDeepLink.olc,
        digipin: activeLocationCode?.code ? "" : initialDeepLink.digipin,
        q: initialDeepLink.q,
      },
      { origin: window.location.origin }
    );
  }, [
    activeLocationCode?.code,
    hasLocation,
    initialDeepLink.basemap,
    initialDeepLink.code,
    initialDeepLink.digipin,
    initialDeepLink.hover,
    initialDeepLink.olc,
    initialDeepLink.q,
    patchParams,
    project,
    scope,
  ]);

  const handleProjectState = useCallback((viewerProject) => {
    const viewerScopeKey = scopeKeyOf(viewerProject);
    if (viewerScopeKey !== currentScopeKeyRef.current) return;
    latestViewerProjectRef.current = viewerProject;
    updateLiveMapViewIfMoved(viewerProject?.mapView);
    if (viewerScopeKey === currentScopeKeyRef.current) {
      setLegends(activeGeoLibreLegends(viewerProject));
    }
    const {
      basemapId: activeBasemapId,
      resolvedTheme: activeTheme,
      activeBasemapStyleUrl: expectedStyleUrl,
      darkSurface: isDarkSurface,
    } = appearanceRef.current;
    if (
      viewerProject?.basemapStyleUrl &&
      viewerProject.basemapStyleUrl !== expectedStyleUrl
    ) {
      const matchedId = matchBasemapIdFromStyleUrl(
        viewerProject.basemapStyleUrl,
        activeTheme,
        activeBasemapId
      );
      if (matchedId && matchedId !== activeBasemapId) {
        setBasemapSelection(matchedId);
      }
    }
    if (workspaceReadyRef.current) {
      syncProjectToUrl(viewerProject, { debounceMs: 300 });
    }
    const sequence = lazyStateSequenceRef.current + 1;
    lazyStateSequenceRef.current = sequence;

    lazyQueueRef.current = lazyQueueRef.current
      .catch(() => undefined)
      .then(async () => {
        const controller = lazyAbortRef.current;
        if (viewerScopeKey !== currentScopeKeyRef.current || controller?.signal.aborted) return;

        const mergedProject = mergeHydratedVectorLayers(
          viewerProject,
          hydratedLayersRef.current
        );
        let nextProject = mergedProject;
        const styledLayers = nextProject.layers.map((layer) =>
          applyMissingDataStyle(layer, { darkSurface: isDarkSurface })
        );
        const missingStyleChanged = styledLayers.some((layer, index) => layer !== nextProject.layers[index]);
        if (missingStyleChanged) nextProject = { ...nextProject, layers: styledLayers };
        const layersToLoad = nextProject.layers.filter(
          (layer) =>
            layer.type === "geojson" &&
            layer.visible &&
            ["unloaded", "error"].includes(layer.metadata?.loadState)
        );

        for (const layer of layersToLoad) {
          nextProject = await hydrateGeoLibreVectorLayer({
            project: nextProject,
            layerId: layer.id,
            signal: controller?.signal,
          });
          if (controller?.signal.aborted) return;
          // One NREGA request hydrates every independently toggleable work-type
          // layer. Remember every hydrated sibling so a later visibility event
          // cannot merge against stale empty data.
          rememberHydratedVectorLayers(
            nextProject,
            hydratedLayersRef.current
          );
          hydrationDirtyRef.current = true;
        }

        if (
          viewerScopeKey !== currentScopeKeyRef.current ||
          sequence !== lazyStateSequenceRef.current ||
          (!layersToLoad.length && !hydrationDirtyRef.current && !missingStyleChanged)
        ) {
          return;
        }

        // A visibility-only state already lives inside the GeoLibre iframe.
        // Sending it back as a full project would recreate every native raster
        // source and make an already-loaded WMS layer fetch its tiles again.
        // Only replace the project when lazy vector hydration supplied new data.
        nextProject = sanitizeGeoLibreProjectPlugins(nextProject);
        nextProject.styles = Object.fromEntries(nextProject.layers.map(layer => [layer.id, layer.style]));
        rememberHydratedVectorLayers(nextProject, hydratedLayersRef.current);
        hydrationDirtyRef.current = false;
        setProject(nextProject);
      }).catch(loadError => {
        if (loadError?.name !== "AbortError" && viewerScopeKey === currentScopeKeyRef.current) {
          setError(loadError instanceof Error ? loadError.message : "A layer could not be prepared.");
        }
      });
  }, [syncProjectToUrl, updateLiveMapViewIfMoved]);

  const effectiveDisplayBasemapUrl =
    !userSelectedBasemap &&
    typeof initialDeepLink.basemap === "string" &&
    /^https?:\/\//i.test(initialDeepLink.basemap)
      ? initialDeepLink.basemap
      : activeBasemapStyleUrl;

  const displayProject = useMemo(
    () =>
      project
        ? applyProjectSurfaceAppearance(project, {
            basemapStyleUrl: effectiveDisplayBasemapUrl,
            darkSurface,
          })
        : null,
    [darkSurface, effectiveDisplayBasemapUrl, project]
  );

  if (!hasLocation && resolvingScope) {
    return (
      <div className="flex h-screen flex-col bg-slate-100 dark:bg-slate-950">
        <LandingNavbar
          downloadScope={scope}
          exploreSearch={exploreSearchConfig}
          activeLocationCode={activeLocationCode}
          onClearLocationCode={() => setActiveLocationCode(null)}
        />
        <main className="flex min-h-0 flex-1 items-center justify-center p-6">
          <div className="max-w-md rounded-2xl bg-white p-7 text-center shadow-xl dark:border dark:border-slate-700 dark:bg-slate-900">
            <div className="mx-auto h-9 w-9 animate-spin rounded-full border-4 border-purple-100 border-t-purple-700" />
            <h1 className="mt-4 text-base font-semibold text-slate-900 dark:text-slate-100">
              Resolving location
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              Looking up the requested state, district, and tehsil…
            </p>
          </div>
        </main>
      </div>
    );
  }

  if (!hasLocation) {
    return (
      <div className="flex h-screen flex-col bg-slate-100 dark:bg-slate-950">
        <LandingNavbar
          downloadScope={scope}
          exploreSearch={exploreSearchConfig}
          activeLocationCode={activeLocationCode}
          onClearLocationCode={() => setActiveLocationCode(null)}
        />
        <main className="flex min-h-0 flex-1 items-center justify-center p-6">
          <div className="max-w-md rounded-2xl bg-white p-7 text-center shadow-xl dark:border dark:border-slate-700 dark:bg-slate-900">
            <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
              Select a tehsil first
            </h1>
            <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">
              GeoLibre projects are generated for a selected state, district,
              and tehsil.
            </p>
            <Link
              to="/"
              className="mt-5 inline-flex rounded-lg bg-purple-700 px-4 py-2 text-sm font-semibold text-white hover:bg-purple-800"
            >
              Select location
            </Link>
          </div>
        </main>
      </div>
    );
  }

  const failures =
    project?.metadata?.layerLoading?.initialLoadFailures?.length || 0;
  const lazyFailures =
    project?.metadata?.layerLoading?.lazyLoadFailures?.length || 0;
  const totalFailures = failures + lazyFailures;
  const warning = totalFailures
    ? `${totalFailures} layer${totalFailures === 1 ? "" : "s"} could not be loaded. Toggle the layer off and on to retry.`
    : "";

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-white dark:bg-slate-950">
      <LandingNavbar
        downloadScope={scope}
        resolveShareUrl={resolveShareUrl}
        exploreSearch={exploreSearchConfig}
        activeLocationCode={activeLocationCode}
        onClearLocationCode={() => setActiveLocationCode(null)}
      />
      <GeoLibreFrame
        key={`${scopeKey}:${retryKey}`}
        project={displayProject}
        viewerConfig={viewerConfig}
        preparationError={error}
        warning={warning}
        legends={legends}
        hoverEnabled={initialDeepLink.hover === true}
        viewReaderRef={viewReaderRef}
        commandRef={commandRef}
        onWorkspaceReady={handleWorkspaceReady}
        onProjectState={handleProjectState}
        onRetry={() => setRetryKey((value) => value + 1)}
      />
    </div>
  );
};

export default LandscapeExplorer;
