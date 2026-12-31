import type { SupabaseClient } from '@supabase/supabase-js';

/** The operator's warning, suspension or ban as the resident sees it (requirement §12.1). */
export interface Standing {
  blocked: boolean;
  blockedKind: 'suspend' | 'ban' | null;
  untilDay: string | null;
  notice: { id: string; kind: 'warn' | 'suspend' | 'ban'; reason: string; untilDay: string | null; day: string } | null;
  /** Something of mine the operator removed, until I have read it (requirement v2.39 §12.1). */
  removed: Removal | null;
}

const WHATS = ['post', 'post_photos', 'comment', 'entry', 'listing', 'listing_photos', 'note'] as const;
type What = (typeof WHATS)[number];
export interface Removal {
  id: string;
  what: What;
  excerpt: string;
  reason: string;
  /** The operator's own words, when they wrote some. */
  note: string | null;
}

export const REMOVED_TITLE: Record<What, string> = {
  post: 'Your post was removed',
  post_photos: 'The photos on your post were removed',
  comment: 'Your comment was removed',
  entry: 'Your guestbook note was removed',
  listing: 'Your listing was removed',
  listing_photos: 'The photos on your listing were removed',
  note: 'Your 👍 note was removed',
};

const WHY: Record<string, string> = {
  spam: 'It looked like spam, an ad or a scam.',
  personal_info: 'It showed personal information.',
  hate: 'It was hateful or harassing.',
  graphic: 'It showed nudity or violence.',
  not_allowed: 'This item cannot be listed here.',
};
/** The operator's words, or a plain sentence for the reason. */
export const removedWhy = (r: Removal): string => r.note ?? WHY[r.reason] ?? 'It did not follow our rules.';

function parseRemoval(raw: unknown): Removal | null {
  if (raw === null || raw === undefined) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !WHATS.includes(r.what as What) || typeof r.excerpt !== 'string' || typeof r.reason !== 'string') throw new Error('standing: bad removal');
  return { id: r.id, what: r.what as What, excerpt: r.excerpt, reason: r.reason, note: typeof r.note === 'string' ? r.note : null };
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
    removed: parseRemoval(o.removed),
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
