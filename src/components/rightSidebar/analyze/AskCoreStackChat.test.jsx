import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { RecoilRoot } from 'recoil';
import AskCoreStackChat from './AskCoreStackChat';
import { analyzeSessionsAtom } from '../atoms';
import { postDiagnose } from '../../../actions/askCoreStack';
import { expireAccessToken } from '../../../actions/auth';

jest.mock('../../../actions/askCoreStack', () => ({
  checkHealth: jest.fn(() => new Promise(() => {})),
  createSession: jest.fn(() => new Promise(() => {})),
  getSession: jest.fn(() => new Promise(() => {})),
  postFollowUps: jest.fn(() => new Promise(() => {})),
  postDiagnose: jest.fn(() => new Promise(() => {})),
  isLoginError: (err) => err.code === 'login_required' || err.code === 'invalid_token',
}));

// jsdom has no scrollIntoView, and the chat scrolls to the newest turn on mount.
window.HTMLElement.prototype.scrollIntoView = jest.fn();

const MWS_ID = '12_313813';
const USER = { id: 165, username: 'demo_user' };
const realFetch = global.fetch;

function storeLogin(user = USER) {
  window.localStorage.setItem('kyl.auth', JSON.stringify({
    access: 'access-1',
    refresh: 'refresh-1',
    accessExpiresAt: Date.now() + 3600000,
    refreshExpiresAt: Date.now() + 7200000,
    user,
  }));
}

beforeEach(() => {
  window.localStorage.clear();
  storeLogin();
});
afterEach(() => { global.fetch = realFetch; });

// A session the chat treats as usable: phase 'ready' with an analysis behind it.
function sessionWith(turns) {
  return {
    sessionId: 'ac46c354946947c7a543715d2553392b',
    phase: 'ready',
    analysis: { patterns: [{ id: 'groundwater.over_extraction', label: 'Groundwater over-extraction' }] },
    turns,
    chatUserId: USER.id,
    chatPending: false,
    chatError: null,
  };
}

function answer(extra) {
  return {
    role: 'assistant',
    text: 'Groundwater is falling here.',
    at: '2026-12-21T10:00:00.000Z',
    pattern_ids: [],
    in_scope: true,
    sources: [],
    based_on: ['core_stack'],
    search: { used: false, limit_reached: false, remaining_today: 18 },
    ...extra,
  };
}

function renderChat(turns) {
  return render(
    <RecoilRoot initializeState={({ set }) => set(analyzeSessionsAtom, { [`mws:${MWS_ID}`]: sessionWith(turns) })}>
      <AskCoreStackChat mwsId={MWS_ID} scope={{ state: 'JHARKHAND', district: 'DUMKA', tehsil: 'MASALIA' }} onClose={() => {}} />
    </RecoilRoot>,
  );
}

it('shows no Sources heading when the answer cited nothing', () => {
  renderChat([answer()]);
  expect(screen.getByText('Groundwater is falling here.')).toBeTruthy();
  expect(screen.queryByText('Sources')).toBeNull();
});

// Verbatim from the service's own example for turn 3, whose prose cites [1]-[3].
const CITED = [
  { id: 1, title: 'Annual Report 2009-10', url: 'http://afpro.org/wp-content/uploads/2021/09/2009-10.pdf', site: 'afpro.org', date: null },
  { id: 2, title: 'Drought hit', url: 'https://www.downtoearth.org.in/environment/drought-hit-33030', site: 'downtoearth.org.in', date: '2011' },
  { id: 3, title: "After Decades Of Drought-Proofing, J'khand Farms Still Depend On Rain", url: 'http://www.pratirodh.com/news/after-decades-of-drought-proofing-farms-still-depend-on-rain/', site: 'pratirodh.com', date: null },
];

it('lists cited sources as links, numbered to match the citations in the answer', () => {
  renderChat([answer({
    sources: CITED,
    based_on: ['core_stack', 'web', 'general_knowledge'],
    search: { used: true, limit_reached: false, remaining_today: 17 },
  })]);

  expect(screen.getByText('Sources')).toBeTruthy();

  const second = screen.getByText('Drought hit');
  expect(second.getAttribute('href')).toBe('https://www.downtoearth.org.in/environment/drought-hit-33030');
  expect(second.getAttribute('rel')).toBe('noopener noreferrer');
  expect(second.getAttribute('target')).toBe('_blank');

  // The marker is the source's own id, so [2] in the prose points at [2] here.
  expect(screen.getByText('[1]')).toBeTruthy();
  expect(screen.getByText('[2]')).toBeTruthy();
  expect(screen.getByText('[3]')).toBeTruthy();

  // A null date leaves the site standing alone, with no dangling separator.
  expect(screen.getByText('afpro.org')).toBeTruthy();
  expect(screen.getByText('downtoearth.org.in · 2011')).toBeTruthy();

  expect(screen.getByText('Web search')).toBeTruthy();
  expect(screen.getByText('General knowledge')).toBeTruthy();
});

it('notes the daily limit only when it has been reached', () => {
  const { unmount } = renderChat([answer({
    based_on: ['core_stack', 'general_knowledge'],
    search: { used: false, limit_reached: true, remaining_today: 0 },
  })]);
  expect(screen.getByText(/Today's web search limit is used up/)).toBeTruthy();
  expect(screen.getByText('General knowledge')).toBeTruthy();
  unmount();

  renderChat([answer()]);
  expect(screen.queryByText(/Today's web search limit is used up/)).toBeNull();
});

it('labels what the answer is based on even with no sources', () => {
  renderChat([answer({ based_on: ['core_stack'] })]);
  expect(screen.getByText('CoRE Stack data')).toBeTruthy();
  expect(screen.queryByText('Sources')).toBeNull();
});

it('keeps the out-of-scope hint and shows no basis chips for a refused question', () => {
  renderChat([answer({
    text: 'CoRE Stack can only answer questions about this place.',
    in_scope: false,
    based_on: [],
  })]);
  expect(screen.getByText(/Try asking about water, soil, crops or schemes here/)).toBeTruthy();
  expect(screen.queryByText('CoRE Stack data')).toBeNull();
});

it('asks for a login instead of showing the chat, and opens it once logged in', async () => {
  window.localStorage.clear();
  global.fetch = jest.fn(() => Promise.resolve({
    ok: true, status: 200, json: () => Promise.resolve({ access: 'a', refresh: 'r', user: USER }),
  }));
  renderChat([]);
  expect(screen.getByText('Log in to use Ask CoRE Stack')).toBeTruthy();
  expect(screen.getByText('Micro-watershed 12_313813 · DUMKA')).toBeTruthy();
  expect(screen.queryByPlaceholderText('Ask about this micro-watershed')).toBeNull();
  expect(screen.queryByText('Log out')).toBeNull();
  expect(screen.queryByText('Forgot password?')).toBeNull();
  expect(screen.getByText('Create an account').getAttribute('href')).toBe('https://dashboard.core-stack.org/');

  fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'demo_user' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret' } });
  fireEvent.click(screen.getByText('Log in'));
  expect(screen.getByText('Logging in')).toBeTruthy();
  expect(await screen.findByPlaceholderText('Ask about this micro-watershed')).toBeTruthy();
});

it('says when the details are wrong, and keeps the form', async () => {
  window.localStorage.clear();
  global.fetch = jest.fn(() => Promise.resolve({ ok: false, status: 401, json: () => Promise.resolve({}) }));
  renderChat([]);
  fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'demo_user' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'nope' } });
  fireEvent.click(screen.getByText('Log in'));
  expect(await screen.findByText('Username or password is incorrect.')).toBeTruthy();
  expect(screen.getByLabelText('Username').value).toBe('demo_user');
});

it('gives the question back after a login that expired mid-chat', async () => {
  postDiagnose.mockImplementationOnce(async () => {
    expireAccessToken('access-1');
    throw Object.assign(new Error('expired'), { code: 'invalid_token' });
  });
  renderChat([]);
  fireEvent.click(screen.getByText('Why is water short here?'));
  expect(await screen.findByText(/Your session has expired/)).toBeTruthy();
  expect(screen.getByLabelText('Username').value).toBe('demo_user');

  storeLogin();
  act(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'kyl.auth' })); });
  await waitFor(() => expect(screen.getByRole('textbox').value).toBe('Why is water short here?'));
});

it('shows any other failure as an error, without asking for a login', async () => {
  postDiagnose.mockImplementationOnce(() => Promise.reject(
    Object.assign(new Error('Bad API key'), { code: 'invalid_api_key', status: 401 }),
  ));
  renderChat([]);
  fireEvent.click(screen.getByText('Why is water short here?'));
  expect(await screen.findByText('Bad API key')).toBeTruthy();
  expect(screen.queryByText('Log in to use Ask CoRE Stack')).toBeNull();
});

it('hides the conversation on logout, and from the next person to log in', () => {
  renderChat([answer()]);
  fireEvent.click(screen.getByText('Log out'));
  expect(screen.queryByText('Groundwater is falling here.')).toBeNull();
  expect(window.localStorage.getItem('kyl.auth')).toBeNull();

  storeLogin({ id: 7, username: 'someone_else' });
  act(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'kyl.auth' })); });
  expect(screen.getByPlaceholderText('Ask about this micro-watershed')).toBeTruthy();
  expect(screen.queryByText('Groundwater is falling here.')).toBeNull();
});
