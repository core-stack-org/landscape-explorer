export const DEFAULT_BASEMAP_ID = "auto-reference";
export const CUSTOM_BASEMAP_ID = "custom";
export const BASEMAP_STORAGE_KEY = "kyl:basemap:id";
export const CUSTOM_BASEMAP_URL_STORAGE_KEY = "kyl:basemap:custom-url";

export const inlineRasterMapLibreStyle = ({
  id,
  name,
  tiles,
  attribution = "",
  tileSize = 256,
  maxzoom = 19,
}) =>
  `data:application/json;charset=utf-8,${encodeURIComponent(
    JSON.stringify({
      version: 8,
      name,
      sources: {
        [id]: {
          type: "raster",
          tiles: Array.isArray(tiles) ? tiles : [tiles],
          tileSize,
          attribution,
          maxzoom,
        },
      },
      layers: [
        {
          id,
          type: "raster",
          source: id,
        },
      ],
    })
  )}`;

const VOYAGER_GL_STYLE_URL =
  "https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json";
const POSITRON_GL_STYLE_URL = "https://tiles.openfreemap.org/styles/positron";
const LIBERTY_GL_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
const DARK_GL_STYLE_URL = "https://tiles.openfreemap.org/styles/dark";

const VOYAGER_XYZ_URL =
  "https://{a-d}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png";
const POSITRON_XYZ_URL =
  "https://{a-d}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png";
const DARK_XYZ_URL =
  "https://{a-d}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png";
const ESRI_TOPO_XYZ_URL =
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}";
const ESRI_IMAGERY_XYZ_URL =
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const GOOGLE_HYBRID_XYZ_URL =
  "https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}";

export const ESRI_TOPO_MAPLIBRE_STYLE = inlineRasterMapLibreStyle({
  id: "esri-world-topo",
  name: "Topographic & Watershed Relief",
  tiles: [ESRI_TOPO_XYZ_URL],
  attribution: "Tiles © Esri",
  maxzoom: 19,
});

export const ESRI_IMAGERY_MAPLIBRE_STYLE = inlineRasterMapLibreStyle({
  id: "esri-world-imagery",
  name: "Clean Satellite Imagery",
  tiles: [ESRI_IMAGERY_XYZ_URL],
  attribution: "Tiles © Esri",
  maxzoom: 19,
});

export const GOOGLE_SATELLITE_HYBRID_MAPLIBRE_STYLE = inlineRasterMapLibreStyle({
  id: "google-satellite-hybrid",
  name: "Google Satellite Hybrid",
  tiles: [GOOGLE_HYBRID_XYZ_URL],
  attribution: "© Google",
  maxzoom: 20,
});

export const BASEMAP_CATALOG = Object.freeze([
  Object.freeze({
    id: "auto-reference",
    label: "Theme-Matched Reference",
    shortLabel: "Reference (Auto)",
    category: "Adaptive",
    description:
      "Clean waterways, roads, and village labels paired automatically to Light or Dark mode",
    geolibreStyleUrl: (theme) =>
      theme === "dark" ? DARK_GL_STYLE_URL : VOYAGER_GL_STYLE_URL,
    olXyzUrl: (theme) => (theme === "dark" ? DARK_XYZ_URL : VOYAGER_XYZ_URL),
    attribution: "© OpenStreetMap contributors, © CARTO / OpenFreeMap",
    maxZoom: 19,
    darkSurface: (theme) => theme === "dark",
  }),
  Object.freeze({
    id: "topo-relief",
    label: "Topographic & Watershed Relief",
    shortLabel: "Topo & Relief",
    category: "Terrain",
    description:
      "Elevation shading, drainage, and settlements suited for watershed and landform analysis",
    geolibreStyleUrl: () => ESRI_TOPO_MAPLIBRE_STYLE,
    olXyzUrl: () => ESRI_TOPO_XYZ_URL,
    attribution: "Tiles © Esri — Esri, USGS, NOAA",
    maxZoom: 19,
    darkSurface: () => false,
  }),
  Object.freeze({
    id: "positron-light",
    label: "Clean Choropleth (Light)",
    shortLabel: "Choropleth Light",
    category: "Thematic",
    description:
      "Muted neutral grey backdrop for water balance, drought, and socio-economic layers",
    geolibreStyleUrl: () => POSITRON_GL_STYLE_URL,
    olXyzUrl: () => POSITRON_XYZ_URL,
    attribution: "© OpenStreetMap contributors, © OpenFreeMap / CARTO",
    maxZoom: 19,
    darkSurface: () => false,
  }),
  Object.freeze({
    id: "dark-canvas",
    label: "Dark Canvas (Night)",
    shortLabel: "Dark Canvas",
    category: "Thematic",
    description:
      "Low-glare dark base for bright thematic overlays, NREGA points, and water networks",
    geolibreStyleUrl: () => DARK_GL_STYLE_URL,
    olXyzUrl: () => DARK_XYZ_URL,
    attribution: "© OpenStreetMap contributors, © OpenFreeMap / CARTO",
    maxZoom: 19,
    darkSurface: () => true,
  }),
  Object.freeze({
    id: "streets-places",
    label: "Streets & Villages",
    shortLabel: "Streets & Villages",
    category: "Reference",
    description:
      "Detailed OpenStreetMap roads, rural settlements, and local landmarks",
    geolibreStyleUrl: () => LIBERTY_GL_STYLE_URL,
    olXyzUrl: () => VOYAGER_XYZ_URL,
    attribution: "© OpenStreetMap contributors, © OpenFreeMap",
    maxZoom: 19,
    darkSurface: () => false,
  }),
  Object.freeze({
    id: "esri-imagery",
    label: "Clean Satellite Imagery",
    shortLabel: "Satellite (Clean)",
    category: "Imagery",
    description:
      "Label-free aerial imagery so CoRE Stack boundaries and micro-watershed labels stay clear",
    geolibreStyleUrl: () => ESRI_IMAGERY_MAPLIBRE_STYLE,
    olXyzUrl: () => ESRI_IMAGERY_XYZ_URL,
    attribution: "Tiles © Esri — World Imagery",
    maxZoom: 19,
    darkSurface: () => true,
  }),
  Object.freeze({
    id: "google-hybrid",
    label: "Satellite Hybrid (Labels)",
    shortLabel: "Satellite + Labels",
    category: "Imagery",
    description:
      "Satellite imagery with road and settlement labels (classic KYL view)",
    geolibreStyleUrl: () => GOOGLE_SATELLITE_HYBRID_MAPLIBRE_STYLE,
    olXyzUrl: () => GOOGLE_HYBRID_XYZ_URL,
    attribution: "© Google",
    maxZoom: 20,
    darkSurface: () => true,
  }),
]);

const BASEMAP_BY_ID = new Map(BASEMAP_CATALOG.map((entry) => [entry.id, entry]));

export const isValidBasemapId = (id) =>
  id === CUSTOM_BASEMAP_ID || BASEMAP_BY_ID.has(id);

export const getBasemapPreset = (basemapId = DEFAULT_BASEMAP_ID) =>
  BASEMAP_BY_ID.get(basemapId) || BASEMAP_BY_ID.get(DEFAULT_BASEMAP_ID);

export const isValidHttpUrl = (value) => {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(
      trimmed
        .replaceAll("{z}", "0")
        .replaceAll("{x}", "0")
        .replaceAll("{y}", "0")
        .replaceAll("{a-d}", "a")
    );
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
};

export const isXyzTileTemplate = (url) =>
  typeof url === "string" &&
  /\{z\}/i.test(url) &&
  /\{x\}/i.test(url) &&
  /\{y\}/i.test(url);

export const isHttpStyleUrl = (styleUrl) =>
  typeof styleUrl === "string" &&
  /^https?:\/\//i.test(styleUrl.trim()) &&
  !isXyzTileTemplate(styleUrl);

export const resolveGeoLibreBasemapStyle = (
  basemapId = DEFAULT_BASEMAP_ID,
  resolvedTheme = "light",
  {
    customUrl = "",
    envOverrideUrl = process.env.REACT_APP_GEOLIBRE_BASEMAP_STYLE_URL || "",
    useEnvOverride = false,
  } = {}
) => {
  if (useEnvOverride && envOverrideUrl) {
    return envOverrideUrl;
  }

  if (basemapId === CUSTOM_BASEMAP_ID && isValidHttpUrl(customUrl)) {
    const trimmed = customUrl.trim();
    if (isXyzTileTemplate(trimmed)) {
      return inlineRasterMapLibreStyle({
        id: "corestack-custom-basemap",
        name: "Custom Basemap",
        tiles: [trimmed],
        maxzoom: 20,
      });
    }
    return trimmed;
  }

  const preset = getBasemapPreset(basemapId);
  return preset.geolibreStyleUrl(resolvedTheme);
};

export const resolveOpenLayersBasemapConfig = (
  basemapId = DEFAULT_BASEMAP_ID,
  resolvedTheme = "light",
  { customUrl = "" } = {}
) => {
  if (
    basemapId === CUSTOM_BASEMAP_ID &&
    isValidHttpUrl(customUrl) &&
    isXyzTileTemplate(customUrl)
  ) {
    return {
      url: customUrl.trim(),
      attributions: "Custom basemap",
      maxZoom: 20,
      crossOrigin: "anonymous",
    };
  }

  const preset = getBasemapPreset(basemapId);
  return {
    url: preset.olXyzUrl(resolvedTheme),
    attributions: preset.attribution,
    maxZoom: preset.maxZoom,
    crossOrigin: "anonymous",
  };
};

export const isDarkSurfaceBasemap = (
  basemapId = DEFAULT_BASEMAP_ID,
  resolvedTheme = "light"
) => {
  if (basemapId === CUSTOM_BASEMAP_ID) {
    return resolvedTheme === "dark";
  }
  const preset = getBasemapPreset(basemapId);
  return preset.darkSurface(resolvedTheme);
};

export const matchBasemapIdFromStyleUrl = (
  styleUrl,
  resolvedTheme = "light",
  currentBasemapId = DEFAULT_BASEMAP_ID
) => {
  if (typeof styleUrl !== "string" || !styleUrl.trim()) return null;
  const trimmed = styleUrl.trim();

  // Preserve `auto-reference` when the style matches its current theme variant.
  const autoPreset = BASEMAP_BY_ID.get(DEFAULT_BASEMAP_ID);
  if (
    currentBasemapId === DEFAULT_BASEMAP_ID &&
    autoPreset.geolibreStyleUrl(resolvedTheme) === trimmed
  ) {
    return DEFAULT_BASEMAP_ID;
  }

  for (const preset of BASEMAP_CATALOG) {
    if (preset.id === DEFAULT_BASEMAP_ID) continue;
    if (preset.geolibreStyleUrl(resolvedTheme) === trimmed) {
      return preset.id;
    }
  }

  if (autoPreset.geolibreStyleUrl(resolvedTheme) === trimmed) {
    return DEFAULT_BASEMAP_ID;
  }

  return null;
};
