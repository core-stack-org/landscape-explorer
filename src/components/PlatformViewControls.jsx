import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Clock,
  Map as MapIcon,
  Monitor,
  Moon,
  Sun,
} from "lucide-react";
import {
  BASEMAP_CATALOG,
  CUSTOM_BASEMAP_ID,
  getBasemapPreset,
  isValidHttpUrl,
} from "../config/basemaps.config";
import {
  APPEARANCE_MODES,
  setAppearanceMode,
  setBasemapSelection,
  useAppearance,
} from "../theme/appearanceStore";

const modeIcon = (modeId, resolvedTheme) => {
  if (modeId === "schedule") return Clock;
  if (modeId === "light") return Sun;
  if (modeId === "dark") return Moon;
  return resolvedTheme === "dark" ? Moon : Monitor;
};

const PlatformViewControls = ({ showBasemap = true }) => {
  const { appearanceMode, resolvedTheme, basemapId, customBasemapUrl } =
    useAppearance();
  const [openMenu, setOpenMenu] = useState(null);
  const [customDraft, setCustomDraft] = useState(customBasemapUrl || "");
  const [customError, setCustomError] = useState("");
  const containerRef = useRef(null);

  useEffect(() => {
    setCustomDraft(customBasemapUrl || "");
  }, [customBasemapUrl]);

  useEffect(() => {
    if (!openMenu) return undefined;
    const handlePointerDown = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setOpenMenu(null);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setOpenMenu(null);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [openMenu]);

  const activeMode =
    APPEARANCE_MODES.find((entry) => entry.id === appearanceMode) ||
    APPEARANCE_MODES[0];
  const ActiveModeIcon = modeIcon(appearanceMode, resolvedTheme);
  const activeBasemapLabel =
    basemapId === CUSTOM_BASEMAP_ID
      ? "Custom Basemap"
      : getBasemapPreset(basemapId).shortLabel;

  const handleApplyCustomBasemap = (event) => {
    event.preventDefault();
    const trimmed = customDraft.trim();
    if (!isValidHttpUrl(trimmed)) {
      setCustomError(
        "Enter a valid https:// MapLibre style JSON or {z}/{x}/{y} tile URL."
      );
      return;
    }
    setCustomError("");
    setBasemapSelection(CUSTOM_BASEMAP_ID, trimmed);
    setOpenMenu(null);
  };

  return (
    <div ref={containerRef} className="flex items-center gap-2">
      {showBasemap && (
        <div className="relative">
          <button
            type="button"
            aria-label="Choose basemap"
            aria-haspopup="menu"
            aria-expanded={openMenu === "basemap"}
            title="Switch map basemap (works across GeoLibre and dashboard maps)"
            onClick={() =>
              setOpenMenu((current) =>
                current === "basemap" ? null : "basemap"
              )
            }
            className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-[13px] font-medium text-slate-700 transition-colors hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-purple-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            <MapIcon className="h-3.5 w-3.5 shrink-0 text-purple-600 dark:text-purple-400" />
            <span className="max-w-[140px] truncate">{activeBasemapLabel}</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" />
          </button>

          {openMenu === "basemap" && (
            <div
              role="menu"
              aria-label="Basemap options"
              className="absolute right-0 top-full z-[120] mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 bg-white p-2 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
            >
              <div className="px-2 pb-1.5 pt-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Basemap
              </div>
              <div className="max-h-72 space-y-1 overflow-y-auto pr-0.5">
                {BASEMAP_CATALOG.map((preset) => {
                  const selected = basemapId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={selected}
                      onClick={() => {
                        setCustomError("");
                        setBasemapSelection(preset.id);
                        setOpenMenu(null);
                      }}
                      className={`flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left transition-colors ${
                        selected
                          ? "bg-purple-50 text-purple-900 dark:bg-purple-950/70 dark:text-purple-100"
                          : "text-slate-800 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800"
                      }`}
                    >
                      <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center">
                        {selected && (
                          <Check className="h-4 w-4 text-purple-600 dark:text-purple-400" />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2 text-xs font-semibold">
                          <span>{preset.label}</span>
                          <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {preset.category}
                          </span>
                        </span>
                        <span className="mt-0.5 block text-[11px] leading-4 text-slate-500 dark:text-slate-400">
                          {preset.description}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>

              <form
                onSubmit={handleApplyCustomBasemap}
                className="mt-2 border-t border-slate-200 px-2 pb-1 pt-2 dark:border-slate-700"
              >
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Custom style JSON or XYZ tile URL
                  <div className="mt-1 flex gap-1.5">
                    <input
                      type="url"
                      value={customDraft}
                      onChange={(event) => {
                        setCustomDraft(event.target.value);
                        if (customError) setCustomError("");
                      }}
                      placeholder="https://.../style.json or .../{z}/{x}/{y}.png"
                      aria-label="Custom basemap URL"
                      className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800 focus:border-purple-500 focus:outline-none dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
                    />
                    <button
                      type="submit"
                      className="rounded-md bg-purple-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-purple-800"
                    >
                      Apply
                    </button>
                  </div>
                </label>
                {customError && (
                  <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-400">
                    {customError}
                  </p>
                )}
              </form>
            </div>
          )}
        </div>
      )}

      <div className="relative">
        <button
          type="button"
          aria-label="Choose appearance mode"
          aria-haspopup="menu"
          aria-expanded={openMenu === "appearance"}
          title={`View mode: ${activeMode.label} (currently ${resolvedTheme}). Shortcut: Alt+Shift+D`}
          onClick={() =>
            setOpenMenu((current) =>
              current === "appearance" ? null : "appearance"
            )
          }
          className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-[13px] font-medium text-slate-700 transition-colors hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-purple-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
        >
          <ActiveModeIcon className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-300" />
          <span>{activeMode.shortLabel}</span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" />
        </button>

        {openMenu === "appearance" && (
          <div
            role="menu"
            aria-label="Appearance mode options"
            className="absolute right-0 top-full z-[120] mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 bg-white p-2 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between px-2 pb-1.5 pt-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              <span>Appearance</span>
              <span className="font-normal normal-case">
                Active: {resolvedTheme}
              </span>
            </div>
            <div className="space-y-1">
              {APPEARANCE_MODES.map((mode) => {
                const selected = appearanceMode === mode.id;
                const ModeIcon = modeIcon(mode.id, resolvedTheme);
                return (
                  <button
                    key={mode.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    onClick={() => {
                      setAppearanceMode(mode.id);
                      setOpenMenu(null);
                    }}
                    className={`flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left transition-colors ${
                      selected
                        ? "bg-purple-50 text-purple-900 dark:bg-purple-950/70 dark:text-purple-100"
                        : "text-slate-800 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800"
                    }`}
                  >
                    <ModeIcon className="mt-0.5 h-4 w-4 shrink-0 text-slate-600 dark:text-slate-300" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between text-xs font-semibold">
                        <span>{mode.label}</span>
                        {selected && (
                          <Check className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
                        )}
                      </span>
                      <span className="mt-0.5 block text-[11px] leading-4 text-slate-500 dark:text-slate-400">
                        {mode.description}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="mt-2 border-t border-slate-200 px-2 pt-1.5 text-[11px] text-slate-500 dark:border-slate-700 dark:text-slate-400">
              Shortcut: <kbd className="rounded border border-slate-300 px-1 py-0.5 text-[10px] dark:border-slate-600">Alt+Shift+D</kbd> toggles Light / Dark
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

export default PlatformViewControls;
