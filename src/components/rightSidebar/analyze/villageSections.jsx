import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Section, Collapsible, MiniLabel } from './analyzeUi';
import {
  colorInk, colorMuted, colorBorderSoft, colorSurface, colorTrack,
  colorPrimary, colorPrimaryHover, colorPrimaryLight, colorBad,
} from '../sidebarTokens';

// A village session carries no patterns, questions, interventions or schemes:
// everything it reports lives under analysis.village. Mission Antyodaya rates
// each development theme low/medium/high, and the stresses come from the
// micro-watersheds the village spans rather than from the village itself.

const RATINGS = {
  low: { label: 'Low', bg: '#FEE2E2', fg: colorBad },
  medium: { label: 'Medium', bg: '#FEF3C7', fg: '#92400E' },
  high: { label: 'High', bg: '#DBEAFE', fg: '#0052B7' },
};

const LIVESTOCK_LABELS = {
  cattle_total: 'Cattle',
  buffalo_total: 'Buffalo',
  sheep_total: 'Sheep',
  goat_total: 'Goats',
  pig_total: 'Pigs',
};

function RatingPill({ rating }) {
  const style = RATINGS[String(rating || '').toLowerCase()];
  if (!style) return null;
  return (
    <span className="text-[9px] font-semibold uppercase px-1.5 py-0.5 rounded-full flex-shrink-0" style={{ background: style.bg, color: style.fg }}>
      {style.label}
    </span>
  );
}

function groupRatingSummary(themes) {
  const low = themes.filter((theme) => theme.rating === 'low').length;
  if (!themes.length) return null;
  return low === 0 ? 'Nothing rated low' : `${low} of ${themes.length} rated low`;
}

export function VillageDevelopmentSection({ development }) {
  const [openGroup, setOpenGroup] = useState(null);
  const groups = development?.groups || [];
  const gaps = development?.gaps || [];

  if (!groups.length && !gaps.length) return null;

  return (
    <Section title="Development" count={development?.n_themes}>
      <p className="text-[12px] mb-2.5" style={{ color: colorMuted }}>
        Mission Antyodaya's ratings for this village.
        {gaps.length > 0 && ` ${gaps.length} of ${development?.n_themes ?? groups.reduce((n, g) => n + g.themes.length, 0)} themes are rated low.`}
      </p>

      {gaps.length > 0 && (
        <div className="rounded-lg p-2.5 mb-2.5 space-y-1.5" style={{ background: '#FEE2E2' }}>
          <MiniLabel>Rated low</MiniLabel>
          <div className="flex flex-wrap gap-1.5">
            {gaps.map((gap) => (
              <span key={gap} className="text-[10px] px-2 py-1 rounded-full" style={{ background: colorSurface, color: colorBad }}>
                {gap}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-2">
        {groups.map((group) => (
          <Collapsible
            key={group.label}
            open={openGroup === group.label}
            onToggle={() => setOpenGroup(openGroup === group.label ? null : group.label)}
            header={
              <span className="block min-w-0">
                <span className="text-[12px] font-semibold" style={{ color: colorInk }}>{group.label}</span>
                <span className="block text-[11px]" style={{ color: colorMuted }}>{groupRatingSummary(group.themes)}</span>
              </span>
            }
          >
            <div className="space-y-1">
              {group.themes.map((theme) => (
                <div
                  key={theme.id}
                  className="flex items-center justify-between gap-2 py-1"
                  style={{ borderBottom: `1px solid ${colorBorderSoft}` }}
                >
                  <span className="text-[11px] min-w-0" style={{ color: colorInk }}>{theme.label}</span>
                  <RatingPill rating={theme.rating} />
                </div>
              ))}
            </div>
          </Collapsible>
        ))}
      </div>
    </Section>
  );
}

export function VillageHouseholdsSection({ development, livestock }) {
  const households = development?.households || [];
  const animals = Object.entries(LIVESTOCK_LABELS)
    .map(([key, label]) => ({ label, value: Number(livestock?.[key] ?? 0) }))
    .filter((animal) => animal.value > 0);

  if (!households.length && !animals.length) return null;

  return (
    <Section title="Households">
      {households.length > 0 && (
        <div className="space-y-1.5">
          {households.map((row) => (
            <div key={row.label}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[11px] min-w-0" style={{ color: colorInk }}>{row.label}</span>
                <span className="text-[11px] font-semibold flex-shrink-0" style={{ color: colorInk }}>
                  {row.value != null ? Number(row.value) : '--'}
                  {row.share != null && (
                    <span style={{ color: colorMuted }}> · {Math.round(Number(row.share) * 100)}%</span>
                  )}
                </span>
              </div>
              {row.share != null && (
                <div className="h-1 rounded-full mt-1 overflow-hidden" style={{ background: colorTrack }}>
                  <div className="h-full rounded-full" style={{ width: `${Math.min(100, Math.max(0, Number(row.share) * 100))}%`, background: colorPrimary }} />
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {animals.length > 0 && (
        <div className="mt-2.5 space-y-1">
          <MiniLabel>Livestock</MiniLabel>
          <div className="flex flex-wrap gap-1.5">
            {animals.map((animal) => (
              <span key={animal.label} className="text-[10px] px-2 py-1 rounded-full" style={{ background: colorBorderSoft, color: colorInk }}>
                {animal.label} · {animal.value}
              </span>
            ))}
          </div>
        </div>
      )}
    </Section>
  );
}

export function VillageAccessSection({ development }) {
  const access = development?.access || [];
  if (!access.length) return null;
  const farCount = access.filter((service) => service.far).length;

  return (
    <Section title="Distance to services" count={access.length}>
      <p className="text-[12px] mb-2.5" style={{ color: colorMuted }}>
        {farCount === 0
          ? 'Everything checked is within reach.'
          : `${farCount} of ${access.length} are further away than they should be.`}
      </p>
      <div className="space-y-1">
        {access.map((service) => (
          <div
            key={service.label}
            className="flex items-baseline justify-between gap-2 py-1"
            style={{ borderBottom: `1px solid ${colorBorderSoft}` }}
          >
            <span className="text-[11px] min-w-0" style={{ color: colorInk }}>{service.label}</span>
            <span className="text-[11px] font-semibold flex-shrink-0" style={{ color: service.far ? colorBad : colorInk }}>
              {service.km != null ? `${Number(service.km).toFixed(1)} km` : '--'}
              {service.far && service.limit_km != null && (
                <span style={{ color: colorMuted, fontWeight: 400 }}> · over {Number(service.limit_km)} km</span>
              )}
            </span>
          </div>
        ))}
      </div>
    </Section>
  );
}

export function VillageMicrowatershedsSection({ villageMws = [] }) {
  const [openUid, setOpenUid] = useState(null);
  if (!villageMws.length) return null;

  // Every stress triggered in any of them, with how many it covers — the
  // village's own stresses are not reported, these are.
  const stressCounts = new Map();
  villageMws.forEach((mws) => {
    (mws.triggered_stresses || []).forEach((stress) => {
      const entry = stressCounts.get(stress.id) || { label: stress.label, count: 0 };
      entry.count += 1;
      stressCounts.set(stress.id, entry);
    });
  });
  const stresses = [...stressCounts.values()].sort((a, b) => b.count - a.count);

  return (
    <Section title="Micro-watersheds it spans" count={villageMws.length}>
      {stresses.length > 0 && (
        <div className="rounded-lg p-2.5 mb-2.5 space-y-1.5" style={{ background: colorPrimaryLight }}>
          <MiniLabel>Stresses flagged across them</MiniLabel>
          {stresses.map((stress) => (
            <p key={stress.label} className="text-[11px]" style={{ color: colorInk }}>
              <span className="font-semibold">{stress.label}</span>
              <span style={{ color: colorMuted }}> · in {stress.count} of {villageMws.length}</span>
            </p>
          ))}
        </div>
      )}

      <div className="space-y-2">
        {villageMws.map((mws) => (
          <Collapsible
            key={mws.uid}
            open={openUid === mws.uid}
            onToggle={() => setOpenUid(openUid === mws.uid ? null : mws.uid)}
            header={
              <span className="block min-w-0">
                <span className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[12px] font-semibold" style={{ color: colorInk }}>{mws.uid}</span>
                  {mws.largest && (
                    <span className="text-[9px] font-semibold uppercase px-1.5 rounded-full" style={{ background: colorPrimaryHover, color: '#FFFFFF' }}>
                      Most of the village
                    </span>
                  )}
                </span>
                <span className="block text-[11px]" style={{ color: colorMuted }}>
                  {mws.share != null && `${Math.round(Number(mws.share) * 100)}% of the village`}
                  {mws.area_ha != null && ` · ${Number(mws.area_ha).toFixed(0)} ha`}
                </span>
              </span>
            }
          >
            {mws.error ? (
              <div className="flex items-start gap-1.5 text-[11px] rounded-md p-2" style={{ background: '#FEF3C7', color: '#92400E' }}>
                <AlertTriangle size={12} className="flex-shrink-0 mt-0.5" aria-hidden="true" />
                <span>{mws.error}</span>
              </div>
            ) : (
              <>
                {mws.intro_note && (
                  <p className="text-[11px]" style={{ color: colorInk, lineHeight: 1.5 }}>{mws.intro_note}</p>
                )}
                {(mws.triggered_stresses || []).length > 0 && (
                  <div className="space-y-1">
                    <MiniLabel>Stresses here</MiniLabel>
                    <div className="flex flex-wrap gap-1.5">
                      {mws.triggered_stresses.map((stress) => (
                        <span key={stress.id} className="text-[10px] px-2 py-1 rounded-full" style={{ background: colorTrack, color: colorInk }}>
                          {stress.label}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </Collapsible>
        ))}
      </div>
    </Section>
  );
}

export default function VillageSections({ village }) {
  if (!village) return null;
  return (
    <>
      <VillageMicrowatershedsSection villageMws={village.mws} />
      <VillageDevelopmentSection development={village.development} />
      <VillageAccessSection development={village.development} />
      <VillageHouseholdsSection development={village.development} livestock={village.livestock} />
    </>
  );
}
