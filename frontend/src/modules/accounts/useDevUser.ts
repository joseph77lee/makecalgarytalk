import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { devUserFromSearch, isDevSession, signInDevUser } from './devSession';
import { getTurnstileToken } from './turnstile';

/**
 * Development only: `?devuser=1|2` signs in as a seeded local user. Returns an error message if
 * that fails. Does nothing in production builds.
 */
export function useDevUser(client: SupabaseClient | null): string | null {
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!import.meta.env.DEV || !client) return;
    const user = devUserFromSearch(window.location.search);
    const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY;
    if (!user || !siteKey) return;
    void (async () => {
      try {
        if (!(await isDevSession(client, user))) await signInDevUser(client, user, await getTurnstileToken(siteKey));
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    })();
  }, [client]);
  return error;
}
