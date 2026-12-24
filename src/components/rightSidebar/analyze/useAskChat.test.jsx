import { fireEvent, render, screen } from '@testing-library/react';
import { RecoilRoot } from 'recoil';
import useAskChat from './useAskChat';
import AskCoreStackChat from './AskCoreStackChat';
import { analyzeSessionsAtom } from '../atoms';

jest.mock('../../../actions/askCoreStack', () => ({}));
window.HTMLElement.prototype.scrollIntoView = jest.fn();

const MWS = { kind: 'mws', entityId: '12_1' };
const VILLAGE = { kind: 'village', entityId: '404344', name: 'Goasol' };
const OTHER_VILLAGE = { kind: 'village', entityId: '404345', name: 'Sugapahari' };

const session = (text) => ({
  sessionId: 's', phase: 'ready', analysis: {}, chatUserId: 1, turns: [{ role: 'user', text, at: 'now' }],
});

function Host({ shown }) {
  const { isOpen, chatKey, openChat, closeChat } = useAskChat(shown);
  return (
    <>
      <button type="button" onClick={openChat} disabled={isOpen}>open</button>
      {isOpen && <AskCoreStackChat key={chatKey} {...shown} scope={{}} onClose={closeChat} />}
    </>
  );
}

const tree = (shown) => (
  <RecoilRoot initializeState={({ set }) => set(analyzeSessionsAtom, {
    'mws:12_1': session('MWS question'),
    'village:404344': session('Village question'),
  })}
  >
    <Host shown={shown} />
  </RecoilRoot>
);

const open = () => fireEvent.click(screen.getByText('open'));
const chatIsOpen = () => screen.queryByLabelText('Close chat') !== null;

beforeEach(() => {
  window.localStorage.setItem('kyl.auth', JSON.stringify({
    access: 'a', refresh: 'r', accessExpiresAt: Date.now() + 1e7, refreshExpiresAt: Date.now() + 2e7, user: { id: 1, username: 'demo' },
  }));
});

it('closes when the panel moves to another type, and picks up where it left off', () => {
  const { rerender } = render(tree(MWS));
  open();
  expect(screen.getByText('MWS question')).toBeTruthy();

  rerender(tree(VILLAGE));
  expect(chatIsOpen()).toBe(false);
  open();
  expect(screen.getByText('Village question')).toBeTruthy();
  expect(screen.queryByText('MWS question')).toBeNull();

  rerender(tree(MWS));
  expect(chatIsOpen()).toBe(false);
  open();
  expect(screen.getByText('MWS question')).toBeTruthy();
});

it('starts empty for another village and keeps the first one', () => {
  const { rerender } = render(tree(VILLAGE));
  open();
  rerender(tree(OTHER_VILLAGE));
  expect(chatIsOpen()).toBe(false);
  open();
  expect(screen.queryByText('Village question')).toBeNull();
  rerender(tree(VILLAGE));
  open();
  expect(screen.getByText('Village question')).toBeTruthy();
});

it('keeps the conversation when the user closes and reopens it', () => {
  render(tree(MWS));
  open();
  fireEvent.click(screen.getByLabelText('Close chat'));
  expect(chatIsOpen()).toBe(false);
  open();
  expect(screen.getByText('MWS question')).toBeTruthy();
});

it('does not come back by itself after a tab with no chat', () => {
  const { rerender } = render(tree(MWS));
  open();
  rerender(tree(null));
  rerender(tree(MWS));
  expect(chatIsOpen()).toBe(false);
});
