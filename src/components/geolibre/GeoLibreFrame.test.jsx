import { act, render, screen } from "@testing-library/react";
import { createRef } from "react";
import {
  GEOLIBRE_CONFIG,
  clearPreferredGeoLibreViewer,
  resolveGeoLibreViewer,
} from "../../config/geolibre.config";
import GeoLibreFrame, {
  applyGlobalHoverState,
  formatGeoLibreLog,
  geoLibreProjectLoadSignature,
} from "./GeoLibreFrame";

const VIEWER_ORIGIN = resolveGeoLibreViewer().origin;

const project = {
  version: "0.2.0",
  name: "Lakhipur project",
  metadata: {
    scope: { state: "Assam", district: "Cachar", tehsil: "Lakhipur" },
  },
  mapView: {
    center: [93.04, 24.84],
    zoom: 9.6,
    bearing: 0,
    pitch: 0,
    bbox: [92.91, 24.71, 93.17, 24.99],
  },
  layers: [],
};

const announceReady = (
  frame,
  version = GEOLIBRE_CONFIG.version,
  origin = "https://web.geolibre.app"
) => {
  window.dispatchEvent(
    new MessageEvent("message", {
      origin,
      source: frame.contentWindow,
      data: { type: "geolibre:ready", version },
    })
  );
};

const receive = (frame, data, origin = VIEWER_ORIGIN) =>
  act(() => {
    window.dispatchEvent(
      new MessageEvent("message", {
        origin,
        source: frame.contentWindow,
        data,
      })
    );
  });

const initializeMap = (
  frame,
  postMessage,
  snapshot = project,
  origin = VIEWER_ORIGIN
) => {
  const load = postMessage.mock.calls
    .map(([message]) => message)
    .filter((message) => message.type === "geolibre:load-project")
    .at(-1);
  receive(frame, { type: "geolibre:state", seq: load.seq, project: snapshot }, origin);
  const getView = postMessage.mock.calls
    .map(([message]) => message)
    .filter((message) => message.method === "getView")
    .at(-1);
  receive(
    frame,
    {
      type: "geolibre:result",
      requestId: getView.requestId,
      ok: true,
      value: { center: [93.04, 24.84] },
    },
    origin
  );
  const fit = postMessage.mock.calls
    .map(([message]) => message)
    .filter((message) => message.method === "fitBounds")
    .at(-1);
  if (fit) {
    receive(
      frame,
      { type: "geolibre:result", requestId: fit.requestId, ok: true, value: null },
      origin
    );
  }
};

describe("GeoLibre iframe bridge", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    clearPreferredGeoLibreViewer();
  });
  afterEach(() => {
    clearPreferredGeoLibreViewer();
    jest.useRealTimers();
  });

  it("disables every layer hover without changing its popup fields", () => {
    const layers = [
      { id: "on", popup: { click: true, hover: true, fields: [{ field: "uid", hover: true }] } },
      { id: "off", popup: { click: true, hover: false, fields: [{ field: "name" }] } },
      { id: "plain" },
    ];
    const hoverStates = new Map([["on", true], ["off", false]]);
    const disabled = applyGlobalHoverState({ ...project, layers }, false, hoverStates);

    expect(disabled.layers).toEqual([
      { id: "on", popup: { click: true, hover: false, fields: [{ field: "uid", hover: true }] } },
      layers[1],
      layers[2],
    ]);
    expect(applyGlobalHoverState(disabled, true, hoverStates).layers).toEqual(layers);
  });

  it("starts with all hovers off and can restore each previous layer setting", () => {
    const hoverProject = {
      ...project,
      layers: [
        { id: "hover-on", popup: { click: true, hover: true, fields: [{ field: "uid", hover: true }] } },
        { id: "hover-off", popup: { click: true, hover: false, fields: [{ field: "name" }] } },
      ],
    };
    const { rerender } = render(<GeoLibreFrame project={hoverProject} />);
    const frame = screen.getByTitle("GeoLibre GIS workspace");
    const postMessage = jest.spyOn(frame.contentWindow, "postMessage");

    act(() => announceReady(frame));
    const initialLoad = postMessage.mock.calls
      .map(([message]) => message)
      .filter((message) => message.type === "geolibre:load-project")
      .at(-1);
    expect(initialLoad.project.layers.map((layer) => layer.popup.hover)).toEqual([false, false]);

    initializeMap(frame, postMessage, initialLoad.project);
    expect(screen.queryByRole("button", { name: /Hover:/ })).toBeNull();
    rerender(<GeoLibreFrame project={hoverProject} hoverEnabled />);

    const enabledLoad = postMessage.mock.calls
      .map(([message]) => message)
      .filter((message) => message.type === "geolibre:load-project")
      .at(-1);
    expect(enabledLoad.project.layers.map((layer) => layer.popup.hover)).toEqual([true, false]);
  });

  it("keeps the latest live layer state while hovers are toggled globally", () => {
    const hoverProject = {
      ...project,
      layers: [{ id: "hover-on", visible: false, opacity: 1, popup: { click: true, hover: true, fields: [] } }],
    };
    const { rerender } = render(<GeoLibreFrame project={hoverProject} />);
    const frame = screen.getByTitle("GeoLibre GIS workspace");
    const postMessage = jest.spyOn(frame.contentWindow, "postMessage");
    act(() => announceReady(frame));
    const initialLoad = postMessage.mock.calls
      .map(([message]) => message)
      .filter((message) => message.type === "geolibre:load-project")
      .at(-1);
    initializeMap(frame, postMessage, initialLoad.project);

    rerender(<GeoLibreFrame project={hoverProject} hoverEnabled />);
    const enabledLoad = postMessage.mock.calls
      .map(([message]) => message)
      .filter((message) => message.type === "geolibre:load-project")
      .at(-1);
    receive(frame, {
      type: "geolibre:state",
      seq: enabledLoad.seq,
      project: {
        ...enabledLoad.project,
        layers: enabledLoad.project.layers.map((layer) => ({
          ...layer,
          visible: true,
          opacity: 0.6,
          popup: { ...layer.popup, hover: false },
        })),
      },
    });

    rerender(<GeoLibreFrame project={hoverProject} />);
    const disabledLoad = postMessage.mock.calls
      .map(([message]) => message)
      .filter((message) => message.type === "geolibre:load-project")
      .at(-1);
    expect(disabledLoad.project.layers[0]).toEqual(
      expect.objectContaining({
        visible: true,
        opacity: 0.6,
        popup: expect.objectContaining({ hover: false }),
      })
    );

    rerender(<GeoLibreFrame project={hoverProject} hoverEnabled />);
    const restoredLoad = postMessage.mock.calls
      .map(([message]) => message)
      .filter((message) => message.type === "geolibre:load-project")
      .at(-1);
    expect(restoredLoad.project.layers[0]).toEqual(
      expect.objectContaining({
        visible: true,
        opacity: 0.6,
        popup: expect.objectContaining({ hover: false }),
      })
    );
  });

  it("reloads when only a group name changes", () => {
    const before = { ...project, layerGroups: [{ id: "lulc", name: "LULC by year", collapsed: true }] };
    const after = { ...before, layerGroups: [{ ...before.layerGroups[0], name: "Land Use Land Cover" }] };
    expect(geoLibreProjectLoadSignature(after)).not.toBe(geoLibreProjectLoadSignature(before));
  });

  it("treats a map-layout reset as a project reload", () => {
    const splitProject = {
      ...project,
      mapLayout: { rows: 1, cols: 2 },
      secondaryMapViews: [{ id: "secondary-0", view: project.mapView }],
    };
    const singleMapProject = {
      ...project,
      mapLayout: { rows: 1, cols: 1 },
      secondaryMapViews: [],
    };

    expect(geoLibreProjectLoadSignature(splitProject)).not.toBe(
      geoLibreProjectLoadSignature(singleMapProject)
    );
  });

  it("loads the project and fits its bbox on a fast primary handshake without mounting mirrors", () => {
    const { container } = render(<GeoLibreFrame project={project} />);
    const frame = screen.getByTitle("GeoLibre GIS workspace");
    const postMessage = jest.spyOn(frame.contentWindow, "postMessage");

    act(() => announceReady(frame, GEOLIBRE_CONFIG.version));

    expect(container.querySelectorAll("iframe")).toHaveLength(1);
    expect(
      screen.getByText(
        new RegExp(`GeoLibre ${GEOLIBRE_CONFIG.version.replaceAll(".", "\\.")} · rolling host`, "i")
      )
    ).toBeTruthy();

    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "geolibre:load-project",
        project,
        seq: 1,
      }),
      VIEWER_ORIGIN
    );

    initializeMap(frame, postMessage);
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "geolibre:command",
        method: "fitBounds",
        params: { bounds: project.mapView.bbox },
      }),
      VIEWER_ORIGIN
    );

    // Even after hedgeDelayMs passes, no standby mirrors mount once primary won.
    act(() => jest.advanceTimersByTime(10000));
    expect(container.querySelectorAll("iframe")).toHaveLength(1);
  });

  it("does not reload the same project for a same-scope rerender", () => {
    const { rerender } = render(<GeoLibreFrame project={project} />);
    const frame = screen.getByTitle("GeoLibre GIS workspace");
    const postMessage = jest.spyOn(frame.contentWindow, "postMessage");

    act(() => announceReady(frame));
    const loadCount = () =>
      postMessage.mock.calls.filter(
        ([message]) => message.type === "geolibre:load-project"
      ).length;
    expect(loadCount()).toBe(1);

    rerender(<GeoLibreFrame project={project} />);
    expect(loadCount()).toBe(1);
  });

  it("loads the project after a supported minimum 3.x handshake", () => {
    render(<GeoLibreFrame project={project} />);
    const frame = screen.getByTitle("GeoLibre GIS workspace");
    const postMessage = jest.spyOn(frame.contentWindow, "postMessage");

    act(() => announceReady(frame, GEOLIBRE_CONFIG.minimumCompatibleVersion));

    expect(screen.queryByRole("alert")).toBeNull();
    expect(
      screen.getByText(
        new RegExp(
          `GeoLibre ${GEOLIBRE_CONFIG.minimumCompatibleVersion.replaceAll(".", "\\.")} · rolling host`,
          "i"
        )
      )
    ).toBeTruthy();
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: "geolibre:load-project", project }),
      VIEWER_ORIGIN
    );
  });

  it("races CoRE Stack mirror after 4s when official web.geolibre.app lags and remembers it for the session", () => {
    const { container, unmount } = render(<GeoLibreFrame project={project} />);
    expect(container.querySelectorAll("iframe")).toHaveLength(1);

    // Official platform lags past hedgeDelayMs (4000ms) -> CoRE Stack mirror mounts in parallel.
    act(() => jest.advanceTimersByTime(GEOLIBRE_CONFIG.hedgeDelayMs));
    expect(container.querySelectorAll("iframe")).toHaveLength(2);
    const mirrorFrame = screen.getByTitle(
      "GeoLibre standby mirror (CoRE Stack mirror)"
    );
    expect(mirrorFrame.getAttribute("src")).toBe(
      "https://geolibre.core-stack.org/?embed=1&welcome=0"
    );

    const mirrorPostMessage = jest.spyOn(mirrorFrame.contentWindow, "postMessage");
    act(() =>
      announceReady(
        mirrorFrame,
        GEOLIBRE_CONFIG.version,
        "https://geolibre.core-stack.org"
      )
    );

    // CoRE Stack mirror wins immediately, unmounts the lagging official iframe, and receives the project.
    expect(container.querySelectorAll("iframe")).toHaveLength(1);
    expect(
      screen.getByTitle("GeoLibre GIS workspace").getAttribute("src")
    ).toBe("https://geolibre.core-stack.org/?embed=1&welcome=0");
    expect(
      screen.getByText(
        new RegExp(
          `GeoLibre ${GEOLIBRE_CONFIG.version.replaceAll(".", "\\.")} · CoRE Stack mirror`,
          "i"
        )
      )
    ).toBeTruthy();
    expect(mirrorPostMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: "geolibre:load-project", project }),
      "https://geolibre.core-stack.org"
    );

    // Subsequent navigation in the same tab session starts immediately on the fast mirror at t=0.
    unmount();
    render(<GeoLibreFrame project={project} />);
    expect(
      screen.getByTitle("GeoLibre GIS workspace").getAttribute("src")
    ).toBe("https://geolibre.core-stack.org/?embed=1&welcome=0");
  });

  it("rejects a stale CoRE Stack mirror immediately and fails over to Cloudflare mirror while primary lags", () => {
    render(<GeoLibreFrame project={project} />);

    // Primary lags past 4s -> CoRE Stack mirror mounts in parallel.
    act(() => jest.advanceTimersByTime(GEOLIBRE_CONFIG.hedgeDelayMs));
    const mirrorFrame = screen.getByTitle(
      "GeoLibre standby mirror (CoRE Stack mirror)"
    );

    // Un-synced CoRE Stack mirror responds with stale v3.4.0 -> rejected with 0ms wait,
    // Cloudflare mirror mounts immediately.
    act(() =>
      announceReady(mirrorFrame, "3.4.0", "https://geolibre.core-stack.org")
    );
    const cfFrame = screen.getByTitle(
      "GeoLibre standby mirror (Cloudflare mirror)"
    );
    expect(cfFrame.getAttribute("src")).toBe(
      "https://geolibre.app/demo/?embed=1&welcome=0"
    );

    const cfPostMessage = jest.spyOn(cfFrame.contentWindow, "postMessage");
    act(() =>
      announceReady(cfFrame, GEOLIBRE_CONFIG.version, "https://geolibre.app")
    );

    expect(
      screen.getByTitle("GeoLibre GIS workspace").getAttribute("src")
    ).toBe("https://geolibre.app/demo/?embed=1&welcome=0");
    expect(
      screen.getByText(
        new RegExp(
          `GeoLibre ${GEOLIBRE_CONFIG.version.replaceAll(".", "\\.")} · Cloudflare mirror`,
          "i"
        )
      )
    ).toBeTruthy();
    expect(cfPostMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: "geolibre:load-project", project }),
      "https://geolibre.app"
    );
  });

  it("still lets the official platform win if it finishes after the 4s hedge starts", () => {
    const { container } = render(<GeoLibreFrame project={project} />);
    const primaryFrame = screen.getByTitle("GeoLibre GIS workspace");
    const primaryPostMessage = jest.spyOn(
      primaryFrame.contentWindow,
      "postMessage"
    );

    act(() => jest.advanceTimersByTime(GEOLIBRE_CONFIG.hedgeDelayMs));
    expect(container.querySelectorAll("iframe")).toHaveLength(2);

    act(() =>
      announceReady(
        primaryFrame,
        GEOLIBRE_CONFIG.version,
        "https://web.geolibre.app"
      )
    );

    expect(container.querySelectorAll("iframe")).toHaveLength(1);
    expect(
      screen.getByTitle("GeoLibre GIS workspace").getAttribute("src")
    ).toBe("https://web.geolibre.app/?embed=1&welcome=0");
    expect(primaryPostMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: "geolibre:load-project", project }),
      "https://web.geolibre.app"
    );
  });

  it("falls back to web.geolibre.app when a stale custom host responds first", () => {
    const staleDockerConfig = {
      ...GEOLIBRE_CONFIG,
      viewerUrlTemplate: "https://geolibre.core-stack.org/",
    };
    render(<GeoLibreFrame project={project} viewerConfig={staleDockerConfig} />);
    const frame = screen.getByTitle("GeoLibre GIS workspace");
    expect(frame.getAttribute("src")).toBe(
      "https://geolibre.core-stack.org/?embed=1&welcome=0"
    );
    const postMessage = jest.spyOn(frame.contentWindow, "postMessage");

    act(() => announceReady(frame, "3.4.0", "https://geolibre.core-stack.org"));

    expect(screen.queryByRole("alert")).toBeNull();
    expect(postMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: "geolibre:load-project" }),
      "https://geolibre.core-stack.org"
    );

    // Next non-rejected mirror (Cloudflare or official) becomes primary workspace slot.
    const nextFrame = screen.getByTitle("GeoLibre GIS workspace");
    const nextOrigin = new URL(nextFrame.getAttribute("src")).origin;
    const nextPostMessage = jest.spyOn(nextFrame.contentWindow, "postMessage");
    act(() => announceReady(nextFrame, GEOLIBRE_CONFIG.version, nextOrigin));
    expect(nextPostMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: "geolibre:load-project", project }),
      nextOrigin
    );
  });

  it("does not send a project to an incompatible major version and alerts when all hosts are incompatible", () => {
    render(<GeoLibreFrame project={project} />);
    const primaryFrame = screen.getByTitle("GeoLibre GIS workspace");
    const primaryPostMessage = jest.spyOn(
      primaryFrame.contentWindow,
      "postMessage"
    );

    // Official host reports unsupported v4.0.0 -> rejected without sending project, fails over immediately.
    act(() => announceReady(primaryFrame, "4.0.0", "https://web.geolibre.app"));
    expect(primaryPostMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: "geolibre:load-project" }),
      expect.any(String)
    );

    // Remaining two mirrors also report unsupported v4.0.0 -> non-technical alert shown.
    const secondFrame = screen.getByTitle("GeoLibre GIS workspace");
    act(() =>
      announceReady(secondFrame, "4.0.0", "https://geolibre.core-stack.org")
    );
    const thirdFrame = screen.getByTitle("GeoLibre GIS workspace");
    act(() => announceReady(thirdFrame, "4.0.0", "https://geolibre.app"));

    expect(screen.getByRole("alert").textContent).toMatch(
      /map is temporarily unavailable.*try again in a moment/i
    );
    expect(screen.getByRole("alert").textContent).not.toMatch(
      /GeoLibre 4\.0\.0|major version|iframe/i
    );
    expect(
      screen.getByRole("button", { name: /Download technical log/i })
    ).toBeTruthy();
  });

  it("shows helpful language when all raced hosts time out", () => {
    render(<GeoLibreFrame project={project} onRetry={jest.fn()} />);

    act(() => jest.advanceTimersByTime(GEOLIBRE_CONFIG.handshakeTimeoutMs));

    expect(screen.getByRole("alert").textContent).toMatch(
      /map is taking longer than expected.*internet connection.*try again/i
    );
    expect(screen.getByRole("alert").textContent).not.toMatch(
      /iframe handshake|browser console/i
    );
  });

  it("formats bounded troubleshooting entries as a plain-text log", () => {
    const output = formatGeoLibreLog([
      {
        timestamp: "2026-07-22T00:00:00.000Z",
        event: "iframe_handshake_timeout",
        details: { expectedVersion: GEOLIBRE_CONFIG.version },
      },
    ]);

    expect(output).toContain("KYL GeoLibre technical log");
    expect(output).toContain("iframe_handshake_timeout");
    expect(output).toContain(`"expectedVersion":"${GEOLIBRE_CONFIG.version}"`);
  });

  it("reloads a lazily hydrated project without fitting the tehsil again", () => {
    const { rerender } = render(<GeoLibreFrame project={project} />);
    const frame = screen.getByTitle("GeoLibre GIS workspace");
    const postMessage = jest.spyOn(frame.contentWindow, "postMessage");

    act(() => announceReady(frame));
    initializeMap(frame, postMessage);

    const hydratedProject = {
      ...project,
      layers: [{ id: "corestack-drainage", visible: true }],
    };
    expect(screen.queryByText("GeoLibre is loading")).toBeNull();
    rerender(<GeoLibreFrame project={hydratedProject} />);
    expect(screen.queryByText("GeoLibre is loading")).toBeNull();
    expect(screen.queryByText("Map open. Layers may still be loading.")).toBeNull();

    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "geolibre:load-project",
        project: hydratedProject,
        seq: 2,
      }),
      VIEWER_ORIGIN
    );
    act(() => jest.advanceTimersByTime(1500));
    expect(
      postMessage.mock.calls.filter(
        ([message]) => message.type === "geolibre:command" && message.method === "fitBounds"
      )
    ).toHaveLength(1);
  });

  it("keeps an already-loaded raster source when only visibility changes", () => {
    const rasterProject = {
      ...project,
      layers: [
        {
          id: "corestack-lulc_level_2_17_18",
          name: "LULC Level 2 · 2017-2018",
          type: "raster",
          source: {
            type: "raster",
            tiles: ["https://geoserver.example/wms?year=17_18&style=level_2"],
          },
          visible: true,
          opacity: 1,
          style: { rasterBrightnessMin: 0, rasterBrightnessMax: 1 },
        },
      ],
    };
    const { rerender } = render(<GeoLibreFrame project={rasterProject} />);
    const frame = screen.getByTitle("GeoLibre GIS workspace");
    const postMessage = jest.spyOn(frame.contentWindow, "postMessage");

    act(() => announceReady(frame));
    const loadCount = () =>
      postMessage.mock.calls.filter(
        ([message]) => message.type === "geolibre:load-project"
      ).length;
    expect(loadCount()).toBe(1);

    rerender(
      <GeoLibreFrame
        project={{
          ...rasterProject,
          layers: rasterProject.layers.map((layer) => ({
            ...layer,
            visible: false,
          })),
        }}
      />
    );

    expect(loadCount()).toBe(1);
  });

  it("forwards viewer state snapshots for toggle-triggered loading", () => {
    const onProjectState = jest.fn();
    render(
      <GeoLibreFrame project={project} onProjectState={onProjectState} />
    );
    const frame = screen.getByTitle("GeoLibre GIS workspace");
    act(() => announceReady(frame));

    const viewerProject = {
      ...project,
      layers: [{ id: "corestack-drainage", visible: true }],
    };
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: VIEWER_ORIGIN,
          source: frame.contentWindow,
          data: { type: "geolibre:state", seq: 1, project: viewerProject },
        })
      );
    });

    expect(onProjectState).toHaveBeenCalledWith(viewerProject);
  });

  it("sends a live setBasemap command for HTTPS MapLibre styles without reloading layers", () => {
    const vectorBasemapProject = {
      ...project,
      basemapStyleUrl:
        "https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json",
    };
    const { rerender } = render(<GeoLibreFrame project={vectorBasemapProject} />);
    const frame = screen.getByTitle("GeoLibre GIS workspace");
    const postMessage = jest.spyOn(frame.contentWindow, "postMessage");

    act(() => announceReady(frame));
    initializeMap(frame, postMessage, vectorBasemapProject);

    const loadsBefore = postMessage.mock.calls.filter(
      ([message]) => message.type === "geolibre:load-project"
    ).length;

    rerender(
      <GeoLibreFrame
        project={{
          ...vectorBasemapProject,
          basemapStyleUrl: "https://tiles.openfreemap.org/styles/dark",
        }}
      />
    );

    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "geolibre:command",
        method: "setBasemap",
        params: { url: "https://tiles.openfreemap.org/styles/dark" },
      }),
      VIEWER_ORIGIN
    );
    const loadsAfter = postMessage.mock.calls.filter(
      ([message]) => message.type === "geolibre:load-project"
    ).length;
    expect(loadsAfter).toBe(loadsBefore);
  });

  it("passes ?theme=dark to GeoLibre and preserves camera fit across theme switches", () => {
    const lightConfig = { ...GEOLIBRE_CONFIG, theme: "light" };
    const darkConfig = { ...GEOLIBRE_CONFIG, theme: "dark" };
    const { rerender } = render(
      <GeoLibreFrame project={project} viewerConfig={lightConfig} />
    );
    const lightFrame = screen.getByTitle("GeoLibre GIS workspace");
    expect(lightFrame.getAttribute("src")).toBe(
      "https://web.geolibre.app/?embed=1&welcome=0&theme=light"
    );
    const lightPost = jest.spyOn(lightFrame.contentWindow, "postMessage");
    act(() => announceReady(lightFrame));
    initializeMap(lightFrame, lightPost);

    rerender(<GeoLibreFrame project={project} viewerConfig={darkConfig} />);
    const darkFrame = screen.getByTitle("GeoLibre GIS workspace");
    expect(darkFrame.getAttribute("src")).toBe(
      "https://web.geolibre.app/?embed=1&welcome=0&theme=dark"
    );
    const darkPost = jest.spyOn(darkFrame.contentWindow, "postMessage");
    act(() => announceReady(darkFrame));
    initializeMap(darkFrame, darkPost);

    // Same tehsil scope was already fitted before the theme reload -> do not reset camera.
    expect(
      darkPost.mock.calls.filter(
        ([message]) =>
          message.type === "geolibre:command" && message.method === "fitBounds"
      )
    ).toHaveLength(0);
  });

  it("supports focusLocation command with fitBounds/setView fallback and setVisibility", async () => {
    const commandRef = createRef();
    render(<GeoLibreFrame project={project} commandRef={commandRef} />);
    const frame = screen.getByTitle("GeoLibre GIS workspace");
    const postMessage = jest.spyOn(frame.contentWindow, "postMessage");

    act(() => announceReady(frame));
    initializeMap(frame, postMessage);

    let okPromise;
    act(() => {
      okPromise = commandRef.current.focusLocation({
        lat: 24.84,
        lon: 93.04,
        zoom: 15,
        label: "Target",
      });
    });
    const focusCmd = postMessage.mock.calls
      .map(([msg]) => msg)
      .filter((msg) => msg.type === "geolibre:command" && msg.command === "focusLocation")
      .at(-1);
    expect(focusCmd).toBeTruthy();
    expect(focusCmd.args).toEqual({ lat: 24.84, lon: 93.04, zoom: 15, label: "Target" });

    receive(frame, { type: "geolibre:result", requestId: focusCmd.requestId, ok: true, value: null });
    await expect(okPromise).resolves.toBe(true);

    // Unsupported focusLocation falls back to setView when only lat/lon provided
    let fallbackPromise;
    act(() => {
      fallbackPromise = commandRef.current.focusLocation({ lat: 24.28, lon: 87.25, zoom: 14 });
    });
    const fallbackCmd = postMessage.mock.calls
      .map(([msg]) => msg)
      .filter((msg) => msg.type === "geolibre:command" && msg.command === "focusLocation")
      .at(-1);
    receive(frame, {
      type: "geolibre:result",
      requestId: fallbackCmd.requestId,
      ok: false,
      error: "unsupported",
    });
    await expect(fallbackPromise).resolves.toBe(true);
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "geolibre:command",
        method: "setView",
        params: { center: [87.25, 24.28], zoom: 14 },
      }),
      VIEWER_ORIGIN
    );

    // setVisibility dispatches bridge command
    let visResult;
    act(() => {
      visResult = commandRef.current.setVisibility("corestack-shrug_pm25", true);
    });
    expect(visResult).toBe(true);
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "geolibre:command",
        method: "setVisibility",
        params: { layerId: "corestack-shrug_pm25", visible: true },
      }),
      VIEWER_ORIGIN
    );
  });
});
