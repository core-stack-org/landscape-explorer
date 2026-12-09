import { useEffect, useRef, useState } from 'react';
import { Loader2, Send, Sparkles, X } from 'lucide-react';
import Markdown from './Markdown';
import useAnalyzeSession from './useAnalyzeSession';
import {
  colorInk, colorMuted, colorBorder, colorBorderSoft, colorSurface, colorPageBg, colorTrack,
  colorPrimary, colorPrimaryHover, colorPrimaryLight, colorBad,
} from '../sidebarTokens';

const MAX_LENGTH = 1000;

const SUGGESTIONS = [
  'Why is water short here?',
  'What should we do first, and why?',
  'Which schemes can fund the work here?',
];

function PatternChips({ patternIds, analysis }) {
  if (!patternIds?.length) return null;
  const labels = patternIds.map((id) => analysis?.patterns?.find((p) => p.id === id)?.label || id);
  return (
    <div className="flex flex-wrap gap-1 mt-1.5">
      {labels.map((label) => (
        <span key={label} className="text-[9px] px-1.5 py-0.5 rounded-full" style={{ background: colorPrimaryLight, color: colorPrimaryHover }}>
          {label}
        </span>
      ))}
    </div>
  );
}

export default function AskCoreStackChat({ mwsId, scope, onClose }) {
  const { session, ask } = useAnalyzeSession({ kind: 'mws', entityId: mwsId }, scope);
  const [draft, setDraft] = useState('');
  const endRef = useRef(null);

  const turns = session?.turns || [];
  const pending = !!session?.chatPending;
  const ready = session?.phase === 'ready';

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [turns.length, pending]);

  const send = () => {
    const text = draft.trim();
    if (!text || pending || !ready) return;
    setDraft('');
    ask(text);
  };

  return (
    <div
      className="flex-1 min-w-0 h-full flex flex-col rounded-xl overflow-hidden"
      style={{ background: colorPageBg, border: `1px solid ${colorBorder}` }}
    >
      <div className="flex items-center gap-2 px-3 py-2.5 flex-shrink-0" style={{ background: colorSurface, borderBottom: `1px solid ${colorBorder}` }}>
        <Sparkles size={15} style={{ color: colorPrimary }} aria-hidden="true" />
        <div className="flex-1 min-w-0">
          <div className="text-[13px] font-bold" style={{ color: colorInk }}>Ask CoRE Stack</div>
          <div className="text-[10px] truncate" style={{ color: colorMuted }}>Micro-watershed {mwsId}</div>
        </div>
        <button type="button" onClick={onClose} aria-label="Close chat" className="p-1" style={{ color: colorMuted }}>
          <X size={15} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-2.5 custom-scrollbar">
        {!ready && (
          <p className="text-[12px]" style={{ color: colorMuted }}>
            Run the analysis for this micro-watershed first — answers are written from it.
          </p>
        )}

        {ready && turns.length === 0 && (
          <div className="space-y-2">
            <p className="text-[12px]" style={{ color: colorInk }}>
              Ask about water, soil, crops, drought or schemes in this micro-watershed. Answers come from its
              analysis only, so there is nothing here about prices or the weather forecast.
            </p>
            <div className="space-y-1.5">
              {SUGGESTIONS.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => ask(suggestion)}
                  className="w-full text-left text-[12px] px-2.5 py-2 rounded-lg"
                  style={{ background: colorSurface, border: `1px solid ${colorBorderSoft}`, color: colorPrimaryHover }}
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        )}

        {turns.map((turn, index) => (
          <div key={`${turn.at}-${index}`} className={turn.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
            <div
              className="max-w-[85%] rounded-xl px-2.5 py-2"
              style={turn.role === 'user'
                ? { background: colorPrimaryHover, color: '#FFFFFF' }
                : { background: colorSurface, border: `1px solid ${colorBorderSoft}` }}
            >
              {turn.role === 'user' ? (
                <p className="text-[12px]" style={{ lineHeight: 1.5 }}>{turn.text}</p>
              ) : (
                <>
                  <Markdown text={turn.text} size={12} />
                  {turn.in_scope === false && (
                    <p className="text-[10px] mt-1.5" style={{ color: colorMuted }}>
                      Try asking about water, soil, crops or schemes here.
                    </p>
                  )}
                  <PatternChips patternIds={turn.pattern_ids} analysis={session?.analysis} />
                </>
              )}
            </div>
          </div>
        ))}

        {pending && (
          <div className="flex items-center gap-2 text-[12px] px-2.5 py-2 rounded-xl" style={{ background: colorSurface, border: `1px solid ${colorBorderSoft}`, color: colorMuted }}>
            <Loader2 size={13} className="animate-spin" style={{ color: colorPrimaryHover }} aria-hidden="true" />
            Reading the analysis and writing an answer…
          </div>
        )}

        {session?.chatError && (
          <p className="text-[11px]" style={{ color: colorBad }}>{session.chatError}</p>
        )}

        <div ref={endRef} />
      </div>

      <div className="p-2.5 flex-shrink-0" style={{ background: colorSurface, borderTop: `1px solid ${colorBorder}` }}>
        <div className="flex items-end gap-2">
          <textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value.slice(0, MAX_LENGTH))}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                send();
              }
            }}
            rows={2}
            disabled={!ready || pending}
            placeholder={pending ? 'Waiting for the answer…' : 'Ask about this micro-watershed'}
            className="flex-1 min-w-0 resize-none rounded-lg px-2.5 py-2 text-[12px] outline-none"
            style={{ border: `1px solid ${colorBorder}`, color: colorInk, background: ready && !pending ? colorSurface : colorTrack }}
          />
          <button
            type="button"
            onClick={send}
            disabled={!ready || pending || !draft.trim()}
            aria-label="Send question"
            className="p-2.5 rounded-lg flex-shrink-0"
            style={{
              background: !ready || pending || !draft.trim() ? colorTrack : colorPrimaryHover,
              color: !ready || pending || !draft.trim() ? colorMuted : '#FFFFFF',
            }}
          >
            <Send size={14} />
          </button>
        </div>
        <p className="text-[10px] mt-1.5" style={{ color: colorMuted }}>
          One question at a time. Enter sends, Shift+Enter adds a line.
        </p>
      </div>
    </div>
  );
}
