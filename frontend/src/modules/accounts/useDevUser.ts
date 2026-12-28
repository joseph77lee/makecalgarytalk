import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  devUserFromSearch,
  isDevSession,
  readRememberedChoice,
  rememberChoice,
  resolveDevChoice,
  signInDevUser,
  type DevChoice,
} from './devSession';
import { useAccount } from './store';
import { getTurnstileToken } from './turnstile';

/**
 * Development only: signs in as a seeded local user so testing skips sign-in (see devSession.ts).
 * Returns an error message if that fails. Does nothing in production builds.
 */
export function useDevUser(client: SupabaseClient | null): string | null {
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!import.meta.env.DEV || !client) return;
    const choice = resolveDevChoice(devUserFromSearch(window.location.search), readRememberedChoice());
    rememberChoice(choice);
    void (async () => {
      try {
        if (choice === 'visitor') {
          const { data } = await client.auth.getSession();
          useAccount.getState().leaving();
          if (data.session) await client.auth.signOut({ scope: 'local' });
          return;
        }
        const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY;
        if (!siteKey) throw new Error('Dev sign-in needs VITE_TURNSTILE_SITE_KEY (the test key in .env.example).');
        if (!(await isDevSession(client, choice))) await signInDevUser(client, choice, await getTurnstileToken(siteKey));
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    })();
  }, [client]);
  return error;
}

/**
 * Development only: switch the signed-in dev user (or to a visitor) and reload. A visitor is
 * signed out before the reload, so no request runs with the old session.
 */
export async function switchDevUser(client: SupabaseClient, choice: DevChoice): Promise<void> {
  rememberChoice(choice);
  if (choice === 'visitor') useAccount.getState().leaving();
  if (choice === 'visitor') await client.auth.signOut({ scope: 'local' });
  const url = new URL(window.location.href);
  url.searchParams.set('devuser', choice);
  window.location.assign(url.toString());
}
