import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Loader2, MessageSquare, RefreshCw, Sparkles } from 'lucide-react';
import useAnalyzeSession, { canAskQuestions } from './useAnalyzeSession';
import { Section, PrimaryButton, GhostButton } from './analyzeUi';
import {
  PlaceSummary, StressesSection, QuestionsSection, InterventionsSection,
  SchemesSection, LlmOpinionSection, AnalysisFooter,
} from './analyzeSections';
import VillageSections from './villageSections';
import {
  colorInk, colorMuted, colorBorder, colorTrack,
  colorPrimary, colorPrimaryHover, colorPrimaryLight, colorBad,
} from '../sidebarTokens';

const NOUNS = { mws: 'micro-watershed', waterbody: 'waterbody', village: 'village' };
const RUN_LABELS = {
  mws: 'Analyze this Micro-watershed',
  waterbody: 'Analyze this Waterbody',
  village: 'Analyze this Village',
};

function whatYouGet(kind) {
  return [
    'The stresses the rules find here, with how sure they are',
    kind === 'village' ? null : 'Questions only you can answer, which sharpen the result',
    'Interventions suited to this place, and the schemes that fund them',
  ].filter(Boolean);
}

function Intro({ kind, scopeReady, onStart }) {
  const [includeLlmOpinion, setIncludeLlmOpinion] = useState(false);

  return (
    <Section title="Analyze">
      <p className="text-[12px] mb-2.5" style={{ color: colorInk, lineHeight: 1.55 }}>
        SEFT runs its rules over this {NOUNS[kind]}'s data and reports what is under stress,
        what can be done about it, and which schemes can pay for it.
      </p>

      <ul className="space-y-1 mb-3">
        {whatYouGet(kind).map((item) => (
          <li key={item} className="flex items-start gap-1.5 text-[11px]" style={{ color: colorInk }}>
            <Check size={12} className="flex-shrink-0 mt-0.5" style={{ color: colorPrimary }} aria-hidden="true" />
            <span>{item}</span>
          </li>
        ))}
      </ul>

      <label
        className="flex items-start gap-2 rounded-lg p-2.5 mb-3 cursor-pointer"
        style={{ background: colorTrack }}
      >
        <input
          type="checkbox"
          checked={includeLlmOpinion}
          onChange={(event) => setIncludeLlmOpinion(event.target.checked)}
          className="mt-0.5 flex-shrink-0"
          style={{ accentColor: colorPrimaryHover }}
        />
        <span>
          <span className="block text-[12px] font-semibold" style={{ color: colorInk }}>Include an LLM opinion</span>
          <span className="block text-[11px]" style={{ color: colorMuted }}>
            An AI model reads the same data and says whether it agrees with the rules. Adds 10–60 seconds,
            here and on every re-run.
          </span>
        </span>
      </label>

      <PrimaryButton onClick={() => onStart({ includeLlmOpinion })} disabled={!scopeReady} icon={Sparkles}>
        {RUN_LABELS[kind]}
      </PrimaryButton>

      {!scopeReady && (
        <p className="text-[11px] mt-2" style={{ color: colorMuted }}>
          Pick a state, district and tehsil first.
        </p>
      )}
    </Section>
  );
}

function Running({ kind, phase, startedAt, includeLlmOpinion }) {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const tick = () => setElapsed(Math.round((Date.now() - (startedAt || Date.now())) / 1000));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [startedAt]);

  const steps = [
    { key: 'checking', label: 'Reaching the analysis service' },
    { key: 'creating', label: `Running the rules for this ${NOUNS[kind]}` },
    { key: 'preparing', label: includeLlmOpinion ? "Preparing this block's data and writing the AI opinion" : "Preparing this block's data" },
  ];
  const activeIndex = steps.findIndex((step) => step.key === phase);

  return (
    <Section title="Analyzing">
      <div className="space-y-2.5">
        {steps.map((step, index) => {
          const done = index < activeIndex;
          const active = index === activeIndex;
          return (
            <div key={step.key} className="flex items-start gap-2.5">
              <span className="flex-shrink-0 mt-0.5">
                {done && <Check size={14} style={{ color: colorPrimary }} aria-hidden="true" />}
                {active && <Loader2 size={14} className="animate-spin" style={{ color: colorPrimaryHover }} aria-hidden="true" />}
                {!done && !active && (
                  <span className="block w-3.5 h-3.5 rounded-full" style={{ border: `1.5px solid ${colorBorder}` }} aria-hidden="true" />
                )}
              </span>
              <span
                className="text-[12px]"
                style={{ color: active ? colorInk : colorMuted, fontWeight: active ? 600 : 400 }}
              >
                {step.label}
              </span>
            </div>
          );
        })}
      </div>

      <div className="mt-3 rounded-lg p-2.5" style={{ background: colorTrack }}>
        <p className="text-[11px]" style={{ color: colorMuted }}>
          {elapsed}s elapsed. The first analysis in a block has to download its data, which can take a few minutes.
          You can keep using the map — this keeps running.
        </p>
      </div>
    </Section>
  );
}

function Failed({ error, onRetry }) {
  return (
    <Section title="Analyze">
      <div className="flex items-start gap-2 rounded-lg p-2.5 mb-3" style={{ background: '#FEE2E2' }}>
        <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" style={{ color: colorBad }} aria-hidden="true" />
        <p className="text-[12px]" style={{ color: colorBad }}>{error || 'The analysis could not be run.'}</p>
      </div>
      <p className="text-[11px] mb-3" style={{ color: colorMuted }}>
        A failed download is retried only after about five minutes, so if this happens again, try once more in a few minutes.
      </p>
      <PrimaryButton onClick={onRetry} icon={RefreshCw}>Try again</PrimaryButton>
    </Section>
  );
}

function Result({ kind, session, chatOpen, onOpenChat, onSubmitAnswers, onStartOver }) {
  const { analysis } = session;

  const changedPatternIds = useMemo(
    () => new Set((session.changed || []).map((change) => change.pattern_id)),
    [session.changed],
  );

  // The patterns the last chat answer was about, so the matching stress cards
  // stand out while the chat is open beside the panel.
  const highlightPatternIds = useMemo(() => {
    const lastAnswer = [...(session.turns || [])].reverse().find((turn) => turn.role === 'assistant');
    return new Set(lastAnswer?.pattern_ids || []);
  }, [session.turns]);

  // A village with no patterns has nothing to put here, and the section's empty
  // state ("answering the questions can change that") would be wrong — it has
  // no questions either.
  const showStresses = (analysis.patterns || []).length > 0 || !analysis.village;

  return (
    <div className="space-y-3.5">
      {/* The service only answers free-text questions about a micro-watershed. */}
      {canAskQuestions(kind) && (
        <div className="rounded-xl p-2.5 flex items-center gap-2" style={{ background: colorPrimaryLight }}>
          <div className="flex-1 min-w-0">
            <div className="text-[12px] font-semibold" style={{ color: colorInk }}>Questions about this place?</div>
            <div className="text-[11px]" style={{ color: colorMuted }}>Answers use only this analysis.</div>
          </div>
          <GhostButton onClick={onOpenChat} disabled={chatOpen} icon={MessageSquare}>
            {chatOpen ? 'Chat open' : 'Ask CoRE Stack'}
          </GhostButton>
        </div>
      )}

      <PlaceSummary analysis={analysis} />

      {/* A village reports no patterns of its own: its stresses come from the
          micro-watersheds it spans, and the rest of its analysis is Mission
          Antyodaya's development data. */}
      <VillageSections village={analysis.village} />

      {showStresses && (
        <StressesSection
          analysis={analysis}
          changedPatternIds={changedPatternIds}
          highlightPatternIds={highlightPatternIds}
        />
      )}
      <QuestionsSection
        analysis={analysis}
        changed={session.changed}
        pending={session.followUpPending}
        error={session.followUpError}
        includeLlmOpinion={session.includeLlmOpinion}
        onSubmit={onSubmitAnswers}
      />
      <InterventionsSection analysis={analysis} />
      <SchemesSection analysis={analysis} />
      <LlmOpinionSection analysis={analysis} />
      <AnalysisFooter analysis={analysis} onStartOver={onStartOver} />
    </div>
  );
}

export default function AnalyzePanel({ kind = 'mws', entityId, scope, chatOpen, onOpenChat }) {
  const { session, phase, start, retry, submitAnswers, reset } = useAnalyzeSession({ kind, entityId }, scope);
  const scopeReady = !!(scope?.state && scope?.district && scope?.block);

  if (phase === 'idle') return <Intro kind={kind} scopeReady={scopeReady} onStart={start} />;
  if (phase === 'failed') return <Failed error={session.error} onRetry={retry} />;
  if (phase === 'ready' && session.analysis) {
    return (
      <Result
        kind={kind}
        session={session}
        chatOpen={chatOpen}
        onOpenChat={onOpenChat}
        onSubmitAnswers={submitAnswers}
        onStartOver={reset}
      />
    );
  }
  return (
    <Running
      kind={kind}
      phase={phase}
      startedAt={session?.startedAt}
      includeLlmOpinion={session?.includeLlmOpinion}
    />
  );
}
