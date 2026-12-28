import { useState, type FormEvent } from 'react';
import { MyData } from './MyData';
import type { SupabaseClient } from '@supabase/supabase-js';
import { BottomSheet, msUntil, useNow } from '../common';
import { CommunityPicker } from '../communities';
import { sendEmailLink, signInWithApple, signInWithGoogle, signOut, verifyEmailOtp } from './api';
import { checkDisplayName, looksLikeEmail, NAME_MAX } from './displayName';
import { useAccount } from './store';
import { getTurnstileToken } from './turnstile';

interface Props {
  client: SupabaseClient;
  /** Short line above the sign-in form, e.g. why signing in is needed here. */
  reason?: string;
  /** From an invite link: the inviter's community, offered first (requirement §6.2). */
  suggested?: { code: string; name: string; by: string | null } | null;
}

const inputClass =
  'w-full rounded-xl border border-line bg-chip px-3 py-2.5 text-base text-ink placeholder:text-muted focus:outline-2 focus:outline-accent';
const primaryClass =
  'min-h-11 w-full rounded-xl bg-accent px-4 font-semibold text-on-accent disabled:opacity-60';
const secondaryClass = 'min-h-11 w-full rounded-xl border border-line bg-chip px-4 font-semibold disabled:opacity-60';

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function SignInForm({ client, reason }: Props) {
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'verifying'>('idle');
  const [error, setError] = useState<string | null>(null);
  const google = import.meta.env.VITE_GOOGLE_SIGNIN === 'true';
  const apple = import.meta.env.VITE_APPLE_SIGNIN === 'true';
  const hasSocial = google || apple;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!looksLikeEmail(email)) {
      setError('Enter a valid email address.');
      return;
    }
    setError(null);
    setState('sending');
    try {
      const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY;
      if (!siteKey) throw new Error('Sign-in is not configured (missing Turnstile site key).');
      await sendEmailLink(client, email, await getTurnstileToken(siteKey));
      setState('sent');
    } catch (err) {
      setError(errorText(err));
      setState('idle');
    }
  };

  const verifyCode = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = otp.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleaned)) {
      setError('Enter the 6-digit code from your email.');
      return;
    }
    setError(null);
    setState('verifying');
    try {
      await verifyEmailOtp(client, email, cleaned);
    } catch (err) {
      setError(errorText(err));
      setState('sent');
    }
  };

  if (state === 'sent' || state === 'verifying') {
    return (
      <div className="space-y-3" role="status">
        <h2 className="text-[17px] font-bold">Check your email</h2>
        <p className="text-sm text-muted">
          We sent a sign-in link and 6-digit code to <b className="text-ink">{email.trim()}</b>. Open the link on this device, or enter the code below:
        </p>
        <form onSubmit={verifyCode} className="space-y-2" noValidate>
          <input
            className={`${inputClass} text-center font-mono text-lg tracking-[0.25em]`}
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="000000"
            aria-label="6-digit sign-in code"
            maxLength={6}
            value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
          />
          {error && (
            <p className="text-sm text-accent" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className={primaryClass} disabled={state === 'verifying' || otp.length < 6}>
            {state === 'verifying' ? 'Verifying…' : 'Verify 6-digit code'}
          </button>
        </form>
        <button
          type="button"
          className={secondaryClass}
          onClick={() => {
            setError(null);
            setOtp('');
            setState('idle');
          }}
        >
          Use another email
        </button>
      </div>
    );
  }

  return (
    <form className="space-y-3" onSubmit={submit} noValidate>
      <h2 className="text-[17px] font-bold">Join your neighbours</h2>
      {reason && <p className="text-muted">{reason}</p>}
      {hasSocial && (
        <div className="space-y-2">
          {google && (
            <button
              type="button"
              className={primaryClass}
              onClick={() => signInWithGoogle(client).catch((err: unknown) => setError(errorText(err)))}
            >
              Continue with Google
            </button>
          )}
          {apple && (
            <button
              type="button"
              className={secondaryClass}
              onClick={() => signInWithApple(client).catch((err: unknown) => setError(errorText(err)))}
            >
              Continue with Apple
            </button>
          )}
          <div className="flex items-center gap-2 py-0.5 text-xs text-muted">
            <i className="h-px flex-1 bg-line" aria-hidden="true" />
            <span>or sign in with email</span>
            <i className="h-px flex-1 bg-line" aria-hidden="true" />
          </div>
        </div>
      )}
      <label className="block space-y-1">
        <span className="text-sm font-semibold text-muted">Email</span>
        <input
          className={inputClass}
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </label>
      {error && (
        <p className="text-sm text-accent" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className={hasSocial ? secondaryClass : primaryClass} disabled={state === 'sending'}>
        {state === 'sending' ? 'Sending…' : 'Email me a sign-in link & code'}
      </button>
      <p className="text-xs text-muted">No password to remember — we send a one-time link or 6-digit code and use your email only to sign you in.</p>
    </form>
  );
}

function NameForm({ client }: { client: SupabaseClient }) {
  const setName = useAccount((s) => s.setName);
  const [name, setNameInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const check = checkDisplayName(name);
    if (!check.ok) {
      setError(check.reason);
      return;
    }
    setSaving(true);
    try {
      await setName(client, check.name);
      setError(null);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="space-y-3" onSubmit={submit} noValidate>
      <h2 className="text-[17px] font-bold">What should neighbours call you?</h2>
      <p className="text-muted">Your name shows on your house and your posts.</p>
      <input
        className={inputClass}
        autoComplete="nickname"
        maxLength={NAME_MAX}
        placeholder="e.g. Mina"
        value={name}
        onChange={(e) => setNameInput(e.target.value)}
      />
      {error && (
        <p className="text-sm text-accent" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className={primaryClass} disabled={saving}>
        {saving ? 'Saving…' : 'Save my name'}
      </button>
    </form>
  );
}

function CommunityStep({ client, suggested }: { client: SupabaseClient; suggested?: Props['suggested'] }) {
  const setCommunity = useAccount((s) => s.setCommunity);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pick = async (code: string) => {
    setBusy(true);
    try {
      await setCommunity(client, code);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2">
      <h2 className="text-[17px] font-bold">Which community do you live in?</h2>
      <p className="text-muted">Your tent goes up in its corner of the settlement. You can change it once every 90 days.</p>
      {error && (
        <p className="text-sm text-accent" role="alert">
          {error}
        </p>
      )}
      {suggested && (
        <button type="button" disabled={busy} onClick={() => void pick(suggested.code)} className="min-h-11 w-full rounded-xl bg-accent px-3 font-semibold text-on-accent disabled:opacity-50">
          I live in {suggested.name}
          {suggested.by ? ` too (like ${suggested.by})` : ''}
        </button>
      )}
      {suggested && <p className="text-[12.5px] text-muted">Or choose another community:</p>}
      <CommunityPicker client={client} busy={busy} onPick={pick} />
    </div>
  );
}

function ChangeCommunity({ client, current, changeFrom }: { client: SupabaseClient; current: string; changeFrom: Date | null }) {
  const setCommunity = useAccount((s) => s.setCommunity);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const now = useNow();
  if (changeFrom) {
    const days = Math.ceil(msUntil(changeFrom, now) / 86_400_000);
    return <p className="text-xs text-muted">You can change your community again in {days} day{days === 1 ? '' : 's'}.</p>;
  }
  const pick = async (code: string) => {
    if (code === current) {
      setOpen(false);
      return;
    }
    setBusy(true);
    try {
      await setCommunity(client, code);
      setOpen(false);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" className="text-sm font-semibold text-accent underline-offset-2 hover:underline" onClick={() => setOpen(true)}>
        Change community
      </button>
      {open && (
        <BottomSheet title="Change community" onClose={() => setOpen(false)}>
          <p className="mb-2 text-sm text-muted">After a change you can change again in 90 days. Your house level stays.</p>
          {error && (
            <p className="mb-2 text-sm text-accent" role="alert">
              {error}
            </p>
          )}
          <CommunityPicker client={client} current={current} busy={busy} onPick={pick} />
        </BottomSheet>
      )}
    </>
  );
}

/** Compact community line + Change community button for the Home header bar. */
export function CommunityLine({ client }: { client: SupabaseClient }) {
  const profile = useAccount((s) => s.profile);
  if (!profile?.communityCode || !profile.communityName) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <p>
        <span className="text-muted">Community </span>
        <b>{profile.communityName}</b>
      </p>
      <ChangeCommunity client={client} current={profile.communityCode} changeFrom={profile.communityChangeFrom} />
    </div>
  );
}

/** Sign in, choose a name, or see who is signed in. */
export function AccountPanel({ client, reason, suggested }: Props) {
  const { status, email, profile, error } = useAccount();
  const [signOutError, setSignOutError] = useState<string | null>(null);

  if (status === 'loading') return <p className="text-muted">Loading…</p>;
  if (status === 'signedOut') return <SignInForm client={client} reason={reason} />;
  if (error && !profile) {
    return (
      <p className="text-accent" role="alert">
        Could not load your account: {error}
      </p>
    );
  }
  if (!profile) return <p className="text-muted">Loading your account…</p>;
  if (!profile.displayName) return <NameForm client={client} />;
  if (!profile.communityCode) return <CommunityStep client={client} suggested={suggested} />;

  return (
    <div className="space-y-3">
      <h2 className="text-[17px] font-bold">Hi, {profile.displayName}</h2>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p>
          <span className="text-muted">Community </span>
          <b>{profile.communityName}</b>
        </p>
        <ChangeCommunity client={client} current={profile.communityCode} changeFrom={profile.communityChangeFrom} />
      </div>
      {email && <p className="text-sm text-muted">Signed in as {email}</p>}
      {signOutError && (
        <p className="text-sm text-accent" role="alert">
          {signOutError}
        </p>
      )}
      <button
        type="button"
        className={secondaryClass}
        onClick={() => {
          useAccount.getState().leaving();
          signOut(client).catch((err: unknown) => setSignOutError(errorText(err)));
        }}
      >
        Sign out
      </button>
      <MyData client={client} />
    </div>
  );
}
