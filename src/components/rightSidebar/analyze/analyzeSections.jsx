import { useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, Sparkles } from 'lucide-react';
import Markdown from './Markdown';
import { Section, BandPill, SeverityPill, Collapsible, MiniLabel, PrimaryButton } from './analyzeUi';
import {
  colorInk, colorMuted, colorBorderSoft, colorSurface, colorTrack,
  colorPrimary, colorPrimaryHover, colorPrimaryLight, colorBad,
} from '../sidebarTokens';

const CONTEXT_LABELS = {
  rainfall: 'Rainfall',
  aquifer: 'Aquifer',
  terrain: 'Terrain',
  gw_category: 'Groundwater',
  canal: 'Canal',
  cropping: 'Cropping',
};

const INITIAL_VISIBLE = 4;

function byId(items) {
  return new Map((items || []).map((item) => [item.id, item]));
}

function ShowMore({ hidden, expanded, onToggle, noun }) {
  if (hidden <= 0) return null;
  return (
    <button type="button" onClick={onToggle} className="text-[12px] font-semibold" style={{ color: colorPrimaryHover }}>
      {expanded ? 'Show fewer' : `Show the other ${hidden} ${noun}`}
    </button>
  );
}

function Caution({ text }) {
  if (!text) return null;
  return (
    <div className="flex items-start gap-1.5 text-[11px] rounded-md p-2" style={{ background: '#FEF3C7', color: '#92400E' }}>
      <AlertTriangle size={12} className="flex-shrink-0 mt-0.5" aria-hidden="true" />
      <span>{text}</span>
    </div>
  );
}

function NameList({ label, names }) {
  if (!names.length) return null;
  return (
    <div className="space-y-1">
      <MiniLabel>{label}</MiniLabel>
      <ul className="space-y-0.5">
        {names.map((name) => (
          <li key={name} className="text-[11px] flex items-start gap-1.5" style={{ color: colorInk }}>
            <span aria-hidden="true" style={{ color: colorPrimary }}>•</span>
            <span>{name}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Waterbody roles arrive 0-1 per role and are mostly zero; only the ones that
// carry weight are worth showing.
const ROLE_LABELS = {
  role_irrigation: 'Irrigation',
  role_drought_protection: 'Drought protection',
  role_fishery: 'Fishery',
  role_livestock: 'Livestock',
  role_recharge_domestic: 'Recharge and domestic use',
};

function StatRow({ stats }) {
  const shown = stats.filter((stat) => stat.value);
  if (!shown.length) return null;
  return (
    <div className="flex gap-2 mb-2.5">
      {shown.map((stat) => (
        <div key={stat.label} className="flex-1 min-w-0 rounded-lg px-2.5 py-2" style={{ background: colorTrack }}>
          <div className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: colorMuted }}>{stat.label}</div>
          <div className="text-[13px] font-bold truncate" style={{ color: colorInk }}>{stat.value}</div>
        </div>
      ))}
    </div>
  );
}

function entityStats(analysis) {
  if (analysis.mws) {
    const { area_km2, n_villages } = analysis.mws;
    return [
      { label: 'Area', value: area_km2 != null ? `${Number(area_km2).toFixed(1)} km²` : null },
      { label: 'Villages', value: n_villages != null ? String(n_villages) : null },
    ];
  }
  if (analysis.waterbody) {
    const { area_ha, status, villages } = analysis.waterbody;
    return [
      { label: 'Area', value: area_ha != null ? `${Number(area_ha).toFixed(2)} ha` : null },
      { label: 'Holds water', value: status || null },
      { label: 'Village', value: villages?.length ? villages.join(', ') : null },
    ];
  }
  if (analysis.village) {
    const { area_ha, population, literacy_rate } = analysis.village;
    return [
      { label: 'Area', value: area_ha != null ? `${Number(area_ha).toFixed(0)} ha` : null },
      { label: 'People', value: population != null ? Number(population).toLocaleString('en-IN') : null },
      { label: 'Literacy', value: literacy_rate != null ? `${Math.round(Number(literacy_rate))}%` : null },
    ];
  }
  return [];
}

export function PlaceSummary({ analysis }) {
  const waterbody = analysis.waterbody;
  const context = analysis.context || {};
  const contextKeys = Object.keys(CONTEXT_LABELS).filter((key) => context[key]);
  const roles = Object.entries(waterbody?.roles || {})
    .filter(([, weight]) => Number(weight) > 0)
    .sort((a, b) => b[1] - a[1]);

  return (
    <Section title="What the rules were run on">
      {waterbody?.type_label && (
        <div className="flex items-baseline gap-1.5 flex-wrap mb-1.5">
          <span className="text-[13px] font-bold" style={{ color: colorInk }}>{waterbody.type_label}</span>
          {waterbody.home_mws && (
            <span className="text-[11px]" style={{ color: colorMuted }}>in micro-watershed {waterbody.home_mws}</span>
          )}
        </div>
      )}

      {analysis.intro_note && (
        <p className="text-[12px] mb-2.5" style={{ color: colorInk, lineHeight: 1.55 }}>{analysis.intro_note}</p>
      )}

      <StatRow stats={entityStats(analysis)} />

      {waterbody?.type_description && (
        <p className="text-[11px] mb-2.5" style={{ color: colorMuted }}>{waterbody.type_description}</p>
      )}

      {roles.length > 0 && (
        <div className="mb-2.5 space-y-1">
          <MiniLabel>What its water is used for</MiniLabel>
          <div className="flex flex-wrap gap-1.5">
            {roles.map(([role, weight]) => (
              <span key={role} className="text-[10px] px-2 py-1 rounded-full" style={{ background: colorBorderSoft, color: colorInk }}>
                {ROLE_LABELS[role] || role} · {Math.round(Number(weight) * 100)}%
              </span>
            ))}
          </div>
        </div>
      )}

      {contextKeys.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {contextKeys.map((key) => (
            <span key={key} className="text-[10px] px-2 py-1 rounded-full" style={{ background: colorBorderSoft, color: colorInk }}>
              <span style={{ color: colorMuted }}>{CONTEXT_LABELS[key]}: </span>{context[key]}
            </span>
          ))}
        </div>
      )}
    </Section>
  );
}

function PatternCard({ pattern, interventions, schemes, changed }) {
  return (
    <div className="rounded-lg p-2.5 space-y-2" style={{ background: colorTrack }}>
      <div className="flex items-center gap-1.5 flex-wrap">
        <span className="text-[12px] font-semibold" style={{ color: colorInk }}>{pattern.label}</span>
        <SeverityPill severity={pattern.severity} />
        <BandPill band={pattern.band} />
        {changed && (
          <span className="text-[9px] font-semibold uppercase px-1.5 rounded-full" style={{ background: colorPrimaryLight, color: colorPrimaryHover }}>
            Updated
          </span>
        )}
      </div>
      {pattern.public_note && (
        <p className="text-[11px]" style={{ color: colorInk, lineHeight: 1.5 }}>{pattern.public_note}</p>
      )}
      <NameList
        label="What helps"
        names={(pattern.intervention_ids || []).map((id) => interventions.get(id)?.name).filter(Boolean)}
      />
      <NameList
        label="Relevant schemes"
        names={(pattern.scheme_ids || []).map((id) => schemes.get(id)?.name).filter(Boolean)}
      />
    </div>
  );
}

function NotFoundNote({ patterns }) {
  if (!patterns.length) return null;
  return (
    <p className="text-[11px]" style={{ color: colorMuted }}>
      {patterns.length} further {patterns.length === 1 ? 'check was' : 'checks were'} run and not found: {patterns.map((p) => p.label).join(', ')}.
    </p>
  );
}

export function StressesSection({ analysis, changedPatternIds, highlightPatternIds }) {
  const [openId, setOpenId] = useState(null);
  const patterns = byId(analysis.patterns);
  const interventions = byId(analysis.interventions);
  const schemes = byId(analysis.schemes);

  const groups = useMemo(
    () => [...(analysis.stress_groups || [])].sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0)),
    [analysis.stress_groups],
  );

  // Waterbodies come back with no stress groups at all — their patterns are a
  // flat list — so those are shown directly rather than inside an accordion.
  if (!groups.length) {
    const all = analysis.patterns || [];
    const triggered = all.filter((pattern) => pattern.status === 'triggered');
    const others = all.filter((pattern) => pattern.status !== 'triggered');

    return (
      <Section title="Observed stresses" count={triggered.length || undefined}>
        {triggered.length === 0 ? (
          <p className="text-[12px] mb-2" style={{ color: colorMuted }}>
            The rules found no stress here. Answering the questions below can still change that.
          </p>
        ) : (
          <div className="space-y-2 mb-2">
            {triggered.map((pattern) => (
              <PatternCard
                key={pattern.id}
                pattern={pattern}
                interventions={interventions}
                schemes={schemes}
                changed={changedPatternIds?.has(pattern.id)}
              />
            ))}
          </div>
        )}
        <NotFoundNote patterns={others} />
      </Section>
    );
  }

  return (
    <Section title="Observed stresses" count={groups.length}>
      <div className="space-y-2">
        {groups.map((group) => {
          const groupPatterns = (group.pattern_ids || []).map((id) => patterns.get(id)).filter(Boolean);
          const triggered = groupPatterns.filter((p) => p.status === 'triggered');
          const others = groupPatterns.filter((p) => p.status !== 'triggered');
          const changed = (group.pattern_ids || []).some((id) => changedPatternIds?.has(id));
          const highlighted = (group.pattern_ids || []).some((id) => highlightPatternIds?.has(id));

          return (
            <Collapsible
              key={group.id}
              open={openId === group.id}
              onToggle={() => setOpenId(openId === group.id ? null : group.id)}
              highlight={highlighted}
              header={
                <span className="block min-w-0">
                  <span className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[12px] font-bold" style={{ color: colorInk }}>{group.label}</span>
                    <BandPill band={group.band} />
                    {changed && (
                      <span className="text-[9px] font-semibold uppercase px-1.5 rounded-full" style={{ background: colorPrimaryLight, color: colorPrimaryHover }}>
                        Updated
                      </span>
                    )}
                  </span>
                  <span className="block text-[11px]" style={{ color: colorMuted }}>
                    {triggered.length} of {groupPatterns.length} checks triggered
                  </span>
                </span>
              }
            >
              {triggered.map((pattern) => (
                <PatternCard
                  key={pattern.id}
                  pattern={pattern}
                  interventions={interventions}
                  schemes={schemes}
                  changed={changedPatternIds?.has(pattern.id)}
                />
              ))}

              <NotFoundNote patterns={others} />
            </Collapsible>
          );
        })}
      </div>
    </Section>
  );
}

export function QuestionsSection({ analysis, changed, pending, error, includeLlmOpinion, onSubmit }) {
  const questions = useMemo(() => analysis.questions || [], [analysis.questions]);
  const [selections, setSelections] = useState({});
  const [showAll, setShowAll] = useState(false);

  const patterns = byId(analysis.patterns);
  const answeredCount = questions.filter((q) => q.answered_option_id).length;
  const pendingAnswers = useMemo(
    () => Object.fromEntries(
      Object.entries(selections).filter(([id, option]) => {
        const question = questions.find((q) => q.id === id);
        return question && option && question.answered_option_id !== option;
      }),
    ),
    [selections, questions],
  );
  const pendingCount = Object.keys(pendingAnswers).length;

  if (!questions.length) return null;

  const mustAsk = questions.filter((q) => q.priority === 'must');
  const visible = showAll || mustAsk.length === 0 ? questions : mustAsk;
  const hidden = questions.length - visible.length;
  // A waterbody's "type" answers can change what it is, and so the rest of the
  // list (API.md §3.3).
  const hasTypeQuestions = questions.some((q) => q.kind === 'type');

  return (
    <Section title="Questions" count={questions.length}>
      <p className="text-[12px] mb-2.5" style={{ color: colorMuted }}>
        Answered {answeredCount} of {questions.length}. What you know about this place sharpens the result — the rules are run again with your answers.
        {hasTypeQuestions && ' Saying what this waterbody is can change the rest of the list, so new questions may appear.'}
      </p>

      <div className="space-y-2.5">
        {visible.map((question) => {
          const chosen = selections[question.id] ?? question.answered_option_id ?? null;
          return (
            <fieldset key={question.id} className="rounded-lg p-2.5" style={{ border: `1px solid ${colorBorderSoft}`, background: colorSurface }}>
              <legend className="text-[12px] font-semibold px-1" style={{ color: colorInk }}>
                {question.text}
                {question.priority === 'must' && (
                  <span className="ml-1.5 text-[9px] font-semibold uppercase px-1.5 rounded-full align-middle" style={{ background: colorPrimaryLight, color: colorPrimaryHover }}>
                    Key
                  </span>
                )}
              </legend>
              <div className="space-y-1 mt-1.5">
                {question.options.map((option) => (
                  <label key={option.id} className="flex items-start gap-2 text-[12px] cursor-pointer" style={{ color: colorInk }}>
                    <input
                      type="radio"
                      name={question.id}
                      value={option.id}
                      checked={chosen === option.id}
                      disabled={pending}
                      onChange={() => setSelections((prev) => ({ ...prev, [question.id]: option.id }))}
                      className="mt-0.5 flex-shrink-0"
                      style={{ accentColor: colorPrimaryHover }}
                    />
                    <span>{option.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          );
        })}
      </div>

      {hidden > 0 && (
        <div className="mt-2">
          <ShowMore hidden={hidden} expanded={showAll} onToggle={() => setShowAll(!showAll)} noun="questions" />
        </div>
      )}

      <div className="mt-3 space-y-2">
        <PrimaryButton
          onClick={() => onSubmit(pendingAnswers)}
          disabled={pending || pendingCount === 0}
          icon={pending ? undefined : ArrowRight}
        >
          {pending
            ? 'Running the rules again…'
            : pendingCount === 0 ? 'Pick an answer to re-run' : `Submit ${pendingCount} ${pendingCount === 1 ? 'answer' : 'answers'} and re-run`}
        </PrimaryButton>

        {pending && includeLlmOpinion && (
          <p className="text-[11px]" style={{ color: colorMuted }}>
            The AI opinion is being rewritten too, so this takes up to a minute.
          </p>
        )}

        {error && (
          <p className="text-[11px]" style={{ color: colorBad }}>{error}</p>
        )}

        {!pending && changed?.length > 0 && (
          <div className="rounded-lg p-2.5 space-y-1" style={{ background: colorPrimaryLight }}>
            <MiniLabel>What your answers changed</MiniLabel>
            {changed.map((change) => (
              <p key={change.pattern_id} className="text-[11px]" style={{ color: colorInk }}>
                <span className="font-semibold">{patterns.get(change.pattern_id)?.label || change.pattern_id}</span>
                {': '}
                {change.status_before} → {change.status_after}
                {change.band_after !== 'none' && ` (${change.band_after})`}
              </p>
            ))}
          </div>
        )}
      </div>
    </Section>
  );
}

export function InterventionsSection({ analysis }) {
  const [suitedOnly, setSuitedOnly] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [openId, setOpenId] = useState(null);

  const all = analysis.interventions || [];
  const schemes = byId(analysis.schemes);
  const suited = all.filter((item) => item.fit === 'suited');
  const list = suitedOnly ? suited : all;
  const visible = expanded ? list : list.slice(0, INITIAL_VISIBLE);

  if (!all.length) return null;

  return (
    <Section
      title="What can be done"
      count={list.length}
      action={
        <button
          type="button"
          onClick={() => { setSuitedOnly(!suitedOnly); setExpanded(false); }}
          className="text-[12px] font-semibold"
          style={{ color: colorPrimaryHover }}
        >
          {suitedOnly ? `Show all ${all.length}` : `Suited only (${suited.length})`}
        </button>
      }
    >
      <div className="space-y-2">
        {visible.map((item) => (
          <Collapsible
            key={item.id}
            open={openId === item.id}
            onToggle={() => setOpenId(openId === item.id ? null : item.id)}
            header={
              <span className="min-w-0 block">
                <span className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[12px] font-semibold" style={{ color: colorInk }}>{item.name}</span>
                  <span
                    className="text-[9px] font-semibold uppercase px-1.5 rounded-full"
                    style={item.fit === 'suited'
                      ? { background: colorPrimaryHover, color: '#FFFFFF' }
                      : { background: colorTrack, color: colorMuted }}
                  >
                    {item.fit}
                  </span>
                </span>
                <span className="block text-[11px]" style={{ color: colorMuted }}>{item.category}{item.where ? ` · ${item.where}` : ''}</span>
              </span>
            }
          >
            <p className="text-[11px]" style={{ color: colorInk, lineHeight: 1.5 }}>{item.what}</p>
            <Caution text={item.caution} />
            <NameList
              label="Can be funded by"
              names={(item.scheme_ids || []).map((id) => schemes.get(id)?.name).filter(Boolean)}
            />
          </Collapsible>
        ))}
      </div>

      <div className="mt-2">
        <ShowMore hidden={list.length - visible.length} expanded={expanded} onToggle={() => setExpanded(!expanded)} noun="options" />
      </div>
    </Section>
  );
}

export function SchemesSection({ analysis }) {
  const [expanded, setExpanded] = useState(false);
  const all = analysis.schemes || [];
  const visible = expanded ? all : all.slice(0, INITIAL_VISIBLE);

  if (!all.length) return null;

  return (
    <Section title="Schemes that match" count={all.length}>
      <div className="space-y-2">
        {visible.map((scheme) => (
          <div key={scheme.id} className="rounded-lg p-2.5 space-y-1.5" style={{ border: `1px solid ${colorBorderSoft}` }}>
            <div className="flex items-start gap-2">
              <span className="text-[12px] font-semibold flex-1" style={{ color: colorInk }}>{scheme.name}</span>
              {scheme.level && (
                <span className="text-[9px] font-semibold uppercase px-1.5 py-0.5 rounded-full flex-shrink-0" style={{ background: colorBorderSoft, color: colorInk }}>
                  {scheme.level}
                </span>
              )}
            </div>
            {scheme.status && <p className="text-[11px]" style={{ color: colorMuted }}>{scheme.status}</p>}
            <Caution text={scheme.caution} />
          </div>
        ))}
      </div>

      <div className="mt-2">
        <ShowMore hidden={all.length - visible.length} expanded={expanded} onToggle={() => setExpanded(!expanded)} noun="schemes" />
      </div>
    </Section>
  );
}

export function LlmOpinionSection({ analysis }) {
  const [openKey, setOpenKey] = useState('seft_review');
  const opinion = analysis.llm_opinion;

  if (analysis.llm_opinion_error) {
    return (
      <Section title="LLM opinion">
        <p className="text-[12px]" style={{ color: colorBad }}>{analysis.llm_opinion_error}</p>
        <p className="text-[11px] mt-1" style={{ color: colorMuted }}>
          The rules above ran fine. Answering a question re-runs the opinion as well, so it may succeed then.
        </p>
      </Section>
    );
  }

  if (!opinion) return null;

  const blocks = [
    { key: 'seft_review', title: 'Does the AI agree with the rules?', text: opinion.seft_review },
    { key: 'independent_assessment', title: "The AI's own reading of the data", text: opinion.independent_assessment },
  ].filter((block) => block.text);

  return (
    <Section title="LLM opinion">
      <p className="text-[11px] mb-2.5" style={{ color: colorMuted }}>
        A second view, written by {opinion.model || opinion.provider}. The rules above stay the source of truth.
      </p>
      <div className="space-y-2">
        {blocks.map((block) => (
          <Collapsible
            key={block.key}
            open={openKey === block.key}
            onToggle={() => setOpenKey(openKey === block.key ? null : block.key)}
            header={
              <span className="flex items-center gap-1.5">
                <Sparkles size={13} style={{ color: colorPrimary }} aria-hidden="true" />
                <span className="text-[12px] font-semibold" style={{ color: colorInk }}>{block.title}</span>
              </span>
            }
          >
            <Markdown text={block.text} size={11} />
          </Collapsible>
        ))}
      </div>
    </Section>
  );
}

export function AnalysisFooter({ analysis, onStartOver }) {
  return (
    <div className="flex items-center justify-between gap-2 pt-1">
      <span className="text-[10px]" style={{ color: colorMuted }}>
        SEFT {analysis.versions?.library} · knowledge {analysis.versions?.knowledge}
      </span>
      <button type="button" onClick={onStartOver} className="text-[12px] font-semibold" style={{ color: colorPrimaryHover }}>
        Start over
      </button>
    </div>
  );
}
