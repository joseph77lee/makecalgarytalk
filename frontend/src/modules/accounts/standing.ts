import type { SupabaseClient } from '@supabase/supabase-js';

/** The operator's warning, suspension or ban as the resident sees it (requirement §12.1). */
export interface Standing {
  blocked: boolean;
  blockedKind: 'suspend' | 'ban' | null;
  untilDay: string | null;
  notice: { id: string; kind: 'warn' | 'suspend' | 'ban'; reason: string; untilDay: string | null; day: string } | null;
}

const KINDS = ['warn', 'suspend', 'ban'] as const;

export function parseStanding(raw: unknown): Standing {
  const o = (raw ?? {}) as Record<string, unknown>;
  if (typeof o.blocked !== 'boolean') throw new Error('standing: bad blocked');
  const n = o.notice as Record<string, unknown> | null | undefined;
  let notice: Standing['notice'] = null;
  if (n) {
    if (typeof n.id !== 'string' || !KINDS.includes(n.kind as (typeof KINDS)[number]) || typeof n.reason !== 'string' || typeof n.day !== 'string') throw new Error('standing: bad notice');
    notice = { id: n.id, kind: n.kind as 'warn' | 'suspend' | 'ban', reason: n.reason, untilDay: typeof n.until_day === 'string' ? n.until_day : null, day: n.day };
  }
  return {
    blocked: o.blocked,
    blockedKind: o.blocked_kind === 'suspend' || o.blocked_kind === 'ban' ? o.blocked_kind : null,
    untilDay: typeof o.until_day === 'string' ? o.until_day : null,
    notice,
  };
}

export async function fetchStanding(client: SupabaseClient): Promise<Standing> {
  const { data, error } = await client.rpc('accounts_standing');
  if (error) throw new Error(error.message);
  return parseStanding(data);
}

export async function ackNotice(client: SupabaseClient, id: string): Promise<Standing> {
  const { data, error } = await client.rpc('accounts_ack_notice', { notice_id: id });
  if (error) throw new Error(error.message);
  return parseStanding(data);
}

/** "Dec 17" from a Calgary day string, without any time zone math (the day is already Calgary's). */
export function dayName(day: string): string {
  const [, m, d] = day.split('-').map(Number);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[(m || 1) - 1]} ${d}`;
}
