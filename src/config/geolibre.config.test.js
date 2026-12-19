import {
  CLOUDFLARE_GEOLIBRE_MIRROR_URL,
  CORESTACK_GEOLIBRE_MIRROR_URL,
  GEOLIBRE_CONFIG,
  OFFICIAL_GEOLIBRE_VIEWER_URL,
  clearPreferredGeoLibreViewer,
  describeGeoLibreHost,
  geoLibreVersionStatus,
  isLegacyFrozenViewerUrl,
  readPreferredGeoLibreViewer,
  rememberPreferredGeoLibreViewer,
  resolveGeoLibreViewer,
  resolveGeoLibreViewerCandidates,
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
  beforeEach(() => clearPreferredGeoLibreViewer());
  afterEach(() => clearPreferredGeoLibreViewer());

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

  it("resolves the 3-host hedged candidate chain (official -> CoRE Stack mirror -> Cloudflare mirror)", () => {
    const candidates = resolveGeoLibreViewerCandidates(GEOLIBRE_CONFIG);
    expect(candidates).toEqual([
      {
        url: "https://web.geolibre.app/?embed=1&welcome=0",
        origin: "https://web.geolibre.app",
        versionPinned: false,
        hostLabel: "rolling host",
        isPrimary: true,
      },
      {
        url: "https://geolibre.core-stack.org/?embed=1&welcome=0",
        origin: "https://geolibre.core-stack.org",
        versionPinned: false,
        hostLabel: "CoRE Stack mirror",
        isPrimary: false,
      },
      {
        url: "https://geolibre.app/demo/?embed=1&welcome=0",
        origin: "https://geolibre.app",
        versionPinned: false,
        hostLabel: "Cloudflare mirror",
        isPrimary: false,
      },
    ]);
  });

  it("promotes a session-remembered fast mirror to index 0 while keeping official rolling at index 1", () => {
    const fastMirrorUrl = "https://geolibre.core-stack.org/?embed=1&welcome=0";
    const candidates = resolveGeoLibreViewerCandidates(GEOLIBRE_CONFIG, {
      preferredUrl: fastMirrorUrl,
    });
    expect(candidates.map((c) => c.url)).toEqual([
      "https://geolibre.core-stack.org/?embed=1&welcome=0",
      "https://web.geolibre.app/?embed=1&welcome=0",
      "https://geolibre.app/demo/?embed=1&welcome=0",
    ]);
    expect(candidates[0].isPrimary).toBe(false);
    expect(candidates[1].isPrimary).toBe(true);
  });

  it("keeps strict versioned deployments single-host without hedging", () => {
    expect(resolveGeoLibreViewerCandidates(pinnedConfig)).toEqual([
      {
        url: "https://viewer.example/geolibre/3.14.0/?embed=1&welcome=0",
        origin: "https://viewer.example",
        versionPinned: true,
        hostLabel: "pinned",
        isPrimary: true,
      },
    ]);
  });

  it("remembers and expires a fast mirror in sessionStorage", () => {
    const url = "https://geolibre.core-stack.org/?embed=1&welcome=0";
    rememberPreferredGeoLibreViewer(url, 60000, 1000);
    expect(readPreferredGeoLibreViewer(30000)).toBe(url);
    expect(readPreferredGeoLibreViewer(61001)).toBeNull();
    expect(readPreferredGeoLibreViewer(61002)).toBeNull();
  });

  it("labels viewer hosts clearly", () => {
    expect(describeGeoLibreHost(OFFICIAL_GEOLIBRE_VIEWER_URL)).toBe(
      "rolling host"
    );
    expect(describeGeoLibreHost(CORESTACK_GEOLIBRE_MIRROR_URL)).toBe(
      "CoRE Stack mirror"
    );
    expect(describeGeoLibreHost(CLOUDFLARE_GEOLIBRE_MIRROR_URL)).toBe(
      "Cloudflare mirror"
    );
    expect(describeGeoLibreHost("https://custom.example/")).toBe("mirror host");
    expect(describeGeoLibreHost("https://custom.example/", true)).toBe(
      "pinned"
    );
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
