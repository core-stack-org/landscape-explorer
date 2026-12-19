import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import {
  BASEMAP_CATALOG,
  CUSTOM_BASEMAP_ID,
  DEFAULT_BASEMAP_ID,
  isDarkSurfaceBasemap,
  matchBasemapIdFromStyleUrl,
  resolveGeoLibreBasemapStyle,
  resolveOpenLayersBasemapConfig,
} from "../config/basemaps.config";
import {
  DARK_SURFACE_MWS_OUTLINE_COLOR,
  DARK_SURFACE_VILLAGE_OUTLINE_COLOR,
  MWS_OUTLINE_COLOR,
  VILLAGE_OUTLINE_COLOR,
  boundaryColorForLayer,
} from "../components/geolibre/geolibreStyleUtils";
import PlatformViewControls from "../components/PlatformViewControls";
import {
  APPEARANCE_STORAGE_KEY,
  getAppearanceSnapshot,
  resetAppearanceForTests,
  resolveAppearanceTheme,
  resolveDayNightTheme,
  setAppearanceMode,
  setBasemapSelection,
  useAppearanceSyncEffect,
} from "./appearanceStore";

const SyncHarness = () => {
  useAppearanceSyncEffect();
  return <PlatformViewControls showBasemap />;
};

describe("Platform appearance mode and curated basemap catalog", () => {
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    window.matchMedia = jest.fn(() => ({
      media: "(prefers-color-scheme: dark)",
      matches: false,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    }));
    resetAppearanceForTests();
  });

  afterEach(() => {
    cleanup();
    window.matchMedia = originalMatchMedia;
    resetAppearanceForTests();
  });

  it("resolves day/night schedule cleanly across daytime and overnight hours", () => {
    expect(resolveDayNightTheme(new Date(2026, 11, 18, 10, 0))).toBe("light");
    expect(resolveDayNightTheme(new Date(2026, 11, 18, 18, 29))).toBe("light");
    expect(resolveDayNightTheme(new Date(2026, 11, 18, 18, 30))).toBe("dark");
    expect(resolveDayNightTheme(new Date(2026, 11, 18, 22, 15))).toBe("dark");
    expect(resolveDayNightTheme(new Date(2026, 11, 18, 5, 59))).toBe("dark");
    expect(resolveDayNightTheme(new Date(2026, 11, 18, 6, 0))).toBe("light");
  });

  it("resolves auto mode from OS preference and falls back to local clock when media queries are absent", () => {
    expect(resolveAppearanceTheme("auto", { systemDark: true })).toBe("dark");
    expect(resolveAppearanceTheme("auto", { systemDark: false })).toBe("light");
    expect(
      resolveAppearanceTheme("auto", {
        systemDark: null,
        now: new Date(2026, 11, 18, 21, 30),
      })
    ).toBe("dark");
    expect(resolveAppearanceTheme("light", { systemDark: true })).toBe("light");
    expect(resolveAppearanceTheme("dark", { systemDark: false })).toBe("dark");
  });

  it("syncs document.documentElement dark class, persists mode, and supports Alt+Shift+D", () => {
    render(<SyncHarness />);
    expect(document.documentElement.classList.contains("dark")).toBe(false);

    act(() => setAppearanceMode("dark"));
    expect(getAppearanceSnapshot().resolvedTheme).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(window.localStorage.getItem(APPEARANCE_STORAGE_KEY)).toBe("dark");

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "D",
          altKey: true,
          shiftKey: true,
        })
      );
    });
    expect(getAppearanceSnapshot().resolvedTheme).toBe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("reacts live to OS prefers-color-scheme changes in auto mode", () => {
    const listeners = new Set();
    let matches = false;
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = jest.fn(() => ({
      media: "(prefers-color-scheme: dark)",
      get matches() {
        return matches;
      },
      addEventListener: (_event, cb) => listeners.add(cb),
      removeEventListener: (_event, cb) => listeners.delete(cb),
    }));

    try {
      render(<SyncHarness />);
      expect(getAppearanceSnapshot().resolvedTheme).toBe("light");

      act(() => {
        matches = true;
        listeners.forEach((cb) => cb({ matches: true }));
      });
      expect(getAppearanceSnapshot().resolvedTheme).toBe("dark");
      expect(document.documentElement.classList.contains("dark")).toBe(true);
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });

  it("resolves Theme-Matched Reference basemap across Light and Dark modes for both GeoLibre and OpenLayers", () => {
    const lightGl = resolveGeoLibreBasemapStyle(DEFAULT_BASEMAP_ID, "light");
    const darkGl = resolveGeoLibreBasemapStyle(DEFAULT_BASEMAP_ID, "dark");
    expect(lightGl).toBe(
      "https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json"
    );
    expect(darkGl).toBe("https://tiles.openfreemap.org/styles/dark");
    expect(isDarkSurfaceBasemap(DEFAULT_BASEMAP_ID, "light")).toBe(false);
    expect(isDarkSurfaceBasemap(DEFAULT_BASEMAP_ID, "dark")).toBe(true);

    const lightOl = resolveOpenLayersBasemapConfig(DEFAULT_BASEMAP_ID, "light");
    const darkOl = resolveOpenLayersBasemapConfig(DEFAULT_BASEMAP_ID, "dark");
    expect(lightOl.url).toContain("voyager");
    expect(darkOl.url).toContain("dark_all");

    expect(
      matchBasemapIdFromStyleUrl(lightGl, "light", DEFAULT_BASEMAP_ID)
    ).toBe(DEFAULT_BASEMAP_ID);
    expect(
      matchBasemapIdFromStyleUrl(
        "https://tiles.openfreemap.org/styles/positron",
        "light",
        DEFAULT_BASEMAP_ID
      )
    ).toBe("positron-light");
  });

  it("supports all 7 catalog presets plus custom style JSON and custom XYZ tile URLs", () => {
    expect(BASEMAP_CATALOG).toHaveLength(7);
    for (const preset of BASEMAP_CATALOG) {
      expect(resolveGeoLibreBasemapStyle(preset.id, "light")).toBeTruthy();
      expect(resolveOpenLayersBasemapConfig(preset.id, "light").url).toMatch(
        /^https:\/\//
      );
    }

    const customStyleUrl = "https://maps.example.org/custom-style.json";
    expect(
      resolveGeoLibreBasemapStyle(CUSTOM_BASEMAP_ID, "light", {
        customUrl: customStyleUrl,
      })
    ).toBe(customStyleUrl);

    const customXyz = "https://tiles.example.org/{z}/{x}/{y}.png";
    const wrappedStyle = resolveGeoLibreBasemapStyle(
      CUSTOM_BASEMAP_ID,
      "light",
      { customUrl: customXyz }
    );
    expect(wrappedStyle.startsWith("data:application/json")).toBe(true);
    expect(decodeURIComponent(wrappedStyle)).toContain(customXyz);
    expect(
      resolveOpenLayersBasemapConfig(CUSTOM_BASEMAP_ID, "light", {
        customUrl: customXyz,
      }).url
    ).toBe(customXyz);
  });

  it("adapts village and MWS boundary outlines for light vs dark/satellite map surfaces", () => {
    expect(boundaryColorForLayer("demographics", { darkSurface: false })).toBe(
      VILLAGE_OUTLINE_COLOR
    );
    expect(boundaryColorForLayer("mws_layers", { darkSurface: false })).toBe(
      MWS_OUTLINE_COLOR
    );
    expect(boundaryColorForLayer("demographics", { darkSurface: true })).toBe(
      DARK_SURFACE_VILLAGE_OUTLINE_COLOR
    );
    expect(boundaryColorForLayer("mws_layers", { darkSurface: true })).toBe(
      DARK_SURFACE_MWS_OUTLINE_COLOR
    );
  });

  it("lets any user switch basemaps, apply a custom URL, and change appearance mode via PlatformViewControls", () => {
    render(<SyncHarness />);

    fireEvent.click(screen.getByRole("button", { name: /Choose basemap/i }));
    fireEvent.click(
      screen.getByRole("menuitemradio", {
        name: /Topographic & Watershed Relief/i,
      })
    );
    expect(getAppearanceSnapshot().basemapId).toBe("topo-relief");
    expect(screen.getByText("Topo & Relief")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Choose basemap/i }));
    fireEvent.change(screen.getByLabelText(/Custom basemap URL/i), {
      target: { value: "https://tiles.example.org/india/{z}/{x}/{y}.png" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(getAppearanceSnapshot().basemapId).toBe(CUSTOM_BASEMAP_ID);
    expect(getAppearanceSnapshot().customBasemapUrl).toBe(
      "https://tiles.example.org/india/{z}/{x}/{y}.png"
    );

    fireEvent.click(
      screen.getByRole("button", { name: /Choose appearance mode/i })
    );
    fireEvent.click(screen.getByRole("menuitemradio", { name: /^Dark/i }));
    expect(getAppearanceSnapshot().appearanceMode).toBe("dark");
    expect(getAppearanceSnapshot().resolvedTheme).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    act(() => setBasemapSelection("auto-reference"));
    expect(getAppearanceSnapshot().basemapId).toBe("auto-reference");
  });
});
