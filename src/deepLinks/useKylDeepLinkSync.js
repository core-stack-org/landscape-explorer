import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { fromLonLat, toLonLat } from "ol/proj";
import { FILTER_BY_NAME } from "../components/utils/filtersIndex";
import {
  formatCameraParams,
  formatListParam,
  parseKylDashboardDeepLink,
} from "./codec";
import { resolveAdminHierarchy } from "./locationResolver";
import { resolveApiRoot, searchCatalogIndex, searchTehsilEntities, buildCatalogSearchIndex, buildTehsilEntitiesIndex } from "../utils/fuzzySearch";
import { ALL_FILTERS } from "../components/utils/filtersIndex";
import { parseLocationSearchInput } from "../utils/locationCodes";
import { useDeepLinkWriter } from "./useDeepLink";

const MAP_PROJECTION = "EPSG:3857";
const DEFAULT_LULC_YEAR = "24_25";

function hasAnyAdminParam(scope) {
  return Boolean(
    scope.state ||
      scope.district ||
      scope.tehsil ||
      scope.stateId ||
      scope.districtId ||
      scope.blockId
  );
}

function findVillageName(villageId, villageJson, boundaryLayerRef) {
  const target = String(villageId);
  if (Array.isArray(villageJson)) {
    const match = villageJson.find(
      (v) => String(v.village_id ?? v.vill_ID ?? v.id) === target
    );
    if (match) {
      return match.village_name || match.vill_name || match.name || null;
    }
  }
  const features = boundaryLayerRef?.current?.getSource?.()?.getFeatures?.() || [];
  for (const feat of features) {
    const props = feat.getProperties?.() || {};
    const id = props.vill_ID ?? props.village_id;
    if (id != null && String(id) === target) {
      return props.vill_name || props.village_name || props.name || null;
    }
  }
  return null;
}

/**
 * Bidirectional deep-link hydration and URL sync for `/kyl_dashboard`.
 *
 * Keeps URL state synchronized across all KYL levels:
 *   - Admin scope: `state`, `district`, `tehsil` (also accepts `block` and IDs)
 *   - Entities: `mws`, `village`, `waterbody`, `farm`
 *   - Sidebar state: `tab`, `view`
 *   - Map layers & overlays: `year`, `layer`, `overlays`, `mwsBoundary`, `villagesBoundary`
 *   - Camera: `lat`, `lng`, `zoom`
 */
export function useKylDeepLinkSync({
  statesData,
  state,
  setState,
  district,
  setDistrict,
  block,
  setBlock,
  lulcYear,
  setLulcYear,
  showMWS,
  setShowMWS,
  showVillages,
  setShowVillages,
  showWB,
  showFarmBoundaries,
  showPlans,
  showStewards,
  showConnectivity,
  currentLayer,
  handleLayerSelection,
  manualSelectedMWS,
  setManualSelectedMWS,
  updateSelectedMWSStyle,
  setSelectedMWSProfile,
  setHighlightMWS,
  setSelectedWaterbodyProfile,
  mapRef,
  mwsLayerRef,
  boundaryLayerRef,
  waterbodiesLayerRef,
  boundaryLoadedVersion,
  villageJson,
  mapHits,
  setMapHits,
  activeTab,
  setActiveTab,
  panelView,
  setPanelView,
  overlayActionsRef,
  setSearchLatLong = null,
}) {
  const location = useLocation();
  const { patchParams, flush } = useDeepLinkWriter();

  const initialLinkRef = useRef(null);
  if (initialLinkRef.current === null) {
    initialLinkRef.current = parseKylDashboardDeepLink(location.search);
  }

  const [scopeHydrated, setScopeHydrated] = useState(false);
  const [entitiesRestored, setEntitiesRestored] = useState(false);
  const initialBlockRestoredRef = useRef(false);
  const initialViewAppliedRef = useRef(false);
  const initialCodeAppliedRef = useRef(false);
  const waterbodyRestoreAttachedRef = useRef(false);

  const hasInitialEntityParams = Boolean(
    initialLinkRef.current.mwsIds.length > 0 ||
      initialLinkRef.current.villageId ||
      initialLinkRef.current.waterbodyId ||
      initialLinkRef.current.farmId ||
      initialLinkRef.current.tab ||
      initialLinkRef.current.view ||
      initialLinkRef.current.layer ||
      initialLinkRef.current.overlays.length > 0 ||
      initialLinkRef.current.code ||
      initialLinkRef.current.olc ||
      initialLinkRef.current.digipin ||
      initialLinkRef.current.q
  );

  // 1. Apply immediate non-async deep-link defaults (year, boundary visibility) once.
  useEffect(() => {
    const initial = initialLinkRef.current;
    if (initial.year && setLulcYear) {
      setLulcYear(initial.year);
    }
    if (initial.mwsBoundary === false) {
      setShowMWS(false);
    }
    if (initial.villagesBoundary === false) {
      setShowVillages(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2. Resolve admin scope (state / district / tehsil) from URL once statesData loads.
  //    Also supports deep links with only ?code= / ?olc= / ?digipin= / ?q=<spatial code>.
  useEffect(() => {
    if (scopeHydrated) return;
    const initial = initialLinkRef.current;
    const hasSpatialParam = Boolean(initial.code || initial.olc || initial.digipin || initial.q);

    if (!hasAnyAdminParam(initial.scope)) {
      if (!hasSpatialParam) {
        setScopeHydrated(true);
        setEntitiesRestored(true);
        return;
      }

      if (!Array.isArray(statesData) || statesData.length === 0) return;

      const parsedSpatial = initial.parsedCode || parseLocationSearchInput(
        initial.code || initial.olc || initial.digipin || initial.q
      );

      if (parsedSpatial && Number.isFinite(parsedSpatial.latitude) && Number.isFinite(parsedSpatial.longitude)) {
        if (setSearchLatLong) {
          setSearchLatLong([parsedSpatial.latitude, parsedSpatial.longitude]);
        } else if (mapRef.current && !initialViewAppliedRef.current) {
          initialViewAppliedRef.current = true;
          const view = mapRef.current.getView?.();
          view?.cancelAnimations?.();
          view?.setCenter?.(fromLonLat([parsedSpatial.longitude, parsedSpatial.latitude], MAP_PROJECTION));
          view?.setZoom?.(parsedSpatial.isCoarse ? 11 : 15);
        }

        const apiRoot = resolveApiRoot(process.env.REACT_APP_API_URL);
        if (apiRoot && typeof fetch === "function") {
          let cancelled = false;
          fetch(
            `${apiRoot}/api/v2/get_admin_details_by_latlon/?code=${encodeURIComponent(
              parsedSpatial.canonicalCode
            )}`
          )
            .then((resp) => (resp.ok ? resp.json() : null))
            .then((body) => {
              if (cancelled) return;
              const adm = body?.data?.admin_details;
              if (adm) {
                const resolved = resolveAdminHierarchy(statesData, {
                  state: adm.State,
                  district: adm.District,
                  tehsil: adm.Tehsil,
                });
                if (resolved.state) setState(resolved.state);
                if (resolved.district) setDistrict(resolved.district);
                if (resolved.block) setBlock(resolved.block);
              }
              setScopeHydrated(true);
              setEntitiesRestored(true);
            })
            .catch(() => {
              if (!cancelled) {
                setScopeHydrated(true);
                setEntitiesRestored(true);
              }
            });
          return () => {
            cancelled = true;
          };
        }
      }

      setScopeHydrated(true);
      setEntitiesRestored(true);
      return;
    }

    if (!Array.isArray(statesData) || statesData.length === 0) return;

    const resolved = resolveAdminHierarchy(statesData, initial.scope);
    if (resolved.state) setState(resolved.state);
    if (resolved.district) setDistrict(resolved.district);
    if (resolved.block) setBlock(resolved.block);
    setScopeHydrated(true);
    if (!resolved.block || !hasInitialEntityParams) {
      setEntitiesRestored(true);
    }
  }, [hasInitialEntityParams, mapRef, scopeHydrated, setBlock, setDistrict, setSearchLatLong, setState, statesData]);

  // 3. Restore lower-level entities, overlays, layer, tab/view, and camera once
  //    the initial tehsil's boundaries are loaded.
  useEffect(() => {
    if (!boundaryLoadedVersion || initialBlockRestoredRef.current) return;
    if (!block) return;

    const initial = initialLinkRef.current;
    initialBlockRestoredRef.current = true;

    // 3a. Camera override (or spatial code target when no explicit camera URL coords exist)
    if (
      !initialViewAppliedRef.current &&
      initial.camera?.mode === "camera" &&
      mapRef.current
    ) {
      initialViewAppliedRef.current = true;
      const view = mapRef.current.getView();
      view.cancelAnimations();
      view.setCenter(fromLonLat([initial.camera.lng, initial.camera.lat], MAP_PROJECTION));
      view.setZoom(initial.camera.zoom);
    } else if (
      !initialCodeAppliedRef.current &&
      initial.parsedCode &&
      Number.isFinite(initial.parsedCode.latitude) &&
      Number.isFinite(initial.parsedCode.longitude)
    ) {
      initialCodeAppliedRef.current = true;
      initialViewAppliedRef.current = true;
      if (setSearchLatLong) {
        setSearchLatLong([initial.parsedCode.latitude, initial.parsedCode.longitude]);
      } else if (mapRef.current) {
        const view = mapRef.current.getView();
        view.cancelAnimations();
        view.setCenter(
          fromLonLat([initial.parsedCode.longitude, initial.parsedCode.latitude], MAP_PROJECTION)
        );
        view.setZoom(initial.parsedCode.isCoarse ? 11 : 15);
      }
    }

    // 3b-pre. Resolve free-text `?q=` entity or indicator match within loaded tehsil if explicit entity IDs weren't given
    if (
      initial.q &&
      initial.mwsIds.length === 0 &&
      !initial.villageId &&
      !initial.waterbodyId
    ) {
      const mwsFeatures = mwsLayerRef.current?.getSource?.()?.getFeatures?.() || [];
      const boundaryFeatures = boundaryLayerRef?.current?.getSource?.()?.getFeatures?.() || [];
      const entityIndex = buildTehsilEntitiesIndex({
        mwsFeatures,
        boundaryFeatures,
        villageJson,
      });
      const hits = searchTehsilEntities(entityIndex, initial.q, { limit: 1, minScore: 0.72 });
      const top = hits[0];
      if (top?.entityType === "mws" && mwsLayerRef.current) {
        const matched = mwsFeatures.find((f) => String(f.get("uid")) === String(top.entityId));
        if (matched) {
          setManualSelectedMWS([top.entityId]);
          updateSelectedMWSStyle([top.entityId]);
          setHighlightMWS(top.entityId);
          setSelectedMWSProfile(matched.getProperties());
          setMapHits((prev) => ({
            ...prev,
            mws: { uid: top.entityId, properties: matched.getProperties() },
            clickId: prev.clickId + 1,
          }));
          setActiveTab("mws");
        }
      } else if (top?.entityType === "village") {
        setMapHits((prev) => ({
          ...prev,
          village: { id: top.entityId, properties: top.properties || { vill_name: top.label } },
          clickId: prev.clickId + 1,
        }));
        setActiveTab("village");
      } else if (!initial.layer && handleLayerSelection) {
        const catIndex = buildCatalogSearchIndex({ filters: ALL_FILTERS });
        const catHit = searchCatalogIndex(catIndex, initial.q, {
          limit: 1,
          minScore: 0.78,
          entityTypes: ["indicator_filter"],
        })[0];
        if (catHit?.item) {
          handleLayerSelection(catHit.item);
        }
      }
    }

    // 3b. MWS selection
    let primaryMwsUid = null;
    if (initial.mwsIds.length > 0 && mwsLayerRef.current) {
      const targetSet = new Set(initial.mwsIds.map(String));
      const features = mwsLayerRef.current.getSource?.()?.getFeatures?.() || [];
      const matchedFeatures = features.filter((f) =>
        targetSet.has(String(f.get("uid")))
      );
      if (matchedFeatures.length > 0) {
        const matchedUids = matchedFeatures.map((f) => f.get("uid"));
        primaryMwsUid = matchedUids[0];
        setManualSelectedMWS(matchedUids);
        updateSelectedMWSStyle(matchedUids);
        setHighlightMWS(primaryMwsUid);
        setSelectedMWSProfile(matchedFeatures[0].getProperties());
        setMapHits((prev) => ({
          ...prev,
          mws: {
            uid: primaryMwsUid,
            properties: matchedFeatures[0].getProperties(),
          },
          clickId: prev.clickId + 1,
        }));
      }
    }

    // 3c. Village selection
    if (initial.villageId) {
      const villName = findVillageName(initial.villageId, villageJson, boundaryLayerRef);
      setMapHits((prev) => ({
        ...prev,
        village: {
          id: initial.villageId,
          properties: { vill_name: villName },
        },
        clickId: prev.clickId + 1,
      }));
    }

    // 3d. Overlays (waterbodies, farms, plans, stewards, connectivity)
    const overlaysToEnable = new Set(initial.overlays);
    if (initial.waterbodyId) overlaysToEnable.add("waterbodies");
    if (initial.farmId) overlaysToEnable.add("farms");

    const actions = overlayActionsRef?.current || {};
    if (overlaysToEnable.has("waterbodies") && !showWB) {
      actions.waterbodies?.();
    }
    if (overlaysToEnable.has("farms") && !showFarmBoundaries) {
      actions.farms?.();
    }
    if (overlaysToEnable.has("plans") && !showPlans) {
      actions.plans?.();
    }
    if (overlaysToEnable.has("stewards") && !showStewards) {
      actions.stewards?.();
    }
    if (overlaysToEnable.has("connectivity") && !showConnectivity && !initial.layer) {
      actions.connectivity?.();
    }

    // 3e. Visualized indicator layer
    if (initial.layer && !overlaysToEnable.has("connectivity")) {
      const filter = FILTER_BY_NAME.get(initial.layer);
      if (filter && handleLayerSelection) {
        handleLayerSelection(filter);
      }
    }

    // 3f. Active sidebar tab & sub-view (overview vs analyze)
    const resolvedTab =
      initial.tab ||
      (initial.waterbodyId
        ? "waterbody"
        : initial.villageId
          ? "village"
          : primaryMwsUid != null
            ? "mws"
            : null);

    if (resolvedTab) {
      setActiveTab(resolvedTab);
    }
    if (initial.view === "analyze" && resolvedTab) {
      const entityId =
        resolvedTab === "mws"
          ? primaryMwsUid
          : resolvedTab === "village"
            ? initial.villageId
            : resolvedTab === "waterbody"
              ? initial.waterbodyId
              : null;
      if (entityId != null && entityId !== "") {
        setPanelView((prev) => ({
          ...prev,
          [resolvedTab]: { id: entityId, view: "analyze" },
        }));
      }
    }

    setEntitiesRestored(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boundaryLoadedVersion, block]);

  // 4. Waterbody entity selection restore (waits for waterbodies layer features).
  useEffect(() => {
    const targetWbId = initialLinkRef.current?.waterbodyId;
    if (!targetWbId || !boundaryLoadedVersion || waterbodyRestoreAttachedRef.current) {
      return undefined;
    }
    const wbLayer = waterbodiesLayerRef.current;
    const source = wbLayer?.getSource?.();
    if (!source) return undefined;

    const trySelect = () => {
      const features = source.getFeatures?.() || [];
      const match = features.find((feature) => {
        const props = feature.getProperties?.() || {};
        const id = props.UID ?? props.id ?? props.wb_id;
        return id != null && String(id) === String(targetWbId);
      });
      if (!match) return false;
      const props = match.getProperties();
      const id = props.UID ?? props.id ?? props.wb_id;
      waterbodyRestoreAttachedRef.current = true;
      setSelectedWaterbodyProfile({
        id,
        dashboardUrl: `/rwb?type=tehsil&state=${encodeURIComponent(state?.label || "")}&district=${encodeURIComponent(district?.label || "")}&block=${encodeURIComponent(block?.label || "")}&waterbody=${encodeURIComponent(id)}`,
        properties: props,
      });
      setMapHits((prev) => ({
        ...prev,
        waterbody: { id, properties: props },
        clickId: prev.clickId + 1,
      }));
      return true;
    };

    if (trySelect()) return undefined;
    const onSourceChange = () => {
      if (trySelect()) {
        source.un("change", onSourceChange);
      }
    };
    source.on("change", onSourceChange);
    return () => source.un("change", onSourceChange);
  }, [
    block?.label,
    boundaryLoadedVersion,
    district?.label,
    setMapHits,
    setSelectedWaterbodyProfile,
    state?.label,
    waterbodiesLayerRef,
  ]);

  // 5. Sync map camera (lat/lng/zoom) to URL on OpenLayers `moveend`.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return undefined;

    const handleMoveEnd = () => {
      if (!scopeHydrated || !entitiesRestored) return;
      const view = map.getView?.();
      const center = view?.getCenter?.();
      const zoom = view?.getZoom?.();
      if (!center || !Number.isFinite(zoom)) return;
      const [lng, lat] = toLonLat(center, MAP_PROJECTION);
      const cameraPatch = formatCameraParams({ lat, lng, zoom });
      if (cameraPatch.lat) {
        patchParams(cameraPatch, {
          replace: true,
          debounceMs: 400,
          removeKeys: ["lon", "z"],
        });
      }
    };

    map.on("moveend", handleMoveEnd);
    return () => map.un("moveend", handleMoveEnd);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entitiesRestored, mapRef.current, patchParams, scopeHydrated]);

  // 6. Sync React/Recoil dashboard state back to the URL.
  useEffect(() => {
    if (!scopeHydrated) return;

    const patch = {
      state: state?.label || "",
      district: state?.label && district?.label ? district.label : "",
      tehsil: state?.label && district?.label && block?.label ? block.label : "",
      year: lulcYear && lulcYear !== DEFAULT_LULC_YEAR ? lulcYear : "",
      mwsBoundary: showMWS === false ? "0" : "",
      villagesBoundary: showVillages === false ? "0" : "",
    };
    const removeKeys = ["block", "stateId", "districtId", "blockId", "tehsilId"];

    if (entitiesRestored) {
      const overlays = [];
      if (showWB) overlays.push("waterbodies");
      if (showFarmBoundaries) overlays.push("farms");
      if (showPlans) overlays.push("plans");
      if (showStewards) overlays.push("stewards");
      if (showConnectivity) overlays.push("connectivity");

      const mwsParam = formatListParam(
        manualSelectedMWS?.length
          ? manualSelectedMWS
          : mapHits?.mws?.uid != null
            ? [mapHits.mws.uid]
            : []
      );
      const villageParam = mapHits?.village?.id != null ? String(mapHits.village.id) : "";
      const waterbodyParam = mapHits?.waterbody?.id != null ? String(mapHits.waterbody.id) : "";
      const farmParam = mapHits?.farm?.farmId != null ? String(mapHits.farm.farmId) : "";

      const activeEntityId =
        activeTab === "mws"
          ? manualSelectedMWS?.length === 1
            ? manualSelectedMWS[0]
            : mapHits?.mws?.uid
          : activeTab === "village"
            ? mapHits?.village?.id
            : activeTab === "waterbody"
              ? mapHits?.waterbody?.id
              : null;
      const activeView =
        activeTab &&
        activeEntityId != null &&
        String(panelView?.[activeTab]?.id) === String(activeEntityId)
          ? panelView[activeTab].view
          : null;

      Object.assign(patch, {
        mws: mwsParam,
        village: villageParam,
        waterbody: waterbodyParam,
        farm: farmParam,
        tab: activeTab || "",
        view: activeView && activeView !== "overview" ? activeView : "",
        layer: currentLayer?.[0]?.name || "",
        overlays: overlays.length ? formatListParam(overlays) : "",
      });
      removeKeys.push("mwsId", "villageId", "waterbodyId", "farmId");
    }

    patchParams(patch, { replace: true, removeKeys });
  }, [
    activeTab,
    block?.label,
    currentLayer,
    district?.label,
    entitiesRestored,
    lulcYear,
    manualSelectedMWS,
    mapHits?.farm?.farmId,
    mapHits?.mws?.uid,
    mapHits?.village?.id,
    mapHits?.waterbody?.id,
    panelView,
    patchParams,
    scopeHydrated,
    showConnectivity,
    showFarmBoundaries,
    showMWS,
    showPlans,
    showStewards,
    showVillages,
    showWB,
    state?.label,
  ]);

  const resolveShareUrl = useCallback(async () => {
    const map = mapRef.current;
    if (map) {
      const view = map.getView?.();
      const center = view?.getCenter?.();
      const zoom = view?.getZoom?.();
      if (center && Number.isFinite(zoom)) {
        const [lng, lat] = toLonLat(center, MAP_PROJECTION);
        const cameraPatch = formatCameraParams({ lat, lng, zoom });
        if (cameraPatch.lat) {
          patchParams(cameraPatch, {
            replace: true,
            debounceMs: 0,
            removeKeys: ["lon", "z"],
          });
        }
      }
    }
    flush({ replace: true });
    return typeof window !== "undefined" ? window.location.href : "";
  }, [flush, mapRef, patchParams]);

  return { resolveShareUrl };
}
