import { create } from 'zustand';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchMe, saveCommunity, saveDisplayName, type Profile } from './api';

type Status = 'loading' | 'signedOut' | 'signedIn';

interface AccountState {
  status: Status;
  email: string | null;
  profile: Profile | null;
  error: string | null;
  /** Subscribes to Supabase Auth once; returns the unsubscribe function. */
  start: (client: SupabaseClient) => () => void;
  setName: (client: SupabaseClient, name: string) => Promise<void>;
  setCommunity: (client: SupabaseClient, code: string) => Promise<void>;
}

export const useAccount = create<AccountState>((set) => ({
  status: 'loading',
  email: null,
  profile: null,
  error: null,
  start: (client) => {
    const onSession = async (email: string | null | undefined, signedIn: boolean) => {
      if (!signedIn) {
        set({ status: 'signedOut', email: null, profile: null });
        return;
      }
      set({ status: 'signedIn', email: email ?? null });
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
    return () => data.subscription.unsubscribe();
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
