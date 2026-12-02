import { useState } from 'react';
import { EMAIL_LINKING, GOOGLE_LINKING, useIdentity } from './liveStore';

/**
 * "Keep your progress" in the profile sheet (requirement.md v1.55 §6.1): link the account with
 * Google or an email link, needed to help build the Community Hall. A player already linked on
 * another device signs in here instead.
 */
export function LinkAccountSection() {
  const isAnonymous = useIdentity((s) => s.isAnonymous);
  const linkGoogle = useIdentity((s) => s.linkGoogle);
  const signInWithGoogle = useIdentity((s) => s.signInWithGoogle);
  const linkEmail = useIdentity((s) => s.linkEmail);
  const signInWithEmail = useIdentity((s) => s.signInWithEmail);
  const [mode, setMode] = useState<'link' | 'sign-in'>('link');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  if (!GOOGLE_LINKING && !EMAIL_LINKING) return null;

  if (!isAnonymous) {
    return (
      <div className="mt-4 border-t border-slate-100 pt-4">
        <p className="text-xs text-emerald-700">✓ Your account is linked: your progress is kept on any device.</p>
      </div>
    );
  }

  const sendEmail = async () => {
    setBusy(true);
    setError(null);
    const problem = mode === 'link' ? await linkEmail(email) : await signInWithEmail(email);
    setBusy(false);
    if (problem) setError(problem);
    else setSentTo(email.trim());
  };

  return (
    <div className="mt-4 border-t border-slate-100 pt-4">
      <h3 className="text-sm font-semibold text-slate-700">{mode === 'link' ? 'Keep your progress' : 'Sign in on this device'}</h3>
      <p className="mb-2 mt-1 text-xs text-slate-500">
        {mode === 'link'
          ? 'Link your account to keep your progress on any device and to help build the Community Hall.'
          : 'Continue with the villager you linked on another device. This device\'s villager is replaced.'}
      </p>
      {GOOGLE_LINKING && (
        <button
          type="button"
          onClick={async () => setError(mode === 'link' ? await linkGoogle() : await signInWithGoogle())}
          className="w-full rounded-2xl border border-slate-200 py-2 text-sm font-semibold text-slate-700"
        >
          {mode === 'link' ? 'Link Google' : 'Sign in with Google'}
        </button>
      )}
      {EMAIL_LINKING &&
        (sentTo ? (
          <p role="status" className="mt-2 rounded-2xl bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
            📬 We sent a link to {sentTo}. Open it on this device to finish.
          </p>
        ) : (
          <form
            className="mt-2 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void sendEmail();
            }}
          >
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Your email"
              aria-label="Your email"
              autoComplete="email"
              className="min-w-0 flex-1 rounded-2xl border border-slate-200 px-3 py-2 text-sm"
            />
            <button type="submit" disabled={busy || !email.trim()} className="shrink-0 rounded-2xl bg-indigo-500 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {busy ? 'Sending…' : 'Send link'}
            </button>
          </form>
        ))}
      {EMAIL_LINKING && mode === 'link' && !sentTo && <p className="mt-1 text-[11px] text-slate-400">No password: we email you a link. Used only to sign in.</p>}
      {error && <p className="mt-2 text-xs text-rose-600">{error}</p>}
      <button
        type="button"
        onClick={() => {
          setMode(mode === 'link' ? 'sign-in' : 'link');
          setError(null);
          setSentTo(null);
        }}
        className="mt-2 w-full text-xs text-indigo-600"
      >
        {mode === 'link' ? 'Already linked on another device? Sign in' : 'Back to linking this villager'}
      </button>
    </div>
  );
}
