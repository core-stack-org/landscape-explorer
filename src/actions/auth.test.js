import {
  authFetch, expireAccessToken, getAccessToken, getSession, login, logout, refreshSession, subscribe,
} from './auth';
import { postDiagnose } from './askCoreStack';

const KEY = 'kyl.auth';
const HOUR = 3600;
const realFetch = global.fetch;
const realApiUrl = process.env.REACT_APP_API_URL;

const jwt = (id, lifetime) => {
  const iat = Math.floor(Date.now() / 1000);
  return `h.${window.btoa(JSON.stringify({ id, iat, exp: iat + lifetime }))}.s`;
};
const reply = (status, body) => ({ ok: status < 400, status, json: () => Promise.resolve(body) });
const stored = () => JSON.parse(window.localStorage.getItem(KEY));

function store(overrides = {}) {
  window.localStorage.setItem(KEY, JSON.stringify({
    access: 'old-access',
    refresh: 'old-refresh',
    accessExpiresAt: Date.now() + HOUR * 1000,
    refreshExpiresAt: Date.now() + 2 * HOUR * 1000,
    user: { id: 1, username: 'demo' },
    ...overrides,
  }));
}

beforeEach(() => {
  window.localStorage.clear();
  process.env.REACT_APP_API_URL = 'http://auth.test/api/v1/';
  global.fetch = jest.fn();
});
afterEach(() => {
  if (realApiUrl === undefined) delete process.env.REACT_APP_API_URL;
  else process.env.REACT_APP_API_URL = realApiUrl;
  global.fetch = realFetch;
  jest.useRealTimers();
});

it('logs in, taking the expiry from the token and storing no password', async () => {
  global.fetch.mockResolvedValue(reply(200, {
    access: jwt('a', HOUR), refresh: jwt('r', 2 * HOUR), user: { id: 165, username: 'demo', email: 'x@example.com' },
  }));
  const session = await login(' demo ', 'secret');
  expect(global.fetch.mock.calls[0][0]).toBe('http://auth.test/api/v1/auth/login/');
  expect(session.status).toBe('logged_in');
  expect(session.user.id).toBe(165);
  expect(Math.abs(stored().accessExpiresAt - Date.now() - HOUR * 1000)).toBeLessThan(2000);
  expect(window.localStorage.getItem(KEY)).not.toMatch(/secret|example\.com/);
});

it('tells wrong details from a service that is down', async () => {
  global.fetch.mockResolvedValueOnce(reply(401, {}));
  await expect(login('a', 'b')).rejects.toMatchObject({ code: 'invalid_credentials' });
  global.fetch.mockResolvedValueOnce(reply(500, null));
  await expect(login('a', 'b')).rejects.toMatchObject({ code: 'http_error' });
  global.fetch.mockRejectedValueOnce(new TypeError('failed'));
  await expect(login('a', 'b')).rejects.toMatchObject({ code: 'network_error' });
  expect(getSession().status).toBe('logged_out');
});

it('keeps the user once access lapses, and deletes everything once refresh does', () => {
  store({ accessExpiresAt: Date.now() - 1 });
  expect(getSession()).toMatchObject({ status: 'expired', user: { username: 'demo' } });
  store({ accessExpiresAt: 0, refreshExpiresAt: Date.now() - 1 });
  expect(getSession().status).toBe('logged_out');
  expect(window.localStorage.getItem(KEY)).toBeNull();
});

it('treats corrupt storage as logged out', () => {
  window.localStorage.setItem(KEY, '{oops');
  expect(getSession().status).toBe('logged_out');
});

it('returns the same snapshot until something changes', () => {
  store();
  expect(getSession()).toBe(getSession());
});

it('refreshes once for simultaneous callers and stores the rotated pair', async () => {
  store({ accessExpiresAt: 0 });
  global.fetch.mockResolvedValue(reply(200, { access: 'new-access', refresh: 'new-refresh' }));
  expect(await Promise.all([getAccessToken(), getAccessToken()])).toEqual(['new-access', 'new-access']);
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(stored()).toMatchObject({ access: 'new-access', refresh: 'new-refresh', user: { id: 1 } });
});

it('uses a token another tab already refreshed', async () => {
  store({ access: 'from-other-tab' });
  expect(await refreshSession('old-access')).toBe('from-other-tab');
  expect(global.fetch).not.toHaveBeenCalled();
});

it('does not bring a login back when the user logs out during a refresh', async () => {
  store({ accessExpiresAt: 0 });
  global.fetch.mockImplementation(async () => { logout(); return reply(200, { access: 'x', refresh: 'y' }); });
  expect(await getAccessToken()).toBeNull();
  expect(window.localStorage.getItem(KEY)).toBeNull();
});

it('logs out on a rejected refresh token but not on a network failure', async () => {
  store({ accessExpiresAt: 0 });
  global.fetch.mockRejectedValueOnce(new TypeError('failed'));
  await expect(getAccessToken()).rejects.toMatchObject({ code: 'network_error' });
  expect(getSession().status).toBe('expired');
  global.fetch.mockResolvedValueOnce(reply(401, {}));
  expect(await getAccessToken()).toBeNull();
  expect(getSession().status).toBe('logged_out');
});

it('authFetch refreshes after a 401 and retries once with the new token', async () => {
  store();
  global.fetch
    .mockResolvedValueOnce(reply(401, {}))
    .mockResolvedValueOnce(reply(200, { access: 'new-access' }))
    .mockResolvedValueOnce(reply(200, { fine: true }));
  const response = await authFetch('http://api.test/projects', { headers: { 'X-Extra': '1' } });
  expect(response.status).toBe(200);
  const { headers } = global.fetch.mock.calls[2][1];
  expect(headers.get('Authorization')).toBe('Bearer new-access');
  expect(headers.get('X-Extra')).toBe('1');
  expect(stored().refresh).toBe('old-refresh');
});

it('ignores a rejection of a token that has since been replaced', () => {
  store();
  expireAccessToken('some-older-token');
  expect(getSession().status).toBe('logged_in');
});

it('tells subscribers when the access token runs out', () => {
  jest.useFakeTimers();
  store();
  const listener = jest.fn();
  const unsubscribe = subscribe(listener);
  jest.advanceTimersByTime(HOUR * 1000);
  expect(listener).toHaveBeenCalled();
  expect(getSession().status).toBe('expired');
  unsubscribe();
});

it('sends the token with a question, and only a login code ends the session', async () => {
  store();
  global.fetch.mockResolvedValueOnce(reply(401, { error: { code: 'invalid_api_key', message: 'no' } }));
  await expect(postDiagnose('s', 'q')).rejects.toMatchObject({ code: 'invalid_api_key' });
  expect(global.fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer old-access');
  expect(getSession().status).toBe('logged_in');

  global.fetch.mockResolvedValueOnce(reply(401, { error: { code: 'invalid_token', message: 'no' } }));
  await expect(postDiagnose('s', 'q')).rejects.toMatchObject({ code: 'invalid_token' });
  expect(getSession().status).toBe('expired');

  await expect(postDiagnose('s', 'q')).rejects.toMatchObject({ code: 'login_required' });
  expect(global.fetch).toHaveBeenCalledTimes(2);
});
