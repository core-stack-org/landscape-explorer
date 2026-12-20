import React from "react";
import { act, render, waitFor } from "@testing-library/react";
import { RecoilRoot } from "recoil";
import LandscapeExplorer from "./LandscapeExplorer";
import {
  blockAtom,
  districtAtom,
  stateAtom,
  stateDataAtom,
} from "../store/locationStore";
import { buildGeoLibreProject } from "../components/geolibre/geolibreProject";
import getStates from "../actions/getStates";

const mockRouterState = {
  location: { pathname: "/explore_data", search: "", hash: "", state: null },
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
      Link: ({ to, children, ...rest }) =>
        ReactLib.createElement("a", { href: to, ...rest }, children),
      useLocation: () => {
        const [loc, setLoc] = ReactLib.useState(mockRouterState.location);
        ReactLib.useEffect(() => {
          mockRouterState.listeners.add(setLoc);
          return () => mockRouterState.listeners.delete(setLoc);
        }, []);
        return loc;
      },
      useNavigate: () => (to) => {
        if (typeof to === "string") {
          const [pathname, searchPart = ""] = to.split("?");
          mockRouterState.set({
            pathname,
            search: searchPart ? `?${searchPart}` : "",
          });
          return;
        }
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

let capturedFrameProps = null;
let capturedNavbarProps = null;

jest.mock("../components/landing_navbar", () => (props) => {
  capturedNavbarProps = props;
  return <div data-testid="navbar" />;
});
jest.mock("../services/analytics", () => ({
  initializeAnalytics: jest.fn(),
  trackPageView: jest.fn(),
}));
jest.mock("../actions/getStates", () => jest.fn());
jest.mock("../components/geolibre/GeoLibreFrame", () => (props) => {
  capturedFrameProps = props;
  return <div data-testid="geolibre-frame" />;
});
jest.mock("../components/geolibre/geolibreProject", () => ({
  activeGeoLibreLegends: jest.fn(() => []),
  applyProjectSurfaceAppearance: jest.fn((project) => project),
  buildGeoLibreProject: jest.fn(),
  hydrateGeoLibreVectorLayer: jest.fn(({ project }) => Promise.resolve(project)),
  sanitizeGeoLibreProjectPlugins: jest.fn((project) => project),
}));

const STATES_FIXTURE = [
  {
    label: "Bihar",
    value: "1235",
    state_id: "10",
    district: [
      {
        label: "Jamui",
        value: "1",
        district_id: "56",
        blocks: [{ label: "Jamui", value: "1", block_id: "654" }],
      },
    ],
  },
];

const makeMockProject = (scope, layers = []) => ({
  version: "0.2.0",
  name: `${scope.tehsil} project`,
  metadata: { scope },
  mapView: {
    center: [86.22, 24.92],
    zoom: 11,
    bearing: 0,
    pitch: 0,
    bbox: [86.1, 24.8, 86.3, 25.0],
  },
  layers,
});

describe("LandscapeExplorer (/explore_data) deep-link integration", () => {
  beforeEach(() => {
    capturedFrameProps = null;
    capturedNavbarProps = null;
    jest.clearAllMocks();
    getStates.mockResolvedValue(STATES_FIXTURE);
    buildGeoLibreProject.mockImplementation(async ({ state, district, tehsil }) =>
      makeMockProject({ state, district, tehsil }, [
        { id: "corestack-terrain", type: "raster", visible: true },
        {
          id: "corestack-demographics",
          type: "geojson",
          visible: false,
          metadata: { loadState: "unloaded" },
        },
      ])
    );
  });

  it("canonicalizes URL when arriving with Recoil location state and bare /explore_data", async () => {
    mockRouterState.reset("/explore_data");
    const initRecoil = ({ set }) => {
      set(stateDataAtom, STATES_FIXTURE);
      set(stateAtom, STATES_FIXTURE[0]);
      set(districtAtom, STATES_FIXTURE[0].district[0]);
      set(blockAtom, STATES_FIXTURE[0].district[0].blocks[0]);
    };

    render(
      <RecoilRoot initializeState={initRecoil}>
        <LandscapeExplorer />
      </RecoilRoot>
    );

    await waitFor(() =>
      expect(mockRouterState.location.search).toBe(
        "?state=Bihar&district=Jamui&tehsil=Jamui"
      )
    );
    expect(buildGeoLibreProject).toHaveBeenCalledTimes(1);
  });

  it("resolves ID-only deep links (?blockId=654) via getStates and canonicalizes the URL", async () => {
    mockRouterState.reset("/explore_data?blockId=654");

    render(
      <RecoilRoot>
        <LandscapeExplorer />
      </RecoilRoot>
    );

    await waitFor(() =>
      expect(mockRouterState.location.search).toBe(
        "?state=Bihar&district=Jamui&tehsil=Jamui"
      )
    );
    expect(buildGeoLibreProject).toHaveBeenCalledWith(
      expect.objectContaining({
        state: "Bihar",
        district: "Jamui",
        tehsil: "Jamui",
      })
    );
  });

  it("forwards layers, camera, basemap, and hover from URL and syncs live viewer updates without rebuilding the project", async () => {
    jest.useFakeTimers();
    try {
      mockRouterState.reset(
        "/explore_data?state=Bihar&district=Jamui&tehsil=Jamui&layers=terrain,demographics&lat=24.92&lng=86.22&zoom=12.5&hover=1&basemap=https%3A%2F%2Fexample.org%2Fstyle.json"
      );

      render(
        <RecoilRoot initializeState={({ set }) => set(stateDataAtom, STATES_FIXTURE)}>
          <LandscapeExplorer />
        </RecoilRoot>
      );

      await waitFor(() => expect(buildGeoLibreProject).toHaveBeenCalledTimes(1));
      expect(buildGeoLibreProject).toHaveBeenCalledWith(
        expect.objectContaining({
          state: "Bihar",
          district: "Jamui",
          tehsil: "Jamui",
          initialVisibleLayers: ["terrain", "demographics"],
          initialCamera: expect.objectContaining({
            mode: "camera",
            center: [86.22, 24.92],
            zoom: 12.5,
          }),
          basemapStyleUrl: "https://example.org/style.json",
        })
      );
      expect(capturedFrameProps.hoverEnabled).toBe(true);

      // Signal workspace ready, then emit a live project update (layer toggled + panned)
      act(() => {
        capturedFrameProps.onWorkspaceReady?.();
        capturedFrameProps.onProjectState?.({
          ...makeMockProject({ state: "Bihar", district: "Jamui", tehsil: "Jamui" }, [
            { id: "corestack-terrain", type: "raster", visible: true },
            {
              id: "corestack-waterbodies",
              type: "geojson",
              visible: true,
              metadata: { loadState: "loaded" },
            },
          ]),
          mapView: { center: [86.25, 24.95], zoom: 13.25, bearing: 0, pitch: 0 },
        });
        jest.advanceTimersByTime(350);
      });

      const params = new URLSearchParams(mockRouterState.location.search);
      expect(params.get("layers")).toBe("terrain,waterbodies");
      expect(params.get("lat")).toBe("24.95");
      expect(params.get("lng")).toBe("86.25");
      expect(params.get("zoom")).toBe("13.25");
      // Live URL sync must never rebuild the GeoLibre project
      expect(buildGeoLibreProject).toHaveBeenCalledTimes(1);

      // Share URL resolver queries live camera via viewReaderRef
      capturedFrameProps.viewReaderRef.current = () =>
        Promise.resolve({ center: [86.3, 24.99], zoom: 14.1, bearing: 0, pitch: 0 });
      let sharedUrl = "";
      await act(async () => {
        sharedUrl = await capturedNavbarProps.resolveShareUrl();
      });
      expect(sharedUrl).toContain("lat=24.99");
      expect(sharedUrl).toContain("lng=86.3");
      expect(sharedUrl).toContain("zoom=14.1");
      expect(sharedUrl).toContain("layers=terrain%2Cwaterbodies");
    } finally {
      jest.useRealTimers();
    }
  });

  it("focuses spatial ?olc= deep link via commandRef, updates badge, and handles omnibox layer/code selection", async () => {
    mockRouterState.reset(
      "/explore_data?state=Bihar&district=Jamui&tehsil=Jamui&olc=7JWVJ6F7%2B46"
    );

    render(
      <RecoilRoot initializeState={({ set }) => set(stateDataAtom, STATES_FIXTURE)}>
        <LandscapeExplorer />
      </RecoilRoot>
    );

    await waitFor(() => expect(buildGeoLibreProject).toHaveBeenCalledTimes(1));
    expect(buildGeoLibreProject).toHaveBeenCalledWith(
      expect.objectContaining({
        initialCamera: expect.objectContaining({
          mode: "bbox",
          bbox: expect.any(Array),
        }),
      })
    );

    const mockFocusLocation = jest.fn();
    const mockSetVisibility = jest.fn();
    capturedFrameProps.commandRef.current = {
      focusLocation: mockFocusLocation,
      setVisibility: mockSetVisibility,
    };

    act(() => {
      capturedFrameProps.onWorkspaceReady?.();
    });

    expect(mockFocusLocation).toHaveBeenCalledWith(
      expect.objectContaining({ label: "7JWVJ6F7+46", zoom: 15 })
    );
    expect(capturedNavbarProps.activeLocationCode).toEqual(
      expect.objectContaining({ code: "7JWVJ6F7+46" })
    );

    act(() => {
      capturedNavbarProps.exploreSearch.onLayerSelect({ layerId: "shrug_pm25" });
    });
    expect(mockSetVisibility).toHaveBeenCalledWith("corestack-shrug_pm25", true);

    act(() => {
      capturedNavbarProps.exploreSearch.onCodeSelect({
        latitude: 24.92,
        longitude: 86.22,
        canonicalCode: "7MP8W6CC+CC",
        displayCode: "7MP8W6CC+CC",
      });
    });
    expect(mockFocusLocation).toHaveBeenLastCalledWith(
      expect.objectContaining({ lat: 24.92, lon: 86.22, label: "7MP8W6CC+CC" })
    );
    const params = new URLSearchParams(mockRouterState.location.search);
    expect(params.get("code")).toBe("7MP8W6CC+CC");
  });

  it("tracks live GeoLibre camera pans in referenceCenter without reloading project and supports loaded MWS entity selection", async () => {
    mockRouterState.reset("/explore_data?state=Bihar&district=Jamui&tehsil=Jamui");
    const mwsFeature = {
      type: "Feature",
      properties: { uid: "12_312558", gp_name: "Jamui GP" },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [86.21, 24.91],
            [86.23, 24.91],
            [86.23, 24.93],
            [86.21, 24.93],
            [86.21, 24.91],
          ],
        ],
      },
    };
    buildGeoLibreProject.mockResolvedValueOnce(
      makeMockProject({ state: "Bihar", district: "Jamui", tehsil: "Jamui" }, [
        {
          id: "corestack-mws_layers",
          type: "geojson",
          visible: true,
          metadata: { loadState: "loaded" },
          geojson: { type: "FeatureCollection", features: [mwsFeature] },
        },
      ])
    );

    render(
      <RecoilRoot initializeState={({ set }) => set(stateDataAtom, STATES_FIXTURE)}>
        <LandscapeExplorer />
      </RecoilRoot>
    );

    await waitFor(() =>
      expect(capturedNavbarProps.exploreSearch.entityData?.mwsFeatures).toHaveLength(1)
    );
    expect(buildGeoLibreProject).toHaveBeenCalledTimes(1);

    const mockFocusLocation = jest.fn();
    capturedFrameProps.commandRef.current = {
      focusLocation: mockFocusLocation,
      setVisibility: jest.fn(),
    };

    // Pan/zoom inside GeoLibre updates live referenceCenter without rebuilding project
    act(() => {
      capturedFrameProps.onWorkspaceReady?.();
      capturedFrameProps.onProjectState?.({
        ...makeMockProject({ state: "Bihar", district: "Jamui", tehsil: "Jamui" }),
        mapView: {
          center: [86.31, 24.98],
          zoom: 14,
          bbox: [86.26, 24.94, 86.36, 25.02],
        },
      });
    });

    expect(buildGeoLibreProject).toHaveBeenCalledTimes(1);
    expect(capturedNavbarProps.exploreSearch.referenceCenter).toEqual(
      expect.objectContaining({
        lat: 24.98,
        lon: 86.31,
        zoom: 14,
        bbox: [86.26, 24.94, 86.36, 25.02],
      })
    );

    // Selecting a loaded MWS entity focuses GeoLibre, sets LocationCodeBadge, and syncs ?code= deep link
    act(() => {
      capturedNavbarProps.exploreSearch.onEntitySelect({
        entityType: "mws",
        entityId: "12_312558",
        label: "MWS 12_312558",
        latitude: 24.92,
        longitude: 86.22,
        bbox: [86.21, 24.91, 86.23, 24.93],
        locationCodes: { coreStackCode: "CS-MWS:12_312558@7MP8W6CC+CC" },
        raw: mwsFeature,
      });
    });
    expect(mockFocusLocation).toHaveBeenCalledWith(
      expect.objectContaining({
        lat: 24.92,
        lon: 86.22,
        bbox: [86.21, 24.91, 86.23, 24.93],
        label: "MWS 12_312558",
      })
    );
    expect(capturedNavbarProps.activeLocationCode).toEqual(
      expect.objectContaining({
        entityType: "mws",
        entityId: "12_312558",
        code: "CS-MWS:12_312558@7MP8W6CC+CC",
      })
    );
    const params = new URLSearchParams(mockRouterState.location.search);
    expect(params.get("code")).toBe("CS-MWS:12_312558@7MP8W6CC+CC");
  });
});
