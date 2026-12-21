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
