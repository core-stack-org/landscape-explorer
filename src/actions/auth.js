// CoRE Stack login, shared by every KYL dashboard. No React in here: components
// use the `useAuth` hook, everything else can import these functions directly.
//
//   await login(username, password);
//   const response = await authFetch(url, options);  // token + refresh handled
//   logout();

// Read per call so nothing is fixed at import time.
function authUrl(path) {
  const base = process.env.REACT_APP_API_URL || '';
  return `${base.trim().replace(/\/+$/, '')}/auth/${path}`;
}

const STORAGE_KEY = 'kyl.auth';
const REFRESH_LOCK = 'kyl.auth.refresh';
const REQUEST_TIMEOUT_MS = 30000;
const DAY_MS = 24 * 60 * 60 * 1000;
// Only used for a token whose own expiry cannot be read.
const FALLBACK_ACCESS_TTL_MS = 2 * DAY_MS;
const FALLBACK_REFRESH_TTL_MS = 14 * DAY_MS;
// Stop using a token just before it lapses, so it cannot expire in flight.
const EXPIRY_LEEWAY_MS = 30 * 1000;
// setTimeout overflows, and fires at once, beyond about 24.8 days.
const MAX_TIMER_MS = 2 ** 31 - 1;

const LOGGED_OUT = Object.freeze({ status: 'logged_out', user: null });

export class AuthError extends Error {
  constructor({ code, message, status }) {
    super(message);
    this.name = 'AuthError';
    this.code = code;
    this.status = status;
  }
}

// --- Storage ---------------------------------------------------------------

const listeners = new Set();
const notify = () => listeners.forEach((listener) => listener());

// Holds the login when the browser refuses localStorage; it then lasts until
// the page is reloaded.
let memoryRaw = null;

function readRaw() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) ?? memoryRaw;
  } catch {
    return memoryRaw;
  }
}

function writeRecord(record) {
  const raw = record ? JSON.stringify(record) : null;
  memoryRaw = null;
  try {
    if (raw) window.localStorage.setItem(STORAGE_KEY, raw);
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    memoryRaw = raw;
  }
  notify();
}

// Null for anything missing, corrupt, or past its refresh token's life.
function parseRecord(raw) {
  if (!raw) return null;
  try {
    const record = JSON.parse(raw);
    if (!record?.user || !Number.isFinite(record.refreshExpiresAt)) return null;
    return Date.now() < record.refreshExpiresAt ? record : null;
  } catch {
    return null;
  }
}

function readRecord() {
  const raw = readRaw();
  const record = parseRecord(raw);
  // The TTL: a dead login is deleted, not just ignored. No notify, as this runs
  // while components render.
  if (raw && !record) {
    memoryRaw = null;
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch { /* nothing was stored */ }
  }
  return record;
}

const accessIsValid = (record) => !!record?.access && Date.now() < record.accessExpiresAt - EXPIRY_LEEWAY_MS;

// Measured from now by the token's own lifetime rather than its absolute `exp`,
// so a computer with a wrong clock does not log its user out.
function expiresAt(token, fallbackTtl) {
  try {
    const base64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const { exp, iat } = JSON.parse(window.atob(base64));
    if (Number.isFinite(exp) && Number.isFinite(iat)) return Date.now() + (exp - iat) * 1000;
    if (Number.isFinite(exp)) return exp * 1000;
  } catch { /* not a JWT we can read */ }
  return Date.now() + fallbackTtl;
}

// Only what the UI needs. `is_superadmin` is for display: anyone can edit
// localStorage, so the server has to enforce permissions.
function trimUser(user, username) {
  return {
    id: user?.id ?? username,
    username: user?.username ?? username,
    first_name: user?.first_name ?? '',
    last_name: user?.last_name ?? '',
    organization: user?.organization ?? null,
    organization_name: user?.organization_name ?? null,
    groups: user?.groups ?? [],
    is_superadmin: !!user?.is_superadmin,
  };
}

// --- Requests --------------------------------------------------------------

async function post(path, body) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(authUrl(path), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    return { response, payload: await response.json().catch(() => null) };
  } catch {
    throw new AuthError({
      code: 'network_error',
      message: 'Could not reach the login service. Check your connection and try again.',
    });
  } finally {
    clearTimeout(timer);
  }
}

function serviceError(response) {
  return new AuthError({
    code: 'http_error',
    message: 'The login service had a problem. Try again in a moment.',
    status: response.status,
  });
}

export async function login(username, password) {
  const name = username.trim();
  const { response, payload } = await post('login/', { username: name, password });
  if (response.status === 400 || response.status === 401) {
    throw new AuthError({
      code: 'invalid_credentials',
      message: 'Username or password is incorrect.',
      status: response.status,
    });
  }
  if (!response.ok || !payload?.access || !payload?.refresh) throw serviceError(response);

  writeRecord({
    access: payload.access,
    refresh: payload.refresh,
    accessExpiresAt: expiresAt(payload.access, FALLBACK_ACCESS_TTL_MS),
    refreshExpiresAt: expiresAt(payload.refresh, FALLBACK_REFRESH_TTL_MS),
    user: trimUser(payload.user, name),
  });
  return getSession();
}

export function logout() {
  writeRecord(null);
}

const sessionExpired = () => new AuthError({
  code: 'session_expired',
  message: 'Your session has expired. Log in again to continue.',
  status: 401,
});

async function runRefresh(staleAccess) {
  // Read inside the lock: another tab may have refreshed while this one waited,
  // and the refresh token it used is blacklisted by now.
  const before = readRecord();
  if (!before) throw sessionExpired();
  if (before.access !== staleAccess && accessIsValid(before)) return before.access;

  const { response, payload } = await post('token/refresh/', { refresh: before.refresh });

  // The user may have logged out, or in as someone else, in the meantime.
  const current = readRecord();
  if (current?.refresh !== before.refresh) {
    if (accessIsValid(current)) return current.access;
    throw sessionExpired();
  }
  if (response.status === 400 || response.status === 401) {
    logout();
    throw sessionExpired();
  }
  if (!response.ok || !payload?.access) throw serviceError(response);

  writeRecord({
    ...current,
    access: payload.access,
    accessExpiresAt: expiresAt(payload.access, FALLBACK_ACCESS_TTL_MS),
    ...(payload.refresh && {
      refresh: payload.refresh,
      refreshExpiresAt: expiresAt(payload.refresh, FALLBACK_REFRESH_TTL_MS),
    }),
  });
  return payload.access;
}

let refreshing = null;

// Swaps the refresh token for a new pair and resolves to the new access token.
// One at a time in this tab (the shared promise) and across tabs (the lock).
export function refreshSession(staleAccess = readRecord()?.access) {
  if (!refreshing) {
    const run = () => runRefresh(staleAccess);
    refreshing = Promise.resolve(
      navigator.locks ? navigator.locks.request(REFRESH_LOCK, run) : run(),
    ).finally(() => { refreshing = null; });
  }
  return refreshing;
}

// A usable access token, or null when the user has to log in. With
// `refresh: false` an expired token counts as logged out.
export async function getAccessToken({ refresh = true } = {}) {
  const record = readRecord();
  if (accessIsValid(record)) return record.access;
  if (!record || !refresh) return null;
  try {
    return await refreshSession(record.access);
  } catch (err) {
    if (err.code === 'session_expired') return null;
    throw err;
  }
}

// For when a server turns down a token that still looked valid here. Ignored
// if that token has been replaced since.
export function expireAccessToken(token) {
  const record = readRecord();
  if (record && record.access === token) writeRecord({ ...record, access: null, accessExpiresAt: 0 });
}

// `fetch` with the user's token attached. A 401 refreshes the token and retries
// once. Only call it with CoRE Stack URLs: the token goes wherever it points.
export async function authFetch(url, options = {}) {
  const send = (token) => {
    const headers = new Headers(options.headers);
    headers.set('Authorization', `Bearer ${token}`);
    return fetch(url, { ...options, headers });
  };

  const token = await getAccessToken();
  if (!token) throw new AuthError({ code: 'login_required', message: 'Log in to continue.', status: 401 });

  const response = await send(token);
  if (response.status !== 401) return response;

  let fresh;
  try {
    fresh = await refreshSession(token);
  } catch {
    return response;
  }
  return send(fresh);
}

// --- Session state ---------------------------------------------------------

let snapshot = LOGGED_OUT;
let snapshotRaw = null;

// { status: 'logged_in' | 'expired' | 'logged_out', user }. 'expired' keeps the
// user, so the login form can fill in who they were. The same object comes back
// until something changes, which useSyncExternalStore depends on.
export function getSession() {
  const record = readRecord();
  if (!record) {
    snapshotRaw = null;
    snapshot = LOGGED_OUT;
    return snapshot;
  }
  const raw = readRaw();
  const status = accessIsValid(record) ? 'logged_in' : 'expired';
  if (raw !== snapshotRaw || status !== snapshot.status) {
    snapshotRaw = raw;
    snapshot = { status, user: record.user };
  }
  return snapshot;
}

// Calls back on login, logout and refresh, in this tab or another, and when the
// access token runs out by itself.
export function subscribe(listener) {
  let timer = null;
  const schedule = () => {
    clearTimeout(timer);
    const record = readRecord();
    if (!accessIsValid(record)) return;
    const wait = record.accessExpiresAt - EXPIRY_LEEWAY_MS - Date.now();
    timer = setTimeout(onChange, Math.min(wait + 50, MAX_TIMER_MS));
  };
  const onChange = () => {
    schedule();
    listener();
  };
  // A null key means the whole of localStorage was cleared.
  const onStorage = (event) => {
    if (event.key === STORAGE_KEY || event.key === null) onChange();
  };

  listeners.add(onChange);
  window.addEventListener('storage', onStorage);
  schedule();
  return () => {
    clearTimeout(timer);
    listeners.delete(onChange);
    window.removeEventListener('storage', onStorage);
  };
}
