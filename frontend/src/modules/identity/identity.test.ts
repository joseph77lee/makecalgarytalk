import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import type { AvatarLook } from '../common';
import type { ServerIdentity } from './api';
import { devUserFromSearch } from './devSession';
import { cleanNickname, nicknameHint, suggestNickname } from './nickname';
import { SHIRT_COLORS, shirtColor } from './shirts';
import { createIdentityStore, type IdentityDeps } from './store';

const me = (patch: Partial<ServerIdentity> = {}): ServerIdentity => ({
  calgary_day: '2026-12-01',
  is_anonymous: true,
  profile: null,
  changes_seen_today: false,
  ...patch,
});

function setup(opts: { session?: { user: { email?: string } } | null; identity?: ServerIdentity; save?: unknown; devUser?: IdentityDeps['devUser']; linkError?: string; otpError?: string; userError?: { status: number; message: string } } = {}) {
  let userError = opts.userError ?? null;
  let session = opts.session ?? null;
  let identity = opts.identity ?? me();
  const auth = {
    getSession: vi.fn(async () => ({ data: { session } })),
    getUser: vi.fn(async () => (userError ? { data: { user: null }, error: userError } : { data: { user: session?.user ?? null }, error: null })),
    signInAnonymously: vi.fn(async (...args: unknown[]) => {
      void args;
      session = { user: {} };
      userError = null;
      return { error: null };
    }),
    signInWithPassword: vi.fn(async (a: { email: string }) => {
      session = { user: { email: a.email } };
      return { error: null };
    }),
    signOut: vi.fn(async () => {
      session = null;
      return { error: null };
    }),
    linkIdentity: vi.fn(async () => ({ error: opts.linkError ? { message: opts.linkError } : null })),
    updateUser: vi.fn(async (...args: unknown[]) => {
      void args;
      return { error: opts.linkError ? { message: opts.linkError } : null };
    }),
    signInWithOtp: vi.fn(async (...args: unknown[]) => {
      void args;
      return { error: opts.otpError ? { message: opts.otpError } : null };
    }),
    signInWithOAuth: vi.fn(async () => ({ error: null })),
  };
  const rpc = vi.fn(async (fn: string, args: Record<string, unknown>) => {
    if (fn === 'identity_get_profile') return { data: identity, error: null };
    if (fn === 'identity_save_profile') {
      if (opts.save) return { data: opts.save, error: null };
      identity = me({ profile: { nickname: args.p_nickname as string, shirt: args.p_shirt as number, look: (args.p_look as AvatarLook) ?? null } });
      return { data: { ok: true, ...identity }, error: null };
    }
    if (fn === 'identity_mark_changes_seen') return { data: me({ ...identity, changes_seen_today: true }), error: null };
    if (fn === 'identity_check_link_email') {
      const e = String(args.p_email);
      return { data: e.endsWith('@mailinator.com') ? { ok: false, problem: 'disposable' } : e.includes('@') ? { ok: true } : { ok: false, problem: 'format' }, error: null };
    }
    throw new Error(`unexpected rpc ${fn}`);
  });
  const captcha = vi.fn(async () => 'token-1');
  const useStore = createIdentityStore({
    getClient: () => ({ auth, rpc }) as unknown as SupabaseClient,
    captcha,
    devUser: opts.devUser ?? null,
    redirectTo: () => 'http://localhost:5180/',
  });
  return { useStore, auth, rpc, captcha };
}

const LOOK: AvatarLook = { age: 2, skin: 4, hair: 6, hair_colour: 8, skirt: true, beard: false, glasses: true };

describe('sign-in (requirement.md v1.54 §5.1, §6.1)', () => {
  it('a first visit makes no account before the player starts: the first-visit card, no bot check', async () => {
    const t = setup();
    await t.useStore.getState().init();
    expect(t.useStore.getState().status).toBe('welcome');
    expect(t.auth.signInAnonymously).not.toHaveBeenCalled();
    expect(t.captcha).not.toHaveBeenCalled();
  });

  it('a returning visitor keeps their session: no new account, no bot check', async () => {
    const t = setup({ session: { user: {} }, identity: me({ profile: { nickname: 'Snowy Moose', shirt: 3, look: null } }) });
    await t.useStore.getState().init();
    expect(t.auth.signInAnonymously).not.toHaveBeenCalled();
    expect(t.captcha).not.toHaveBeenCalled();
    expect(t.useStore.getState()).toMatchObject({ status: 'ready', profile: { nickname: 'Snowy Moose', shirt: 3 } });
  });

  it('a session without a profile (left after "near me") shows the first-visit card again', async () => {
    const t = setup({ session: { user: {} } });
    await t.useStore.getState().init();
    expect(t.useStore.getState().status).toBe('welcome');
  });

  it('dev builds sign in as a seeded dev user only when asked (?devuser=1|2)', async () => {
    expect(devUserFromSearch('')).toBeNull();
    expect(devUserFromSearch('?devuser=2')).toBe('2');
    expect(devUserFromSearch('?devuser=7')).toBeNull();
    const t = setup({ devUser: '2' });
    await t.useStore.getState().init();
    expect(t.auth.signInWithPassword).toHaveBeenCalledWith(expect.objectContaining({ email: 'dev2@makecalgarytalk.local', options: { captchaToken: 'token-1' } }));
    expect(t.auth.signInAnonymously).not.toHaveBeenCalled();
  });
});

describe('first visit: start with a community (v1.54 §5.1)', () => {
  it('starting makes the account after the bot check, a random villager with a suggested nickname, picks the community, then ready', async () => {
    const t = setup();
    await t.useStore.getState().init();
    const pick = vi.fn(async () => null);
    expect(await t.useStore.getState().start(pick)).toBeNull();
    expect(t.captcha).toHaveBeenCalledTimes(1);
    expect(t.auth.signInAnonymously).toHaveBeenCalledWith({ options: { captchaToken: 'token-1' } });
    const save = t.rpc.mock.calls.find((c) => c[0] === 'identity_save_profile')?.[1] as { p_nickname: string; p_shirt: number; p_look: AvatarLook };
    expect(nicknameHint(save.p_nickname)).toBeNull();
    expect(save.p_shirt).toBeGreaterThanOrEqual(0);
    expect(save.p_shirt).toBeLessThan(SHIRT_COLORS.length);
    expect(save.p_look).toEqual(expect.objectContaining({ age: expect.any(Number), skin: expect.any(Number) }));
    expect(pick).toHaveBeenCalledTimes(1);
    expect(t.useStore.getState().status).toBe('ready');
  });

  it('a saved session of a deleted account is dropped on this device and a new account is made', async () => {
    const t = setup({ session: { user: {} }, userError: { status: 403, message: 'User from sub claim in JWT does not exist' } });
    await t.useStore.getState().init();
    expect(t.useStore.getState().status).toBe('welcome');
    expect(await t.useStore.getState().start(async () => null)).toBeNull();
    expect(t.auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(t.auth.signInAnonymously).toHaveBeenCalledTimes(1);
    expect(t.useStore.getState().status).toBe('ready');
  });

  it('a network problem while checking the saved session keeps it (no new account)', async () => {
    const t = setup({ session: { user: {} }, userError: { status: 0, message: 'Failed to fetch' } });
    await t.useStore.getState().init();
    expect(await t.useStore.getState().start(async () => null)).toBeNull();
    expect(t.auth.signOut).not.toHaveBeenCalled();
    expect(t.auth.signInAnonymously).not.toHaveBeenCalled();
  });

  it('a session made by "near me" is reused: one bot check in total', async () => {
    const t = setup();
    await t.useStore.getState().init();
    expect(await t.useStore.getState().ensureSession()).toBeNull();
    await t.useStore.getState().start(async () => null);
    expect(t.captcha).toHaveBeenCalledTimes(1);
  });

  it('a failed bot check or community pick returns to the card with the reason', async () => {
    const t = setup();
    await t.useStore.getState().init();
    t.captcha.mockRejectedValueOnce(new Error('The bot check failed. Please try again.'));
    expect(await t.useStore.getState().start(async () => null)).toBe('The bot check failed. Please try again.');
    expect(t.useStore.getState().status).toBe('welcome');
    expect(await t.useStore.getState().start(async () => 'You can move again on Jan 3.')).toBe('You can move again on Jan 3.');
    expect(t.useStore.getState()).toMatchObject({ status: 'welcome', error: 'You can move again on Jan 3.' });
  });

  it('a refused nickname is replaced by another suggestion', async () => {
    const t = setup();
    let first = true;
    t.rpc.mockImplementation(async (fn: string, args: Record<string, unknown>) => {
      if (fn === 'identity_get_profile') return { data: me(), error: null };
      if (fn === 'identity_save_profile') {
        if (first) {
          first = false;
          return { data: { ok: false, problem: 'blocked' }, error: null };
        }
        return { data: { ok: true, ...me({ profile: { nickname: args.p_nickname as string, shirt: 0, look: null } }) }, error: null };
      }
      throw new Error(fn);
    });
    await t.useStore.getState().init();
    expect(await t.useStore.getState().start(async () => null)).toBeNull();
    expect(t.rpc.mock.calls.filter((c) => c[0] === 'identity_save_profile')).toHaveLength(2);
  });
});

describe('profile', () => {
  it('saving from the profile sheet changes the villager and nickname', async () => {
    const t = setup({ session: { user: {} }, identity: me({ profile: { nickname: 'Jo', shirt: 0, look: null } }) });
    await t.useStore.getState().init();
    expect(await t.useStore.getState().saveProfile('Snowy Moose 42', 4, LOOK)).toBeNull();
    expect(t.rpc).toHaveBeenCalledWith('identity_save_profile', { p_nickname: 'Snowy Moose 42', p_shirt: 4, p_look: LOOK });
    expect(t.useStore.getState()).toMatchObject({ status: 'ready', profile: { nickname: 'Snowy Moose 42', shirt: 4, look: LOOK } });
  });

  it('shows the server\'s reason when a nickname is not allowed', async () => {
    const t = setup({ session: { user: {} }, identity: me({ profile: { nickname: 'Jo', shirt: 0, look: null } }), save: { ok: false, problem: 'blocked' } });
    await t.useStore.getState().init();
    expect(await t.useStore.getState().saveProfile('Admin', 1, LOOK)).toBe('Please choose a different nickname.');
  });

  it('"What changed since yesterday" is marked seen once per account per day', async () => {
    const t = setup({ session: { user: {} }, identity: me({ profile: { nickname: 'Jo', shirt: 0, look: null } }) });
    await t.useStore.getState().init();
    t.useStore.getState().markChangesSeen();
    t.useStore.getState().markChangesSeen();
    expect(t.useStore.getState().changesSeenToday).toBe(true);
    expect(t.rpc.mock.calls.filter((c) => c[0] === 'identity_mark_changes_seen')).toHaveLength(1);
  });
});

describe('Google linking (optional)', () => {
  it('links Google to the same account', async () => {
    const t = setup({ session: { user: {} } });
    expect(await t.useStore.getState().linkGoogle()).toBeNull();
    expect(t.auth.linkIdentity).toHaveBeenCalledWith({ provider: 'google', options: { redirectTo: 'http://localhost:5180/' } });
  });
  it('a Google account that already has a record suggests signing in with it instead', async () => {
    const t = setup({ session: { user: {} }, linkError: 'Identity is already linked to another user' });
    expect(await t.useStore.getState().linkGoogle()).toMatch(/Sign in with Google/);
  });
});

describe('nickname and shirt helpers', () => {
  it('suggested nicknames always fit the server rules', () => {
    for (let i = 0; i < 500; i++) {
      const n = suggestNickname();
      expect(nicknameHint(n)).toBeNull();
    }
    expect(suggestNickname(() => 0.999)).toMatch(/^\S+ \S+ \d{2}$/);
  });
  it('instant hints mirror the server length and character rules', () => {
    expect(cleanNickname('  Snowy   Moose ')).toBe('Snowy Moose');
    expect(nicknameHint('A')).toBe('length');
    expect(nicknameHint('Abcdefghijklmnopq')).toBe('length');
    expect(nicknameHint('눈사람')).toBeNull();
    expect(nicknameHint("Zoë O'Neil-B")).toBeNull();
    expect(nicknameHint('<b>hi</b>')).toBe('characters');
    expect(nicknameHint('...')).toBe('characters');
  });
  it('shirt colours: 8 like the server range, unknown → default', () => {
    expect(SHIRT_COLORS).toHaveLength(8);
    expect(shirtColor(3)).toBe(SHIRT_COLORS[3]);
    expect(shirtColor(null)).toBe(SHIRT_COLORS[0]);
    expect(shirtColor(42)).toBe(SHIRT_COLORS[0]);
  });
});

describe('linking an account by email (v1.55 §6.1)', () => {
  it('checks the email, then asks Auth to send the confirmation link back to the app', async () => {
    const t = setup({ session: { user: {} } });
    expect(await t.useStore.getState().linkEmail('  jo@example.org ')).toBeNull();
    expect(t.rpc).toHaveBeenCalledWith('identity_check_link_email', { p_email: 'jo@example.org' });
    expect(t.auth.updateUser).toHaveBeenCalledWith({ email: 'jo@example.org' }, { emailRedirectTo: 'http://localhost:5180/' });
  });

  it('refuses throwaway addresses before anything is sent', async () => {
    const t = setup({ session: { user: {} } });
    expect(await t.useStore.getState().linkEmail('jo@mailinator.com')).toMatch(/throwaway/);
    expect(t.auth.updateUser).not.toHaveBeenCalled();
  });

  it('an email already linked to another villager points to signing in', async () => {
    const t = setup({ session: { user: {} }, linkError: 'A user with this email address has already been registered' });
    expect(await t.useStore.getState().linkEmail('jo@example.org')).toMatch(/Sign in with email/);
  });

  it('signing in on another device sends a link without creating a new account', async () => {
    const t = setup({ session: { user: {} } });
    expect(await t.useStore.getState().signInWithEmail('jo@example.org')).toBeNull();
    expect(t.auth.signInWithOtp).toHaveBeenCalledWith({ email: 'jo@example.org', options: { shouldCreateUser: false, emailRedirectTo: 'http://localhost:5180/' } });
    expect(await t.useStore.getState().signInWithEmail('nope')).toMatch(/email address/);
    const u = setup({ session: { user: {} }, otpError: 'Signups not allowed for otp' });
    expect(await u.useStore.getState().signInWithEmail('new@example.org')).toBe('No villager is linked to this email yet.');
  });
});
