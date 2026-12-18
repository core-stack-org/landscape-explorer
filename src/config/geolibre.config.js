export const OFFICIAL_GEOLIBRE_VIEWER_URL = "https://web.geolibre.app/";
export const CORESTACK_GEOLIBRE_MIRROR_URL = "https://geolibre.core-stack.org/";
export const CLOUDFLARE_GEOLIBRE_MIRROR_URL = "https://geolibre.app/demo/";
const DEFAULT_VIEWER_URL = OFFICIAL_GEOLIBRE_VIEWER_URL;

export const DEFAULT_MIRROR_VIEWER_URLS = Object.freeze([
  CORESTACK_GEOLIBRE_MIRROR_URL,
  CLOUDFLARE_GEOLIBRE_MIRROR_URL,
]);

export const LEGACY_FROZEN_VIEWER_ORIGINS = Object.freeze([
  "https://geolibre.core-stack.org",
]);

export const FAST_VIEWER_SESSION_KEY = "kyl:geolibre:fast-viewer";

const parseMirrorUrls = (rawValue) => {
  if (rawValue === undefined || rawValue === null) {
    return DEFAULT_MIRROR_VIEWER_URLS;
  }
  const parsed = String(rawValue)
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  return parsed.length > 0 ? parsed : DEFAULT_MIRROR_VIEWER_URLS;
};

const positiveNumberOr = (rawValue, fallback) => {
  const num = Number(rawValue);
  return Number.isFinite(num) && num > 0 ? num : fallback;
};

/**
 * The latest verified GeoLibre application release and hedged failover policy.
 *
 * The public web.geolibre.app deployment is rolling and unversioned, so `version`
 * does not pin what that host serves. By default KYL accepts compatible 3.x
 * viewers starting from `minimumCompatibleVersion`, starts loading the primary
 * rolling host at t=0, and races CoRE Stack's continuously-updated mirror
 * (`geolibre.core-stack.org`) and Cloudflare mirror (`geolibre.app/demo/`) in
 * parallel after `hedgeDelayMs` (4s) if the primary lags.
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
  mirrorViewerUrls: Object.freeze(
    parseMirrorUrls(process.env.REACT_APP_GEOLIBRE_MIRROR_URLS)
  ),
  fallbackViewerUrl: OFFICIAL_GEOLIBRE_VIEWER_URL,
  hedgeDelayMs: positiveNumberOr(
    process.env.REACT_APP_GEOLIBRE_HEDGE_DELAY_MS,
    4000
  ),
  handshakeTimeoutMs: positiveNumberOr(
    process.env.REACT_APP_GEOLIBRE_HANDSHAKE_TIMEOUT_MS,
    30000
  ),
  fastHostSessionTtlMs: 15 * 60 * 1000,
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

export const describeGeoLibreHost = (urlOrOrigin, versionPinned = false) => {
  if (versionPinned) return "pinned";
  try {
    const origin = new URL(String(urlOrOrigin)).origin;
    if (origin === new URL(OFFICIAL_GEOLIBRE_VIEWER_URL).origin) {
      return "rolling host";
    }
    if (origin === new URL(CORESTACK_GEOLIBRE_MIRROR_URL).origin) {
      return "CoRE Stack mirror";
    }
    if (origin === new URL(CLOUDFLARE_GEOLIBRE_MIRROR_URL).origin) {
      return "Cloudflare mirror";
    }
    return "mirror host";
  } catch {
    return "rolling host";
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
  if (config.theme === "dark" || config.theme === "light") {
    url.searchParams.set("theme", config.theme);
  }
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

export const readPreferredGeoLibreViewer = (now = Date.now()) => {
  if (typeof window === "undefined" || !window.sessionStorage) return null;
  try {
    const raw = window.sessionStorage.getItem(FAST_VIEWER_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed.url !== "string" ||
      typeof parsed.expiresAt !== "number" ||
      parsed.expiresAt <= now
    ) {
      window.sessionStorage.removeItem(FAST_VIEWER_SESSION_KEY);
      return null;
    }
    return parsed.url;
  } catch {
    return null;
  }
};

export const rememberPreferredGeoLibreViewer = (
  url,
  ttlMs = GEOLIBRE_CONFIG.fastHostSessionTtlMs,
  now = Date.now()
) => {
  if (!url || typeof window === "undefined" || !window.sessionStorage) return;
  try {
    window.sessionStorage.setItem(
      FAST_VIEWER_SESSION_KEY,
      JSON.stringify({ url, expiresAt: now + ttlMs })
    );
  } catch {
    // Ignore storage quota or private-browsing restrictions.
  }
};

export const clearPreferredGeoLibreViewer = () => {
  if (typeof window === "undefined" || !window.sessionStorage) return;
  try {
    window.sessionStorage.removeItem(FAST_VIEWER_SESSION_KEY);
  } catch {
    // Ignore storage restrictions.
  }
};

export const resolveGeoLibreViewerCandidates = (
  config = GEOLIBRE_CONFIG,
  { preferredUrl = null } = {}
) => {
  const primary = resolveGeoLibreViewer(config);
  const primaryCandidate = {
    ...primary,
    hostLabel: describeGeoLibreHost(primary.origin, primary.versionPinned),
    isPrimary: true,
  };

  if (config.strictVersion || config.allowFallbackToOfficial === false) {
    return [primaryCandidate];
  }

  const rawTemplates = [
    ...(Array.isArray(config.mirrorViewerUrls) ? config.mirrorViewerUrls : []),
    config.fallbackViewerUrl,
  ].filter(Boolean);

  const candidates = [primaryCandidate];
  const seenUrls = new Set([primaryCandidate.url]);

  for (const template of rawTemplates) {
    try {
      const resolved = resolveGeoLibreViewer({
        ...config,
        viewerUrlTemplate: template,
      });
      if (seenUrls.has(resolved.url)) continue;
      seenUrls.add(resolved.url);
      candidates.push({
        ...resolved,
        hostLabel: describeGeoLibreHost(resolved.origin, resolved.versionPinned),
        isPrimary: false,
      });
    } catch {
      // Skip malformed optional mirror URLs so primary loading is unaffected.
    }
  }

  if (preferredUrl) {
    const preferredIndex = candidates.findIndex(
      (candidate) => candidate.url === preferredUrl
    );
    if (preferredIndex > 0) {
      const [preferred] = candidates.splice(preferredIndex, 1);
      candidates.unshift(preferred);
    }
  }

  return candidates;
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
