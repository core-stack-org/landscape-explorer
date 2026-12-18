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
  const waterbodyRestoreAttachedRef = useRef(false);

  const hasInitialEntityParams = Boolean(
    initialLinkRef.current.mwsIds.length > 0 ||
      initialLinkRef.current.villageId ||
      initialLinkRef.current.waterbodyId ||
      initialLinkRef.current.farmId ||
      initialLinkRef.current.tab ||
      initialLinkRef.current.view ||
      initialLinkRef.current.layer ||
      initialLinkRef.current.overlays.length > 0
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
  useEffect(() => {
    if (scopeHydrated) return;
    const initial = initialLinkRef.current;
    if (!hasAnyAdminParam(initial.scope)) {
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
  }, [hasInitialEntityParams, scopeHydrated, setBlock, setDistrict, setState, statesData]);

  // 3. Restore lower-level entities, overlays, layer, tab/view, and camera once
  //    the initial tehsil's boundaries are loaded.
  useEffect(() => {
    if (!boundaryLoadedVersion || initialBlockRestoredRef.current) return;
    if (!block) return;

    const initial = initialLinkRef.current;
    initialBlockRestoredRef.current = true;

    // 3a. Camera override (if explicitly supplied in the URL)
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
