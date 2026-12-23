import { useEffect, useRef, useState } from 'react';
import { Loader2, LogOut, Send, Sparkles, X } from 'lucide-react';
import LoginForm from '../../auth/LoginForm';
import useAuth from '../../../actions/useAuth';
import Markdown from './Markdown';
import useAnalyzeSession from './useAnalyzeSession';
import {
  colorInk, colorMuted, colorBorder, colorBorderSoft, colorSurface, colorPageBg, colorTrack,
  colorPrimaryHover, colorPrimaryLight, colorBad,
} from '../sidebarTokens';

const MAX_LENGTH = 1000;

// The analysis itself is run without an LLM opinion, which keeps it fast. This
// is how to get one: an ordinary question, asked of the finished analysis.
const OPINION_QUESTION = 'Does AI agree with what CoRE Stack found about this microwatershed?';

const SUGGESTIONS = [
  'Why is water short here?',
  'What should we do first, and why?',
  'Which schemes can fund the work here?',
];

// What the service says an answer leans on. Unknown keys are titleised rather
// than dropped, so a new one the service adds still reads sensibly.
const BASED_ON_LABELS = {
  core_stack: 'CoRE Stack data',
  general_knowledge: 'General knowledge',
  web_search: 'Web search',
  web: 'Web search',
};

function basedOnLabel(key) {
  if (BASED_ON_LABELS[key]) return BASED_ON_LABELS[key];
  const words = String(key).replace(/_/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

function BasedOnChips({ basedOn }) {
  if (!basedOn?.length) return null;
  return (
    <div className="flex flex-wrap gap-1 mt-1.5">
      {basedOn.map((key) => (
        <span key={key} className="text-[9px] px-1.5 py-0.5 rounded-full" style={{ background: colorTrack, color: colorMuted }}>
          {basedOnLabel(key)}
        </span>
      ))}
    </div>
  );
}

// Only ever rendered with something in it: an empty "Sources" heading would
// claim the answer was sourced when it was not. The answer's prose cites these
// as [1], [2]… against `source.id`, so the marker here is that id and not the
// position in the array — otherwise the numbers could drift apart.
function Sources({ sources }) {
  if (!sources?.length) return null;
  return (
    <div className="mt-2 pt-1.5" style={{ borderTop: `1px solid ${colorBorderSoft}` }}>
      <div className="text-[9px] font-semibold uppercase tracking-wide mb-1" style={{ color: colorMuted }}>
        Sources
      </div>
      <ol className="space-y-1">
        {sources.map((source, index) => {
          const marker = source?.id ?? index + 1;
          const url = source?.url || null;
          const title = source?.title || url || 'Untitled source';
          const origin = source?.site || (url ? hostOf(url) : null);
          const meta = [origin, source?.date].filter(Boolean).join(' · ');
          return (
            <li key={url || `${title}-${index}`} className="text-[10px] flex gap-1.5">
              <span className="flex-shrink-0 tabular-nums" style={{ color: colorMuted }}>[{marker}]</span>
              <span className="min-w-0">
                {url ? (
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline break-words"
                    style={{ color: colorPrimaryHover }}
                  >
                    {title}
                  </a>
                ) : (
                  <span className="break-words" style={{ color: colorInk }}>{title}</span>
                )}
                {meta && <span className="block text-[9px]" style={{ color: colorMuted }}>{meta}</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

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
  const { user, isLoggedIn, logout } = useAuth();
  const { session, ask, clearUnsentQuestion } = useAnalyzeSession({ kind: 'mws', entityId: mwsId }, scope);
  const [draft, setDraft] = useState('');
  const endRef = useRef(null);

  const ownsChat = user != null && session?.chatUserId === user.id;
  const turns = (ownsChat && session.turns) || [];
  const unsentQuestion = ownsChat ? session.unsentQuestion : null;
  const place = [scope?.block, scope?.district].filter(Boolean).join(', ');
  const pending = !!session?.chatPending;
  const ready = session?.phase === 'ready';
  // Once the conversation has started the suggestion list is gone, so the
  // opinion stays reachable from above the composer until it has been asked.
  const opinionAsked = turns.some((turn) => turn.role === 'user' && turn.text === OPINION_QUESTION);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [turns.length, pending, isLoggedIn]);

  // A question the server refused because the login had lapsed. Held until its
  // author is back, so it never lands in someone else's text box.
  useEffect(() => {
    if (!unsentQuestion || !isLoggedIn) return;
    setDraft(unsentQuestion);
    clearUnsentQuestion();
  }, [unsentQuestion, isLoggedIn, clearUnsentQuestion]);

  const handleLogout = () => {
    setDraft('');
    logout();
  };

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
        <span className="w-[30px] h-[30px] rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: colorPrimaryLight }}>
          <Sparkles size={15} style={{ color: colorPrimaryHover }} aria-hidden="true" />
        </span>
        <div className="flex-1 min-w-0">
          <div className="text-[13px] font-bold" style={{ color: colorInk }}>Ask CoRE Stack</div>
          <div className="text-[10px] truncate" style={{ color: colorMuted }}>
            Micro-watershed {mwsId}{place && ` · ${place}`}
          </div>
        </div>
        {isLoggedIn && (
          <button
            type="button"
            onClick={handleLogout}
            title={`Logged in as ${user.username}`}
            className="h-7 px-2 rounded-lg text-[10px] font-semibold flex items-center gap-1 flex-shrink-0"
            style={{ border: `1px solid ${colorBorder}`, color: colorMuted }}
          >
            <LogOut size={12} aria-hidden="true" />
            Log out
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close chat"
          className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0"
          style={{ border: `1px solid ${colorBorder}`, color: colorMuted }}
        >
          <X size={14} />
        </button>
      </div>

      {!isLoggedIn ? (
        <div className="flex-1 overflow-y-auto custom-scrollbar" style={{ background: colorSurface }}>
          <LoginForm title="Log in to use Ask CoRE Stack" />
        </div>
      ) : (<>
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5 custom-scrollbar">
        {!ready && (
          <p className="text-[11px]" style={{ color: colorMuted }}>
            Run the analysis for this micro-watershed first — answers are written from it.
          </p>
        )}

        {ready && turns.length === 0 && (
          <div className="space-y-2">
            <p className="text-[11px]" style={{ color: colorInk }}>
              Ask about water, soil, crops, drought or schemes in this micro-watershed. Answers come from its
              analysis only, so there is nothing here about prices or the weather forecast.
            </p>

            {/* The second opinion on the rules, which the analysis no longer
                carries. Deliberately louder than the rest of the list. */}
            <button
              type="button"
              onClick={() => ask(OPINION_QUESTION)}
              className="w-full text-left px-2.5 py-2 rounded-lg flex items-start gap-2"
              style={{ background: colorPrimaryHover, color: '#FFFFFF' }}
            >
              <Sparkles size={13} className="flex-shrink-0 mt-0.5" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block text-[11px] font-semibold">{OPINION_QUESTION}</span>
                <span className="block text-[9px]" style={{ opacity: 0.85 }}>
                  An AI reads the same data and says where it agrees. Takes 10–60 seconds.
                </span>
              </span>
            </button>

            <div className="space-y-1.5">
              {SUGGESTIONS.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => ask(suggestion)}
                  className="w-full text-left text-[11px] px-2.5 py-2 rounded-lg"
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
                <p className="text-[11px]" style={{ lineHeight: 1.5 }}>{turn.text}</p>
              ) : (
                <>
                  <Markdown text={turn.text} size={11} />
                  {turn.in_scope === false && (
                    <p className="text-[9px] mt-1.5" style={{ color: colorMuted }}>
                      Try asking about water, soil, crops or schemes here.
                    </p>
                  )}
                  <Sources sources={turn.sources} />
                  {turn.search?.limit_reached && (
                    <p className="text-[9px] mt-1.5" style={{ color: colorMuted }}>
                      Today's web search limit is used up — ask again tomorrow for answers with links.
                    </p>
                  )}
                  <BasedOnChips basedOn={turn.based_on} />
                  <PatternChips patternIds={turn.pattern_ids} analysis={session?.analysis} />
                </>
              )}
            </div>
          </div>
        ))}

        {pending && (
          <div className="flex items-center gap-2 text-[11px] px-2.5 py-2 rounded-xl" style={{ background: colorSurface, border: `1px solid ${colorBorderSoft}`, color: colorMuted }}>
            <Loader2 size={13} className="animate-spin" style={{ color: colorPrimaryHover }} aria-hidden="true" />
            Reading the analysis and writing an answer…
          </div>
        )}

        {ownsChat && session.chatError && (
          <p className="text-[10px]" style={{ color: colorBad }}>{session.chatError}</p>
        )}

        <div ref={endRef} />
      </div>

      <div className="p-2.5 flex-shrink-0" style={{ background: colorSurface, borderTop: `1px solid ${colorBorder}` }}>
        {ready && turns.length > 0 && !opinionAsked && (
          <button
            type="button"
            onClick={() => ask(OPINION_QUESTION)}
            disabled={pending}
            className="w-full text-left text-[10px] font-semibold px-2.5 py-1.5 rounded-lg mb-2 flex items-center gap-1.5"
            style={{ background: colorPrimaryLight, color: colorPrimaryHover }}
          >
            <Sparkles size={12} className="flex-shrink-0" aria-hidden="true" />
            {OPINION_QUESTION}
          </button>
        )}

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
            className="flex-1 min-w-0 resize-none rounded-lg px-2.5 py-2 text-[11px] outline-none"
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
        <p className="text-[9px] mt-1.5" style={{ color: colorMuted }}>
          One question at a time. Enter sends, Shift+Enter adds a line.
        </p>
      </div>
      </>)}
    </div>
  );
}
