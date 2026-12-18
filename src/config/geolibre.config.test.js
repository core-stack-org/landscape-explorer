import {
  GEOLIBRE_CONFIG,
  OFFICIAL_GEOLIBRE_VIEWER_URL,
  geoLibreVersionStatus,
  isLegacyFrozenViewerUrl,
  resolveGeoLibreViewer,
  resolveOfficialFallbackViewer,
} from "./geolibre.config";

const pinnedConfig = {
  version: "3.14.0",
  minimumCompatibleVersion: "3.6.0",
  supportedMajorVersion: 3,
  viewerUrlTemplate: "https://viewer.example/geolibre/{version}/",
  fallbackViewerUrl: OFFICIAL_GEOLIBRE_VIEWER_URL,
  allowFallbackToOfficial: false,
  strictVersion: true,
};

describe("GeoLibre application configuration", () => {
  it("defaults to the official rolling web.geolibre.app host", () => {
    expect(resolveGeoLibreViewer(GEOLIBRE_CONFIG)).toEqual({
      url: "https://web.geolibre.app/?embed=1&welcome=0",
      origin: "https://web.geolibre.app",
      versionPinned: false,
    });
  });

  it("resolves a versioned viewer URL and embed parameters", () => {
    expect(resolveGeoLibreViewer(pinnedConfig)).toEqual({
      url: "https://viewer.example/geolibre/3.14.0/?embed=1&welcome=0",
      origin: "https://viewer.example",
      versionPinned: true,
    });
  });

  it("accepts the configured pinned v3.14 viewer", () => {
    expect(geoLibreVersionStatus("3.14.0", pinnedConfig)).toEqual({
      compatible: true,
      message: "",
    });
  });

  it("accepts the configured default GeoLibre baseline release", () => {
    expect(
      geoLibreVersionStatus(GEOLIBRE_CONFIG.version, GEOLIBRE_CONFIG).compatible
    ).toBe(true);
  });

  it.each(["3.6.0", "3.10.1", "3.14.0", "3.25.0"])(
    "accepts supported rolling 3.x release %s without changing config",
    (version) => {
      expect(geoLibreVersionStatus(version, GEOLIBRE_CONFIG).compatible).toBe(
        true
      );
    }
  );

  it.each(["3.5.9", "3.4.0", "2.6.0", "1.9.9", "4.0.0", "10.0.0", "invalid", undefined])(
    "rejects stale, unsupported-major, or invalid release %s",
    (version) => {
      expect(geoLibreVersionStatus(version, GEOLIBRE_CONFIG).compatible).toBe(
        false
      );
    }
  );

  it("preserves exact-version enforcement when strictVersion is true", () => {
    const strict = {
      ...GEOLIBRE_CONFIG,
      version: "3.14.0",
      strictVersion: true,
    };
    expect(geoLibreVersionStatus("3.14.0", strict).compatible).toBe(true);
    expect(geoLibreVersionStatus("3.14.1", strict).compatible).toBe(false);
    expect(geoLibreVersionStatus("3.13.0", strict).compatible).toBe(false);
  });

  it("rejects unexpected, older, and major-version viewers on pinned configs", () => {
    expect(geoLibreVersionStatus("3.5.0", pinnedConfig).compatible).toBe(false);
    expect(geoLibreVersionStatus("2.6.0", pinnedConfig).compatible).toBe(false);
    expect(geoLibreVersionStatus("4.0.0", pinnedConfig).compatible).toBe(false);
  });

  it("allows a compatible newer 3.x viewer for a non-strict test deployment", () => {
    expect(
      geoLibreVersionStatus("3.15.0", { ...pinnedConfig, strictVersion: false })
        .compatible
    ).toBe(true);
  });

  it("does not treat a version-only major upgrade as compatible", () => {
    expect(
      geoLibreVersionStatus("4.0.0", { ...pinnedConfig, version: "4.0.0" })
        .compatible
    ).toBe(false);
  });

  it("flags the legacy frozen Docker origin and resolves official rolling fallback", () => {
    expect(isLegacyFrozenViewerUrl("https://geolibre.core-stack.org/")).toBe(
      true
    );
    expect(isLegacyFrozenViewerUrl("https://web.geolibre.app/")).toBe(false);
    expect(isLegacyFrozenViewerUrl("not a url")).toBe(false);

    const legacyViewer = resolveGeoLibreViewer({
      ...GEOLIBRE_CONFIG,
      viewerUrlTemplate: "https://geolibre.core-stack.org/",
    });
    expect(resolveOfficialFallbackViewer(legacyViewer, GEOLIBRE_CONFIG)).toEqual(
      {
        url: "https://web.geolibre.app/?embed=1&welcome=0",
        origin: "https://web.geolibre.app",
        versionPinned: false,
      }
    );
    expect(
      resolveOfficialFallbackViewer(
        resolveGeoLibreViewer(GEOLIBRE_CONFIG),
        GEOLIBRE_CONFIG
      )
    ).toBeNull();
    expect(
      resolveOfficialFallbackViewer(legacyViewer, {
        ...GEOLIBRE_CONFIG,
        strictVersion: true,
      })
    ).toBeNull();
  });
});
