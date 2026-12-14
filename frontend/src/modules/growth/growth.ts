/**
 * Invite links and sharing (requirement.md v2.7 §6.2, §11, §14): read an invite code from the link,
 * keep it for this visit until the new resident has a name and community, then record it once.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export interface InvitePreview {
  inviterName: string | null;
  communityCode: string | null;
  communityName: string | null;
  toIndependence: number | null;
}

export interface GrowthMe {
  code: string;
  invited: number;
  joinedAndTalked: number;
  eraTalks: number;
  eraInvited: number;
  communityName: string | null;
}

const KEY = 'mct.invite';
/** Invite codes are 8 letters and digits (growth.code_of). */
export const isInviteCode = (s: string | null | undefined): s is string => !!s && /^[0-9A-Fa-f]{8}$/.test(s);

/** The invite code in this link (`?invite=…`), remembered for this visit; or the remembered one. */
export function captureInvite(search: string): string | null {
  const code = new URLSearchParams(search).get('invite');
  try {
    if (isInviteCode(code)) {
      sessionStorage.setItem(KEY, code.toUpperCase());
      return code.toUpperCase();
    }
    const kept = sessionStorage.getItem(KEY);
    return isInviteCode(kept) ? kept : null;
  } catch {
    return isInviteCode(code) ? code.toUpperCase() : null;
  }
}

export function forgetInvite(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Storage unavailable: nothing was kept.
  }
}

/** The link to share: the site with my invite code. */
export function inviteUrl(origin: string, code: string): string {
  return `${origin.replace(/\/+$/, '')}/?invite=${encodeURIComponent(code)}`;
}

/** "This era: 12 Talks, 2 residents invited" (§11). */
export function contributionLine(me: Pick<GrowthMe, 'eraTalks' | 'eraInvited'>): string {
  return `This era: ${me.eraTalks} Talk${me.eraTalks === 1 ? '' : 's'}, ${me.eraInvited} resident${me.eraInvited === 1 ? '' : 's'} invited`;
}

export function parsePreview(raw: unknown): InvitePreview | null {
  if (raw === null || raw === undefined) return null;
  const o = raw as Record<string, unknown>;
  const s = (k: string) => (typeof o[k] === 'string' ? (o[k] as string) : null);
  return { inviterName: s('inviter_name'), communityCode: s('community_code'), communityName: s('community_name'), toIndependence: typeof o.to_independence === 'number' ? o.to_independence : null };
}

export function parseMe(raw: unknown): GrowthMe {
  const o = (raw ?? {}) as Record<string, unknown>;
  const n = (k: string) => (typeof o[k] === 'number' ? (o[k] as number) : 0);
  if (typeof o.code !== 'string') throw new Error('growth: bad code');
  return { code: o.code, invited: n('invited'), joinedAndTalked: n('joined_and_talked'), eraTalks: n('era_talks'), eraInvited: n('era_invited'), communityName: typeof o.community_name === 'string' ? o.community_name : null };
}

export async function fetchPreview(c: SupabaseClient, code: string): Promise<InvitePreview | null> {
  const { data, error } = await c.rpc('growth_invite_preview', { code });
  if (error) throw new Error(error.message);
  return parsePreview(data);
}

export async function claimInvite(c: SupabaseClient, code: string): Promise<{ claimed: boolean; preview: InvitePreview | null }> {
  const { data, error } = await c.rpc('growth_claim', { code });
  if (error) throw new Error(error.message);
  const o = (data ?? {}) as Record<string, unknown>;
  return { claimed: o.claimed === true, preview: parsePreview(o.preview) };
}

export async function fetchGrowthMe(c: SupabaseClient): Promise<GrowthMe> {
  const { data, error } = await c.rpc('growth_me');
  if (error) throw new Error(error.message);
  return parseMe(data);
}
