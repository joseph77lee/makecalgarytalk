import type { ServerCommunityState, ServerProject } from './api';

/**
 * Whether I can help a construction (the server decides; this is for drawing and kind messages,
 * requirement.md v1.55 §6.3, §7.6): `open`, `done_today` (it has all its help today),
 * `residents` (Verified Residents of this community only) or `link` (the Community Hall: link an
 * account first).
 */
export type HelpState = 'open' | 'done_today' | 'residents' | 'link';

export function helpState(s: ServerCommunityState, p: ServerProject): HelpState {
  if (p.progress + (p.today ?? 0) >= p.required) return 'done_today';
  const b = s.buildings.find((x) => x.key === p.building_key);
  const starter = !!b && (b.track === 'root' || (b.track === 'community' && b.step >= 1 && b.step <= 5));
  if (starter) return 'open';
  if (!s.me || s.me.visitor) return 'residents';
  if (p.building_key === 'community-hall' && s.me.linked === false) return 'link';
  return 'open';
}

export const HELP_MESSAGES: Record<Exclude<HelpState, 'open'>, string> = {
  done_today: "That place has all its help for today. It's ready tomorrow! ☀️",
  residents: 'Verified Residents of this community build this one. Check in from your community on 3 days to join them!',
  link: 'Link your account (Google or email) in your profile to help build the Hall!',
};
