import { useMemo, useState } from "react";
import { Check, ChevronDown, ChevronUp, Copy, ExternalLink, MapPin } from "lucide-react";
import { buildLocationCodeBundle } from "../utils/locationCodes";

const LocationCodeBadge = ({
  latitude = null,
  longitude = null,
  geometry = null,
  entityType = null,
  entityId = null,
  entityName = null,
  state = null,
  district = null,
  tehsil = null,
  village = null,
  refLat = null,
  refLon = null,
  compact = false,
}) => {
  const [copiedKey, setCopiedKey] = useState("");
  const [expanded, setExpanded] = useState(false);

  const bundle = useMemo(
    () =>
      buildLocationCodeBundle({
        latitude,
        longitude,
        geometry,
        entityType,
        entityId,
        entityName,
        state,
        district,
        tehsil,
        village,
        refLat,
        refLon,
      }),
    [
      latitude,
      longitude,
      geometry,
      entityType,
      entityId,
      entityName,
      state,
      district,
      tehsil,
      village,
      refLat,
      refLon,
    ]
  );

  if (!bundle) return null;

  const handleCopy = (key, text) => {
    if (!text) return;
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((curr) => (curr === key ? "" : curr));
    }, 1500);
  };

  if (compact) {
    return (
      <div
        className="flex flex-wrap items-center gap-2 bg-slate-50 border-b border-slate-200 px-3 py-1.5 text-xs text-slate-700"
        data-testid="location-code-badge-compact"
      >
        <MapPin className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
        <button
          type="button"
          onClick={() => handleCopy("olc", bundle.olcLocality)}
          className="inline-flex items-center gap-1 rounded bg-white border border-slate-200 px-2 py-0.5 font-mono text-[11px] hover:bg-indigo-50"
          title="Copy Plus Code (Open Location Code)"
        >
          <span>OLC: {bundle.olcLocality}</span>
          {copiedKey === "olc" ? (
            <Check className="w-3 h-3 text-emerald-600" />
          ) : (
            <Copy className="w-3 h-3 text-slate-400" />
          )}
        </button>
        {bundle.digipinDisplay && (
          <button
            type="button"
            onClick={() => handleCopy("digipin", bundle.digipin)}
            className="inline-flex items-center gap-1 rounded bg-white border border-slate-200 px-2 py-0.5 font-mono text-[11px] hover:bg-indigo-50"
            title="Copy India Post DIGIPIN"
          >
            <span>DIGIPIN: {bundle.digipinDisplay}</span>
            {copiedKey === "digipin" ? (
              <Check className="w-3 h-3 text-emerald-600" />
            ) : (
              <Copy className="w-3 h-3 text-slate-400" />
            )}
          </button>
        )}
        <button
          type="button"
          onClick={() => handleCopy("cs", bundle.coreStackCode)}
          className="inline-flex items-center gap-1 rounded bg-white border border-slate-200 px-2 py-0.5 font-mono text-[11px] hover:bg-indigo-50"
          title="Copy CoRE Stack Handle"
        >
          <span>{bundle.coreStackCode}</span>
          {copiedKey === "cs" ? (
            <Check className="w-3 h-3 text-emerald-600" />
          ) : (
            <Copy className="w-3 h-3 text-slate-400" />
          )}
        </button>
      </div>
    );
  }

  const weightedCells = bundle.naturalCoverage?.digipin?.cells || [];

  return (
    <div
      className="my-3 rounded-lg border border-indigo-100 bg-indigo-50/40 p-3 text-xs text-slate-700"
      data-testid="location-code-badge"
    >
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-1.5 font-semibold text-indigo-900">
          <MapPin className="w-3.5 h-3.5 text-indigo-600" />
          <span>Location Codes</span>
        </div>
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="inline-flex items-center gap-1 text-[11px] text-indigo-700 hover:underline"
        >
          <span>{expanded ? "Hide Resolutions" : "Resolutions & Grid"}</span>
          {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 bg-white rounded border border-slate-200 px-2 py-1">
          <div className="truncate">
            <span className="text-slate-500 mr-1">Plus Code (OLC):</span>
            <code className="font-mono font-semibold text-slate-900">{bundle.olcLocality}</code>
            {bundle.olcLocality !== bundle.olc && (
              <span className="ml-1.5 text-[10px] text-slate-400">({bundle.olc})</span>
            )}
          </div>
          <button
            type="button"
            onClick={() => handleCopy("olc", bundle.olc)}
            className="text-indigo-600 hover:text-indigo-800 shrink-0"
            aria-label="Copy Plus Code"
          >
            {copiedKey === "olc" ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
        </div>

        {bundle.digipinDisplay && (
          <div className="flex items-center justify-between gap-2 bg-white rounded border border-slate-200 px-2 py-1">
            <div className="truncate">
              <span className="text-slate-500 mr-1">DIGIPIN:</span>
              <code className="font-mono font-semibold text-slate-900">{bundle.digipinDisplay}</code>
            </div>
            <button
              type="button"
              onClick={() => handleCopy("digipin", bundle.digipin)}
              className="text-indigo-600 hover:text-indigo-800 shrink-0"
              aria-label="Copy DIGIPIN"
            >
              {copiedKey === "digipin" ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 bg-white rounded border border-slate-200 px-2 py-1">
          <div className="truncate">
            <span className="text-slate-500 mr-1">CoRE Stack:</span>
            <code className="font-mono text-[11px] text-slate-800">{bundle.coreStackCode}</code>
          </div>
          <button
            type="button"
            onClick={() => handleCopy("cs", bundle.coreStackCode)}
            className="text-indigo-600 hover:text-indigo-800 shrink-0"
            aria-label="Copy CoRE Stack Code"
          >
            {copiedKey === "cs" ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      <p className="mt-2 text-[11px] text-slate-600 leading-snug">{bundle.humanPhrase}</p>

      <div className="mt-2 flex flex-wrap gap-3 text-[11px]">
        <a
          href={bundle.links.plusCodesUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-indigo-700 hover:underline"
        >
          <span>plus.codes</span>
          <ExternalLink className="w-3 h-3" />
        </a>
        <a
          href={bundle.links.osmUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-indigo-700 hover:underline"
        >
          <span>OpenStreetMap</span>
          <ExternalLink className="w-3 h-3" />
        </a>
      </div>

      {expanded && (
        <div className="mt-2.5 pt-2 border-t border-indigo-100 space-y-2">
          <div>
            <div className="font-semibold text-[11px] text-slate-700 mb-1">
              OLC Resolutions (Coarse to Fine)
            </div>
            <div className="flex flex-wrap gap-1">
              {Object.entries(bundle.olcResolutions).map(([len, code]) => (
                <span
                  key={len}
                  className="rounded bg-white border border-slate-200 px-1.5 py-0.5 font-mono text-[10px]"
                >
                  L{len}: {code}
                </span>
              ))}
            </div>
          </div>

          {bundle.digipinResolutions && (
            <div>
              <div className="font-semibold text-[11px] text-slate-700 mb-1">
                DIGIPIN Hierarchy (Levels 1-10)
              </div>
              <div className="flex flex-wrap gap-1">
                {Object.entries(bundle.digipinResolutions).map(([lvl, code]) => (
                  <span
                    key={lvl}
                    className="rounded bg-white border border-slate-200 px-1.5 py-0.5 font-mono text-[10px]"
                  >
                    L{lvl}: {code}
                  </span>
                ))}
              </div>
            </div>
          )}

          {weightedCells.length > 0 && (
            <div>
              <div className="font-semibold text-[11px] text-slate-700 mb-1">
                Weighted Grid Coverage (Top DIGIPIN Cells)
              </div>
              <div className="space-y-1">
                {weightedCells.slice(0, 6).map((cell) => (
                  <div key={cell.code} className="flex items-center justify-between gap-2 text-[10px]">
                    <code className="font-mono text-slate-800">{cell.display}</code>
                    <div className="flex-1 h-1.5 bg-slate-200 rounded overflow-hidden">
                      <div
                        className="h-full bg-indigo-500"
                        style={{ width: `${Math.round(cell.weight * 100)}%` }}
                      />
                    </div>
                    <span className="w-10 text-right text-slate-600">
                      {(cell.weight * 100).toFixed(1)}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default LocationCodeBadge;
