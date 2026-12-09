import { ChevronDown } from 'lucide-react';
import {
  colorMuted, colorBorder, colorBorderSoft, colorSurface, colorTrack,
  colorPrimary, colorPrimaryHover, colorPrimaryLight, colorBad,
} from '../sidebarTokens';

// Shared look for the Analyze panel. Bands say how sure SEFT is, so they use
// the brand ramp (sureness, not good/bad); severity says how bad it is, so it
// uses the warning ramp.
const BANDS = {
  confirmed: { label: 'Confirmed', bg: colorPrimaryHover, fg: '#FFFFFF' },
  likely: { label: 'Likely', bg: colorPrimaryLight, fg: colorPrimaryHover },
  uncertain: { label: 'Uncertain', bg: colorTrack, fg: colorMuted },
  unlikely: { label: 'Unlikely', bg: colorTrack, fg: colorMuted },
};

const SEVERITIES = {
  severe: { bg: '#FEE2E2', fg: colorBad },
  high: { bg: '#FEE2E2', fg: colorBad },
  moderate: { bg: '#FEF3C7', fg: '#92400E' },
  mild: { bg: '#DBEAFE', fg: '#0052B7' },
  low: { bg: '#DBEAFE', fg: '#0052B7' },
};

export function Section({ title, count, action, children, tone }) {
  return (
    <section className="rounded-xl p-3.5" style={{ background: tone || colorSurface, border: `1px solid ${colorBorder}` }}>
      {(title || action) && (
        <div className="flex items-center justify-between gap-2 mb-2">
          <h3 className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: colorMuted }}>
            {title}{count !== undefined && <span> · {count}</span>}
          </h3>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function BandPill({ band }) {
  const key = String(band || '').toLowerCase();
  const style = BANDS[key];
  if (!style) return null;
  return (
    <span className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded-full flex-shrink-0" style={{ background: style.bg, color: style.fg }}>
      {style.label}
    </span>
  );
}

export function SeverityPill({ severity }) {
  if (!severity) return null;
  const style = SEVERITIES[String(severity).toLowerCase()] || { bg: colorTrack, fg: colorMuted };
  return (
    <span className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded-full flex-shrink-0" style={{ background: style.bg, color: style.fg }}>
      {severity}
    </span>
  );
}

const VIEWS = [
  { key: 'overview', label: 'Overview' },
  { key: 'analyze', label: 'Analyze' },
];

// The Overview / Analyze switch at the top of a tab.
export function ViewPills({ view, onSelectView }) {
  return (
    <div className="flex gap-1 p-1 rounded-full" style={{ background: colorTrack }}>
      {VIEWS.map((item) => {
        const active = view === item.key;
        return (
          <button
            key={item.key}
            type="button"
            onClick={() => onSelectView(item.key)}
            className="flex-1 text-[12px] font-semibold py-1.5 rounded-full"
            style={active
              ? { background: colorSurface, color: colorPrimaryHover, boxShadow: '0 1px 2px rgba(51, 46, 74, 0.08)' }
              : { color: colorMuted }}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

export function Collapsible({ header, open, onToggle, children, highlight }) {
  return (
    <div
      className="rounded-lg overflow-hidden"
      style={{ border: `1px solid ${highlight ? colorPrimary : colorBorderSoft}`, background: colorSurface }}
    >
      <button type="button" onClick={onToggle} className="w-full flex items-center gap-2 p-2.5 text-left">
        <span className="flex-1 min-w-0">{header}</span>
        <ChevronDown
          size={14}
          style={{ color: colorMuted, transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 120ms' }}
          aria-hidden="true"
        />
      </button>
      {open && <div className="px-2.5 pb-2.5 space-y-2">{children}</div>}
    </div>
  );
}

export function MiniLabel({ children }) {
  return (
    <div className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: colorMuted }}>{children}</div>
  );
}

export function PrimaryButton({ onClick, disabled, children, icon: Icon }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg text-[13px] font-semibold"
      style={{
        background: disabled ? colorTrack : colorPrimaryHover,
        color: disabled ? colorMuted : '#FFFFFF',
        cursor: disabled ? 'not-allowed' : 'pointer',
      }}
    >
      {Icon && <Icon size={15} />}
      {children}
    </button>
  );
}

export function GhostButton({ onClick, disabled, children, icon: Icon }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[12px] font-semibold"
      style={{ border: `1px solid ${colorBorder}`, color: disabled ? colorMuted : colorPrimaryHover }}
    >
      {Icon && <Icon size={13} />}
      {children}
    </button>
  );
}
