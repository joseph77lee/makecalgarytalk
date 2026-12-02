/**
 * Identity session (requirement.md v1.54 §5.1, §6.1): no account until the player starts with a
 * community (or asks for "near me"); then an anonymous account after a Turnstile check and a
 * random villager look with the suggested nickname (no form). Optional Google linking.
 * Dependencies are injected so the flow can be tested with fakes.
 */
import { randomLook, type AvatarLook } from '../common';
import type { SupabaseClient } from '@supabase/supabase-js';
import { create } from 'zustand';
import { identityApi, type Profile, type ServerIdentity } from './api';
import { isDevSession, signInDevUser, type DevUser } from './devSession';
import { NICKNAME_MESSAGES, suggestNickname } from './nickname';
import { SHIRT_COLORS } from './shirts';

/**
 * True when the saved session belongs to an account that still exists. A session left from a
 * deleted account (or a reset database) is dropped on this device so a new account can be made;
 * a network problem keeps it. Checked only before making an account, not on every load.
 */
async function liveSession(c: SupabaseClient): Promise<boolean> {
  const { data } = await c.auth.getSession();
  if (!data.session) return false;
  const { error } = await c.auth.getUser();
  if (error && [401, 403, 404].includes(error.status ?? 0)) {
    await c.auth.signOut({ scope: 'local' });
    return false;
  }
  return true;
}

/** welcome = the first-visit card (no profile yet); starting = creating the account and villager. */
export type IdentityStatus = 'loading' | 'no-config' | 'welcome' | 'starting' | 'ready' | 'error';

export interface IdentityDeps {
  getClient: () => SupabaseClient | null;
  /** One Turnstile token (single use). */
  captcha: () => Promise<string>;
  /** Random numbers for the first villager and nickname (tests pass a fixed one). */
  random?: () => number;
  /** Dev builds only: sign in as a seeded dev user instead of anonymously. */
  devUser: DevUser | null;
  /** Where Google sends the player back (the app's URL). */
  redirectTo: () => string;
}

export interface IdentityState {
  status: IdentityStatus;
  error: string | null;
  isAnonymous: boolean;
  profile: Profile | null;
  changesSeenToday: boolean;
  /** I saved the look form at least once (v1.57 §5.3). */
  customized: boolean;
  init: () => Promise<void>;
  /** Makes sure there is a (anonymous) session; returns an error message or null. */
  ensureSession: () => Promise<string | null>;
  /**
   * First visit: account (if needed), a random villager and nickname, then `then` (the app picks
   * the community there) before the game starts. Returns an error message or null.
   */
  start: (then?: () => Promise<string | null>) => Promise<string | null>;
  /** Returns an error message to show, or null when saved. */
  saveProfile: (nickname: string, shirt: number, look: AvatarLook) => Promise<string | null>;
  markChangesSeen: () => void;
  linkGoogle: () => Promise<string | null>;
  signInWithGoogle: () => Promise<string | null>;
  /**
   * Links this account to an email (v1.55 §6.1): Supabase Auth sends a confirmation link; opening
   * it makes the account permanent (same progress). Returns an error message, or null when sent.
   */
  linkEmail: (email: string) => Promise<string | null>;
  /** Signs in on this device with an email already linked elsewhere (a sign-in link). Message or null. */
  signInWithEmail: (email: string) => Promise<string | null>;
}

/** Messages for emails that cannot link an account (v1.55 §6.1). */
export const LINK_EMAIL_MESSAGES = {
  format: 'Please enter an email address like name@example.com.',
  disposable: 'Please use an email you keep (throwaway addresses cannot link an account).',
  taken: 'This email is already linked to a villager. Use "Sign in with email" to continue with it.',
} as const;

const SAVE_MESSAGES = { ...NICKNAME_MESSAGES, shirt: 'Please pick a shirt colour.', look: 'Please choose how your villager looks.' } as const;

export function createIdentityStore(deps: IdentityDeps) {
  const client = (): SupabaseClient => {
    const c = deps.getClient();
    if (!c) throw new Error('Supabase is not configured');
    return c;
  };

  return create<IdentityState>((set, get) => {
    const apply = (s: ServerIdentity) =>
      set({ isAnonymous: s.is_anonymous, profile: s.profile, changesSeenToday: s.changes_seen_today, customized: s.customized === true });

    return {
      status: 'loading',
      error: null,
      isAnonymous: true,
      profile: null,
      changesSeenToday: false,
      customized: false,

      async init() {
        try {
          const c = deps.getClient();
          if (!c) return set({ status: 'no-config' });
          set({ status: 'loading', error: null });
          if (deps.devUser) {
            if (!(await isDevSession(c, deps.devUser))) await signInDevUser(c, deps.devUser, await deps.captcha());
          } else {
            const { data } = await c.auth.getSession();
            // No account yet: the first-visit card; the account is made when the player starts.
            if (!data.session) return set({ status: 'welcome' });
          }
          const me = await identityApi.getProfile(c);
          apply(me);
          set({ status: me.profile ? 'ready' : 'welcome' });
        } catch (e) {
          set({ status: 'error', error: e instanceof Error ? e.message : String(e) });
        }
      },

      async ensureSession() {
        try {
          const c = client();
          if (await liveSession(c)) return null;
          const { error } = await c.auth.signInAnonymously({ options: { captchaToken: await deps.captcha() } });
          return error ? error.message : null;
        } catch (e) {
          return e instanceof Error ? e.message : String(e);
        }
      },

      async start(then) {
        if (get().status === 'starting') return null;
        set({ status: 'starting', error: null });
        const fail = (message: string) => {
          set({ status: 'welcome', error: message });
          return message;
        };
        try {
          const signIn = await get().ensureSession();
          if (signIn) return fail(signIn);
          const c = client();
          if (!get().profile) {
            const me = await identityApi.getProfile(c);
            apply(me);
          }
          // A random villager and the suggested nickname (§5.1); a rare refused nickname tries again.
          const random = deps.random ?? Math.random;
          for (let tries = 0; !get().profile && tries < 5; tries++) {
            const r = await identityApi.saveProfile(c, suggestNickname(random), Math.floor(random() * SHIRT_COLORS.length), randomLook(random));
            if (r.ok) apply(r);
            else if (r.problem !== 'blocked' && r.problem !== 'characters') return fail(SAVE_MESSAGES[r.problem]);
          }
          if (!get().profile) return fail('Could not make your villager. Please try again.');
          const after = then ? await then() : null;
          if (after) return fail(after);
          set({ status: 'ready' });
          return null;
        } catch (e) {
          return fail(e instanceof Error ? e.message : String(e));
        }
      },

      async saveProfile(nickname, shirt, look) {
        try {
          const r = await identityApi.saveProfile(client(), nickname, shirt, look);
          if (!r.ok) return SAVE_MESSAGES[r.problem];
          apply(r);
          set({ status: 'ready' });
          return null;
        } catch (e) {
          return e instanceof Error ? e.message : String(e);
        }
      },

      markChangesSeen() {
        if (get().changesSeenToday) return;
        set({ changesSeenToday: true });
        identityApi.markChangesSeen(client()).catch(() => {
          // Not critical: the panel may show once more on the next visit.
        });
      },

      async linkGoogle() {
        const { error } = await client().auth.linkIdentity({ provider: 'google', options: { redirectTo: deps.redirectTo() } });
        if (!error) return null;
        return /already|exists/i.test(error.message)
          ? 'This Google account already has a MakeCalgaryTalk record. Use "Sign in with Google" to continue with it.'
          : error.message;
      },

      async signInWithGoogle() {
        const { error } = await client().auth.signInWithOAuth({ provider: 'google', options: { redirectTo: deps.redirectTo() } });
        return error ? error.message : null;
      },

      async linkEmail(email) {
        try {
          const c = client();
          const address = email.trim();
          const check = await identityApi.checkLinkEmail(c, address);
          if (!check.ok) return LINK_EMAIL_MESSAGES[check.problem];
          const { error } = await c.auth.updateUser({ email: address }, { emailRedirectTo: deps.redirectTo() });
          if (!error) return null;
          return /already|registered|exists/i.test(error.message) ? LINK_EMAIL_MESSAGES.taken : error.message;
        } catch (e) {
          return e instanceof Error ? e.message : String(e);
        }
      },

      async signInWithEmail(email) {
        const address = email.trim();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)) return LINK_EMAIL_MESSAGES.format;
        const { error } = await client().auth.signInWithOtp({ email: address, options: { shouldCreateUser: false, emailRedirectTo: deps.redirectTo() } });
        if (!error) return null;
        return /signups? not allowed|not found|invalid/i.test(error.message) ? 'No villager is linked to this email yet.' : error.message;
      },
    };
  });
}
