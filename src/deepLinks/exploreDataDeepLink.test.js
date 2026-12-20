import { buildGeoLibreProject } from "../components/geolibre/geolibreProject";
import { GeoLibreReadiness } from "../components/geolibre/geolibreReadiness";
import { GEOLIBRE_CONFIG } from "../config/geolibre.config";

const BOUNDS = [92.91, 24.71, 93.17, 24.99];

describe("Explore Data GeoLibre deep-link project builder", () => {
  const fetchRasterBounds = async () => BOUNDS;

  it("applies explicit initialVisibleLayers and suppresses unrequested deferred startup layers", async () => {
    const project = await buildGeoLibreProject({
      state: "Assam",
      district: "Cachar",
      tehsil: "Lakhipur",
      initialVisibleLayers: ["terrain", "corestack-demographics"],
      fetchRasterBounds,
    });

    const visibleIds = project.layers.filter((l) => l.visible).map((l) => l.id);
    expect(visibleIds.sort()).toEqual(["corestack-demographics", "corestack-terrain"]);
    expect(
      project.layers.filter((l) => l.metadata?.startupDelayMs)
    ).toHaveLength(0);
    // Requested vector layer remains ready for lazy WFS hydration on first state sync.
    const demographics = project.layers.find((l) => l.id === "corestack-demographics");
    expect(demographics.type).toBe("geojson");
    expect(demographics.metadata.loadState).toBe("unloaded");
  });

  it("supports explicit empty layer list (`layers=none`) so every layer starts hidden", async () => {
    const project = await buildGeoLibreProject({
      state: "Assam",
      district: "Cachar",
      tehsil: "Lakhipur",
      initialVisibleLayers: [],
      fetchRasterBounds,
    });

    expect(project.layers.filter((l) => l.visible)).toHaveLength(0);
    expect(project.layers.filter((l) => l.metadata?.startupDelayMs)).toHaveLength(0);
  });

  it("applies deep-linked camera view, bbox view, and validated basemap URL", async () => {
    const cameraProject = await buildGeoLibreProject({
      state: "Assam",
      district: "Cachar",
      tehsil: "Lakhipur",
      initialCamera: {
        mode: "camera",
        center: [93.05, 24.85],
        zoom: 12.5,
        bearing: 10,
        pitch: 20,
      },
      basemapStyleUrl: "https://tiles.example.org/style.json",
      fetchRasterBounds,
    });

    expect(cameraProject.mapView).toMatchObject({
      center: [93.05, 24.85],
      zoom: 12.5,
      bearing: 10,
      pitch: 20,
      bbox: BOUNDS,
    });
    expect(cameraProject.metadata.deepLinkView).toEqual({
      mode: "camera",
      center: [93.05, 24.85],
      zoom: 12.5,
      bearing: 10,
      pitch: 20,
    });
    expect(cameraProject.basemapStyleUrl).toBe("https://tiles.example.org/style.json");

    const unsafeBasemap = ["java", "script:alert(1)"].join("");
    const bboxProject = await buildGeoLibreProject({
      state: "Assam",
      district: "Cachar",
      tehsil: "Lakhipur",
      initialCamera: { mode: "bbox", bbox: [92.95, 24.75, 93.1, 24.9] },
      basemapStyleUrl: unsafeBasemap,
      fetchRasterBounds,
    });

    expect(bboxProject.metadata.deepLinkView).toEqual({
      mode: "bbox",
      bbox: [92.95, 24.75, 93.1, 24.9],
    });
    expect(bboxProject.basemapStyleUrl).not.toContain(unsafeBasemap.slice(0, 11));
  });
});

describe("GeoLibreReadiness deep-link camera & live view query", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("uses setView instead of tehsil fitBounds when deepLinkView mode is camera", () => {
    const post = jest.fn();
    const update = jest.fn();
    const log = jest.fn();
    const onReady = jest.fn();
    const project = {
      metadata: {
        scope: { state: "Assam", district: "Cachar", tehsil: "Lakhipur" },
        deepLinkView: {
          mode: "camera",
          center: [93.05, 24.85],
          zoom: 12.5,
          bearing: 10,
          pitch: 20,
        },
      },
      mapView: { bbox: BOUNDS, center: [93.05, 24.85], zoom: 12.5 },
      layers: [],
    };

    const bridge = new GeoLibreReadiness({ post, update, log, onReady });
    bridge.load(project);
    bridge.receive({ type: "geolibre:ready", version: GEOLIBRE_CONFIG.version });
    bridge.receive({ type: "geolibre:state", seq: bridge.sequence, project });

    const getViewCmd = post.mock.calls
      .map(([msg]) => msg)
      .filter((msg) => msg.method === "getView")
      .at(-1);
    bridge.receive({
      type: "geolibre:result",
      requestId: getViewCmd.requestId,
      ok: true,
      value: { center: [93.04, 24.84], zoom: 9 },
    });

    const setViewCmd = post.mock.calls
      .map(([msg]) => msg)
      .filter((msg) => msg.method === "setView")
      .at(-1);
    expect(setViewCmd).toBeTruthy();
    expect(setViewCmd.params).toEqual({
      center: [93.05, 24.85],
      zoom: 12.5,
      bearing: 10,
      pitch: 20,
    });
    expect(
      post.mock.calls.some(([msg]) => msg.method === "fitBounds")
    ).toBe(false);

    bridge.receive({
      type: "geolibre:result",
      requestId: setViewCmd.requestId,
      ok: true,
      value: null,
    });
    expect(onReady).toHaveBeenCalledTimes(1);
    bridge.dispose();
  });

  it("queries live view safely without failing the bridge if optional getView errors", async () => {
    const post = jest.fn();
    const update = jest.fn();
    const log = jest.fn();
    const project = {
      metadata: { scope: { state: "S", district: "D", tehsil: "T" } },
      mapView: { bbox: BOUNDS, center: [93.04, 24.84], zoom: 9.6 },
      layers: [],
    };

    const bridge = new GeoLibreReadiness({ post, update, log });
    bridge.load(project);
    bridge.receive({ type: "geolibre:ready", version: GEOLIBRE_CONFIG.version });
    bridge.receive({ type: "geolibre:state", seq: bridge.sequence, project });
    const initView = post.mock.calls.map(([m]) => m).filter((m) => m.method === "getView").at(-1);
    bridge.receive({ type: "geolibre:result", requestId: initView.requestId, ok: true, value: { center: [93.04, 24.84] } });
    const initFit = post.mock.calls.map(([m]) => m).filter((m) => m.method === "fitBounds").at(-1);
    bridge.receive({ type: "geolibre:result", requestId: initFit.requestId, ok: true, value: null });

    const viewPromise = bridge.queryView();
    const liveQuery = post.mock.calls.map(([m]) => m).filter((m) => m.method === "getView").at(-1);
    bridge.receive({
      type: "geolibre:result",
      requestId: liveQuery.requestId,
      ok: true,
      value: { center: [93.1, 24.9], zoom: 13.2 },
    });
    await expect(viewPromise).resolves.toEqual({ center: [93.1, 24.9], zoom: 13.2 });

    // Optional failure falls back to cached mapView and never marks bridge unavailable
    update.mockClear();
    const fallbackPromise = bridge.queryView();
    const failingQuery = post.mock.calls.map(([m]) => m).filter((m) => m.method === "getView").at(-1);
    bridge.receive({
      type: "geolibre:result",
      requestId: failingQuery.requestId,
      ok: false,
      error: "Busy",
    });
    await expect(fallbackPromise).resolves.toEqual(project.mapView);
    expect(update).not.toHaveBeenCalledWith(expect.objectContaining({ state: "error" }));
    bridge.dispose();
  });
});
