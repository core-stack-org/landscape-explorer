import { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { ExpandIcon } from '../../farmDetails/icons';
import LocationCodeBadge from '../../LocationCodeBadge';
import SearchableList from '../SearchableList';
import { SEARCH_THRESHOLD } from '../searchUtils';
import WaterbodySeasonModal from './WaterbodySeasonModal';
import AnalyzePanel from '../analyze/AnalyzePanel';
import { ViewPills } from '../analyze/analyzeUi';
import {
  colorBorder, colorBorderSoft, colorSurface, colorInk, colorMuted, colorPrimaryHover,
  colorPrimaryLight, colorSeasonKharif, colorSeasonRabi, colorSeasonZaid,
} from '../sidebarTokens';

// Field names come straight off the live waterbody vector-tile feature,
// confirmed against record 12_356033_125 — kyl-sidebar-plan.md §5. The old
// card (stream order, river name, a single extent) is gone: none of those
// keys exist in the record.
const YEAR_SUFFIXES = ['17-18', '18-19', '19-20', '20-21', '21-22', '22-23', '23-24', '24-25'];

function isValid(v) {
  return v !== null && v !== undefined && Number.isFinite(Number(v));
}

// wbCategory/wbDrainage/wbSizeCategory are enums where only one value each has
// been seen in a live record (plan §10.2). Known values get their confirmed
// copy; anything else falls back to a humanized version of the raw value
// rather than guessing more label text.
function humanize(raw) {
  if (!raw) return null;
  const spaced = String(raw).replace(/([a-z])([A-Z])/g, '$1 $2');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1).toLowerCase();
}

// Most of this layer's fields carry the literal string "NA" rather than being
// absent, so a plain falsy check would let "NA" through to the panel.
function present(value) {
  if (value === null || value === undefined) return false;
  const text = String(value).trim();
  return text !== '' && text.toUpperCase() !== 'NA';
}

// The layer encodes lists three different ways: pipe-joined
// (mws_uid_list: "12_355341|12_355643"), a JSON array inside a string
// (intersecting_villages: "[\"Goasol\",\"Sugapahari\"]") and comma-joined
// (village_name: "Goasol, Sugapahari").
export function parseList(raw) {
  if (!present(raw)) return [];
  const text = String(raw).trim();

  if (text.startsWith('[')) {
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) {
        return parsed.map((item) => String(item).trim()).filter(present);
      }
    } catch {
      // Not JSON after all; fall through and split on the separators.
    }
  }

  return text.split(/[|,]/).map((part) => part.trim()).filter(present);
}

// Snake-cased values from the layer: "lower_ganga" -> "Lower Ganga".
function titleize(raw) {
  return String(raw)
    .replace(/_/g, ' ')
    .trim()
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

const POSITION_LABELS = { onriver: 'On river', offriver: 'Off river' };
function positionLabel(wbCategory) {
  if (!wbCategory) return null;
  return POSITION_LABELS[String(wbCategory).toLowerCase()] ?? humanize(wbCategory);
}

const DRAINAGE_LABELS = { ondrainage: 'On the drainage line', offdrainage: 'Off the drainage line' };
function drainageLabel(wbDrainage) {
  if (!wbDrainage) return null;
  return DRAINAGE_LABELS[String(wbDrainage).toLowerCase()] ?? humanize(wbDrainage);
}

// on_drainage_line says the same thing as wbDrainage, but as a real boolean,
// so it is read first and the enum is the fallback. Tolerates the string form
// a vector tile may deliver it in.
function drainageFromFlag(raw) {
  if (raw === true || String(raw).toLowerCase() === 'true') return DRAINAGE_LABELS.ondrainage;
  if (raw === false || String(raw).toLowerCase() === 'false') return DRAINAGE_LABELS.offdrainage;
  return null;
}

// Hectares, trimmed: 3.690000057220459 -> "3.69", 0.5 -> "0.5", 1324.47 -> "1,324".
function formatHectares(value) {
  const number = Number(value);
  if (number >= 100) return Math.round(number).toLocaleString('en-IN');
  return number.toFixed(2).replace(/\.?0+$/, '');
}

function Row({ label, value }) {
  return (
    <div className="flex items-start justify-between gap-3 py-2" style={{ borderTop: `1px solid ${colorBorderSoft}` }}>
      <span className="text-[12px]" style={{ color: colorMuted }}>{label}</span>
      <span className="text-[12px] font-semibold text-right" style={{ color: colorInk }}>{value}</span>
    </div>
  );
}

function SectionHeading({ children }) {
  return (
    <div className="text-[11px] font-semibold uppercase tracking-wide mb-2" style={{ color: colorMuted }}>
      {children}
    </div>
  );
}

// Grouped (not nested/stacked) bars: each year gets 3 bars side by side —
// Kharif, Kharif+Rabi, Kharif+Rabi+Zaid — each plotted at its own height on a
// shared 0-100% scale, so a season held nothing (e.g. Zaid in 22-23) draws as
// a near-invisible sliver rather than disappearing into a stack.
export function SeasonGroupedBarChart({ rows }) {
  return (
    <div className="flex">
      <div className="flex flex-col justify-between text-[10px] pr-1.5 h-[140px] pb-5" style={{ color: colorMuted }}>
        <span>100%</span>
        <span>50%</span>
        <span>0%</span>
      </div>
      <div className="flex-1 flex items-end gap-2 h-[140px] border-l" style={{ borderColor: colorBorderSoft }}>
        {rows.map((r) => (
          <div key={r.suffix} className="flex-1 flex flex-col items-center">
            <div className="w-full flex items-end justify-center gap-[2px] h-[120px]">
              {[
                { value: r.k, color: colorSeasonKharif, label: 'Kharif' },
                { value: r.kr, color: colorSeasonRabi, label: 'Kharif + Rabi' },
                { value: r.krz, color: colorSeasonZaid, label: 'Kharif + Rabi + Zaid' },
              ].map((band) => (
                <div
                  key={band.label}
                  className="flex-1 rounded-t-sm"
                  style={{
                    height: `${isValid(band.value) ? Math.max(band.value > 0 ? 2 : 0, band.value) : 0}%`,
                    background: band.color,
                  }}
                  title={isValid(band.value) ? `${band.label}: ${band.value.toFixed(1)}%` : `${band.label}: no data`}
                />
              ))}
            </div>
            <span className="text-[10px] mt-1" style={{ color: colorMuted }}>{r.suffix.replace('-', '–')}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function LegendChip({ color, label }) {
  return (
    <span className="flex items-center gap-1 text-[10px]" style={{ color: colorMuted }}>
      <span className="w-2.5 h-2.5 rounded-sm flex-shrink-0" style={{ background: color }} />
      {label}
    </span>
  );
}

export default function WaterbodyTab({ waterbody, view = 'overview', onSelectView, analyzeScope, locationCode = null }) {
  const [seasonModalOpen, setSeasonModalOpen] = useState(false);
  const p = waterbody?.properties ?? {};
  const uid = p.UID ?? waterbody?.id;
  const dashboardUrl = waterbody?.dashboardUrl;

  useEffect(() => {
    setSeasonModalOpen(false);
  }, [uid]);
  // A waterbody can span several micro-watersheds, which the layer gives as a
  // pipe-joined list. MWS_UID is kept as a fallback for any record that still
  // carries the older single-value field.
  const mwsUids = present(p.MWS_UID) ? [String(p.MWS_UID).trim()] : parseList(p.mws_uid_list);

  // intersecting_villages is the structured one; the other two are the same
  // names already joined for display.
  const intersectingVillages = parseList(p.intersecting_villages);
  const villages = intersectingVillages.length
    ? intersectingVillages
    : parseList(p.covering_village_names || p.village_name);

  // waterbody_type_name is the waterbody's own name where the layer has one
  // ("Numbil Oraumil"); for most records it is "NA".
  const name = present(p.waterbody_type_name) ? String(p.waterbody_type_name).trim() : null;
  const typeLabel = present(p.waterbody_type) ? titleize(p.waterbody_type) : null;
  const basinLabel = present(p.basin) ? titleize(p.basin) : null;

  const sizeCategory = present(p.wbSizeCategory) ? humanize(p.wbSizeCategory) : null;
  const sizeBand = present(p.category_sq_m) ? `${String(p.category_sq_m).trim()} m²` : null;
  const sizeLabel = sizeCategory && sizeBand ? `${sizeCategory} · ${sizeBand}` : (sizeCategory || sizeBand);

  const position = positionLabel(p.wbCategory);
  const drainage = drainageFromFlag(p.on_drainage_line) ?? drainageLabel(p.wbDrainage);
  const streamOrder = isValid(p.max_stream_order) ? String(Number(p.max_stream_order)) : null;
  const catchment = isValid(p.max_catchment_area) ? `${formatHectares(p.max_catchment_area)} ha` : null;

  // k_YY/kr_YY/krz_YY are already 0-100 (e.g. k=93.33, kr=78.67, krz=2) — not
  // 0-1 shares, so no scaling. Each is the % of water still present going
  // into that season: k = end of Kharif, kr = end of Rabi, krz = end of Zaid,
  // each necessarily <= the one before it within the same agri year.
  const seasonRows = YEAR_SUFFIXES.map((suffix) => ({
    suffix,
    k: isValid(p[`k_${suffix}`]) ? Number(p[`k_${suffix}`]) : null,
    kr: isValid(p[`kr_${suffix}`]) ? Number(p[`kr_${suffix}`]) : null,
    krz: isValid(p[`krz_${suffix}`]) ? Number(p[`krz_${suffix}`]) : null,
  }));
  const hasSeasonRows = seasonRows.some((r) => r.k !== null || r.kr !== null || r.krz !== null);
  const zeroZaidYears = seasonRows.filter((r) => r.krz === 0).map((r) => r.suffix);
  const recentSeasonRows = seasonRows.slice(-4);

  if (view === 'analyze') {
    return (
      <div className="space-y-3.5">
        <ViewPills view={view} onSelectView={onSelectView} />
        <AnalyzePanel kind="waterbody" entityId={uid} scope={analyzeScope} />
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      <ViewPills view={view} onSelectView={onSelectView} />

      <div className="rounded-xl p-3.5 space-y-2.5" style={{ background: colorSurface, border: `1px solid ${colorBorder}` }}>
        <div className="flex items-center gap-2.5">
          <div className="w-11 h-11 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: '#E0F3F8' }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#1769A8" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M2 8c2-2 4-2 6 0s4 2 6 0 4-2 6 0M2 13c2-2 4-2 6 0s4 2 6 0 4-2 6 0M2 18c2-2 4-2 6 0s4 2 6 0 4-2 6 0" />
            </svg>
          </div>
          <div className="min-w-0">
            <div className="text-[13px] font-bold break-words" style={{ color: colorInk }}>{name || 'Waterbody'}</div>
            <div className="text-[11px] truncate break-words" style={{ color: colorMuted }}>
              {name && typeLabel ? `${typeLabel} · ${uid || '--'}` : (uid || '--')}
            </div>
          </div>
        </div>

        <div>
          {!name && typeLabel && <Row label="Type" value={typeLabel} />}
          {sizeLabel && <Row label="Size" value={sizeLabel} />}
          {position && <Row label="Position" value={position} />}
          {drainage && <Row label="Drainage" value={drainage} />}
          {streamOrder && <Row label="Stream order" value={streamOrder} />}
          {catchment && <Row label="Catchment area" value={catchment} />}
          {basinLabel && <Row label="Basin" value={basinLabel} />}
          {villages.length > 0 && villages.length <= SEARCH_THRESHOLD && (
            <Row label={villages.length === 1 ? 'Village' : 'Villages'} value={villages.join(', ')} />
          )}
        </div>

        {villages.length > SEARCH_THRESHOLD && (
          <div className="pt-2" style={{ borderTop: `1px solid ${colorBorderSoft}` }}>
            <div className="text-[11px] font-semibold uppercase tracking-wide mb-1.5" style={{ color: colorMuted }}>
              Villages · {villages.length}
            </div>
            <SearchableList
              items={villages}
              total={villages.length}
              getLabel={(v) => v}
              itemKey={(v) => v}
              maxHeight={180}
              searchPlaceholder={`Find among ${villages.length} villages`}
              renderRow={(v, segments) => (
                <div className="py-1 text-[12px]" style={{ color: colorInk }}>
                  {segments.map((s, i) => (
                    <span
                      key={i}
                      style={s.match ? { background: colorPrimaryLight, fontWeight: 700 } : undefined}
                    >
                      {s.text}
                    </span>
                  ))}
                </div>
              )}
            />
          </div>
        )}

        {dashboardUrl && (
          <button
            type="button"
            onClick={() => window.open(dashboardUrl, '_blank')}
            className="w-full flex items-center justify-center gap-2 py-2 rounded-lg text-[12px] font-semibold"
            style={{ border: `1px solid ${colorBorder}`, color: colorPrimaryHover }}
          >
            <ExternalLink size={14} />
            View Waterbody Profile
          </button>
        )}
      </div>

      {hasSeasonRows && (
        <section>
          <SectionHeading>Seasonal water availability</SectionHeading>
          <div className="rounded-xl p-3.5" style={{ background: colorSurface, border: `1px solid ${colorBorder}` }}>
            <div className="flex items-start justify-between gap-3 mb-2.5">
              <p className="text-[12px]" style={{ color: colorMuted }}>
                Percentage of water availability · {recentSeasonRows[0].suffix.replace('-', '–')} to {recentSeasonRows[recentSeasonRows.length - 1].suffix.replace('-', '–')}
              </p>
              <button
                type="button"
                onClick={() => setSeasonModalOpen(true)}
                aria-label="Open all years of seasonal water availability"
                className="w-[28px] h-[28px] rounded-lg flex items-center justify-center hover:bg-gray-50 flex-shrink-0"
                style={{ border: `1px solid ${colorBorder}`, color: colorInk }}
              >
                <ExpandIcon size={13} />
              </button>
            </div>
            <div className="flex items-center gap-4 mb-2.5 flex-wrap">
              <LegendChip color={colorSeasonKharif} label="Kharif" />
              <LegendChip color={colorSeasonRabi} label="Kharif + Rabi" />
              <LegendChip color={colorSeasonZaid} label="Kharif + Rabi + Zaid" />
            </div>

            <SeasonGroupedBarChart rows={recentSeasonRows} />

            <p className="text-[11px] mt-2.5 pt-2.5 leading-snug" style={{ color: colorMuted, borderTop: `1px solid ${colorBorderSoft}` }}>
              Each bar is the share of water available through that season group, so Kharif + Rabi + Zaid can never exceed Kharif + Rabi.
              {zeroZaidYears.length > 0 && ` Held nothing through Zaid in ${zeroZaidYears.join(', ')}.`}
            </p>
          </div>
        </section>
      )}

      <WaterbodySeasonModal
        open={seasonModalOpen}
        onClose={() => setSeasonModalOpen(false)}
        rows={seasonRows}
        uid={uid}
        zeroZaidYears={zeroZaidYears}
      />

      {locationCode && <LocationCodeBadge {...locationCode} />}

      {mwsUids.length > 0 && mwsUids.length <= SEARCH_THRESHOLD && (
        <p className="text-[11px] px-1" style={{ color: colorMuted }}>
          In micro-watershed{mwsUids.length === 1 ? '' : 's'} {mwsUids.join(', ')}.
        </p>
      )}

      {mwsUids.length > SEARCH_THRESHOLD && (
        <section className="rounded-xl p-3.5" style={{ background: colorSurface, border: `1px solid ${colorBorder}` }}>
          <SectionHeading>Micro-watersheds · {mwsUids.length}</SectionHeading>
          <SearchableList
            items={mwsUids}
            total={mwsUids.length}
            getLabel={(id) => String(id)}
            itemKey={(id) => String(id)}
            maxHeight={160}
            searchPlaceholder={`Find among ${mwsUids.length} micro-watersheds`}
            renderRow={(id, segments) => (
              <div className="py-1 text-[12px] font-medium" style={{ color: colorInk }}>
                {segments.map((s, i) => (
                  <span
                    key={i}
                    style={s.match ? { background: colorPrimaryLight, fontWeight: 700 } : undefined}
                  >
                    {s.text}
                  </span>
                ))}
              </div>
            )}
          />
        </section>
      )}
    </div>
  );
}
