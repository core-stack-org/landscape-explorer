import { useSyncExternalStore } from 'react';
import { getSession, login, logout, subscribe } from './auth';

// The logged-in user, for any component. Re-renders on login, logout and
// expiry, including when they happen in another tab.
//   const { user, status, login, logout } = useAuth();
export default function useAuth() {
  const { status, user } = useSyncExternalStore(subscribe, getSession);
  return { status, user, isLoggedIn: status === 'logged_in', login, logout };
}
