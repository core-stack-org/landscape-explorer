import { useEffect } from "react";
import XYZ from "ol/source/XYZ";
import { resolveOpenLayersBasemapConfig } from "../config/basemaps.config";
import { useAppearance } from "./appearanceStore";

/**
 * Keeps an OpenLayers base TileLayer synchronized with the active platform
 * basemap selection and resolved Light/Dark appearance without rebuilding the map.
 */
export const useOpenLayersBasemapSync = (baseLayerRef) => {
  const { basemapId, customBasemapUrl, resolvedTheme } = useAppearance();

  useEffect(() => {
    const layer = baseLayerRef?.current;
    if (!layer || typeof layer.setSource !== "function") return;
    const config = resolveOpenLayersBasemapConfig(basemapId, resolvedTheme, {
      customUrl: customBasemapUrl,
    });
    const currentUrls = layer.getSource?.()?.getUrls?.();
    if (Array.isArray(currentUrls) && currentUrls[0] === config.url) {
      return;
    }
    layer.setSource(new XYZ(config));
  }, [baseLayerRef, basemapId, customBasemapUrl, resolvedTheme]);
};
