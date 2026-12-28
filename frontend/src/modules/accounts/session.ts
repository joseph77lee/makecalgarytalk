import type { SupabaseClient } from '@supabase/supabase-js';

export type SessionCheck = 'ok' | 'gone' | 'unknown';

/** A network or server hiccup, which says nothing about the session. */
function isTemporary(error: { name?: string; status?: number }): boolean {
  return error.name === 'AuthRetryableFetchError' || error.status === undefined || error.status === 0 || error.status === 429 || error.status >= 500;
}

/**
 * Is the sign-in this page shows still there? supabase-js reads the session from storage on every
 * request and says nothing when it has disappeared (cleared by the browser or by another tab).
 * `refused`: the server just answered 401, so a session that looks fine here is tried with a refresh.
 * Offline is 'unknown', never 'gone'.
 */
export async function checkSession(client: SupabaseClient, refused: boolean): Promise<SessionCheck> {
  try {
    const { data, error } = await client.auth.getSession();
    if (error) return isTemporary(error) ? 'unknown' : 'gone';
    if (!data.session) return 'gone';
    if (!refused) return 'ok';
    const fresh = await client.auth.refreshSession();
    if (!fresh.error) return 'ok';
    return isTemporary(fresh.error) ? 'unknown' : 'gone';
  } catch {
    return 'unknown';
  }
}
