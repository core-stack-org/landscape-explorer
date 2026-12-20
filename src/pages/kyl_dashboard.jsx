import { useEffect, useRef, useState, useMemo } from "react";
import { useRecoilState, useRecoilValue, useSetRecoilState } from "recoil";
import {
  stateDataAtom,
  stateAtom,
  districtAtom,
  blockAtom,
  filterSelectionsAtom,
  yearAtom,
  dataJsonAtom,
  selectedWaterbodyForTehsilAtom,
  matchedMwsFeaturesAtom
} from "../store/locationStore.jsx";

//* OpenLayers imports
import "ol/ol.css";
import XYZ from "ol/source/XYZ";
import TileLayer from "ol/layer/Tile";
import TileWMS from 'ol/source/TileWMS.js';
import Control from "ol/control/Control.js";
import { defaults as defaultControls } from "ol/control/defaults.js";
import { Map, View } from "ol";
import { Stroke, Style } from "ol/style.js";
import GeoJSON from "ol/format/GeoJSON";
import { fromLonLat, toLonLat } from "ol/proj";
import { getCenter } from "ol/extent";

import LandingNavbar from "../components/landing_navbar.jsx";
import getStates from "../actions/getStates.js";
import getVectorLayers from "../actions/getVectorLayers.js";
import getImageLayer from "../actions/getImageLayers.js";

import KYLLeftSidebar from "../components/kyl_leftSidebar";
import KYLRightSidebar from "../components/kyl_rightSidebar.jsx";
import useMapHits from "../components/rightSidebar/useMapHits.js";
import { layerRegistry } from "../components/rightSidebar/layerRegistry.js";
import { activeTabAtom, mapHitsAtom, panelViewAtom } from "../components/rightSidebar/atoms.js";
import { useKylDeepLinkSync } from "../deepLinks/useKylDeepLinkSync";
import KYLMapContainer from "../components/kyl_mapContainer.jsx";

import { toast } from "react-hot-toast";
import {
  trackPageView,
  initializeAnalytics,
} from "../services/analytics";
import getWebGlLayers from "../actions/getWebGlLayers.js";
import VectorLayer from "ol/layer/Vector";
import VectorSource from "ol/source/Vector";
import Feature from "ol/Feature";
import LineString from "ol/geom/LineString";
import getWebGlPolygonLayers from "../actions/getWebGlVectorLayers.js";

import { LayerLoadError } from "../actions/getWebGlVectorLayers.js";
import { layerErrorBus, emitLayerError, LAYER_ERROR_TYPES } from "../actions/layerErrorBus.js";
import { useLayerErrors } from '../actions/useLayerErrors';
import LayerErrorToast from '../actions/LayerErrorToast';
import Overlay from "ol/Overlay";
import ScaleLine from "ol/control/ScaleLine";

import { FILTER_BY_NAME, ALL_FILTERS, getFormattedSelectedFilters as getFormattedFilters } from "../components/utils/filtersIndex.js";
import { getAllPatternTypes, getSubcategoriesForCategory, getPathwaysForSubcategory, getFormattedSelectedPatterns as getFormattedPatterns } from "../components/utils/patternsIndex.js";
import { resolveAdminHierarchy } from "../deepLinks/locationResolver";
import { selectPattern, isPatternSelected } from "../components/utils/patternSelectionLogic.js";
import { buildMWSIndex, buildVillageIndex, deriveSelection, buildVillageNameIndex } from "../components/utils/dataIndexes.js";
import { createFeatureStyleFn } from "../components/utils/styleRegistry.js";

// import dummyData from "../components/data/dummy.json";
// import village_dummy_data from "../components/data/village_dummy.json";

// The map view is in Web Mercator, the projection of the Google base map and
// the farm-boundary PMTiles, so neither has to be reprojected on the fly.
// GeoServer layers arrive in lon/lat and are transformed into it when read.
const MAP_PROJECTION = "EPSG:3857";
const INDIA_CENTER = fromLonLat([78.9, 23.6], MAP_PROJECTION);

const DEFAULT_LOADER = {
  fetch: 'vector',
  buildLayerName: (filter, i, ctx) => `${filter.layer_name[i]}_${ctx.dist}_${ctx.blk}`,
  selfStyled: false,
};

const LAYER_LOADERS = {
  terrain: {
    fetch: 'image',
    buildLayerName: (filter, i, ctx) => `${ctx.dist}_${ctx.blk}_${filter.layer_name[i]}`,
    selfStyled: true,
    errorWatch: true,
  },
  LULC: {
    fetch: 'image',
    store: (filter, i) => `${filter.layer_store[i]}_${filter.layer_name[i]}`,
    buildLayerName: (filter, i, ctx) => `LULC_${ctx.lulcYear}_${ctx.dist}_${ctx.blk}_${filter.layer_name[i]}`,
    selfStyled: true,
    errorWatch: true,
  },
  restoration: {
    fetch: 'image',
    buildLayerName: (filter, i, ctx) => `${filter.layer_name[i]}_${ctx.dist}_${ctx.blk}_raster`,
    selfStyled: true,
    errorWatch: true,
  },
  dem: { fetch: 'vector', buildLayerName: DEFAULT_LOADER.buildLayerName, selfStyled: true },

  nrega_assets: { fetch: 'webgl', buildLayerName: (f, i, ctx) => `${ctx.dist}_${ctx.blk}`, selfStyled: true },
  lcw: { fetch: 'webgl', buildLayerName: (f, i, ctx) => `${ctx.dist}_${ctx.blk}`, selfStyled: true },
  factory_csr: { fetch: 'webgl', buildLayerName: (f, i, ctx) => `${ctx.dist}_${ctx.blk}`, selfStyled: true },
  mining: { fetch: 'webgl', buildLayerName: (f, i, ctx) => `${ctx.dist}_${ctx.blk}`, selfStyled: true },

  river: { fetch: 'vector', buildLayerName: (f, i, ctx) => `${ctx.dist}_${ctx.blk}_${f.layer_name[i]}`, selfStyled: true, isLine: true },
  canal: { fetch: 'vector', buildLayerName: (f, i, ctx) => `${ctx.dist}_${ctx.blk}_${f.layer_name[i]}`, selfStyled: true, isLine: true },

  change_detection: { fetch: 'vector', buildLayerName: (f, i, ctx) => `change_vector_${ctx.dist}_${ctx.blk}_${f.layer_name[i]}`, selfStyled: false },
  drought: { fetch: 'vector', buildLayerName: (f, i, ctx) => `${ctx.dist}_${ctx.blk}_${f.layer_name[i]}`, selfStyled: false },
  green_credit: { fetch: 'vector', buildLayerName: (f, i, ctx) => `${ctx.dist}_${ctx.blk}_${f.layer_name[i]}`, selfStyled: false },
  terrain_lulc: { fetch: 'vector', buildLayerName: (f, i, ctx) => `${ctx.dist}_${ctx.blk}_${f.layer_name[i]}`, selfStyled: false },
  panchayat_boundaries: { fetch: 'vector', buildLayerName: (f, i, ctx) => `${ctx.dist}_${ctx.blk}`, selfStyled: false },
  soil_health_vector: { fetch: 'vector', buildLayerName: (f, i, ctx) => `${ctx.dist}_${ctx.blk}_soil_health_vector`, selfStyled: false },
  soil_health_raster_N: { fetch: 'image', buildLayerName: (f, i, ctx) => `${ctx.dist}_${ctx.blk}_soil_health_raster_N`, selfStyled: true },
  soil_health_raster_P: { fetch: 'image', buildLayerName: (f, i, ctx) => `${ctx.dist}_${ctx.blk}_soil_health_raster_P`, selfStyled: true },
  soil_health_raster_K: { fetch: 'image', buildLayerName: (f, i, ctx) => `${ctx.dist}_${ctx.blk}_soil_health_raster_K`, selfStyled: true },
  soil_health_raster_OC: { fetch: 'image', buildLayerName: (f, i, ctx) => `${ctx.dist}_${ctx.blk}_soil_health_raster_OC`, selfStyled: true },
  soil_health_raster_OC_OLM: { fetch: 'image', buildLayerName: (f, i, ctx) => `${ctx.dist}_${ctx.blk}_soil_health_raster_OC_OLM`, selfStyled: true },
  soil_type: { fetch: 'vector', buildLayerName: (f, i, ctx) => `soil_type_${ctx.dist}_${ctx.blk}`, selfStyled: false },
  forest_fringes: { fetch: 'vector', buildLayerName: (f, i, ctx) => `${ctx.dist}_${ctx.blk}_forest_fringe`, selfStyled: false },
  tree_in_grassland: { fetch: 'vector', buildLayerName: (f, i, ctx) => `${ctx.dist}_${ctx.blk}_tree_in_grassland`, selfStyled: false },
  forest_fire: { fetch: 'vector', buildLayerName: (f, i, ctx) => `${ctx.dist}_${ctx.blk}_forest_fire`, selfStyled: false },
};

const KYLDashboardPage = () => {
  const mapElement = useRef(null);
  const mapRef = useRef(null);
  const baseLayerRef = useRef(null);
  const boundaryLayerRef = useRef(null);
  const mwsLayerRef = useRef(null);
  const waterbodiesLayerRef = useRef(null);

  useMapHits(mapRef);
  useEffect(() => {
    const offMws = layerRegistry.register("mws", () => mwsLayerRef.current);
    const offWaterbody = layerRegistry.register("waterbody", () => waterbodiesLayerRef.current);
    const offVillage = layerRegistry.register("village", () => boundaryLayerRef.current);
    return () => {
      offMws();
      offWaterbody();
      offVillage();
    };
  }, []);

  const mwsConnectivityLayerRef = useRef(null);
  const mwsCentroidLayerRef = useRef(null);
  const mwsArrowLayerRef = useRef(null);
  const mwsDrainageLayerRef = useRef(null);
  const topoLevelDataRef = useRef(null);
  const villageTooltipRef = useRef(null);

  const [isLoading, setIsLoading] = useState(false);
  const [islayerLoaded, setIsLayerLoaded] = useState(false);
  const [highlightMWS, setHighlightMWS] = useState(null);

  const [selectionMode, setSelectionMode] = useState("single");

  const [dataJson, setDataJson] = useRecoilState(dataJsonAtom);
  const [villageJson, setVillageJson] = useState(null);


  const [currentLayer, setCurrentLayer] = useState([]);
  const [toggleStates, setToggleStates] = useState({});


  const [statesData, setStatesData] = useRecoilState(stateDataAtom);
  const [state, setState] = useRecoilState(stateAtom);
  const [district, setDistrict] = useRecoilState(districtAtom);
  const [block, setBlock] = useRecoilState(blockAtom);
  const [filterSelections, setFilterSelections] = useRecoilState(filterSelectionsAtom);
  const [patternSelections, setPatternSelections] = useState({ selectedMWSPatterns: {}, selectedVillagePatterns: {} });

  const [lulcYear, setLulcYear] = useRecoilState(yearAtom);
  const [activeTab, setActiveTab] = useRecoilState(activeTabAtom);
  const [panelView, setPanelView] = useRecoilState(panelViewAtom);
  const overlayActionsRef = useRef({});

  const [indicatorType, setIndicatorType] = useState(null);
  const [showMWS, setShowMWS] = useState(true);
  const [sidebarResetKey, setSidebarResetKey] = useState(0);
  const [showVillages, setShowVillages] = useState(true);
  const [filtersEnabled, setFiltersEnabled] = useState(false);

  const [toastId, setToastId] = useState(null);
  const [selectedMWSProfile, setSelectedMWSProfile] = useState(null);
  const [searchLatLong, setSearchLatLong] = useState(null);

  // * Triggers
  const [selectedWaterbodyProfile, setSelectedWaterbodyProfile] = useState(null);

  const waterbodyClickedRef = useRef(false);

  const [selectedWaterbodyForTehsil, setSelectedWaterbodyForTehsil] = useRecoilState(selectedWaterbodyForTehsilAtom);
  const setMatchedMwsFeatures = useSetRecoilState(matchedMwsFeaturesAtom);
  const [showWB, setShowWB] = useState(false);
  const [showConnectivity, setShowConnectivity] = useState(false);
  const [showFarmBoundaries, setShowFarmBoundaries] = useState(false);
  const [selectedWaterbodyIds, setSelectedWaterbodyIds] = useState(new Set([]));
  const [isWBVisualizeOn, setIsWBVisualizeOn] = useState(false);
  const [activeWBVisualize, setActiveWBVisualize] = useState(null);
  const [selectedWaterbodyData, setSelectedWaterbodyData] = useState([]);
  const [isLayerSelecting, setIsLayerSelecting] = useState(false);
  const showConnectivityRef = useRef(false);
  const [manualSelectedMWS, setManualSelectedMWS] = useState([]);
  const [showPlans, setShowPlans] = useState(false);
  const [showStewards, setShowStewards] = useState(false);


  const [dataJsonError, setDataJsonError] = useState(null);
  const [villageJsonError, setVillageJsonError] = useState(null);
  const INDIA_ZOOM = 5;
  const { errors: layerErrors, dismiss: dismissLayerError, retry: retryLayerError } = useLayerErrors();
  const [visualisedPattern, setVisualisedPattern] = useState(null);
  const [blockPatternsData, setBlockPatternsData] = useState(null);

  useEffect(() => {
    setBlockPatternsData(null);
  }, [state?.label, district?.label, block?.label]);

  const getFormattedSelectedFilters = () => getFormattedFilters(filterSelections);
  const getFormattedSelectedPatterns = () => getFormattedPatterns(patternSelections);

  const handlePatternSelection = (pattern, isSelected) => {
    setManualSelectedMWS([]);
    setPatternSelections(selectPattern(pattern, isSelected, patternSelections));
  };
  const [boundaryLoadedVersion, setBoundaryLoadedVersion] = useState(0);
  const USE_DUMMY_DATA = false;
  const USE_DUMMY_VILLAGE_DATA = false;

  const mwsIndex = useMemo(() => buildMWSIndex(dataJson), [dataJson]);
  const villageIndex = useMemo(() => buildVillageIndex(villageJson), [villageJson]);
  const villageNameIndex = useMemo(
    () => buildVillageNameIndex(villageJson, boundaryLayerRef),
    [villageJson, boundaryLoadedVersion]
  );

  const derivedSelection = useMemo(
    () => deriveSelection({ filterSelections, patternSelections, manualSelectedMWS }, mwsIndex, villageIndex),
    [filterSelections, patternSelections, manualSelectedMWS, mwsIndex, villageIndex]
  );
  const { selectedMWS, villageIdList, patternScores } = derivedSelection;

  // ─── Contour interval based on zoom resolution ───────────────────────────────
  // The thresholds below are in degrees per pixel, from when the view was in
  // EPSG:4326. Dividing the Web Mercator resolution (metres per pixel) by
  // 111319.49 (the 3857/4326 resolution ratio at the same zoom level) keeps
  // each threshold on the same zoom as before.
  const getContourInterval = (mapResolution) => {
    const resolution = mapResolution / 111319.49079327357;
    if (resolution < 0.00005) return 10;   // zoom 15+  → 10m  (street level)
    if (resolution < 0.0001) return 20;   // zoom 14   → 20m
    if (resolution < 0.0002) return 25;   // zoom 13   → 25m
    if (resolution < 0.0005) return 50;   // zoom 12   → 50m  ← tehsil (was 10m)
    if (resolution < 0.001) return 100;  // zoom 11   → 100m
    if (resolution < 0.003) return 200;  // zoom 9-10 → 200m
    if (resolution < 0.008) return 300;  // zoom 7-8  → 300m
    return 500;                             // zoom < 7  → 500m (overview)
  };

  const addLayerSafe = (layer) => layer && mapRef.current && mapRef.current.addLayer(layer);

  const transformName = (name) => {
    if (!name) return name;
    return name
      .replace(/[()]/g, "")
      .replace(/\s+/g, "_")
      .replace(/_+/g, "_")
      .replace(/^_|_$/g, "")
      .toLowerCase()
  };

  const handleResetMWS = () => {
    setSelectedMWSProfile(null);
    setManualSelectedMWS([]);
    setHighlightMWS(null);
    if (mwsLayerRef.current) resetMWSStyle();
    if (toastId) {
      toast.dismiss(toastId);
      setToastId(null);
    }
  };

  // Reads manualSelectedMWS/highlightMWS directly (not via a setManualSelectedMWS
  // functional updater) — this is always called from a fresh closure (a map
  // click handler re-subscribed on every manualSelectedMWS change, or a prop
  // passed down on every render), so the current render's state is already
  // up to date. Calling other setters from inside a setState updater is an
  // anti-pattern (updaters must be pure) and risks the selected/highlighted
  // MWS and the panel it opens falling out of sync, so it's avoided here.
  const handleRemoveMWS = (uid) => {
    const updated = manualSelectedMWS.filter((id) => id !== uid);
    setManualSelectedMWS(updated);
    updateSelectedMWSStyle(updated);

    // If no MWS is left, close the profile
    if (updated.length === 0) {
      setSelectedMWSProfile(null);
      setHighlightMWS(null);
      return;
    }

    // If the currently highlighted MWS was removed,
    // highlight another remaining MWS
    if (highlightMWS === uid) {
      const nextUid = updated[updated.length - 1];
      setHighlightMWS(nextUid);

      const nextFeature = mwsLayerRef.current
        ?.getSource()
        ?.getFeatures()
        ?.find(
          (feature) => feature.get("uid") === nextUid
        );

      if (nextFeature) {
        setSelectedMWSProfile(nextFeature.getProperties());
      }
    }
  };

  const handleResetMWSSelection = () => {
    setManualSelectedMWS([]);
    setFilterSelections({
      selectedMWSValues: {},
      selectedVillageValues: {},
      selectedWaterbodyValues: {},
    });
    setPatternSelections({ selectedMWSPatterns: {}, selectedVillagePatterns: {} });
    setHighlightMWS(null);
    if (mwsLayerRef.current) resetMWSStyle();
    if (toastId) {
      toast.dismiss(toastId);
      setToastId(null);
    }
  };


  const handleFilterSelection = (name, option, isChecked) => {
    if (showConnectivityRef.current) {
      toast.error("Please turn off MWS Connectivity before applying filters.");
      return;
    }
    const sourceType = FILTER_BY_NAME.get(name);
    if (sourceType.namespace === "Waterbody" && !showWB) {
      toast.error("Please enable 'Show Waterbodies' to apply waterbody filters.");
      return;
    }
    if (isChecked && currentLayer.length > 0) {
      clearActiveVisualizeLayers();
    }
    setManualSelectedMWS([]);
    setSelectedMWSProfile(null);
    resetMWSStyle();
    setHighlightMWS(null);
    option = {
      ...option,
      layer_store: sourceType["layer_store"],
      layer_name: sourceType["layer_name"],
      rasterStyle: sourceType["rasterStyle"],
      vectorStyle: sourceType["vectorStyle"],
      styleIdx: sourceType["styleIdx"],
    };

    if (sourceType.namespace === "MWS") {
      setFilterSelections((prev) => {
        const currentArray = prev.selectedMWSValues[name] || [];
        let newArray;
        if (isChecked) {
          const exists = currentArray.some(item => item.label === option.label);
          newArray = exists ? currentArray : [...currentArray, option];
        } else {
          newArray = currentArray.filter(item => item.label !== option.label);
        }
        return {
          ...prev,
          selectedMWSValues: {
            ...prev.selectedMWSValues,
            [name]: newArray.length > 0 ? newArray : null,
          },
        };
      });
    } else if (sourceType.namespace === "Village") {
      setFilterSelections((prev) => {
        const currentArray = prev.selectedVillageValues[name] || [];
        let newArray;
        if (isChecked) {
          const exists = currentArray.some(item => item.label === option.label);
          newArray = exists ? currentArray : [...currentArray, option];
        } else {
          newArray = currentArray.filter(item => item.label !== option.label);
        }
        return {
          ...prev,
          selectedVillageValues: {
            ...prev.selectedVillageValues,
            [name]: newArray.length > 0 ? newArray : null,
          },
        };
      });
    } else if (sourceType.namespace === "Waterbody") {
      setFilterSelections((prev) => {
        const currentArray = prev.selectedWaterbodyValues?.[name] || [];
        let newArray;
        if (isChecked) {
          const exists = currentArray.some(item => item.label === option.label);
          newArray = exists ? currentArray : [...currentArray, option];
        } else {
          newArray = currentArray.filter(item => item.label !== option.label);
        }
        return {
          ...prev,
          selectedWaterbodyValues: {
            ...(prev.selectedWaterbodyValues || {}),
            [name]: newArray.length > 0 ? newArray : null,
          },
        };
      });
    }
  };

  // ─── WB filters: ID-based lookup via dataJsonIndex, no geometry ───
  const applyWaterbodyFilters = (mwsIds, wbFilters, isVisualizeOn) => {
    if (!waterbodiesLayerRef.current) return;

    const wbSource = waterbodiesLayerRef.current.getSource();
    const filterKeys = Object.keys(wbFilters || {}).filter(k => wbFilters[k]);

    // A MWS-level filter is "active" even if it currently matches 0 MWS —
    // in that case waterbodies should show NONE, not fall back to showing all.
    const mwsFilterKeys = Object.keys(filterSelections.selectedMWSValues || {});
    const isMWSFilterSelected = mwsFilterKeys.some(k => filterSelections.selectedMWSValues[k]);

    const hasMWSFilter = mwsIds.length > 0 || isMWSFilterSelected;
    const hasAttrFilter = filterKeys.length > 0;

    if (!hasMWSFilter && !hasAttrFilter && !isVisualizeOn) {
      waterbodiesLayerRef.current.updateStyleVariables({ wbFilterActive: 0 });
      return;
    }

    const applyToFeatures = (wbFeatures, mwsFeatures) => {
      if (!wbFeatures.length) return;

      const selectedMWSPolygons = hasMWSFilter
        ? mwsFeatures.filter(f => mwsIds.includes(f.get('uid')))
        : [];

      wbFeatures.forEach((feature) => {
        const props = feature.getProperties();

        // Always compute ALL category properties regardless of active filters
        const wbCategory = props.waterbody_type === "river" ? "onRiver" : "offRiver";
        feature.set("wbCategory", wbCategory, true);

        const area = Number(props.area_ored ?? 0);
        let wbSizeCategory = null;
        if (area < 1) wbSizeCategory = "small";
        else if (area < 5) wbSizeCategory = "medium";
        else if (area < 10) wbSizeCategory = "large";
        else wbSizeCategory = "veryLarge";
        feature.set("wbSizeCategory", wbSizeCategory, true);

        const areas = Object.keys(props)
          .filter(key => key.startsWith("area_") && key !== "area_ored")
          .sort()
          .map(key => Number(props[key] ?? 0));
        const trend = calculateTrend(areas);
        const wbTrend = trend > 0 ? "positive" : trend < 0 ? "negative" : "steady";
        feature.set("wbTrend", wbTrend, true);

        const drainageValue = Number(props.on_drainage_line ?? 0);
        const wbDrainage = drainageValue === 1 ? "onDrainage" : "offDrainage";
        feature.set("wbDrainage", wbDrainage, true);

        let matches = true;

        if (hasMWSFilter) {
          if (selectedMWSPolygons.length === 0) {
            matches = false;
          } else {
            const wbGeom = feature.getGeometry();
            if (!wbGeom) {
              matches = false;
            } else {
              const coordinates = wbGeom.getType() === 'Polygon'
                ? wbGeom.getCoordinates()[0]
                : wbGeom.getCoordinates()[0]?.[0] ?? [];

              const intersects = selectedMWSPolygons.some(mwsFeature => {
                const mwsGeom = mwsFeature.getGeometry();
                if (!mwsGeom) return false;
                return coordinates.some(coord => mwsGeom.intersectsCoordinate(coord));
              });

              if (!intersects) matches = false;
            }
          }
        }

        if (matches && hasAttrFilter) {
          filterKeys.forEach((filterName) => {
            const selectedOptions = wbFilters[filterName];
            if (!selectedOptions) return;

            if (filterName === "waterbody_type") {
              const isOnRiver = props.waterbody_type === "river";
              const pass = selectedOptions.some(opt => {
                if (opt.value === 1) return isOnRiver;
                if (opt.value === 0) return !isOnRiver;
                return false;
              });
              if (!pass) matches = false;
            }

            if (filterName === "waterbody_size") {
              const a = Number(props.area_ored ?? props.AREA_HA ?? props.area ?? props.Area ?? 0);
              const pass = selectedOptions.some(
                opt => a >= opt.value.lower && a <= opt.value.upper
              );
              if (!pass) matches = false;
            }

            if (filterName === "drainage_line") {
              const pass = selectedOptions.some(opt => drainageValue === opt.value);
              if (!pass) matches = false;
            }

            if (filterName === "surface_water_trend") {
              const pass = selectedOptions.some(opt => trend === opt.value);
              if (!pass) matches = false;
            }
          });
        }

        if (isVisualizeOn) {
          feature.set("wbMatch", 1, true);
        } else {
          feature.set("wbMatch", matches ? 1 : 0, true);
        }
      });

      if (hasAttrFilter) {
        const wbData = [];
        wbFeatures.forEach(f => {
          if (f.get('wbMatch') === 1) {
            const p = f.getProperties();
            const swbId = String(
              p.UID ?? p.swb_id ?? p.SWB_UID ?? p.swb_uid ?? p.uid ?? p.id ?? ''
            );
            if (swbId) {
              wbData.push({
                swbId,
                swbName: p.name || p.NAME || p.swb_name || p.SWB_NAME || '',
                latitude: (() => {
                  if (p.latitude ?? p.lat ?? p.centroid_lat) {
                    return Number(p.latitude ?? p.lat ?? p.centroid_lat);
                  }
                  try {
                    const geom = f.getGeometry();
                    if (!geom) return 0;
                    return toLonLat(getCenter(geom.getExtent()), MAP_PROJECTION)[1];
                  } catch (_) { return 0; }
                })(),
                longitude: (() => {
                  if (p.longitude ?? p.long ?? p.centroid_long ?? p.lng) {
                    return Number(p.longitude ?? p.long ?? p.centroid_long ?? p.lng);
                  }
                  try {
                    const geom = f.getGeometry();
                    if (!geom) return 0;
                    return toLonLat(getCenter(geom.getExtent()), MAP_PROJECTION)[0];
                  } catch (_) { return 0; }
                })(),
                waterbody_type: p.waterbody_type,
                area_ored: p.area_ored,
                on_drainage_line: p.on_drainage_line,
                wbDrainage: f.get('wbDrainage'),
                wbTrend: f.get('wbTrend'),
                wbSizeCategory: f.get('wbSizeCategory'),
                wbCategory: f.get('wbCategory'),
              });
            }
          }
        });
        setSelectedWaterbodyData(wbData);
      } else if (!hasAttrFilter) {
        setSelectedWaterbodyData([]);
      }

      // Set selectedWaterbodyIds here — only place wbMatch is guaranteed fresh.
      // wbMatch already accounts for the MWS geometric intersection above, so no
      // need to re-check against the (possibly stale) precomputed mws_intersect_swb index.
      if (hasAttrFilter) {
        const ids = new Set();
        wbFeatures.forEach(f => {
          if (f.get('wbMatch') !== 1) return;
          const p = f.getProperties();
          const wbId = String(p.UID ?? p.swb_id ?? p.SWB_UID ?? p.swb_uid ?? p.uid ?? p.id ?? '');
          if (!wbId) return;
          ids.add(wbId);
        });
        setSelectedWaterbodyIds(ids);
      }

      wbSource.changed();

      const finalMode =
        activeWBVisualize === "waterbody_type" ? 1 :
          activeWBVisualize === "waterbody_size" ? 2 :
            activeWBVisualize === "surface_water_trend" ? 3 :
              activeWBVisualize === "drainage_line" ? 4 :
                0;

      waterbodiesLayerRef.current.updateStyleVariables({
        wbFilterActive: isVisualizeOn ? 0 : 1,
        visualizeMode: finalMode
      });
    };

    const waitForBothAndApply = () => {
      const wbFeatures = wbSource.getFeatures();
      const mwsSource = mwsLayerRef.current?.getSource();
      const mwsFeatures = mwsSource ? mwsSource.getFeatures() : [];

      const wbReady = wbFeatures.length > 0;
      const mwsReady = !hasMWSFilter || mwsFeatures.length > 0;

      if (wbReady && mwsReady) {
        applyToFeatures(wbFeatures, mwsFeatures);
        return;
      }

      let attempts = 0;
      const maxAttempts = 50;

      const poll = setInterval(() => {
        attempts++;
        const wbF = wbSource.getFeatures();
        const mwsF = mwsSource ? mwsSource.getFeatures() : [];

        const wbOk = wbF.length > 0;
        const mwsOk = !hasMWSFilter || mwsF.length > 0;

        if (wbOk && mwsOk) {
          clearInterval(poll);
          applyToFeatures(wbF, mwsF);
        } else if (attempts >= maxAttempts) {
          clearInterval(poll);
          console.warn("applyWaterbodyFilters: timed out waiting for features");
        }
      }, 100);
    };

    waitForBothAndApply();
  };

  useEffect(() => {
    if (!mwsLayerRef.current) return;
    mwsLayerRef.current.updateStyleVariables({ highlightMWS: highlightMWS ?? -1 });
  }, [highlightMWS]);

  // The village under the last click — distinct from boundaryLayer's existing
  // yellow "isSelected" (villages intersecting the MWS selection); this is
  // specifically the one the Village tab is showing.
  const [mapHits, setMapHits] = useRecoilState(mapHitsAtom);
  const clickedVillageId = mapHits.village?.id ?? null;
  useEffect(() => {
    if (!boundaryLayerRef.current) return;
    // hasClickedVillage gates the match explicitly — villages with no data
    // encode a missing vill_ID attribute as 0 in the WebGL buffer, which must
    // never be read as "the clicked village" when nothing is actually selected.
    boundaryLayerRef.current.updateStyleVariables({
      clickedVillageId: clickedVillageId ?? -1,
      hasClickedVillage: clickedVillageId !== null,
    });
    boundaryLayerRef.current.getSource()?.changed();
  }, [clickedVillageId]);

  useEffect(() => {
    if (!mwsArrowLayerRef.current) return;

    if (showConnectivity) {
      mwsArrowLayerRef.current.setVisible(true);
      boundaryLayerRef.current.setVisible(false);
      if (mwsDrainageLayerRef.current) mwsDrainageLayerRef.current.setVisible(true);
      if (topoLevelDataRef.current) {
        const { topoLevel, maxLevel } = topoLevelDataRef.current;
        applyTopoColorToMWS(topoLevel, maxLevel);
      }
    } else {
      mwsArrowLayerRef.current.setVisible(false);
      boundaryLayerRef.current.setVisible(true);
      if (mwsDrainageLayerRef.current) mwsDrainageLayerRef.current.setVisible(false);
      applyDefaultMWSStyle();
      // fetchMWSLayer(selectedMWS);
    }
  }, [showConnectivity]);

  useEffect(() => {
    showConnectivityRef.current = showConnectivity;
  }, [showConnectivity]);

  // const resetMWSStyle = () => setHighlightMWS(null);
  const resetMWSStyle = () => {
    if (!mwsLayerRef.current) return;

    const features = mwsLayerRef.current.getSource().getFeatures();

    features.forEach((feature) => {
      feature.set("isSelected", 0, true);
    });

    mwsLayerRef.current.getSource().changed();

    setHighlightMWS(null);
  };

  const updateFilteredMWS = (filteredIds) => {
    if (!mwsLayerRef.current) return;
    const source = mwsLayerRef.current.getSource();
    const idSet = new Set(filteredIds);
    const hasAnyFilters = filteredIds.length > 0;

    source.getFeatures().forEach((f) => {
      f.set("isFiltered", idSet.has(f.get("uid")) ? 1 : 0, true);
      if (hasAnyFilters) {
        f.set("hasFilters", 1, true);
      } else {
        f.unset("hasFilters");  // Clear the property entirely
      }
    });
    source.changed();
    if (showConnectivityRef.current && topoLevelDataRef.current) {
      const { topoLevel, maxLevel } = topoLevelDataRef.current;
      applyTopoColorToMWS(topoLevel, maxLevel);
    }
  };

  const applyDefaultMWSStyle = () => {
    if (!mwsLayerRef.current) return;

    mwsLayerRef.current.setStyle({
      variables: {
        highlightMWS: highlightMWS ?? -1,
      },

      // NORMAL BLUE BORDER
      "stroke-color": [
        "case",

        ["==", ["get", "isSelected"], 1],
        [22, 101, 52, 1],

        // matched MWS
        ["==", ["get", "isFiltered"], 1],
        [127, 29, 29, 1], // dark mehroon

        // // hide unmatched when filters active
        // ["==", ["get", "hasFilters"], 1],
        // [0, 0, 0, 0],

        ["==", ["get", "hasFilters"], 1],
        [74, 144, 226, 1],

        // normal MWS
        [74, 144, 226, 1],
      ],

      "stroke-width": [
        "case",

        ["==", ["get", "isSelected"], 1],
        2.5,

        ["==", ["get", "isFiltered"], 1],
        1.8,

        ["==", ["get", "hasFilters"], 1],
        1.2,

        1.2,
      ],

      // NORMAL LIGHT BLUE FILL
      "fill-color": [
        "case",

        ["==", ["get", "isSelected"], 1],
        [34, 197, 94, 0.4],

        ["==", ["get", "isFiltered"], 1],
        [239, 68, 68, 0.55],

        ["==", ["get", "hasFilters"], 1],
        [85, 152, 229, 0.08],

        [85, 152, 229, 0.15],
      ],
    });
  };

  const fetchMWSLayer = async (tempMWS) => {
    if (!district || !block) return;
    try {
      if (!mwsLayerRef.current) {
        const layerName = `deltaG_well_depth_${transformName(district.label)}_${transformName(block.label)}`;
        const mwsLayer = await getWebGlPolygonLayers("mws_layers", layerName, MAP_PROJECTION);
        if (mapRef.current) {
          mapRef.current.removeLayer(boundaryLayerRef.current);
          mapRef.current.addLayer(mwsLayer);
          mapRef.current.addLayer(boundaryLayerRef.current);
        }
        mwsLayerRef.current = mwsLayer;
      }

    } catch (error) {
      console.error("Error fetching MWS layer:", error);
      toast.error("Please Refresh the Page !");
    }
  };

  const waitForFeatures = (source, label) => {
    return new Promise((resolve) => {
      let attempts = 0;
      const interval = setInterval(() => {
        const features = source.getFeatures();
        if (features.length > 0) { clearInterval(interval); resolve(features); }
        attempts++;
        if (attempts > 20) { clearInterval(interval); resolve([]); }
      }, 100);
    });
  };

  const fetchMWSConnectivityLayers = async () => {
    if (!district || !block || !mapRef.current) return;
    try {
      const dist = transformName(district.label);
      const blk = transformName(block.label);

      const connectivityLayer = await getVectorLayers(
        "mws_connectivity",
        `${dist}_${blk}_mws_connectivity`,
        true, true
      );
      mapRef.current.addLayer(connectivityLayer);
      mwsConnectivityLayerRef.current = connectivityLayer;
      await waitForFeatures(connectivityLayer.getSource(), "Connectivity");

      const centroidLayer = await getVectorLayers(
        "mws_centroid",
        `${dist}_${blk}_mws_centroid`,
        true, true
      );
      mapRef.current.addLayer(centroidLayer);
      mwsCentroidLayerRef.current = centroidLayer;
      await waitForFeatures(centroidLayer.getSource(), "Centroid");

      const drainageLayer = await getWebGlPolygonLayers(
        "drainage",
        `${dist}_${blk}`,
        MAP_PROJECTION
      );
      mapRef.current.addLayer(drainageLayer);
      await waitForFeatures(drainageLayer.getSource(), "Drainage");
      mwsDrainageLayerRef.current = drainageLayer

      generateConnectivityArrows();
    } catch (error) {
      console.error("Error fetching connectivity layers:", error);
    }
  };

  const generateConnectivityArrows = () => {
    if (!mwsConnectivityLayerRef.current || !mwsCentroidLayerRef.current || !mapRef.current) {
      console.warn("Connectivity or centroid layer not ready");
      return;
    }

    const connectivityFeatures = mwsConnectivityLayerRef.current.getSource().getFeatures();
    const centroidFeatures = mwsCentroidLayerRef.current.getSource().getFeatures();

    if (!connectivityFeatures.length || !centroidFeatures.length) {
      console.warn("No features found for arrow generation");
      return;
    }

    // ── 1. UID → coord map ───────────────────────────────────────────────────
    const uidToCoord = {};
    centroidFeatures.forEach((feature) => {
      const uid = feature.get("uid") || feature.get("UID");
      if (!uid) return;
      uidToCoord[uid.toString().trim()] = feature.getGeometry().getCoordinates();
    });

    // ── 2. Build adjacency graph ──────────────────────────────────────────────
    const inDegree = {};
    const outEdges = {};
    const allUids = new Set();

    connectivityFeatures.forEach((f) => {
      const uid = f.get("uid")?.toString().trim();
      const ds = f.get("downstream")?.toString().trim();
      if (!uid || !ds) return;
      allUids.add(uid);
      allUids.add(ds);
      if (!outEdges[uid]) outEdges[uid] = [];
      if (!inDegree[uid]) inDegree[uid] = 0;
      if (!inDegree[ds]) inDegree[ds] = 0;
      outEdges[uid].push(ds);
      inDegree[ds] = (inDegree[ds] || 0) + 1;
    });

    // ── 3. Kahn's algorithm → topo level per node ────────────────────────────
    const topoLevel = {};
    const queue = [];

    allUids.forEach((uid) => {
      if ((inDegree[uid] || 0) === 0) {
        queue.push(uid);
        topoLevel[uid] = 0;
      }
    });

    while (queue.length) {
      const cur = queue.shift();
      (outEdges[cur] || []).forEach((ds) => {
        topoLevel[ds] = Math.max(topoLevel[ds] ?? 0, (topoLevel[cur] ?? 0) + 1);
        inDegree[ds]--;
        if (inDegree[ds] === 0) queue.push(ds);
      });
    }

    const maxLevel = Math.max(1, ...Object.values(topoLevel));

    // Store for use by applyTopoColorToMWS
    topoLevelDataRef.current = { topoLevel, maxLevel };

    // ── 4. Color helper ───────────────────────────────────────────────────────
    const levelToColor = (level) => {
      const t = level / maxLevel;
      let r, g, b;
      if (t < 0.5) {
        const s = t * 2;
        r = Math.round(34 + (251 - 34) * s);
        g = Math.round(197 + (146 - 197) * s);
        b = Math.round(94 + (0 - 94) * s);
      } else {
        const s = (t - 0.5) * 2;
        r = Math.round(251 + (239 - 251) * s);
        g = Math.round(146 + (68 - 146) * s);
        b = Math.round(0 + (68 - 0) * s);
      }
      return `rgb(${r},${g},${b})`;
    };

    // ── 5. Apply topo colors to MWS polygons ─────────────────────────────────
    // applyTopoColorToMWS(topoLevel, maxLevel);

    // ── 6. Build arrow features ───────────────────────────────────────────────
    const pairMap = {};
    const features = [];

    connectivityFeatures.forEach((feature) => {
      const uid = feature.get("uid")?.toString().trim();
      const downstream = feature.get("downstream")?.toString().trim();
      if (!uid || !downstream) return;

      const start = uidToCoord[uid];
      const end = uidToCoord[downstream];
      if (!start || !end) return;

      const key =
        start[0] < end[0]
          ? `${start.join(",")}_${end.join(",")}`
          : `${end.join(",")}_${start.join(",")}`;

      if (!pairMap[key]) pairMap[key] = 0;
      const side = pairMap[key]++ % 2 === 0 ? -1 : 1;

      const dx = end[0] - start[0];
      const dy = end[1] - start[1];
      const len = Math.sqrt(dx * dx + dy * dy);
      if (len < 1e-6) return;

      const px = -(dy / len);
      const py = dx / len;
      const MAP_OFFSET = len * 0.04;

      const offStart = [start[0] + px * MAP_OFFSET * side, start[1] + py * MAP_OFFSET * side];
      const offEnd = [end[0] + px * MAP_OFFSET * side, end[1] + py * MAP_OFFSET * side];

      const avgLevel = ((topoLevel[uid] ?? 0) + (topoLevel[downstream] ?? 0)) / 2;
      const color = levelToColor(avgLevel);

      const ARROW_HEAD = 10;
      const DOT_R = 3;

      const f = new Feature({
        geometry: new LineString([offStart, offEnd]),
        featureType: "arrow",
        upstream: uid,
        downstream,
        topoLevel: topoLevel[uid] ?? 0,
      });

      f.setStyle(
        new Style({
          renderer: (pixelCoords, state) => {
            const ctx = state.context;
            const [[x1, y1], [x2, y2]] = pixelCoords;
            const angle = Math.atan2(y2 - y1, x2 - x1);

            ctx.save();
            ctx.strokeStyle = "white";
            ctx.fillStyle = "white";
            ctx.lineWidth = 1.8;
            ctx.lineCap = "round";
            ctx.lineJoin = "round";

            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();

            ctx.beginPath();
            ctx.moveTo(x2 - ARROW_HEAD * Math.cos(angle - Math.PI / 7),
              y2 - ARROW_HEAD * Math.sin(angle - Math.PI / 7));
            ctx.lineTo(x2, y2);
            ctx.lineTo(x2 - ARROW_HEAD * Math.cos(angle + Math.PI / 7),
              y2 - ARROW_HEAD * Math.sin(angle + Math.PI / 7));
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(x1, y1, DOT_R, 0, Math.PI * 2);
            ctx.fill();

            ctx.restore();
          },
        })
      );

      features.push(f);
    });

    // ── 7. Arrow layer ────────────────────────────────────────────────────────
    const arrowLayer = new VectorLayer({
      source: new VectorSource({ features }),
    });

    arrowLayer.setZIndex(9999);
    arrowLayer.setVisible(false);
    mwsDrainageLayerRef.current.setVisible(false);
    mapRef.current.addLayer(arrowLayer);
    mwsArrowLayerRef.current = arrowLayer;
  };

  const applyTopoColorToMWS = (topoLevel, maxLevel) => {
    if (!mwsLayerRef.current) return;

    const mwsSource = mwsLayerRef.current.getSource();
    const mwsFeatures = mwsSource.getFeatures();

    if (!mwsFeatures.length) {
      mwsSource.once("featuresloadend", () => {
        applyTopoColorToMWS(topoLevel, maxLevel);
      });
      return;
    }

    // store topo value
    mwsFeatures.forEach((feature) => {
      const uid = feature.get("uid")?.toString().trim();
      const level = topoLevel[uid] ?? 0;

      const norm = Math.round((level / maxLevel) * 255);

      feature.set("topoNorm", norm, true);
    });

    mwsSource.changed();

    // APPLY STYLE
    mwsLayerRef.current.setStyle({
      variables: {
        highlightMWS: highlightMWS ?? -1,
      },

      "stroke-color": [
        "case",
        // selected MWS
        ["==", ["get", "uid"], ["var", "highlightMWS"]],
        [22, 101, 52, 1],
        // ALL boundaries red
        [255, 0, 0, 1],
      ],
      "stroke-width": [
        "case", ["==", ["get", "uid"], ["var", "highlightMWS"]], 2.5, 1.2,
      ],

      // ───────────── TOPO FILL ─────────────
      "fill-color": ["interpolate", ["linear"], ["get", "topoNorm"],
        0, [34, 197, 94, 0.55],
        128, [251, 191, 36, 0.55],
        255, [239, 68, 68, 0.55],
      ],
    });
  };

  const applyPatternScoreColor = (patternName) => {
    if (!mwsLayerRef.current) return;
    const scores = patternScores?.get(patternName);

    const source = mwsLayerRef.current.getSource();
    source.getFeatures().forEach((feature) => {
      const uid = feature.get("uid")?.toString().trim();
      const entry = scores?.get(uid);
      const norm =
        entry && entry.score != null && entry.max
          ? Math.round((entry.score / entry.max) * 255)
          : 0;
      feature.set("scoreNorm", norm, true);
    });

    source.changed();

    mwsLayerRef.current.setStyle({
      variables: {
        highlightMWS: highlightMWS ?? -1,
      },

      "stroke-color": [
        "case",
        ["==", ["get", "uid"], ["var", "highlightMWS"]],
        [22, 101, 52, 1],
        [74, 144, 226, 1],
      ],
      "stroke-width": [
        "case", ["==", ["get", "uid"], ["var", "highlightMWS"]], 2.5, 1.2,
      ],

      "fill-color": [
        "interpolate",
        ["linear"],
        ["get", "scoreNorm"],
        0, [34, 197, 94, 0.55],
        128, [251, 191, 36, 0.55],
        255, [239, 68, 68, 0.55],
      ],
    });
  };

  const handleVisualisePattern = (pattern) => {
    if (visualisedPattern === pattern.name) {
      applyDefaultMWSStyle();
      boundaryLayerRef.current?.updateStyleVariables({ isVisualizeOn: currentLayer.length > 0 });
      setVisualisedPattern(null);
      return;
    }
    if (visualisedPattern) {
      toast.error("Please turn off the current pattern visualise before turning on a new one.");
      return;
    }
    if (currentLayer.length > 0) {
      toast.error("Please turn off the current layer before turning on Pattern Visualise.");
      return;
    }
    applyPatternScoreColor(pattern.name);
    boundaryLayerRef.current?.updateStyleVariables({ isVisualizeOn: true });
    setVisualisedPattern(pattern.name);
  };

  const fetchWaterBodiesLayer = async () => {
    if (!district || !block || !mapRef.current) return;
    if (waterbodiesLayerRef.current) return;

    const dist = transformName(district.label);
    const blk = transformName(block.label);
    const layerName = `surface_waterbodies_${dist}_${blk}`;

    const wbLayer = await getWebGlPolygonLayers("swb", layerName, MAP_PROJECTION);
    if (!wbLayer) { console.warn("Failed loading waterbodies"); return; }

    wbLayer.setStyle({
      variables: {
        wbFilterActive: 0,
        isVisualizeOn: false,
        visualizeMode: 0
      },

      "stroke-color": [
        "case",
        ["all", ["==", ["var", "visualizeMode"], 4], ["var", "isVisualizeOn"], ["==", ["get", "wbDrainage"], "onDrainage"]],
        [59, 130, 246, 1],

        ["all", ["==", ["var", "visualizeMode"], 4], ["var", "isVisualizeOn"], ["==", ["get", "wbDrainage"], "offDrainage"]],
        [168, 85, 247, 1],

        ["all", ["==", ["var", "visualizeMode"], 3], ["var", "isVisualizeOn"], ["==", ["get", "wbTrend"], "positive"]],
        [34, 197, 94, 1],

        ["all", ["==", ["var", "visualizeMode"], 3], ["var", "isVisualizeOn"], ["==", ["get", "wbTrend"], "negative"]],
        [239, 68, 68, 1],

        ["all", ["==", ["var", "visualizeMode"], 3], ["var", "isVisualizeOn"], ["==", ["get", "wbTrend"], "steady"]],
        [156, 163, 175, 1],

        ["all", ["==", ["var", "visualizeMode"], 2], ["var", "isVisualizeOn"], ["==", ["get", "wbSizeCategory"], "small"]],
        [191, 239, 255, 0.7],

        ["all", ["==", ["var", "visualizeMode"], 2], ["var", "isVisualizeOn"], ["==", ["get", "wbSizeCategory"], "medium"]],
        [135, 206, 250, 0.7],

        ["all", ["==", ["var", "visualizeMode"], 2], ["var", "isVisualizeOn"], ["==", ["get", "wbSizeCategory"], "large"]],
        [30, 144, 255, 0.7],

        ["all", ["==", ["var", "visualizeMode"], 2], ["var", "isVisualizeOn"], ["==", ["get", "wbSizeCategory"], "veryLarge"]],
        [0, 70, 180, 0.7],

        ["all", ["==", ["var", "visualizeMode"], 1], ["var", "isVisualizeOn"], ["==", ["get", "wbCategory"], "onRiver"]],
        [135, 206, 250, 1],

        ["all", ["==", ["var", "visualizeMode"], 1], ["var", "isVisualizeOn"], ["==", ["get", "wbCategory"], "offRiver"]],
        [30, 144, 255, 1],

        ["all", ["==", ["var", "wbFilterActive"], 1], ["==", ["get", "wbMatch"], 0], ["!", ["var", "isVisualizeOn"]]],
        [0, 0, 0, 0],

        [85, 255, 255, 1]
      ],

      "stroke-width": [
        "case",
        ["all", ["==", ["var", "wbFilterActive"], 1], ["==", ["get", "wbMatch"], 0]],
        0,
        2
      ],

      "fill-color": [
        "case",
        ["all", ["==", ["var", "visualizeMode"], 4], ["var", "isVisualizeOn"], ["==", ["get", "wbDrainage"], "onDrainage"]],
        [59, 130, 246, 0.55],

        ["all", ["==", ["var", "visualizeMode"], 4], ["var", "isVisualizeOn"], ["==", ["get", "wbDrainage"], "offDrainage"]],
        [168, 85, 247, 0.55],

        ["all", ["==", ["var", "visualizeMode"], 3], ["var", "isVisualizeOn"], ["==", ["get", "wbTrend"], "positive"]],
        [34, 197, 94, 0.55],

        ["all", ["==", ["var", "visualizeMode"], 3], ["var", "isVisualizeOn"], ["==", ["get", "wbTrend"], "negative"]],
        [239, 68, 68, 0.55],

        ["all", ["==", ["var", "visualizeMode"], 3], ["var", "isVisualizeOn"], ["==", ["get", "wbTrend"], "steady"]],
        [156, 163, 175, 0.55],

        ["all", ["==", ["var", "visualizeMode"], 2], ["var", "isVisualizeOn"], ["==", ["get", "wbSizeCategory"], "small"]],
        [191, 239, 255, 0.7],

        ["all", ["==", ["var", "visualizeMode"], 2], ["var", "isVisualizeOn"], ["==", ["get", "wbSizeCategory"], "medium"]],
        [135, 206, 250, 0.7],

        ["all", ["==", ["var", "visualizeMode"], 2], ["var", "isVisualizeOn"], ["==", ["get", "wbSizeCategory"], "large"]],
        [30, 144, 255, 0.7],

        ["all", ["==", ["var", "visualizeMode"], 2], ["var", "isVisualizeOn"], ["==", ["get", "wbSizeCategory"], "veryLarge"]],
        [0, 70, 180, 0.7],

        ["all", ["==", ["var", "visualizeMode"], 1], ["var", "isVisualizeOn"], ["==", ["get", "wbCategory"], "onRiver"]],
        [135, 206, 250, 0.7],

        ["all", ["==", ["var", "visualizeMode"], 1], ["var", "isVisualizeOn"], ["==", ["get", "wbCategory"], "offRiver"]],
        [30, 144, 255, 0.7],

        ["all", ["==", ["var", "wbFilterActive"], 1], ["==", ["get", "wbMatch"], 0], ["!", ["var", "isVisualizeOn"]]],
        [0, 0, 0, 0],

        [85, 255, 255, 0.45]
      ]
    });

    waterbodiesLayerRef.current = wbLayer;
    wbLayer.setZIndex(9998);
  };

  const fetchAdminLayer = async (tempVillages) => {
    if (!district || !block || !boundaryLayerRef.current) return;
    const source = boundaryLayerRef.current.getSource();
    if (!source) return;

    const selectedSet = new Set(tempVillages);
    source.getFeatures().forEach((feature) => {
      feature.set(
        "isSelected",
        selectedSet.has(feature.get("vill_ID")) ? 1 : 0,
        true
      );
    });

    boundaryLayerRef.current.updateStyleVariables({
      hasSelection: selectedSet.size > 0,
      isVisualizeOn: currentLayer.length > 0,
    });
    source.changed();
  };

  const fetchBoundaryAndZoom = async (districtName, blockName) => {
    // ── Guard: map must be initialised ────────────────────────────────────────
    if (!mapRef.current) {
      console.warn("[fetchBoundaryAndZoom] map not ready, skipping");
      return;
    }

    setIsLayerLoaded(true);

    let zoomStarted = false;
    // RESET CONNECTIVITY ON LOCATION CHANGE
    setShowConnectivity(false);

    if (mwsArrowLayerRef.current) {
      mwsArrowLayerRef.current.setVisible(false);
    }

    if (mwsDrainageLayerRef.current) {
      mwsDrainageLayerRef.current.setVisible(false);
    }

    if (boundaryLayerRef.current) {
      boundaryLayerRef.current.setVisible(true);
    }

    try {
      // ── 1. Fetch layers ──────────────────────────────────────────────────────
      const [boundaryLayer, mwsLayer] = await Promise.all([
        getWebGlPolygonLayers(
          "panchayat_boundaries",
          `${transformName(districtName)}_${transformName(blockName)}`,
          MAP_PROJECTION
        ),
        getWebGlPolygonLayers(
          "mws",
          `mws_${transformName(district.label)}_${transformName(block.label)}`,
          MAP_PROJECTION
        ),
      ]);

      // ── 2. Swap layers on the map ────────────────────────────────────────────
      if (mwsLayerRef.current) mapRef.current.removeLayer(mwsLayerRef.current);
      if (boundaryLayerRef.current) mapRef.current.removeLayer(boundaryLayerRef.current);

      boundaryLayer.setOpacity(0);
      addLayerSafe(mwsLayer);
      addLayerSafe(boundaryLayer);

      mwsLayerRef.current = mwsLayer;
      boundaryLayerRef.current = boundaryLayer;

      // ── 3. Style boundary ────────────────────────────────────────────────────
      // clickedVillageId (purple) is the single village the Village tab is
      // showing; isSelected (yellow) is the broader set intersecting the MWS
      // selection. Purple takes priority so the clicked one is never read as
      // just another intersecting village.
      boundaryLayer.setStyle({
        variables: { hasSelection: false, isVisualizeOn: false, clickedVillageId: -1, hasClickedVillage: false },
        "stroke-color": [
          "case",
          ["all", ["var", "hasClickedVillage"], ["==", ["get", "vill_ID"], ["var", "clickedVillageId"]]], [124, 58, 237, 1],
          ["var", "isVisualizeOn"], [0, 0, 0, 1],
          ["==", ["get", "isSelected"], 1], [255, 225, 0, 1],
          ["==", ["get", "isSelected"], 0], [
            "case", ["var", "hasSelection"], [0, 0, 0, 0], [0, 0, 0, 1],
          ],
          [0, 0, 0, 1],
        ],
        "stroke-width": [
          "case",
          ["all", ["var", "hasClickedVillage"], ["==", ["get", "vill_ID"], ["var", "clickedVillageId"]]], 2.6,
          ["var", "isVisualizeOn"], 1.2,
          ["==", ["get", "isSelected"], 1], 2.0,
          1.2,
        ],
        "fill-color": [
          "case",
          ["all", ["var", "hasClickedVillage"], ["==", ["get", "vill_ID"], ["var", "clickedVillageId"]]], [124, 58, 237, 0.25],
          [255, 255, 0, 0.001],
        ],
      });

      // ── 4. Zoom animation ────────────────────────────────────────────────────
      const vectorSource = boundaryLayer.getSource();
      const extent = vectorSource.getExtent();
      const view = mapRef.current.getView();

      view.cancelAnimations();
      zoomStarted = true;

      // Brief zoom-out for visual context
      await new Promise((resolve) =>
        view.animate({ zoom: Math.max(view.getZoom() - 0.5, 5), duration: 200 }, resolve)
      );

      // Fit to boundary extent
      await new Promise((resolve) =>
        view.fit(extent, {
          padding: [50, 50, 50, 50],
          duration: 1000,
          maxZoom: 15,
          easing: (t) => (t === 1 ? 1 : 1 - Math.pow(2, -10 * t)),
          callback: resolve,
        })
      );

      // ── 5. Fade-in ───────────────────────────────────────────────────────────
      let opacity = 0;
      const fadeInterval = setInterval(() => {
        opacity += 0.1;
        boundaryLayer.setOpacity(Math.min(opacity, 1));
        if (opacity >= 1) clearInterval(fadeInterval);
      }, 50);

      // ── 6. Dependent data ────────────────────────────────────────────────────
      await Promise.allSettled([
        fetchMWSLayer([]),
        applyDefaultMWSStyle(),   // synchronous but wrapped for uniformity
      ]);

      setBoundaryLoadedVersion((v) => v + 1);

    } catch (error) {
      // ── Differentiated recovery ──────────────────────────────────────────────

      if (error instanceof LayerLoadError) {
        console.error('[fetchBoundaryAndZoom] Layer load failed:', {
          layer: error.layerName,
          type: error.layerErrorType,
          status: error.httpStatus,
        });

        const locationLabel = `${districtName} › ${blockName}`;

        const isLayerMissing = error.layerErrorType === LAYER_ERROR_TYPES.FETCH_FAILED;

        toast.custom(
          (t) => (
            <div
              className={`${t.visible ? 'animate-enter' : 'animate-leave'} max-w-md w-full bg-white shadow-lg rounded-lg pointer-events-auto flex`}
            >
              <div className="flex-1 w-0 p-4">
                <div className="flex items-start gap-3">
                  {/* Icon column */}
                  <div className={`mt-0.5 shrink-0 w-8 h-8 rounded-full flex items-center justify-center
                    ${isLayerMissing ? 'bg-amber-100' : 'bg-red-100'}`}
                  >
                    {/* Inline SVG — no extra import needed */}
                    <svg
                      className={`w-4 h-4 ${isLayerMissing ? 'text-amber-600' : 'text-red-600'}`}
                      fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}
                    >
                      <path strokeLinecap="round" strokeLinejoin="round"
                        d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"
                      />
                    </svg>
                  </div>

                  {/* Text column */}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-gray-900">
                      {isLayerMissing
                        ? 'Map data not available'
                        : 'Failed to load map data'
                      }
                    </p>
                    <p className="mt-1 text-xs text-gray-500 leading-relaxed">
                      {isLayerMissing
                        ? <>Map layers for <span className="font-medium text-gray-700">{locationLabel}</span> haven't been generated yet.</>
                        : <>Could not load layers for <span className="font-medium text-gray-700">{locationLabel}</span>. This may be a temporary server issue.</>
                      }
                    </p>
                    {/* Support email — always shown so users have an escalation path */}
                    <p className="mt-2 text-[11px] text-gray-400">
                      If this keeps happening, contact{' '}
                      <a
                        href={`mailto:support@core-stack.org?subject=Map%20layer%20missing%3A%20${encodeURIComponent(locationLabel)}&body=The%20map%20layer%20for%20${encodeURIComponent(locationLabel)}%20failed%20to%20load%20(${error.layerErrorType}).`}
                        className="text-indigo-500 hover:text-indigo-700 underline"
                        onClick={(e) => e.stopPropagation()}
                      >
                        support@core-stack.org
                      </a>
                    </p>
                  </div>
                </div>
              </div>

              {/* Action buttons */}
              <div className="flex flex-col border-l border-gray-200">
                {/* Retry — only useful for transient failures, not missing layers */}
                {!isLayerMissing && (
                  <button
                    type="button"
                    onClick={() => {
                      toast.dismiss(t.id);
                      fetchBoundaryAndZoom(districtName, blockName);
                    }}
                    className="flex-1 border-b border-gray-200 px-4 py-3 flex items-center justify-center text-xs font-semibold text-indigo-600 hover:text-indigo-500 hover:bg-indigo-50 transition-colors"
                  >
                    Retry
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => toast.dismiss(t.id)}
                  className="flex-1 px-4 py-3 flex items-center justify-center text-xs font-medium text-gray-500 hover:text-gray-700 hover:bg-gray-50 transition-colors"
                >
                  Dismiss
                </button>
              </div>
            </div>
          ),
          { duration: isLayerMissing ? 15000 : 10000, position: 'top-right' }
        );

        if (!zoomStarted) {
          resetMapToIndia();
        }
      } else {
        console.error("[fetchBoundaryAndZoom] Unexpected error:", error);

        toast.custom(
          (t) => (
            <div
              className={`${t.visible ? "animate-enter" : "animate-leave"} max-w-md w-full bg-white shadow-lg rounded-lg pointer-events-auto flex`}
            >
              <div className="flex-1 w-0 p-4">
                <div className="flex items-start">
                  <div className="ml-3 flex-1">
                    <p className="text-sm font-medium text-gray-900">
                      Something went wrong
                    </p>
                    <p className="mt-1 text-sm text-gray-500">
                      The map couldn't load this location. Try selecting the
                      block again, or refresh if the problem persists.
                    </p>
                  </div>
                </div>
              </div>
              <div className="flex border-l border-gray-200">
                <button
                  type="button"
                  onClick={() => {
                    toast.dismiss(t.id);
                    // Retry the whole operation — user explicitly asked for it
                    fetchBoundaryAndZoom(districtName, blockName);
                  }}
                  className="w-full border border-transparent rounded-none rounded-r-lg p-4 flex items-center justify-center text-sm font-medium text-indigo-600 hover:text-indigo-500 focus:outline-none"
                >
                  Retry
                </button>
                <button
                  type="button"
                  onClick={() => {
                    toast.dismiss(t.id);
                    window.location.reload();
                  }}
                  className="border border-transparent rounded-none rounded-r-lg p-4 flex items-center justify-center text-sm font-medium text-gray-500 hover:text-gray-400 focus:outline-none"
                >
                  Reload
                </button>
              </div>
            </div>
          ),
          { duration: 10000, position: "top-right" }
        );

        if (!zoomStarted) {
          resetMapToIndia();
        }
      }

    } finally {
      setIsLayerLoaded(false);
    }
  };

  // ── Helper: reset map to India overview ─────────────────────────────────────
  // Extracted so both catch branches can call it without duplication.
  function resetMapToIndia() {
    if (!mapRef.current) return;
    const view = mapRef.current.getView();
    view.cancelAnimations();
    view.animate({ center: INDIA_CENTER, zoom: INDIA_ZOOM, duration: 400 });
  }

  //   const fetchDataJson = async () => {
  //     if (!process.env.REACT_APP_API_URL) {
  //       console.error('[fetchDataJson] REACT_APP_API_URL is not set');
  //       return;
  //     }

  //     const endpoint =
  //       `${process.env.REACT_APP_API_URL}/download_kyl_data/` +
  //       `?state=${transformName(state.label)}` +
  //       `&district=${transformName(district.label)}` +
  //       `&block=${transformName(block.label)}` +
  //       `&file_type=json`;

  //     setDataJsonError(null);
  //     setIsLoading(true);

  //     try {
  //       let response;
  //       try {
  //         response = await fetch(endpoint);
  //       } catch (networkError) {
  //         // Console log for debugging — no emitLayerError, no toast.
  //         // The sidebar banner (FiltersDisabledBanner) is the single source
  //         // of truth for telling the user MWS data failed to load.
  //         console.error('[fetchDataJson] Network error:', networkError);
  //         setDataJson(null);
  //         setDataJsonError('network');
  //         return;
  //       }

  //       if (!response.ok) {
  //         const is404 = response.status === 404;
  //         console.error(`[fetchDataJson] HTTP ${response.status} from ${endpoint}`);
  //         setDataJson(null);
  //         setDataJsonError(is404 ? 'not_found' : 'network');
  //         return;
  //       }

  //       let result;
  //       try {
  //         result = await response.json();
  //       } catch (parseError) {
  //         console.error('[fetchDataJson] Parse error:', parseError);
  //         setDataJson(null);
  //         setDataJsonError('parse');
  //         return;
  //       }

  //       setDataJsonError(null);
  //       setDataJson(result);
  //       if (process.env.NODE_ENV === "development") {
  //         localStorage.setItem(
  //           "actualMWSData",
  //           JSON.stringify(result)
  //         );
  //       }
  //       window.actualMWSData = result;

  //       console.log("Actual MWS count:", result?.length);
  //       localStorage.setItem(
  //   "actualMWSData",
  //   JSON.stringify(result)
  // );

  //     } finally {
  //       setIsLoading(false);
  //     }
  //   };



  const fetchDataJson = async () => {
    if (!process.env.REACT_APP_API_URL) {
      console.error('[fetchDataJson] REACT_APP_API_URL is not set');
      return;
    }

    const endpoint =
      `${process.env.REACT_APP_API_URL}/download_kyl_data/` +
      `?state=${transformName(state.label)}` +
      `&district=${transformName(district.label)}` +
      `&block=${transformName(block.label)}` +
      `&file_type=json`;

    setDataJsonError(null);
    setIsLoading(true);

    try {
      let result;

      // if (USE_DUMMY_DATA) {
      //   console.log('[fetchDataJson] Using dummy data');
      //   result = dummyData;
      // } else {
      let response;

      try {
        response = await fetch(endpoint);
      } catch (networkError) {
        console.error('[fetchDataJson] Network error:', networkError);
        setDataJson(null);
        setDataJsonError('network');
        return;
      }

      if (!response.ok) {
        const is404 = response.status === 404;
        console.error(`[fetchDataJson] HTTP ${response.status} from ${endpoint}`);
        setDataJson(null);
        setDataJsonError(is404 ? 'not_found' : 'network');
        return;
      }

      try {
        result = await response.json();
      } catch (parseError) {
        console.error('[fetchDataJson] Parse error:', parseError);
        setDataJson(null);
        setDataJsonError('parse');
        return;
      }
      // }

      setDataJsonError(null);
      setDataJson(result);

      window.actualMWSData = result;

      console.log("Actual MWS count:", result?.length);

    } finally {
      setIsLoading(false);
    }
  };

  const fetchVillageJson = async () => {
    setVillageJsonError(null);

    try {
      let result;

      // if (USE_DUMMY_VILLAGE_DATA) {
      //   console.log('[fetchVillageJson] Using village dummy data');
      //   result = village_dummy_data;
      // } else {
      if (!process.env.REACT_APP_API_URL) {
        console.error('[fetchVillageJson] REACT_APP_API_URL is not set');
        return;
      }

      const endpoint =
        `${process.env.REACT_APP_API_URL}/download_kyl_village_data` +
        `?state=${transformName(state.label)}` +
        `&district=${transformName(district.label)}` +
        `&block=${transformName(block.label)}` +
        `&file_type=json`;

      const response = await fetch(endpoint);

      if (!response.ok) {
        const is404 = response.status === 404;
        console.error(`[fetchVillageJson] HTTP ${response.status}`);
        setVillageJson(null);
        setVillageJsonError(is404 ? 'not_found' : 'network');
        return;
      }

      try {
        result = await response.json();
      } catch (parseError) {
        console.error('[fetchVillageJson] Parse error:', parseError);
        setVillageJson(null);
        setVillageJsonError('parse');
        return;
      }
      // }

      setVillageJsonError(null);
      setVillageJson(result);

      console.log("Village count:", result?.length);

    } catch (error) {
      console.error('[fetchVillageJson] Error:', error);
      setVillageJson(null);
      setVillageJsonError('network');
    }
  };

  // const fetchVillageJson = async () => {
  //   if (!process.env.REACT_APP_API_URL) {
  //     console.error('[fetchVillageJson] REACT_APP_API_URL is not set');
  //     return;
  //   }

  //   const endpoint =
  //     `${process.env.REACT_APP_API_URL}/download_kyl_village_data` +
  //     `?state=${transformName(state.label)}` +
  //     `&district=${transformName(district.label)}` +
  //     `&block=${transformName(block.label)}` +
  //     `&file_type=json`;

  //   setVillageJsonError(null);

  //   let response;
  //   try {
  //     response = await fetch(endpoint);
  //   } catch (networkError) {
  //     // VillageFiltersBanner handles the message — no emitLayerError, no toast.
  //     console.error('[fetchVillageJson] Network error:', networkError);
  //     setVillageJson(null);
  //     setVillageJsonError('network');
  //     return;
  //   }

  //   if (!response.ok) {
  //     const is404 = response.status === 404;
  //     console.error(`[fetchVillageJson] HTTP ${response.status} from ${endpoint}`);
  //     setVillageJson(null);
  //     setVillageJsonError(is404 ? 'not_found' : 'network');
  //     return;
  //   }

  //   let result;
  //   try {
  //     result = await response.json();
  //   } catch (parseError) {
  //     console.error('[fetchVillageJson] Parse error:', parseError);
  //     setVillageJson(null);
  //     setVillageJsonError('parse');
  //     return;
  //   }

  //   setVillageJsonError(null);
  //   setVillageJson(result);
  // };

  function watchForImageLoadError(layerName, onError, timeoutMs = 8000) {
    let settled = false;

    const unsubscribe = layerErrorBus.subscribe((payload) => {
      if (settled) return;
      if (
        payload.type === LAYER_ERROR_TYPES.IMAGE_LOAD_ERROR &&
        payload.layerName === layerName
      ) {
        settled = true;
        unsubscribe();
        onError(payload);
      }
    });

    // Auto-cancel after timeout — prevents memory leaks if the layer loads fine
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        unsubscribe();
      }
    }, timeoutMs);

    // Return a cancel function for the success path
    return () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        unsubscribe();
      }
    };
  }

  const WB_VISUALIZE_NAMES = new Set([
    "waterbody_type",
    "waterbody_size",
    "drainage_line",
    "surface_water_trend",
  ]);

  const clearActiveVisualizeLayers = ({ restoreCoreStyles = true } = {}) => {
    if (!mapRef.current || currentLayer.length === 0) return;

    const mapLayers = mapRef.current.getLayers().getArray();
    const hasBoundary = boundaryLayerRef.current &&
      mapLayers.some((layer) => layer.ol_uid === boundaryLayerRef.current.ol_uid);

    let clearedWBVisualize = false;

    currentLayer.forEach((item) => {
      if (item.layerRef?._moveEndHandler) {
        mapRef.current.un('moveend', item.layerRef._moveEndHandler);
      }
      if (item.layerRef?._cancelImageWatch) {
        item.layerRef._cancelImageWatch();
      }
      item.layerRef?.forEach((layer) => {
        try { mapRef.current.removeLayer(layer); } catch (_) {}
      });
      if (WB_VISUALIZE_NAMES.has(item.name)) {
        clearedWBVisualize = true;
      }
    });

    if (clearedWBVisualize) {
      setIsWBVisualizeOn(false);
      setActiveWBVisualize(null);
      if (mwsLayerRef.current) mwsLayerRef.current.setVisible(true);
    }

    if (restoreCoreStyles) {
      if (!hasBoundary && boundaryLayerRef.current) {
        mapRef.current.addLayer(boundaryLayerRef.current);
      }
      boundaryLayerRef.current?.updateStyleVariables({ isVisualizeOn: false });
      mwsLayerRef.current?.updateStyleVariables({ isVisualizeOn: false });
      setShowMWS(true);

      if (waterbodiesLayerRef.current) {
        waterbodiesLayerRef.current.updateStyleVariables({
          isVisualizeOn: false,
          wbFilterActive: 1,
          visualizeMode: 0,
        });
        applyWaterbodyFilters(
          selectedMWS,
          filterSelections.selectedWaterbodyValues || {},
          false
        );
      }
    }

    setCurrentLayer([]);
    setToggleStates({});
  };

  const handleLayerSelection = async (filter) => {
    if (showConnectivityRef.current) {
      alert("Please turn off MWS Connectivity before using Visualize.");
      return;
    }
        if (visualisedPattern) {
      toast.error("Please turn off Pattern Visualise before turning on a layer.");
      return;
    }

    setIsLayerSelecting(true);
    await new Promise(resolve => setTimeout(resolve, 0));

    const startTime = Date.now();

    const addedLayersThisCall = [];

    let coreLayersRemoved = false;

    try {
      const checkIfPresent = currentLayer.find((f) => f.name === filter.name);
      const len = filter.layer_store.length;

      // ── BRANCH A: layer already on — toggle it off ──────────────────────────
      if (checkIfPresent) {
        clearActiveVisualizeLayers({ restoreCoreStyles: true });
        return;
      }

      // ── BRANCH B: add new layer (auto-clearing any previously active one) ──
      const isWBVisualize = WB_VISUALIZE_NAMES.has(filter.name);

      if (isWBVisualize && !showWB) {
        toast.error("Please enable 'Show Waterbodies' to apply waterbody filters.");
        return;
      }

      if (currentLayer.length > 0) {
        clearActiveVisualizeLayers({ restoreCoreStyles: false });
      }

      // Remove core layers before the loop — track this so catch can restore
      mapRef.current.removeLayer(mwsLayerRef.current);
      mapRef.current.removeLayer(boundaryLayerRef.current);
      coreLayersRemoved = true;
        let layerRef = [];

        for (let i = 0; i < len; ++i) {
          let tempLayer;

          if (filter.name === "relative_mean_elevation") {
            const view = mapRef.current.getView();

            tempLayer = await getImageLayer(
              filter.layer_store[i],
              `${transformName(district.label)}_${transformName(block.label)}_${filter.layer_name[i]}`,
              true, filter.rasterStyle
            );

            const contourSource = new TileWMS({
              url: `${process.env.REACT_APP_GEOSERVER_URL}wms`,
              params: {
                LAYERS: `${filter.layer_store[i]}:${transformName(district.label)}_${transformName(block.label)}_${filter.layer_name[i]}`,
                STYLES: 'dem_contours',
                TILED: true,
                TRANSPARENT: true,
                FORMAT: 'image/png',
                ENV: `interval:${getContourInterval(view.getResolution())}`,
              },
              serverType: 'geoserver',
            });

            const contourLayer = new TileLayer({ source: contourSource, opacity: 0.9, zIndex: 2 });

            layerRef.push(tempLayer);
            layerRef.push(contourLayer);
            mapRef.current.addLayer(tempLayer);
            mapRef.current.addLayer(contourLayer);
            addedLayersThisCall.push(tempLayer, contourLayer);

            let lastInterval = getContourInterval(view.getResolution());
            const handleContourMoveEnd = () => {
              const interval = getContourInterval(view.getResolution());
              if (interval !== lastInterval) {
                lastInterval = interval;
                contourSource.updateParams({ ENV: `interval:${interval}` });
              }
            };
            mapRef.current.on('moveend', handleContourMoveEnd);
            layerRef._moveEndHandler = handleContourMoveEnd;

          } else {
            const dist = transformName(district.label);
            const blk = transformName(block.label);
            const ctx = { dist, blk, lulcYear };

            const loaderKey = filter.layer_store[i];
            let config

            if (loaderKey === "soil_health_raster")
              config = LAYER_LOADERS[filter.layer_name[i]] || DEFAULT_LOADER;
            else
              config = LAYER_LOADERS[loaderKey] || DEFAULT_LOADER;

            const storeName = config.store ? config.store(filter, i) : loaderKey;
            const layerName = config.buildLayerName(filter, i, ctx);

            if (config.fetch === 'image') {
              tempLayer = await getImageLayer(storeName, layerName, true, filter.rasterStyle);
            } else if (config.fetch === 'webgl') {
              tempLayer = await getWebGlLayers(loaderKey, layerName, true, true, null, null, dist, blk);
            } else {
              tempLayer = await getVectorLayers(loaderKey, layerName);
            }

            layerRef.push(tempLayer);
            mapRef.current.addLayer(tempLayer);
            addedLayersThisCall.push(tempLayer);

            if (config.errorWatch) {
              layerRef._cancelImageWatch = watchForImageLoadError(layerName, () => {
                try { mapRef.current.removeLayer(tempLayer); } catch (_) { }
                try {
                  if (!mapRef.current.getLayers().getArray().includes(mwsLayerRef.current)) {
                    mapRef.current.addLayer(mwsLayerRef.current);
                  }
                  if (!mapRef.current.getLayers().getArray().includes(boundaryLayerRef.current)) {
                    mapRef.current.addLayer(boundaryLayerRef.current);
                  }
                  boundaryLayerRef.current.setZIndex(9999);
                  boundaryLayerRef.current.updateStyleVariables({ isVisualizeOn: false });
                  mwsLayerRef.current.updateStyleVariables({ isVisualizeOn: false });
                  setShowMWS(true);
                } catch (_) { }
                setToggleStates(prev => ({ ...prev, [filter.name]: false }));
                setCurrentLayer(prev => prev.filter(l => l.name !== filter.name));
              });
            }

            if (config.isLine) {
              tempLayer.setStyle(new Style({ stroke: new Stroke({ color: "rgba(0, 0, 255, 1)", width: 2.5 }) }));
              tempLayer.setZIndex(9998);
            } else if (!config.selfStyled) {
              tempLayer.setStyle(createFeatureStyleFn(filter, { mwsIndex, villageIndex }));
              tempLayer.setZIndex(10);
            }
          }
        }

        // ── Restore core layers above the new visualize layer ─────────────────
        boundaryLayerRef.current.updateStyleVariables({ isVisualizeOn: true });
        mwsLayerRef.current.updateStyleVariables({ isVisualizeOn: true });

        if (showConnectivityRef.current && topoLevelDataRef.current) {
          const { topoLevel, maxLevel } = topoLevelDataRef.current;
          applyTopoColorToMWS(topoLevel, maxLevel);
        }

        if (waterbodiesLayerRef.current) {
          const visualizeMode =
            filter.name === "waterbody_type" ? 1 :
              filter.name === "waterbody_size" ? 2 :
                filter.name === "surface_water_trend" ? 3 :
                  filter.name === "drainage_line" ? 4 : 0;

          waterbodiesLayerRef.current.updateStyleVariables({
            isVisualizeOn: true,
            wbFilterActive: 0,
            visualizeMode,
          });
          applyWaterbodyFilters(selectedMWS, filterSelections.selectedWaterbodyValues || {}, true);
        }

        mapRef.current.removeLayer(mwsLayerRef.current);
        mapRef.current.removeLayer(boundaryLayerRef.current);
        mapRef.current.addLayer(mwsLayerRef.current);
        setShowMWS(false);
        mapRef.current.addLayer(boundaryLayerRef.current);
        boundaryLayerRef.current.setZIndex(9999);
        coreLayersRemoved = false;  // restored successfully
      const tempArr = [{ name: filter.name, layerRef }];
      setToggleStates({ [filter.name]: true });

      if (isWBVisualize) {
        setIsWBVisualizeOn(true);
        setActiveWBVisualize(filter.name);
        if (mwsLayerRef.current) mwsLayerRef.current.setVisible(false);
      }

      setCurrentLayer(tempArr);

    } catch (error) {
      addedLayersThisCall.forEach((layer) => {
        try { mapRef.current.removeLayer(layer); } catch (_) { }
      });

      if (coreLayersRemoved) {
        try {
          // Add in correct z-order: mws below boundary
          if (mwsLayerRef.current) mapRef.current.addLayer(mwsLayerRef.current);
          if (boundaryLayerRef.current) mapRef.current.addLayer(boundaryLayerRef.current);
          boundaryLayerRef.current.setZIndex(9999);

          // Reset visualize state flags that were set before the error
          boundaryLayerRef.current.updateStyleVariables({ isVisualizeOn: false });
          mwsLayerRef.current.updateStyleVariables({ isVisualizeOn: false });
          setShowMWS(true);
        } catch (restoreError) {
          console.error('[handleLayerSelection] Failed to restore core layers:', restoreError);
        }
      }
      // Reset visualize state — the new layer was never successfully added
      setCurrentLayer([]);
      setToggleStates({});

      console.error('[handleLayerSelection] Unexpected error adding layer:', {
        filter: filter.name,
        error,
      });

      toast.custom(
        (t) => (
          <div className={`${t.visible ? 'animate-enter' : 'animate-leave'} max-w-md w-full bg-white shadow-lg rounded-lg pointer-events-auto flex`}>
            <div className="flex-1 w-0 p-4">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 shrink-0 w-8 h-8 rounded-full bg-red-100 flex items-center justify-center">
                  <svg className="w-4 h-4 text-red-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round"
                      d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                  </svg>
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-gray-900">
                    Layer failed to load
                  </p>
                  <p className="mt-1 text-xs text-gray-500 leading-relaxed">
                    Could not add <span className="font-medium text-gray-700">{filter.name}</span> to the map.
                    Your existing map view has been restored.
                  </p>
                </div>
              </div>
            </div>
            <div className="flex flex-col border-l border-gray-200">
              <button
                type="button"
                onClick={() => { toast.dismiss(t.id); handleLayerSelection(filter); }}
                className="flex-1 border-b border-gray-200 px-4 py-3 flex items-center justify-center text-xs font-semibold text-indigo-600 hover:text-indigo-500 hover:bg-indigo-50 transition-colors"
              >
                Retry
              </button>
              <button
                type="button"
                onClick={() => toast.dismiss(t.id)}
                className="flex-1 px-4 py-3 flex items-center justify-center text-xs font-medium text-gray-500 hover:text-gray-700 hover:bg-gray-50 transition-colors"
              >
                Dismiss
              </button>
            </div>
          </div>
        ),
        { duration: 10000, position: 'top-right' }
      );

    } finally {
      const elapsed = Date.now() - startTime;
      const remaining = Math.max(0, 400 - elapsed);
      await new Promise(resolve => setTimeout(resolve, remaining));
      setIsLayerSelecting(false);
    }
  };

  const initializeMap = () => {
    // Guard: element must be in the DOM
    if (!mapElement.current) return;

    const doInit = () => {
      // Don't double-initialise if a previous ResizeObserver callback already ran
      if (mapRef.current) return;

      const baseLayer = new TileLayer({
        source: new XYZ({
          url: `https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}`,
          maxZoom: 30,
          transition: 500,
        }),
        preload: 4,
      });
      baseLayerRef.current = baseLayer;

      class GoogleLogoControl extends Control {
        constructor() {
          const element = document.createElement('div');
          element.style.pointerEvents = 'none';
          element.style.position = 'absolute';
          element.style.bottom = '5px';
          element.style.left = '5px';
          element.style.background = '#f2f2f27f';
          element.style.fontSize = '10px';
          element.style.padding = '5px';
          element.innerHTML = '&copy; Google Satellite Hybrid contributors';
          super({ element });
        }
      }

      const map = new Map({
        target: mapElement.current,
        layers: [baseLayer],
        controls: defaultControls().extend([new GoogleLogoControl()]),
        view: new View({
          center: INDIA_CENTER,
          zoom: 5,
          projection: MAP_PROJECTION,
          constrainResolution: true,
          smoothExtentConstraint: true,
          smoothResolutionConstraint: true,
        }),

        loadTilesWhileAnimating: true,
        loadTilesWhileInteracting: true,
      });
      const scaleLine = new ScaleLine({
        units: "metric",
        minWidth: 100,
      });

      map.addControl(scaleLine);
      const scaleElement = scaleLine.element;
      scaleElement.style.left = "auto";
      scaleElement.style.right = "20px";
      scaleElement.style.bottom = "20px";
      scaleElement.style.top = "auto";
      scaleElement.style.position = "absolute";
      mapRef.current = map;
      const tooltip = document.createElement("div");

      tooltip.style.cssText = `
        background: rgba(0,0,0,0.8);
        color: white;
        padding: 4px 8px;
        border-radius: 4px;
        font-size: 12px;
        font-weight: 500;
        white-space: nowrap;
        pointer-events: none;
        display: none;
      `;

      const overlay = new Overlay({
        element: tooltip,
        offset: [10, 0],
        positioning: "center-left",
      });

      map.addOverlay(overlay);
      villageTooltipRef.current = overlay;
    };

    const { offsetWidth, offsetHeight } = mapElement.current;

    if (offsetWidth > 0 && offsetHeight > 0) {
      // Container already has dimensions (e.g. hot-reload, subsequent renders)
      doInit();
      return;
    }

    // Container is 0×0 — wait for the first layout pass that gives it size
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          observer.disconnect();
          doInit();
          break;
        }
      }
    });

    observer.observe(mapElement.current);
    return () => observer.disconnect();
  };

  useEffect(() => {
    if (!mapRef.current || !boundaryLayerRef.current || !villageTooltipRef.current)
      return;

    const map = mapRef.current;

    const handlePointerMove = (evt) => {
      const source = boundaryLayerRef.current.getSource();
      const villageFeature = source.getFeaturesAtCoordinate(evt.coordinate)[0] || null;

      const overlay = villageTooltipRef.current;
      const tooltip = overlay.getElement();

      if (villageFeature) {
        const props = villageFeature.getProperties();

        tooltip.innerHTML =
          props.vill_name ||
          props.village_name ||
          props.name ||
          "Unknown";

        tooltip.style.display = "block";
        overlay.setPosition(evt.coordinate);

        // Not "pointer" — the village boundary is hover-only now, it has no
        // click interaction of its own (see useMapHits.js).
        map.getTargetElement().style.cursor = "";
      } else {
        tooltip.style.display = "none";
        overlay.setPosition(undefined);
        map.getTargetElement().style.cursor = "";
      }
    };

    map.on("pointermove", handlePointerMove);

    return () => {
      map.un("pointermove", handlePointerMove);
    };
  }, [boundaryLayerRef.current]);

  const handleItemSelect = (setter, value) => {
    setter(value);
    if (setter === setState) { setDistrict(null); setBlock(null); }
    else if (setter === setDistrict) { setBlock(null); }
  };

  const handlePatternRemoval = (pattern) => {
    setManualSelectedMWS([]);

    const key = pattern.name || pattern.patternName;
    const levelKey =
      pattern.level === 0
        ? "selectedMWSPatterns"
        : "selectedVillagePatterns";

    setPatternSelections((prev) => {
      const updatedPatterns = { ...prev[levelKey] };
      delete updatedPatterns[key];

      return {
        ...prev,
        [levelKey]: updatedPatterns,
      };
    });
  };


  const resetAllStates = () => {
    if (currentLayer.length > 0 && mapRef.current) {
      currentLayer.forEach((layer) => {
        layer.layerRef.forEach((ref) => mapRef.current.removeLayer(ref));
      });
    }
    setDataJsonError(null);
    setVillageJsonError(null);
    setCurrentLayer([]);
    setToggleStates({});
    setFilterSelections({
      selectedMWSValues: {},
      selectedVillageValues: {},
      selectedWaterbodyValues: {},
    });
    setPatternSelections({ selectedMWSPatterns: {}, selectedVillagePatterns: {} });
    setIndicatorType(null);
    setSelectedMWSProfile(null);
    setShowMWS(true);
    setShowVillages(true);
    setShowWB(false);
    if (waterbodiesLayerRef.current && mapRef.current) {
      mapRef.current.removeLayer(waterbodiesLayerRef.current);
      waterbodiesLayerRef.current = null;
    }
    if (mwsLayerRef.current) fetchMWSLayer([]);
    setSidebarResetKey(prev => prev + 1);
    setSelectedWaterbodyIds(new Set([]));
    setSelectedWaterbodyData([]);
  };

  const [mapCenterRef, setMapCenterRef] = useState(null);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return undefined;
    const syncCenter = () => {
      try {
        const view = map.getView?.();
        const center = view?.getCenter?.();
        if (center) {
          const [lon, lat] = toLonLat(center);
          const zoomVal = view?.getZoom?.();
          let bbox = null;
          try {
            const size = map.getSize?.();
            const ext = size ? view?.calculateExtent?.(size) : null;
            if (Array.isArray(ext) && ext.length === 4 && ext.every(Number.isFinite)) {
              const [west, south] = toLonLat([ext[0], ext[1]]);
              const [east, north] = toLonLat([ext[2], ext[3]]);
              if ([west, south, east, north].every(Number.isFinite) && west <= east && south <= north) {
                bbox = [west, south, east, north];
              }
            }
          } catch {}
          if (Number.isFinite(lat) && Number.isFinite(lon)) {
            setMapCenterRef({
              lat,
              lon,
              zoom: Number.isFinite(Number(zoomVal)) ? Number(zoomVal) : null,
              bbox,
              label: block?.label || district?.label || state?.label || null,
            });
          }
        }
      } catch {}
    };
    syncCenter();
    map.on("moveend", syncCenter);
    return () => map.un("moveend", syncCenter);
  }, [mapRef.current, state?.label, district?.label, block?.label]);

  const searchUserLatLong = async () => {
    setIsLoading(true);
    try {
      let response = await fetch(
        `${process.env.REACT_APP_API_URL}/get_mwsid_by_latlon/?latitude=${searchLatLong[0]}&longitude=${searchLatLong[1]}`,
        { method: "GET", headers: { "Content-Type": "application/json", "X-API-Key": `${process.env.REACT_APP_API_KEY}` } }
      );
      response = await response.json();

      const matched = resolveAdminHierarchy(statesData, {
        state: response.State,
        district: response.District,
        block: response.Tehsil,
      });

      if (!matched.state || !matched.district || !matched.block) {
        throw new Error("Admin boundary not mapped in local statesData");
      }

      if (matched.state.state_id !== state?.state_id) setState(matched.state);
      if (matched.district.district_id !== district?.district_id) setDistrict(matched.district);
      if (matched.block.block_id !== block?.block_id) setBlock(matched.block);
      setHighlightMWS(response.mws_id);
    } catch (err) {
      console.log(err);
      toast.custom(
        (t) => (
          <div className={`${t.visible ? "animate-enter" : "animate-leave"} max-w-md w-full bg-white shadow-lg rounded-lg pointer-events-auto flex`}>
            <div className="flex-1 w-0 p-4">
              <div className="flex items-start">
                <div className="ml-3 flex-1">
                  <p className="text-sm font-medium text-gray-900">Location Request</p>
                  <p className="mt-1 text-sm text-gray-500">
                    We have not generated maps for this location as yet. Would you like to submit a request?
                  </p>
                </div>
              </div>
            </div>
            <div className="flex border-l border-gray-200">
              <button
                onClick={() => { window.open("https://forms.gle/qBkYmmU7AhyKnc4N9", "_blank"); toast.dismiss(t.id); }}
                className="w-full border border-transparent rounded-none rounded-r-lg p-4 flex items-center justify-center text-sm font-medium text-blue-600 hover:text-blue-500 focus:outline-none"
              >
                Submit Request
              </button>
            </div>
          </div>
        ),
        { duration: 5000, position: "top-right" }
      );
      setIsLoading(false);
    }
  };

  function calculateTrend(values) {
    let S = 0;
    for (let i = 0; i < values.length - 1; i++) {
      for (let j = i + 1; j < values.length; j++) {
        if (values[j] > values[i]) S++;
        else if (values[j] < values[i]) S--;
      }
    }
    if (S > 0) return 1;
    if (S < 0) return -1;
    return 0;
  }

  useEffect(() => {
    if (!mapRef.current) return;
    const map = mapRef.current;

    const handleWaterbodyClick = (event) => {
      if (!waterbodiesLayerRef.current || !mapRef.current) return;

      const wbFeature = map.forEachFeatureAtPixel(
        event.pixel,
        (feature, layer) => { if (layer === waterbodiesLayerRef.current) return feature; },
        { hitTolerance: 8 }
      );

      if (!wbFeature) { setSelectedWaterbodyProfile(null); return; }

      waterbodyClickedRef.current = true;
      setTimeout(() => (waterbodyClickedRef.current = false), 150);

      const props = wbFeature.getProperties();
      const wb_id = props?.UID ?? props?.id ?? props?.wb_id;
      if (!wb_id) return;

      const geojson = new GeoJSON();
      const wbGeometry = geojson.writeGeometryObject(wbFeature.getGeometry(), { featureProjection: MAP_PROJECTION });
      const fullFeature = {
        type: "Feature",
        properties: props,
        geometry: wbGeometry,
      };

      setSelectedWaterbodyForTehsil(fullFeature);

      setSelectedWaterbodyProfile({
        id: wb_id,
        dashboardUrl: `/rwb?type=tehsil&state=${state.label}&district=${district.label}&block=${block.label}&waterbody=${wb_id}`,
        properties: props,
        geometry: wbGeometry,
      });

      let matchedMws = [];
      if (mwsLayerRef.current && wbFeature) {
        const raw = props.MWS_UID || props.mws_uid;
        if (raw) {
          const uidSet = new Set();
          const parts = raw.split("_");
          for (let idx = 0; idx + 1 < parts.length; idx += 2) {
            uidSet.add(`${parts[idx]}_${parts[idx + 1]}`);
          }

          if (uidSet.size > 0) {
            const allMws = mwsLayerRef.current.getSource().getFeatures();
            matchedMws = allMws.filter((f) => uidSet.has(f.get("uid")?.toString().trim()));
          }
        }
      }

      if (matchedMws.length > 0) {
        setMatchedMwsFeatures(
          matchedMws.map((m) =>
            geojson.writeFeatureObject(m, { dataProjection: "EPSG:4326", featureProjection: MAP_PROJECTION })
          )
        );
      } else {
        setMatchedMwsFeatures(null);
        console.warn("⚠️ No matching MWS found for clicked WB");
      }
    };

    map.on("click", handleWaterbodyClick);
    return () => map.un("click", handleWaterbodyClick);
  }, [mapRef.current, state, district, block]);


  const updateSelectedMWSStyle = (selectedIds) => {
    if (!mwsLayerRef.current) return;

    const selectedSet = new Set(selectedIds);
    const features = mwsLayerRef.current.getSource().getFeatures();

    features.forEach((feature) => {
      const next = selectedSet.has(feature.get("uid")) ? 1 : 0;
      if (feature.get("isSelected") !== next) {
        feature.set("isSelected", next, true);
      }
    });

    mwsLayerRef.current.getSource().changed();
  };

  useEffect(() => {
    if (!mapRef.current) return;

    const handleMapClick = (event) => {
      // Whether this click actually landed on a farm — the right sidebar's
      // own click collector (useMapHits) follows the same rule to decide
      // whether a farm click should select (not toggle) its MWS/Village.
      const farmLayer = layerRegistry.get("farm");
      const farmsOn = !!farmLayer && mapRef.current.getLayers().getArray().includes(farmLayer);
      const clickedOnFarm = farmsOn && !!mapRef.current.forEachFeatureAtPixel(
        event.pixel,
        (feature, layer) => (layer === farmLayer ? feature : undefined),
      );

      const mwsSource = mwsLayerRef.current?.getSource();
      const feature = mwsSource
        ? mwsSource.getFeaturesAtCoordinate(event.coordinate)[0]
        : undefined;

      if (!feature) return;

      const uid = feature.get("uid");

      // A direct MWS click (farm layer off, or the click missed every farm)
      // toggles the same MWS off on a repeat click, same as handleRemoveMWS
      // does for the panel's remove button. A farm click always selects the
      // MWS it sits in and never removes it, even on a repeat click.
      if (!clickedOnFarm && manualSelectedMWS.includes(uid)) {
        handleRemoveMWS(uid);
        return;
      }

      if (manualSelectedMWS.includes(uid)) {
        setSelectedMWSProfile(feature.getProperties());
        setHighlightMWS(uid);
        return;
      }

      setManualSelectedMWS((prev) => {
        const updated = [...prev, uid];
        updateSelectedMWSStyle(updated);
        return updated;
      });
      setSelectedMWSProfile(feature.getProperties());
      setHighlightMWS(uid);

      if (toastId) {
        toast.dismiss(toastId);
        setToastId(null);
      }
    };

    mapRef.current.on("click", handleMapClick);

    return () => {
      if (mapRef.current) {
        mapRef.current.un("click", handleMapClick);
      }
    };
  }, [toastId, mapRef.current, manualSelectedMWS, highlightMWS]);



  useEffect(() => {
    if (mapRef.current && waterbodiesLayerRef.current) {
      mapRef.current.removeLayer(waterbodiesLayerRef.current);
      waterbodiesLayerRef.current = null;
    }
    setShowWB(false);
    setSelectedWaterbodyProfile(null);
    setSelectedWaterbodyForTehsil(null);
    setMatchedMwsFeatures(null);
  }, [state, district, block]);

  useEffect(() => {
    if (mwsLayerRef.current) mwsLayerRef.current.setVisible(showMWS);
    if (boundaryLayerRef.current) boundaryLayerRef.current.setVisible(showVillages);
  }, [showMWS, showVillages]);

  useEffect(() => {
    if (statesData === null) getStates().then((data) => setStatesData(data));
  }, [statesData, setStatesData]);

  useEffect(() => {
    initializeAnalytics();
    trackPageView('/kyl_dashboard');

    if (!mapRef.current) {
      const cleanup = initializeMap();
      // If initializeMap returned a ResizeObserver cleanup, use it
      return () => {
        cleanup?.();
        if (mapRef.current) mapRef.current.getView().cancelAnimations();
      };
    }

    if (district && block) {
      try {
        const view = mapRef.current.getView();
        view.cancelAnimations();
        fetchBoundaryAndZoom(district.label, block.label);
        fetchDataJson();
        fetchVillageJson();
        setToggleStates({});
        setCurrentLayer([]);
        fetchWaterBodiesLayer();
        fetchMWSConnectivityLayers();
      } catch (err) {
        toast.custom(
          (t) => (
            <div className={`${t.visible ? "animate-enter" : "animate-leave"} max-w-md w-full bg-white shadow-lg rounded-lg pointer-events-auto flex`}>
              <div className="flex-1 w-0 p-4">
                <div className="flex items-start">
                  <div className="ml-3 flex-1">
                    <p className="text-sm font-medium text-gray-900">Network Error !</p>
                    <p className="mt-1 text-sm text-gray-500">Not able to load data , Please Refresh the Page !</p>
                  </div>
                </div>
              </div>
              <div className="flex border-l border-gray-200">
                <button
                  type="button"
                  onClick={() => { toast.dismiss(t.id); window.location.reload(); }}
                  className="w-full border border-transparent rounded-none rounded-r-lg p-4 flex items-center justify-center text-sm font-medium text-blue-600 hover:text-blue-500 focus:outline-none"
                >
                  Reload
                </button>
              </div>
            </div>
          ),
          { duration: 10000, position: "top-right" }
        );
      }
    }

    return () => {
      if (mapRef.current) mapRef.current.getView().cancelAnimations();
    };
  }, [block, mapRef.current]);

  useEffect(() => {
    const fetchUpdateLulc = async () => {
      if (currentLayer !== null) {
        let tempArr = currentLayer;
        for (let i = 0; i < tempArr.length; ++i) {
          if (tempArr[i].name === "avg_double_cropped") {
            mapRef.current.removeLayer(tempArr[i].layerRef[0]);
            const tempLayer = await getImageLayer(
              `LULC_level_3`,
              `LULC_${lulcYear}_${transformName(district.label)}_${transformName(block.label)}_level_3`,
              true,
              "lulc_level_3_style"
            );
            mapRef.current.addLayer(tempLayer);
            tempArr[i].layerRef[0] = tempLayer;
          }
          else {
            mapRef.current.removeLayer(tempArr[i].layerRef[0]);
            const tempLayer = await getImageLayer(
              `LULC_level_3`,
              `LULC_${lulcYear}_${transformName(district.label)}_${transformName(block.label)}_level_3`,
              true,
              "lulc_land_use_KYL"
            );
            mapRef.current.addLayer(tempLayer);
            tempArr[i].layerRef[0] = tempLayer;
          }
        }
        setCurrentLayer(tempArr);
      }
    };
    fetchUpdateLulc().catch(console.error);
  }, [lulcYear]);

  useEffect(() => {
    if (searchLatLong !== null) searchUserLatLong();
  }, [searchLatLong]);


  useEffect(() => {
    updateFilteredMWS(selectedMWS);
  }, [selectedMWS]);

    useEffect(() => {
    if (!visualisedPattern) return;
    if (!patternSelections.selectedMWSPatterns[visualisedPattern]) {
      applyDefaultMWSStyle();
      boundaryLayerRef.current?.updateStyleVariables({ isVisualizeOn: currentLayer.length > 0 });
      setVisualisedPattern(null);
    }
  }, [patternSelections]);

  useEffect(() => {
    fetchAdminLayer([...villageIdList]);
  }, [villageIdList]);


  useEffect(() => {
    const hasActiveWBFilters = Object.keys(filterSelections.selectedWaterbodyValues || {})
      .some((k) => filterSelections.selectedWaterbodyValues[k]);
    if (hasActiveWBFilters) return; // applyWaterbodyFilters owns it in this case
    setSelectedWaterbodyIds(derivedSelection.selectedWaterbodyIds);
  }, [derivedSelection, filterSelections.selectedWaterbodyValues]);

  useEffect(() => {
    if (!showWB || !waterbodiesLayerRef.current) return;
    applyWaterbodyFilters(
      selectedMWS,
      filterSelections.selectedWaterbodyValues || {},
      isWBVisualizeOn
    );
  }, [selectedMWS, filterSelections.selectedWaterbodyValues, showWB, isWBVisualizeOn]);


  useEffect(() => {
    const loadingDone = !islayerLoaded && !isLoading;
    const locationSet = Boolean(district && block);
    const dataReady = Boolean(dataJson && Array.isArray(dataJson));
    const dataFailed = dataJsonError !== null;

    setFiltersEnabled(loadingDone && locationSet && dataReady && !dataFailed);

  }, [islayerLoaded, isLoading, district, block, dataJson, dataJsonError]);


  useEffect(() => {
    if (district && block) resetAllStates();
  }, [district, block]);

  const { resolveShareUrl } = useKylDeepLinkSync({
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
    setSearchLatLong,
  });

  const animateMapToLonLat = (lon, lat, zoom = 14) => {
    const view = mapRef.current?.getView?.();
    if (!view || !Number.isFinite(lat) || !Number.isFinite(lon)) return;
    view.animate({
      center: fromLonLat([lon, lat]),
      zoom: Math.max(view.getZoom() || 10, zoom),
      duration: 600,
    });
  };

  const omniboxEntityData = useMemo(() => {
    const mwsFeatures = mwsLayerRef.current?.getSource?.()?.getFeatures?.() || null;
    const boundaryFeatures = boundaryLayerRef.current?.getSource?.()?.getFeatures?.() || null;
    const waterbodyFeatures = waterbodiesLayerRef.current?.getSource?.()?.getFeatures?.() || null;
    if (!dataJson && !villageJson && !mwsFeatures && !boundaryFeatures && !waterbodyFeatures) {
      return null;
    }
    return {
      dataJson,
      villageJson,
      mwsFeatures,
      boundaryFeatures,
      waterbodyFeatures,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataJson, villageJson, boundaryLoadedVersion, showWB, selectedWaterbodyData]);

  const handleOmniboxCodeSelect = (parsed) => {
    if (!parsed || !Number.isFinite(parsed.latitude) || !Number.isFinite(parsed.longitude)) {
      return;
    }
    animateMapToLonLat(
      parsed.longitude,
      parsed.latitude,
      parsed.zoom || (parsed.isCoarse ? 13 : 15)
    );
    if (parsed.scheme !== "place") {
      setSearchLatLong([parsed.latitude, parsed.longitude]);
    }
  };

  const handleOmniboxEntitySelect = (item) => {
    if (!item) return;
    const id = item.entityId ?? item.id;
    const focusFeatureCenter = (layerRef, matchFn) => {
      try {
        const feats = layerRef?.current?.getSource?.()?.getFeatures?.() || [];
        const matched = feats.find((f) => matchFn(f.getProperties?.() || {}, f));
        const geom = matched?.getGeometry?.();
        if (geom) {
          const [lon, lat] = toLonLat(getCenter(geom.getExtent()));
          animateMapToLonLat(lon, lat, 14);
          return matched;
        }
      } catch {}
      if (Number.isFinite(item.latitude) && Number.isFinite(item.longitude)) {
        animateMapToLonLat(item.longitude, item.latitude, 14);
      }
      return null;
    };

    if (item.entityType === "mws" && id != null) {
      setManualSelectedMWS([id]);
      updateSelectedMWSStyle([id]);
      setHighlightMWS(id);
      const feat = focusFeatureCenter(mwsLayerRef, (p) => String(p.uid) === String(id));
      setSelectedMWSProfile(feat?.getProperties?.() || item.properties || { uid: id });
      setMapHits((prev) => ({
        ...prev,
        mws: { uid: id, properties: feat?.getProperties?.() || item.properties || { uid: id } },
        clickId: prev.clickId + 1,
      }));
      setActiveTab("mws");
      return;
    }

    if (item.entityType === "village" && id != null) {
      const feat = focusFeatureCenter(
        boundaryLayerRef,
        (p) => String(p.vill_ID ?? p.village_id ?? p.id) === String(id)
      );
      setMapHits((prev) => ({
        ...prev,
        village: {
          id,
          properties: feat?.getProperties?.() || item.properties || { vill_name: item.label },
        },
        clickId: prev.clickId + 1,
      }));
      setActiveTab("village");
      return;
    }

    if (item.entityType === "waterbody" && id != null) {
      setShowWB(true);
      const feat = focusFeatureCenter(
        waterbodiesLayerRef,
        (p) => String(p.UID ?? p.wb_id ?? p.id) === String(id)
      );
      setMapHits((prev) => ({
        ...prev,
        waterbody: {
          id,
          properties: feat?.getProperties?.() || item.properties || { UID: id },
        },
        clickId: prev.clickId + 1,
      }));
      setActiveTab("waterbody");
    }
  };

  const handleOmniboxFilterSelect = (item) => {
    if (item?.item) {
      handleLayerSelection?.(item.item);
    }
  };


  return (
    <div className="h-screen bg-white flex flex-col overflow-hidden">
      <div className="ui-scaled shrink-0 bg-white border-b border-gray-100">
        <LandingNavbar resolveShareUrl={resolveShareUrl} />
      </div>
      <div className="flex flex-1 min-h-0 p-4 gap-4">
        {/* Left Sidebar */}
        <div className="ui-scaled shrink-0 h-full">
        <KYLLeftSidebar
          key={sidebarResetKey}
          indicatorType={indicatorType}
          setIndicatorType={setIndicatorType}
          filterSelections={filterSelections}
          handleFilterSelection={handleFilterSelection}
          toggleStates={toggleStates}
          handleLayerSelection={handleLayerSelection}
          filtersEnabled={filtersEnabled}
          filtersDisabledReason={
            dataJsonError === 'not_found' ? 'No MWS data available for this block.' :
              dataJsonError === 'network' ? 'MWS data failed to load — use Retry in the error notification.' :
                dataJsonError === 'parse' ? 'MWS data response was malformed — try refreshing.' :
                  islayerLoaded ? 'Map is still loading...' :
                    null
          }
          villageFiltersDisabledReason={
            villageJsonError === 'not_found' ? 'No village data for this block.' :
              villageJsonError === 'network' ? 'Village data failed to load — use Retry.' :
                villageJsonError === 'parse' ? 'Village data response was malformed.' :
                  null
          }
          getFormattedSelectedFilters={getFormattedSelectedFilters}
          getAllPatternTypes={getAllPatternTypes}
          handlePatternRemoval={handlePatternRemoval}
          getSubcategoriesForCategory={getSubcategoriesForCategory}
          getPathwaysForSubcategory={getPathwaysForSubcategory}
          patternSelections={patternSelections}
          handlePatternSelection={handlePatternSelection}
          isPatternSelected={isPatternSelected}
          isLayerSelecting={isLayerSelecting}
          showConnectivityRef={showConnectivityRef}
          onVisualise={handleVisualisePattern}
          visualisedPattern={visualisedPattern}
          selectedLocation={{ state: state?.label, district: district?.label, block: block?.label }}
          blockPatternsData={blockPatternsData}
          onBlockPatternsLoaded={setBlockPatternsData}
        />
        </div>

        {/* Map Container */}
        <div className="relative flex-1 min-w-0 h-full flex flex-col">
          <KYLMapContainer
            isLoading={islayerLoaded || isLoading}
            statesData={statesData}
            mapElement={mapElement}
            showMWS={showMWS}
            setShowMWS={setShowMWS}
            showVillages={showVillages}
            setShowVillages={setShowVillages}
            mwsLayerRef={mwsLayerRef}
            boundaryLayerRef={boundaryLayerRef}
            mapRef={mapRef}
            currentLayer={currentLayer}
            setSearchLatLong={setSearchLatLong}
            entityData={omniboxEntityData}
            filters={ALL_FILTERS}
            referenceCenter={mapCenterRef}
            onCodeSelect={handleOmniboxCodeSelect}
            onEntitySelect={handleOmniboxEntitySelect}
            onFilterSelect={handleOmniboxFilterSelect}
            showConnectivity={showConnectivity}
            showPlans={showPlans}
            setShowPlans={setShowPlans}
            selectionMode={selectionMode}
            setSelectionMode={setSelectionMode}
            showStewards
            showFarmBoundaries={showFarmBoundaries}
            visualisedPattern={visualisedPattern}
          />
          <LayerErrorToast
            errors={layerErrors}
            onDismiss={dismissLayerError}
            onRetry={retryLayerError}
          />
        </div>

        {/* Right Sidebar */}
        <KYLRightSidebar
          state={state}
          district={district}
          block={block}
          setState={setState}
          setDistrict={setDistrict}
          setBlock={setBlock}
          statesData={statesData}
          handleItemSelect={handleItemSelect}
          setFilterSelections={setFilterSelections}
          setPatternSelections={setPatternSelections}
          getFormattedSelectedFilters={getFormattedSelectedFilters}
          getFormattedSelectedPatterns={getFormattedSelectedPatterns}
          handlePatternRemoval={handlePatternRemoval}
          selectedMWS={selectedMWS}
          selectedVillages={villageIdList}
          handleLayerSelection={handleLayerSelection}
          toggleStates={toggleStates}
          setToggleStates={setToggleStates}
          currentLayer={currentLayer}
          setCurrentLayer={setCurrentLayer}
          mapRef={mapRef}
          onResetMWS={handleResetMWS}
          selectedMWSProfile={selectedMWSProfile}
          waterbodiesLayerRef={waterbodiesLayerRef}
          selectedWaterbodyProfile={selectedWaterbodyProfile}
          onResetWaterbody={() => setSelectedWaterbodyProfile(null)}
          setShowWB={setShowWB}
          showWB={showWB}
          boundaryLayerRef={boundaryLayerRef}
          mwsConnectivityLayerRef={mwsConnectivityLayerRef}
          showConnectivity={showConnectivity}
          setShowConnectivity={setShowConnectivity}
          mwsArrowLayerRef={mwsArrowLayerRef}
          dataJson={dataJson}
          selectedWaterbodyIds={selectedWaterbodyIds}
          selectedWaterbodyData={selectedWaterbodyData}
          villageJson={villageJson}
          isLoading={isLoading}
          mwsLayerRef={mwsLayerRef}
          selectionMode={selectionMode}
          setSelectionMode={setSelectionMode}
          manualSelectedMWS={manualSelectedMWS}
          onResetMWSSelection={handleResetMWSSelection}
          showPlans={showPlans}
          setShowPlans={setShowPlans}
          showStewards={showStewards}
          setShowStewards={setShowStewards}
          mwsIndex={mwsIndex}
          villageIndex={villageIndex}
          villageNameIndex={villageNameIndex}
          setManualSelectedMWS={setManualSelectedMWS}
          handleRemoveMWS={handleRemoveMWS}
          showFarmBoundaries={showFarmBoundaries}
          setShowFarmBoundaries={setShowFarmBoundaries}
          overlayActionsRef={overlayActionsRef}

        />
      </div>
    </div>
  );
};

export default KYLDashboardPage;