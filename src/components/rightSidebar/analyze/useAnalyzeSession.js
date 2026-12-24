import { useCallback, useRef } from 'react';
import { useRecoilState } from 'recoil';
import { analyzeSessionsAtom } from '../atoms';
import { checkHealth, createSession, getSession, postFollowUps, postDiagnose, isLoginError } from '../../../actions/askCoreStack';
import { getSession as getAuthSession } from '../../../actions/auth';

const POLL_FAST_MS = 4000;
const POLL_SLOW_MS = 15000;
const FAST_WINDOW_MS = 2 * 60 * 1000;
const GIVE_UP_MS = 35 * 60 * 1000;

// Module level, not component state: a run must not be started twice for the
// same micro-watershed, and the poll loop has to keep going (writing straight
// to Recoil) when the panel unmounts because the user switched pill or tab.
const running = new Set();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function analyzePhase(session) {
  return session?.phase ?? 'idle';
}

// Keyed by kind as well as id: a waterbody and a village can share an id.
export function sessionKey(kind, entityId) {
  return entityId == null ? null : `${kind}:${entityId}`;
}

// A question can be answered from a new session when the old one is gone or
// belongs to another login (API.md §3.4, §6).
const SESSION_LOST = new Set(['session_not_found', 'not_session_owner']);

function createFor({ kind, entityId, scope, includeLlmOpinion }) {
  const { state, district, block } = scope;
  return createSession({
    kind,
    state,
    district,
    block,
    entityId,
    includeLlmOpinion,
    // Only the most important questions for a micro-watershed, which has
    // many; a waterbody's list is short enough to show whole.
    mustAskOnly: kind === 'mws',
  });
}

export default function useAnalyzeSession({ kind, entityId }, scope) {
  const [sessions, setSessions] = useRecoilState(analyzeSessionsAtom);
  const key = sessionKey(kind, entityId);
  const session = (key && sessions[key]) || null;

  // Latest values for the async handlers, so they stay stable and never act on
  // a stale session or scope.
  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;
  const scopeRef = useRef(scope);
  scopeRef.current = scope;

  const patch = useCallback((id, next) => {
    setSessions((prev) => {
      const current = prev[id] || {};
      const delta = typeof next === 'function' ? next(current) : next;
      return { ...prev, [id]: { ...current, ...delta } };
    });
  }, [setSessions]);

  // Takes over once the session is known to be preparing. Reads it straight
  // away: that is also what "Try again" needs to do after a failure, since a
  // GET is what restarts the server's download (API.md §4).
  const pollUntilDone = useCallback(async (id, sessionId) => {
    const started = Date.now();
    for (;;) {
      const view = await getSession(sessionId);
      if (view.status === 'ready') {
        patch(id, {
          phase: 'ready',
          analysis: view.analysis,
          answers: view.answers || {},
          turns: view.turns || [],
        });
        return;
      }
      if (view.status === 'failed') {
        patch(id, { phase: 'failed', error: view.error || 'The analysis failed.' });
        return;
      }
      const elapsed = Date.now() - started;
      if (elapsed > GIVE_UP_MS) {
        patch(id, { phase: 'failed', error: 'Preparing the data for this block took too long.' });
        return;
      }
      await sleep(elapsed < FAST_WINDOW_MS ? POLL_FAST_MS : POLL_SLOW_MS);
    }
  }, [patch]);

  const start = useCallback(async ({ includeLlmOpinion = false } = {}) => {
    const id = key;
    const { state, district, block } = scopeRef.current || {};
    if (!id || running.has(id) || !state || !district || !block) return;
    running.add(id);

    patch(id, {
      phase: 'checking',
      includeLlmOpinion,
      startedAt: Date.now(),
      error: null,
      analysis: null,
      sessionId: null,
      answers: {},
      changed: [],
      turns: [],
      chatUserId: null,
      chatPending: false,
      chatError: null,
      followUpPending: false,
      followUpError: null,
    });

    try {
      await checkHealth();
      patch(id, { phase: 'creating' });
      const created = await createFor({ kind, entityId, scope: { state, district, block }, includeLlmOpinion });
      patch(id, { sessionId: created.session_id });

      if (created.status === 'ready') {
        patch(id, { phase: 'ready', analysis: created.analysis });
      } else if (created.status === 'failed') {
        patch(id, { phase: 'failed', error: created.error || 'The analysis failed.' });
      } else {
        patch(id, { phase: 'preparing' });
        await pollUntilDone(id, created.session_id);
      }
    } catch (err) {
      patch(id, { phase: 'failed', error: err.message, errorCode: err.code });
    } finally {
      running.delete(id);
    }
  }, [key, kind, entityId, patch, pollUntilDone]);

  const retry = useCallback(async () => {
    const id = key;
    const existing = sessionsRef.current[id];
    if (!id || running.has(id)) return;

    // Without a session there is nothing to resume, so run the whole thing again.
    if (!existing?.sessionId) {
      await start({ includeLlmOpinion: existing?.includeLlmOpinion });
      return;
    }

    running.add(id);
    patch(id, { phase: 'preparing', error: null });
    try {
      await pollUntilDone(id, existing.sessionId);
    } catch (err) {
      // The server drops sessions on restart, and they belong to one user id.
      if (err.code === 'session_not_found') {
        running.delete(id);
        await start({ includeLlmOpinion: existing.includeLlmOpinion });
        return;
      }
      patch(id, { phase: 'failed', error: err.message, errorCode: err.code });
    } finally {
      running.delete(id);
    }
  }, [key, patch, pollUntilDone, start]);

  const submitAnswers = useCallback(async (selections) => {
    const id = key;
    const current = sessionsRef.current[id];
    if (!current?.sessionId || current.followUpPending || !Object.keys(selections).length) return;

    patch(id, { followUpPending: true, followUpError: null });
    try {
      const response = await postFollowUps(current.sessionId, selections);
      patch(id, {
        followUpPending: false,
        analysis: response.analysis,
        answers: response.answers || {},
        changed: response.changed || [],
      });
    } catch (err) {
      patch(id, { followUpPending: false, followUpError: err.message });
    }
  }, [key, patch]);

  const ask = useCallback(async (question) => {
    const id = key;
    const current = sessionsRef.current[id];
    const text = question.trim();
    if (!current?.sessionId || current.chatPending || !text) return;

    // A conversation belongs to whoever is logged in: the next person on a
    // shared computer starts an empty one.
    const chatUserId = getAuthSession().user?.id ?? null;
    const ownedByAnother = current.chatUserId != null && current.chatUserId !== chatUserId;
    const askScope = scopeRef.current || {};

    // The same place again, with the follow-up answers already given, so the
    // reply matches the analysis on screen.
    const renewSession = async () => {
      const created = await createFor({ kind, entityId, scope: askScope });
      if (created.status !== 'ready') {
        throw new Error("This place's data is being prepared again. Try again in a few minutes.");
      }
      if (Object.keys(current.answers || {}).length) await postFollowUps(created.session_id, current.answers);
      patch(id, { sessionId: created.session_id });
      return created.session_id;
    };

    patch(id, (prev) => ({
      chatPending: true,
      chatError: null,
      chatUserId,
      turns: [
        ...(prev.chatUserId === chatUserId ? prev.turns || [] : []),
        { role: 'user', text, at: new Date().toISOString() },
      ],
    }));

    try {
      let response;
      try {
        response = await postDiagnose(ownedByAnother ? await renewSession() : current.sessionId, text);
      } catch (err) {
        if (ownedByAnother || !SESSION_LOST.has(err.code)) throw err;
        response = await postDiagnose(await renewSession(), text);
      }
      patch(id, (prev) => ({
        chatPending: false,
        turns: [...(prev.turns || []), {
          role: 'assistant',
          text: response.reply.answer,
          at: new Date().toISOString(),
          pattern_ids: response.reply.pattern_ids || [],
          in_scope: response.reply.in_scope,
          // An answer can now quote the web. `sources` is empty unless the
          // service actually cited something, `based_on` says what the answer
          // leans on, and `search` carries the daily-quota state.
          sources: response.reply.sources || [],
          based_on: response.reply.based_on || [],
          search: response.reply.search || null,
        }],
      }));
    } catch (err) {
      if (isLoginError(err)) {
        // The chat is showing the login form by now. Take the question back out
        // of the thread and hand it to the composer, ready to send again.
        patch(id, (prev) => ({
          chatPending: false,
          turns: (prev.turns || []).slice(0, -1),
          unsentQuestion: text,
        }));
        return;
      }
      patch(id, { chatPending: false, chatError: err.message });
    }
  }, [key, kind, entityId, patch]);

  const clearUnsentQuestion = useCallback(() => patch(key, { unsentQuestion: null }), [key, patch]);

  const reset = useCallback(() => {
    const id = key;
    if (!id || running.has(id)) return;
    setSessions((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, [key, setSessions]);

  return { session, phase: analyzePhase(session), start, retry, submitAnswers, ask, clearUnsentQuestion, reset };
}
