import React, { useRef, useState } from "react";
import { act, render, waitFor } from "@testing-library/react";
import { useKylDeepLinkSync } from "./useKylDeepLinkSync";

const mockRouterState = {
  location: { pathname: "/kyl_dashboard", search: "", hash: "", state: null },
  listeners: new Set(),
  set(next) {
    this.location = { ...this.location, ...next };
    this.listeners.forEach((fn) => fn(this.location));
  },
  reset(initialUrl) {
    const [pathname, searchPart = ""] = initialUrl.split("?");
    this.location = {
      pathname,
      search: searchPart ? `?${searchPart}` : "",
      hash: "",
      state: null,
    };
    this.listeners.clear();
  },
};

jest.mock(
  "react-router-dom",
  () => {
    const ReactLib = require("react");
    return {
      useLocation: () => {
        const [loc, setLoc] = ReactLib.useState(mockRouterState.location);
        ReactLib.useEffect(() => {
          mockRouterState.listeners.add(setLoc);
          return () => mockRouterState.listeners.delete(setLoc);
        }, []);
        return loc;
      },
      useNavigate: () => (to) => {
        mockRouterState.set({
          pathname: to.pathname ?? mockRouterState.location.pathname,
          search: to.search ?? "",
          hash: to.hash ?? "",
        });
      },
    };
  },
  { virtual: true }
);

jest.mock("ol/proj", () => ({
  fromLonLat: ([lng, lat]) => [lng * 1000, lat * 1000],
  toLonLat: ([x, y]) => [x / 1000, y / 1000],
}));

const STATES_FIXTURE = [
  {
    label: "Bihar",
    state_id: "10",
    district: [
      {
        label: "Banka",
        district_id: "58",
        blocks: [{ label: "Banka", block_id: "660" }],
      },
    ],
  },
];

describe("useKylDeepLinkSync", () => {
  it("hydrates admin scope, year, MWS, village, overlays, tab, view, and camera from URL and preserves URL state", async () => {
    mockRouterState.reset(
      "/kyl_dashboard?state=bihar&district=banka&block=banka&mws=12_34&village=901&tab=mws&view=analyze&year=23_24&overlays=wb,farms&lat=24.88&lng=86.92&zoom=12.5"
    );

    const setCenter = jest.fn();
    const setZoom = jest.fn();
    const cancelAnimations = jest.fn();
    const updateSelectedMWSStyle = jest.fn();
    const overlayWaterbodies = jest.fn();
    const overlayFarms = jest.fn();
    const handleLayerSelection = jest.fn();

    const fakeMwsFeature = {
      get: (k) => (k === "uid" ? "12_34" : null),
      getProperties: () => ({ uid: "12_34", area: 120 }),
    };

    let latestState = null;

    function Harness({ statesData, boundaryLoadedVersion }) {
      const [state, setState] = useState(null);
      const [district, setDistrict] = useState(null);
      const [block, setBlock] = useState(null);
      const [lulcYear, setLulcYear] = useState("24_25");
      const [showMWS, setShowMWS] = useState(true);
      const [showVillages, setShowVillages] = useState(true);
      const [manualSelectedMWS, setManualSelectedMWS] = useState([]);
      const [selectedMWSProfile, setSelectedMWSProfile] = useState(null);
      const [highlightMWS, setHighlightMWS] = useState(null);
      const [selectedWaterbodyProfile, setSelectedWaterbodyProfile] = useState(null);
      const [mapHits, setMapHits] = useState({
        clickId: 0,
        mws: null,
        village: null,
        farm: null,
        waterbody: null,
        plan: null,
        steward: null,
      });
      const [activeTab, setActiveTab] = useState(null);
      const [panelView, setPanelView] = useState({});

      const mapRef = useRef({
        on: jest.fn(),
        un: jest.fn(),
        getView: () => ({
          cancelAnimations,
          setCenter,
          setZoom,
          getCenter: () => [86920, 24880],
          getZoom: () => 12.5,
        }),
      });
      const mwsLayerRef = useRef({
        getSource: () => ({ getFeatures: () => [fakeMwsFeature] }),
      });
      const boundaryLayerRef = useRef({ getSource: () => ({ getFeatures: () => [] }) });
      const waterbodiesLayerRef = useRef(null);
      const overlayActionsRef = useRef({
        waterbodies: overlayWaterbodies,
        farms: overlayFarms,
      });

      useKylDeepLinkSync({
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
        showWB: false,
        showFarmBoundaries: false,
        showPlans: false,
        showStewards: false,
        showConnectivity: false,
        currentLayer: [],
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
        villageJson: [{ village_id: "901", village_name: "Rampur" }],
        mapHits,
        setMapHits,
        activeTab,
        setActiveTab,
        panelView,
        setPanelView,
        overlayActionsRef,
      });

      latestState = {
        state,
        district,
        block,
        lulcYear,
        manualSelectedMWS,
        selectedMWSProfile,
        highlightMWS,
        selectedWaterbodyProfile,
        mapHits,
        activeTab,
        panelView,
      };
      return null;
    }

    const { rerender } = render(
      <Harness statesData={STATES_FIXTURE} boundaryLoadedVersion={0} />
    );

    await waitFor(() => expect(latestState.block?.label).toBe("Banka"));
    expect(latestState.state?.label).toBe("Bihar");
    expect(latestState.district?.label).toBe("Banka");
    expect(latestState.lulcYear).toBe("23_24");

    // Before boundaries load, URL must NOT wipe entity/overlay params
    const preLoadParams = new URLSearchParams(mockRouterState.location.search);
    expect(preLoadParams.get("tehsil")).toBe("Banka");
    expect(preLoadParams.get("mws")).toBe("12_34");
    expect(preLoadParams.get("village")).toBe("901");

    // Simulate boundaries finishing load
    act(() => {
      rerender(<Harness statesData={STATES_FIXTURE} boundaryLoadedVersion={1} />);
    });

    await waitFor(() => expect(latestState.manualSelectedMWS).toEqual(["12_34"]));
    expect(updateSelectedMWSStyle).toHaveBeenCalledWith(["12_34"]);
    expect(latestState.mapHits.village).toEqual({
      id: "901",
      properties: { vill_name: "Rampur" },
    });
    expect(latestState.activeTab).toBe("mws");
    expect(latestState.panelView).toEqual({
      mws: { id: "12_34", view: "analyze" },
    });
    expect(overlayWaterbodies).toHaveBeenCalledTimes(1);
    expect(overlayFarms).toHaveBeenCalledTimes(1);
    expect(setCenter).toHaveBeenCalledWith([86920, 24880]);
    expect(setZoom).toHaveBeenCalledWith(12.5);
  });

  it("focuses spatial code params (?code= / ?digipin= / ?q=) and preserves them across canonical URL rewrites", async () => {
    mockRouterState.reset(
      "/kyl_dashboard?state=bihar&district=banka&block=banka&code=7JWVJ6F7%2B46&q=12_34"
    );

    const setCenter = jest.fn();
    const setZoom = jest.fn();
    const cancelAnimations = jest.fn();
    const setSearchLatLong = jest.fn();

    const fakeMwsFeature = {
      get: (k) => (k === "uid" ? "12_34" : null),
      getProperties: () => ({ uid: "12_34", area: 120 }),
    };

    function CodeHarness({ boundaryLoadedVersion }) {
      const [state, setState] = useState(null);
      const [district, setDistrict] = useState(null);
      const [block, setBlock] = useState(null);
      const [lulcYear, setLulcYear] = useState("24_25");
      const [showMWS, setShowMWS] = useState(true);
      const [showVillages, setShowVillages] = useState(true);
      const [manualSelectedMWS, setManualSelectedMWS] = useState([]);
      const [, setSelectedMWSProfile] = useState(null);
      const [, setHighlightMWS] = useState(null);
      const [, setSelectedWaterbodyProfile] = useState(null);
      const [mapHits, setMapHits] = useState({
        clickId: 0, mws: null, village: null, farm: null, waterbody: null, plan: null, steward: null,
      });
      const [activeTab, setActiveTab] = useState(null);
      const [panelView, setPanelView] = useState({});
      const mapRef = useRef({
        on: jest.fn(),
        un: jest.fn(),
        getView: () => ({ cancelAnimations, setCenter, setZoom }),
      });
      const mwsLayerRef = useRef({
        getSource: () => ({ getFeatures: () => [fakeMwsFeature] }),
      });
      const boundaryLayerRef = useRef({ getSource: () => ({ getFeatures: () => [] }) });
      const waterbodiesLayerRef = useRef(null);
      const overlayActionsRef = useRef({});

      useKylDeepLinkSync({
        statesData: STATES_FIXTURE,
        state, setState, district, setDistrict, block, setBlock,
        lulcYear, setLulcYear, showMWS, setShowMWS, showVillages, setShowVillages,
        showWB: false, showFarmBoundaries: false, showPlans: false, showStewards: false, showConnectivity: false,
        currentLayer: [], handleLayerSelection: jest.fn(),
        manualSelectedMWS, setManualSelectedMWS,
        updateSelectedMWSStyle: jest.fn(), setSelectedMWSProfile, setHighlightMWS,
        setSelectedWaterbodyProfile,
        mapRef, mwsLayerRef, boundaryLayerRef, waterbodiesLayerRef,
        boundaryLoadedVersion, villageJson: [],
        mapHits, setMapHits, activeTab, setActiveTab, panelView, setPanelView,
        overlayActionsRef, setSearchLatLong,
      });
      return null;
    }

    const { rerender } = render(<CodeHarness boundaryLoadedVersion={0} />);
    await waitFor(() => {
      const p = new URLSearchParams(mockRouterState.location.search);
      expect(p.get("tehsil")).toBe("Banka");
      expect(p.get("code")).toBe("7JWVJ6F7+46");
      expect(p.get("q")).toBe("12_34");
    });

    act(() => {
      rerender(<CodeHarness boundaryLoadedVersion={1} />);
    });

    await waitFor(() => expect(setSearchLatLong).toHaveBeenCalledTimes(1));
    const [latArg, lonArg] = setSearchLatLong.mock.calls[0][0];
    expect(latArg).toBeCloseTo(28.6228, 3);
    expect(lonArg).toBeCloseTo(77.2130, 3);
  });
});
