export const OFFICIAL_GEOLIBRE_VIEWER_URL = "https://web.geolibre.app/";
const DEFAULT_VIEWER_URL = OFFICIAL_GEOLIBRE_VIEWER_URL;

export const LEGACY_FROZEN_VIEWER_ORIGINS = Object.freeze([
  "https://geolibre.core-stack.org",
]);

/**
 * The latest verified GeoLibre application release for this integration.
 *
 * The public web.geolibre.app deployment is rolling and unversioned, so this
 * value does not pin what that host serves. By default KYL accepts compatible
 * 3.x viewers starting from `minimumCompatibleVersion`, uses `version` for
 * `{version}` URL templates and project metadata, and falls back to the
 * official rolling host if a non-strict custom host is stale or unreachable.
 */
export const GEOLIBRE_CONFIG = Object.freeze({
  version: process.env.REACT_APP_GEOLIBRE_VERSION || "3.14.0",
  minimumCompatibleVersion: "3.6.0",
  // Inclusive ceiling; the minimum compatible version supplies the lower bound.
  supportedMajorVersion: 3,
  viewerUrlTemplate:
    process.env.REACT_APP_GEOLIBRE_URL_TEMPLATE ||
    process.env.REACT_APP_GEOLIBRE_URL ||
    DEFAULT_VIEWER_URL,
  fallbackViewerUrl: OFFICIAL_GEOLIBRE_VIEWER_URL,
  allowFallbackToOfficial:
    process.env.REACT_APP_GEOLIBRE_STRICT_VERSION !== "true" &&
    process.env.REACT_APP_GEOLIBRE_DISABLE_FALLBACK !== "true",
  strictVersion:
    process.env.REACT_APP_GEOLIBRE_STRICT_VERSION === "true",
});

// GeoLibre's project schema version is independent from its application release.
export const GEOLIBRE_PROJECT_FORMAT_VERSION = "0.2.0";

const parseVersion = (value) => {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(
    String(value || "").trim()
  );
  return match ? match.slice(1).map(Number) : null;
};

const compareVersions = (left, right) => {
  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) return left[index] - right[index];
  }
  return 0;
};

export const isLegacyFrozenViewerUrl = (value) => {
  if (!value) return false;
  try {
    const origin = new URL(String(value)).origin;
    return LEGACY_FROZEN_VIEWER_ORIGINS.includes(origin);
  } catch {
    return false;
  }
};

export const resolveGeoLibreViewer = (config = GEOLIBRE_CONFIG) => {
  const version = String(config.version).replace(/^v/, "");
  const versionPinned = config.viewerUrlTemplate.includes("{version}");
  const resolvedTemplate = config.viewerUrlTemplate.replaceAll(
    "{version}",
    version
  );
  const url = new URL(resolvedTemplate);
  url.searchParams.set("embed", "1");
  url.searchParams.set("welcome", "0");
  return { url: url.toString(), origin: url.origin, versionPinned };
};

export const resolveOfficialFallbackViewer = (
  activeViewer,
  config = GEOLIBRE_CONFIG
) => {
  if (
    !config?.allowFallbackToOfficial ||
    config.strictVersion ||
    !config.fallbackViewerUrl
  ) {
    return null;
  }
  const fallback = resolveGeoLibreViewer({
    ...config,
    viewerUrlTemplate: config.fallbackViewerUrl,
  });
  if (activeViewer?.origin === fallback.origin) return null;
  return fallback;
};

export const geoLibreVersionStatus = (
  actualVersion,
  config = GEOLIBRE_CONFIG
) => {
  const actual = parseVersion(actualVersion);
  const expected = parseVersion(config.version);
  const minimum = parseVersion(config.minimumCompatibleVersion);

  if (!actual || !expected || !minimum) {
    return {
      compatible: false,
      message: `GeoLibre reported an invalid version (${actualVersion || "missing"}).`,
    };
  }

  const supportedMajorVersion = Number(
    config.supportedMajorVersion ?? minimum[0]
  );
  if (
    actual[0] > supportedMajorVersion ||
    expected[0] > supportedMajorVersion ||
    compareVersions(expected, minimum) < 0 ||
    compareVersions(actual, minimum) < 0
  ) {
    return {
      compatible: false,
      message: `GeoLibre ${actualVersion} is not compatible with this KYL integration (requires ${config.minimumCompatibleVersion} or newer, through major version ${supportedMajorVersion}).`,
    };
  }

  if (config.strictVersion && compareVersions(actual, expected) !== 0) {
    return {
      compatible: false,
      message: `KYL is configured for GeoLibre ${config.version}, but the iframe loaded ${actualVersion}. Update the configured version only after compatibility testing.`,
    };
  }

  return { compatible: true, message: "" };
};
