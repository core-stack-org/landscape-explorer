// Client for the Ask CoRE Stack / SEFT analysis service (see API.md).
// Micro-watershed, waterbody and village sessions; blocks (kind "tehsil") are
// not used by the sidebar.

import { expireAccessToken, getAccessToken } from './auth';

const BASE_URL = (process.env.REACT_APP_ASK_CORE_STACK_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');

// Hardcoded until the whole service moves to user tokens (only /diagnose has);
// the server treats X-User-Id as the session owner.
const API_KEY = 'local-dev-key';
const USER_ID = 'postman-user';

// AI answers are slow (API.md §3.4): usually 5-30 s, about a minute with a web
// search, and the server itself gives up only after 120 s plus retries.
const DEFAULT_TIMEOUT_MS = 30000;
const LLM_TIMEOUT_MS = 180000;

export class AskCoreStackError extends Error {
  constructor({ code, message, status }) {
    super(message);
    this.name = 'AskCoreStackError';
    this.code = code;
    this.status = status;
  }
}

function timeoutSignal(timeoutMs, external) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('timeout')), timeoutMs);
  const onExternalAbort = () => controller.abort(external.reason);
  if (external) {
    if (external.aborted) controller.abort(external.reason);
    else external.addEventListener('abort', onExternalAbort);
  }
  const cleanup = () => {
    clearTimeout(timer);
    if (external) external.removeEventListener('abort', onExternalAbort);
  };
  return { signal: controller.signal, cleanup };
}

async function request(path, { method = 'GET', body, signal, timeoutMs = DEFAULT_TIMEOUT_MS, headers = true, accessToken } = {}) {
  const { signal: combined, cleanup } = timeoutSignal(timeoutMs, signal);
  let response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      signal: combined,
      headers: headers
        ? {
          'Content-Type': 'application/json',
          'X-API-Key': API_KEY,
          'X-User-Id': USER_ID,
          ...(accessToken && { Authorization: `Bearer ${accessToken}` }),
        }
        : undefined,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    cleanup();
    if (signal?.aborted) throw err;
    throw new AskCoreStackError({
      code: 'network_error',
      message: 'Could not reach the analysis service. Check that it is running and try again.',
    });
  }
  cleanup();

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new AskCoreStackError({
      code: payload?.error?.code || 'http_error',
      message: payload?.error?.message || `The analysis service returned ${response.status}.`,
      status: response.status,
    });
  }
  return payload;
}

export function checkHealth({ signal } = {}) {
  return request('/health', { signal, timeoutMs: 8000, headers: false });
}

export function getPatterns({ signal } = {}) {
  return request('/v1/patterns', { signal });
}

// Each kind carries its id under its own key, and the other two are left out
// (API.md §3.1).
const ID_FIELD = { mws: 'mws_id', waterbody: 'waterbody_id', village: 'village_id' };

// `options.provider` only matters with include_llm_opinion, so it is left out
// otherwise. must_ask_only is ignored for a village, which has no questions.
export function createSession(
  { kind, state, district, block, entityId, includeLlmOpinion = false, language = 'en', mustAskOnly = false },
  { signal } = {},
) {
  return request('/v1/sessions', {
    method: 'POST',
    signal,
    timeoutMs: includeLlmOpinion ? LLM_TIMEOUT_MS : DEFAULT_TIMEOUT_MS,
    body: {
      entity: { kind, state, district, block, [ID_FIELD[kind]]: String(entityId) },
      language,
      options: {
        must_ask_only: mustAskOnly,
        include_commons_connect: false,
        include_llm_opinion: includeLlmOpinion,
        ...(includeLlmOpinion ? { provider: 'claude' } : {}),
      },
    },
  });
}

export function getSession(sessionId, { signal } = {}) {
  return request(`/v1/sessions/${encodeURIComponent(sessionId)}`, { signal });
}

export function createBlockPatternsSession(
  { state, district, block, language = 'en' },
  { signal } = {},
) {
  return request('/v1/sessions', {
    method: 'POST',
    signal,
    timeoutMs: DEFAULT_TIMEOUT_MS,
    body: {
      entity: { kind: 'tehsil', state, district, block, type: 'patterns' },
      language,
      options: {
        must_ask_only: false,
        include_commons_connect: false,
        include_llm_opinion: false,
      },
    },
  });
}

// `answers` is a question_id -> option_id map; the server wants a list.
export function postFollowUps(sessionId, answers, { signal } = {}) {
  return request(`/v1/sessions/${encodeURIComponent(sessionId)}/follow-ups`, {
    method: 'POST',
    signal,
    timeoutMs: LLM_TIMEOUT_MS,
    body: {
      answers: Object.entries(answers).map(([question_id, option_id]) => ({ question_id, option_id })),
    },
  });
}

// A wrong X-API-Key is a 401 too ("invalid_api_key"), and logging in again
// cannot fix that one, so this goes by the code and never by the status.
export function isLoginError(err) {
  return err?.code === 'login_required' || err?.code === 'invalid_token';
}

// The only call that needs a logged-in user. An expired token is not refreshed
// here: the chat asks the user to log in again instead.
export async function postDiagnose(sessionId, question, { signal } = {}) {
  const accessToken = await getAccessToken({ refresh: false });
  if (!accessToken) {
    throw new AskCoreStackError({ code: 'login_required', message: 'Log in to ask a question.', status: 401 });
  }
  try {
    return await request(`/v1/sessions/${encodeURIComponent(sessionId)}/diagnose`, {
      method: 'POST',
      signal,
      timeoutMs: LLM_TIMEOUT_MS,
      accessToken,
      body: { question, include_commons_connect: false, provider: "claude" },
    });
  } catch (err) {
    if (isLoginError(err)) expireAccessToken(accessToken);
    throw err;
  }
}
