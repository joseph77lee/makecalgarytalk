import { create } from 'zustand';
import type { SupabaseClient } from '@supabase/supabase-js';
import { onRequestRefused } from '../common';
import { fetchMe, saveCommunity, saveDisplayName, type Profile } from './api';
import { checkSession } from './session';

type Status = 'loading' | 'signedOut' | 'signedIn';

interface AccountState {
  status: Status;
  email: string | null;
  profile: Profile | null;
  error: string | null;
  /** The sign-in ended without the user asking (requirement v2.33 §6.1): shown until they sign in again or close it. */
  ended: boolean;
  dismissEnded: () => void;
  /** Call right before signing out on purpose, so it is not reported as a lost sign-in. */
  leaving: () => void;
  /** Subscribes to Supabase Auth once; returns the unsubscribe function. */
  start: (client: SupabaseClient) => () => void;
  setName: (client: SupabaseClient, name: string) => Promise<void>;
  setCommunity: (client: SupabaseClient, code: string) => Promise<void>;
}

/** At most one forced refresh in this time: a page with many refused requests asks once. */
const REFUSED_COOLDOWN_MS = 10_000;
let askedToLeave = false;

export const useAccount = create<AccountState>((set, get) => ({
  status: 'loading',
  email: null,
  profile: null,
  error: null,
  ended: false,
  dismissEnded: () => set({ ended: false }),
  leaving: () => {
    askedToLeave = true;
  },
  start: (client) => {
    const onSession = async (email: string | null | undefined, signedIn: boolean) => {
      if (!signedIn) {
        const lost = get().status === 'signedIn' && !askedToLeave;
        askedToLeave = false;
        set((s) => ({ status: 'signedOut', email: null, profile: null, error: null, ended: s.ended || lost }));
        return;
      }
      askedToLeave = false;
      set({ status: 'signedIn', email: email ?? null, ended: false });
      try {
        set({ profile: await fetchMe(client), error: null });
      } catch (e) {
        set({ error: e instanceof Error ? e.message : String(e) });
      }
    };
    // Supabase calls this right away with the current session (INITIAL_SESSION), including a
    // session just created from an email link or Google redirect in the URL.
    const { data } = client.auth.onAuthStateChange((_event, session) => {
      // An email link or Google redirect leaves an empty "#" after Supabase reads the tokens.
      if (session && window.location.href.endsWith('#')) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
      // Defer: calling Supabase inside the callback can deadlock the auth lock.
      setTimeout(() => void onSession(session?.user.email, Boolean(session)), 0);
    });
    let checking = false;
    let lastRefused = -Infinity;
    const recheck = async (refused: boolean) => {
      if (checking || get().status !== 'signedIn') return;
      if (refused && Date.now() - lastRefused < REFUSED_COOLDOWN_MS) return;
      if (refused) lastRefused = Date.now();
      checking = true;
      const state = await checkSession(client, refused);
      checking = false;
      if (state !== 'gone' || get().status !== 'signedIn') return;
      await onSession(null, false);
    };
    const stopRefused = onRequestRefused(() => void recheck(true));
    const onVisible = () => {
      if (document.visibilityState === 'visible') void recheck(false);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopRefused();
      document.removeEventListener('visibilitychange', onVisible);
      data.subscription.unsubscribe();
    };
  },
  setName: async (client, name) => {
    const profile = await saveDisplayName(client, name);
    set({ profile, error: null });
  },
  setCommunity: async (client, code) => {
    const profile = await saveCommunity(client, code);
    set({ profile, error: null });
  },
}));
