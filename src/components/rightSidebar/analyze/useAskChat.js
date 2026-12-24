import { useCallback, useEffect } from 'react';
import { useRecoilState } from 'recoil';
import { askChatAtom } from '../atoms';
import { sessionKey } from './useAnalyzeSession';

const CLOSED = { key: null, open: false };

// The chat belongs to the place the panel is showing (`shown`: { kind, entityId,
// name }, or null). Showing anything else, by switching tab or picking another
// place, closes it for good rather than hiding it, so it never sits beside the
// wrong panel or pops back open by itself. Only the window closes: each place's
// questions and answers stay in analyzeSessionsAtom for the next time.
export default function useAskChat(shown) {
  const [askChat, setAskChat] = useRecoilState(askChatAtom);
  const shownKey = shown ? sessionKey(shown.kind, shown.entityId) : null;
  const isOpen = askChat.open && shownKey != null && askChat.key === shownKey;

  useEffect(() => {
    if (askChat.open && !isOpen) setAskChat(CLOSED);
  }, [askChat.open, isOpen, setAskChat]);

  const openChat = useCallback(() => {
    if (shownKey) setAskChat({ key: shownKey, open: true });
  }, [shownKey, setAskChat]);
  const closeChat = useCallback(() => setAskChat(CLOSED), [setAskChat]);

  return { isOpen, chatKey: shownKey, openChat, closeChat };
}
