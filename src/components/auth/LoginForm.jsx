import { useId, useState } from 'react';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import useAuth from '../../actions/useAuth';
import {
  colorInk, colorMuted, colorSurface, colorTrack, colorPrimaryHover, colorBad,
} from '../rightSidebar/sidebarTokens';

const REGISTER_URL = 'https://dashboard.core-stack.org/';
const FIELD_BORDER = '#8F88AE';

const NOTICE_STYLES = {
  warning: { background: '#FFF7EB', border: '1px solid #F5D49A', color: '#8A4300' },
  error: { background: '#FEF2F2', border: '1px solid #F8BDBD', color: '#991B1B' },
};

// CoRE Stack login, for any dashboard. Whatever renders it should watch
// `useAuth()` and swap it out once the user is logged in. The "Forgot
// password?" link only appears when it has somewhere to go.
export default function LoginForm({ title = 'Log in to CoRE Stack', forgotPasswordUrl, registerUrl = REGISTER_URL }) {
  const { status, user, login } = useAuth();
  const [username, setUsername] = useState(user?.username ?? '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(null);
  const id = useId();

  const submit = async (event) => {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      await login(username, password);
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  };

  let notice = null;
  if (error) notice = { kind: 'error', text: error.message };
  else if (status === 'expired' && !pending) {
    notice = { kind: 'warning', text: 'Your session has expired. Log in again to continue.' };
  }

  const wrongDetails = error?.code === 'invalid_credentials';
  const fieldStyle = {
    border: `1px solid ${wrongDetails ? colorBad : FIELD_BORDER}`,
    background: pending ? colorTrack : colorSurface,
    color: colorInk,
  };
  const fieldClass = 'w-full h-[42px] rounded-[10px] px-3 text-[14px] outline-none focus:ring-2 focus:ring-violet-300';
  const linkClass = 'font-semibold underline';

  return (
    <form onSubmit={submit} className="w-full max-w-[420px] mx-auto px-6 py-10">
      <h2 className="text-[19px] font-bold mb-5" style={{ color: colorInk }}>{title}</h2>

      {notice && (
        <p role="alert" className="text-[12px] rounded-[10px] px-3 py-2.5 mb-5" style={NOTICE_STYLES[notice.kind]}>
          {notice.text}
        </p>
      )}

      <label htmlFor={`${id}-username`} className="block text-[12px] font-semibold mb-1.5" style={{ color: colorInk }}>
        Username
      </label>
      <input
        id={`${id}-username`}
        type="text"
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        required
        disabled={pending}
        aria-invalid={wrongDetails}
        value={username}
        onChange={(event) => setUsername(event.target.value)}
        className={`${fieldClass} mb-3.5`}
        style={fieldStyle}
      />

      <label htmlFor={`${id}-password`} className="block text-[12px] font-semibold mb-1.5" style={{ color: colorInk }}>
        Password
      </label>
      <div className="relative">
        <input
          id={`${id}-password`}
          type={showPassword ? 'text' : 'password'}
          autoComplete="current-password"
          required
          disabled={pending}
          aria-invalid={wrongDetails}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className={`${fieldClass} pr-11`}
          style={fieldStyle}
        />
        <button
          type="button"
          onClick={() => setShowPassword((shown) => !shown)}
          aria-label={showPassword ? 'Hide password' : 'Show password'}
          className="absolute right-0 top-0 h-full px-3"
          style={{ color: colorMuted }}
        >
          {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
        </button>
      </div>

      {forgotPasswordUrl && (
        <div className="text-right text-[12px] mt-2.5">
          <a href={forgotPasswordUrl} target="_blank" rel="noopener noreferrer" className={linkClass} style={{ color: colorPrimaryHover }}>
            Forgot password?
          </a>
        </div>
      )}

      <button
        type="submit"
        disabled={pending}
        className="w-full h-[42px] mt-5 rounded-[10px] text-[14px] font-semibold flex items-center justify-center gap-2"
        style={{ background: colorPrimaryHover, color: '#FFFFFF' }}
      >
        {pending && <Loader2 size={15} className="animate-spin" aria-hidden="true" />}
        {pending ? 'Logging in' : 'Log in'}
      </button>

      <p className="text-center text-[12px] mt-4" style={{ color: colorMuted }}>
        New to CoRE Stack?{' '}
        <a href={registerUrl} target="_blank" rel="noopener noreferrer" className={linkClass} style={{ color: colorPrimaryHover }}>
          Create an account
        </a>
      </p>
    </form>
  );
}
