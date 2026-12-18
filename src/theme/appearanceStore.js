import { useEffect, useSyncExternalStore } from "react";
import {
  BASEMAP_STORAGE_KEY,
  CUSTOM_BASEMAP_ID,
  CUSTOM_BASEMAP_URL_STORAGE_KEY,
  DEFAULT_BASEMAP_ID,
  isValidBasemapId,
  isValidHttpUrl,
} from "../config/basemaps.config";

export const APPEARANCE_STORAGE_KEY = "kyl:appearance:mode";
export const APPEARANCE_MODES = Object.freeze([
  Object.freeze({
    id: "auto",
    label: "Auto (System)",
    shortLabel: "Auto",
    description: "Follows your device light or dark preference automatically",
  }),
  Object.freeze({
    id: "schedule",
    label: "Day / Night",
    shortLabel: "Day/Night",
    description: "Light from 6:00 AM to 6:30 PM local time, Dark overnight",
  }),
  Object.freeze({
    id: "light",
    label: "Light",
    shortLabel: "Light",
    description: "Always use the bright daytime interface",
  }),
  Object.freeze({
    id: "dark",
    label: "Dark",
    shortLabel: "Dark",
    description: "Always use the low-glare dark interface",
  }),
]);

const VALID_MODES = new Set(APPEARANCE_MODES.map((mode) => mode.id));

export const isValidAppearanceMode = (mode) => VALID_MODES.has(mode);

export const resolveDayNightTheme = (date = new Date()) => {
  const minutes = date.getHours() * 60 + date.getMinutes();
  // 06:00 (360) through 18:29 (1109) -> light; 18:30 through 05:59 -> dark.
  return minutes >= 360 && minutes < 1110 ? "light" : "dark";
};

const readSystemPrefersDark = () => {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return null;
  }
  const query = window.matchMedia("(prefers-color-scheme: dark)");
  if (!query || query.media === "not all") return null;
  return Boolean(query.matches);
};

export const resolveAppearanceTheme = (
  mode,
  { systemDark = readSystemPrefersDark(), now = new Date() } = {}
) => {
  if (mode === "dark") return "dark";
  if (mode === "light") return "light";
  if (mode === "schedule") return resolveDayNightTheme(now);
  // "auto": prefer OS media query; fall back to local day/night clock if unavailable.
  if (typeof systemDark === "boolean") {
    return systemDark ? "dark" : "light";
  }
  return resolveDayNightTheme(now);
};

const safeReadStorage = (key) => {
  if (typeof window === "undefined" || !window.localStorage) return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};

const safeWriteStorage = (key, value) => {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    if (value === null || value === undefined || value === "") {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, String(value));
    }
  } catch {
    // Ignore restricted storage environments.
  }
};

const readUrlParam = (name) => {
  if (typeof window === "undefined" || !window.location) return null;
  try {
    return new URLSearchParams(window.location.search).get(name)?.trim() || null;
  } catch {
    return null;
  }
};

const readInitialAppearanceMode = () => {
  const fromUrl = readUrlParam("theme")?.toLowerCase();
  if (fromUrl && isValidAppearanceMode(fromUrl)) return fromUrl;
  const fromStorage = safeReadStorage(APPEARANCE_STORAGE_KEY)?.toLowerCase();
  if (fromStorage && isValidAppearanceMode(fromStorage)) return fromStorage;
  return "auto";
};

const readInitialBasemap = () => {
  const fromUrl = readUrlParam("basemap");
  const storedCustom = safeReadStorage(CUSTOM_BASEMAP_URL_STORAGE_KEY) || "";
  if (fromUrl && isValidBasemapId(fromUrl)) {
    return {
      basemapId:
        fromUrl === CUSTOM_BASEMAP_ID && !isValidHttpUrl(storedCustom)
          ? DEFAULT_BASEMAP_ID
          : fromUrl,
      customBasemapUrl: storedCustom,
      userSelectedBasemap: true,
    };
  }
  const fromStorage = safeReadStorage(BASEMAP_STORAGE_KEY);
  if (fromStorage && isValidBasemapId(fromStorage)) {
    return {
      basemapId:
        fromStorage === CUSTOM_BASEMAP_ID && !isValidHttpUrl(storedCustom)
          ? DEFAULT_BASEMAP_ID
          : fromStorage,
      customBasemapUrl: storedCustom,
      userSelectedBasemap: true,
    };
  }
  return {
    basemapId: DEFAULT_BASEMAP_ID,
    customBasemapUrl: storedCustom,
    userSelectedBasemap: false,
  };
};

export const syncDocumentAppearance = (resolvedTheme) => {
  if (typeof document === "undefined" || !document.documentElement) return;
  const isDark = resolvedTheme === "dark";
  const root = document.documentElement;
  root.classList.toggle("dark", isDark);
  root.dataset.theme = resolvedTheme;
  root.style.colorScheme = resolvedTheme;

  const colorSchemeMeta = document.querySelector('meta[name="color-scheme"]');
  if (colorSchemeMeta) {
    colorSchemeMeta.setAttribute("content", resolvedTheme);
  }
  const themeColorMeta = document.querySelector('meta[name="theme-color"]');
  if (themeColorMeta) {
    themeColorMeta.setAttribute("content", isDark ? "#0f172a" : "#F7F7FA");
  }
};

const buildInitialSnapshot = () => {
  const appearanceMode = readInitialAppearanceMode();
  const { basemapId, customBasemapUrl, userSelectedBasemap } =
    readInitialBasemap();
  const resolvedTheme = resolveAppearanceTheme(appearanceMode);
  return Object.freeze({
    appearanceMode,
    resolvedTheme,
    basemapId,
    customBasemapUrl,
    userSelectedBasemap,
  });
};

let currentSnapshot = buildInitialSnapshot();
const listeners = new Set();

const emitChange = (nextSnapshot) => {
  if (
    nextSnapshot.appearanceMode === currentSnapshot.appearanceMode &&
    nextSnapshot.resolvedTheme === currentSnapshot.resolvedTheme &&
    nextSnapshot.basemapId === currentSnapshot.basemapId &&
    nextSnapshot.customBasemapUrl === currentSnapshot.customBasemapUrl &&
    nextSnapshot.userSelectedBasemap === currentSnapshot.userSelectedBasemap
  ) {
    return;
  }
  currentSnapshot = Object.freeze(nextSnapshot);
  syncDocumentAppearance(currentSnapshot.resolvedTheme);
  listeners.forEach((listener) => listener());
};

const recomputeTheme = (now = new Date()) => {
  const nextResolved = resolveAppearanceTheme(currentSnapshot.appearanceMode, {
    now,
  });
  emitChange({
    ...currentSnapshot,
    resolvedTheme: nextResolved,
  });
};

export const getAppearanceSnapshot = () => currentSnapshot;

export const subscribeAppearance = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const setAppearanceMode = (mode) => {
  const normalized = String(mode || "").trim().toLowerCase();
  if (!isValidAppearanceMode(normalized)) return;
  safeWriteStorage(APPEARANCE_STORAGE_KEY, normalized);
  emitChange({
    ...currentSnapshot,
    appearanceMode: normalized,
    resolvedTheme: resolveAppearanceTheme(normalized),
  });
};

export const toggleLightDark = () => {
  setAppearanceMode(currentSnapshot.resolvedTheme === "dark" ? "light" : "dark");
};

export const setBasemapSelection = (basemapId, customUrl) => {
  if (!isValidBasemapId(basemapId)) return;
  const nextCustomUrl =
    customUrl !== undefined
      ? String(customUrl || "").trim()
      : currentSnapshot.customBasemapUrl;

  if (basemapId === CUSTOM_BASEMAP_ID && !isValidHttpUrl(nextCustomUrl)) {
    return;
  }

  safeWriteStorage(BASEMAP_STORAGE_KEY, basemapId);
  if (customUrl !== undefined) {
    safeWriteStorage(CUSTOM_BASEMAP_URL_STORAGE_KEY, nextCustomUrl);
  }
  emitChange({
    ...currentSnapshot,
    basemapId,
    customBasemapUrl: nextCustomUrl,
    userSelectedBasemap: true,
  });
};

export const resetAppearanceForTests = () => {
  safeWriteStorage(APPEARANCE_STORAGE_KEY, null);
  safeWriteStorage(BASEMAP_STORAGE_KEY, null);
  safeWriteStorage(CUSTOM_BASEMAP_URL_STORAGE_KEY, null);
  currentSnapshot = buildInitialSnapshot();
  syncDocumentAppearance(currentSnapshot.resolvedTheme);
  listeners.forEach((listener) => listener());
};

const isEditableElement = (target) => {
  if (!target || typeof target !== "object") return false;
  const tagName = String(target.tagName || "").toUpperCase();
  if (tagName === "INPUT" || tagName === "TEXTAREA" || tagName === "SELECT") {
    return true;
  }
  return Boolean(target.isContentEditable);
};

export const useAppearance = () =>
  useSyncExternalStore(
    subscribeAppearance,
    getAppearanceSnapshot,
    getAppearanceSnapshot
  );

export const useAppearanceSyncEffect = () => {
  const { appearanceMode, resolvedTheme } = useAppearance();

  useEffect(() => {
    syncDocumentAppearance(resolvedTheme);
  }, [resolvedTheme]);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;

    recomputeTheme();
    const mediaQuery =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-color-scheme: dark)")
        : null;
    const handleMediaChange = () => recomputeTheme();
    if (mediaQuery) {
      if (typeof mediaQuery.addEventListener === "function") {
        mediaQuery.addEventListener("change", handleMediaChange);
      } else if (typeof mediaQuery.addListener === "function") {
        mediaQuery.addListener(handleMediaChange);
      }
    }

    const handleStorage = (event) => {
      if (
        event.key === APPEARANCE_STORAGE_KEY ||
        event.key === BASEMAP_STORAGE_KEY ||
        event.key === CUSTOM_BASEMAP_URL_STORAGE_KEY
      ) {
        emitChange(buildInitialSnapshot());
      }
    };
    window.addEventListener("storage", handleStorage);

    const handleKeyDown = (event) => {
      if (
        event.altKey &&
        event.shiftKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        String(event.key || "").toLowerCase() === "d" &&
        !isEditableElement(event.target)
      ) {
        event.preventDefault();
        toggleLightDark();
      }
    };
    window.addEventListener("keydown", handleKeyDown);

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        recomputeTheme();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    const scheduleTimer =
      appearanceMode === "schedule"
        ? setInterval(() => recomputeTheme(), 60000)
        : null;

    return () => {
      if (mediaQuery) {
        if (typeof mediaQuery.removeEventListener === "function") {
          mediaQuery.removeEventListener("change", handleMediaChange);
        } else if (typeof mediaQuery.removeListener === "function") {
          mediaQuery.removeListener(handleMediaChange);
        }
      }
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (scheduleTimer) clearInterval(scheduleTimer);
    };
  }, [appearanceMode]);
};
