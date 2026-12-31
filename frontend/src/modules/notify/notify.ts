import type { SupabaseClient } from '@supabase/supabase-js';

/** Email notification kinds (requirement §14); every kind is on until the resident turns it off. */
export type NotifyKind = 'guestbook' | 'trade_reminder';
export const NOTIFY_LABEL: Record<NotifyKind, string> = {
  guestbook: 'New guestbook entry on my house',
  trade_reminder: 'Trade reminders (the day before, 1 hour before, and “how did it go?” after)',
};

export interface NotifyPrefs {
  guestbook: boolean;
  tradeReminder: boolean;
  dailyCap: number;
}

export function parsePrefs(raw: unknown): NotifyPrefs {
  const o = (raw ?? {}) as Record<string, unknown>;
  if (typeof o.guestbook !== 'boolean' || typeof o.trade_reminder !== 'boolean' || typeof o.daily_cap !== 'number') throw new Error('notify: bad prefs');
  return { guestbook: o.guestbook, tradeReminder: o.trade_reminder, dailyCap: o.daily_cap };
}

export async function fetchPrefs(client: SupabaseClient): Promise<NotifyPrefs> {
  const { data, error } = await client.rpc('notify_prefs');
  if (error) throw new Error(error.message);
  return parsePrefs(data);
}

export async function setPref(client: SupabaseClient, kind: NotifyKind, enabled: boolean): Promise<NotifyPrefs> {
  const { data, error } = await client.rpc('notify_set', { kind, enabled });
  if (error) throw new Error(error.message);
  return parsePrefs(data);
}

// --- Unsubscribe links in emails (requirement v2.45 §14): no sign-in, the token in the link is the proof.

/** Which kinds are on. */
export type KindsOn = Record<NotifyKind, boolean>;
/** The word before "emails" on the unsubscribe page. */
export const NOTIFY_SHORT: Record<NotifyKind, string> = { guestbook: 'guestbook', trade_reminder: 'trade' };

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** The link in the address (`/?unsubscribe=<token>&emails=<kind>`); null when this is not one. A damaged token is ''. */
export function unsubscribeLink(search: string): { token: string; kind: NotifyKind | null } | null {
  const q = new URLSearchParams(search);
  const token = q.get('unsubscribe');
  if (token === null) return null;
  const kind = q.get('emails');
  return { token: UUID.test(token) ? token : '', kind: kind === 'guestbook' || kind === 'trade_reminder' ? kind : null };
}

/** Null: the server does not know this link. */
export function parseKindsOn(raw: unknown): KindsOn | null {
  if (raw === null) return null;
  const o = (raw ?? {}) as Record<string, unknown>;
  if (typeof o.guestbook !== 'boolean' || typeof o.trade_reminder !== 'boolean') throw new Error('notify: bad unsubscribe answer');
  return { guestbook: o.guestbook, trade_reminder: o.trade_reminder };
}

export async function fetchKindsOn(client: SupabaseClient, token: string): Promise<KindsOn | null> {
  const { data, error } = await client.rpc('notify_unsubscribe_info', { token });
  if (error) throw new Error(error.message);
  return parseKindsOn(data);
}

/** Turns one kind off, or every kind (null). */
export async function unsubscribe(client: SupabaseClient, token: string, kind: NotifyKind | null): Promise<KindsOn | null> {
  const { data, error } = await client.rpc('notify_unsubscribe', { token, kind });
  if (error) throw new Error(error.message);
  return parseKindsOn(data);
}
