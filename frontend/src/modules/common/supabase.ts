import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { SupabaseConfig } from './env';

let client: SupabaseClient | undefined;

const refusedListeners = new Set<() => void>();

/**
 * Called when the API answers 401. PostgREST sends it only when a request ran without a valid sign-in
 * (a signed-in resident who may not do something gets 403), so for someone the screen shows as signed
 * in it means the session is gone: supabase-js silently falls back to the visitor role.
 */
export function onRequestRefused(listener: () => void): () => void {
  refusedListeners.add(listener);
  return () => void refusedListeners.delete(listener);
}

export async function watchedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const res = await fetch(input, init);
  const url = input instanceof Request ? input.url : String(input);
  if (res.status === 401 && url.includes('/rest/v1/')) refusedListeners.forEach((l) => l());
  return res;
}

/** Single shared Supabase client. Modules call only `public.<module>_<name>()` RPC functions. */
export function getSupabaseClient(config: SupabaseConfig): SupabaseClient {
  client ??= createClient(config.url, config.publishableKey, { global: { fetch: watchedFetch } });
  return client;
}
