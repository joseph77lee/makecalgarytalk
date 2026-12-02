/** Player-facing texts for residency (pure functions, tested). */
import type { CanMove, CheckResponse, ServerResidency } from './api';
import type { LocationProblem } from './geolocation';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-07" → "Dec 7". Calgary days come from the server; no time zone math here. */
export function formatDay(day: string): string {
  const [, m, d] = day.split('-').map(Number);
  return `${MONTHS[(m ?? 1) - 1]} ${d}`;
}

export type Tone = 'ok' | 'warn';
export interface Message {
  tone: Tone;
  text: string;
}

export const PHONE_HINT = 'Computers locate by Wi-Fi and are often wrong.';

export function locationProblemMessage(problem: LocationProblem): Message {
  const text = {
    denied: 'Location is blocked for this site. Allow it in your browser settings, then try again.',
    unavailable: 'Your location could not be found. Try again outside or on your phone.',
    timeout: 'Finding your location took too long. Please try again.',
    unsupported: 'This browser cannot share a location. Please try on your phone.',
    insecure: 'Location only works on a secure (https) page.',
  }[problem];
  return { tone: 'warn', text };
}

function daysLeft(c: NonNullable<ServerResidency['my_community']>): number {
  return Math.max(0, c.needed - (c.days ?? 0));
}

/** "Day 1 of 3" style progress line for my community while a Visitor. */
export function progressText(s: ServerResidency): string | null {
  const c = s.my_community;
  if (!c?.visitor) return null;
  const left = daysLeft(c);
  const more = left === 1 ? '1 more day' : `${left} more days`;
  if (s.status === 'moving' && s.move) return `${c.name}: day ${c.days ?? 0} of ${c.needed}. Open the game there on ${more} by ${formatDay(s.move.last_day)}.`;
  return `${c.name}: day ${c.days ?? 0} of ${c.needed}. Check in from ${c.name} on ${more} within a week.`;
}

/** What verification brings (§6.3), shown on the verify sheet. */
export const VERIFY_EXPLAINER =
  'Residents count as neighbours (the island grows, new places open), get their own house, build the persona and nature places ' +
  'and, with a linked account, the Community Hall. Check in from anywhere inside your community.';

export function checkResultMessage(r: CheckResponse): Message {
  const name = r.checked_community?.name ?? '';
  switch (r.result) {
    case 'verified':
      return { tone: 'ok', text: `Welcome home, ${r.community?.name ?? name} resident! Your house is on the island now.` };
    case 'counted': {
      const c = r.my_community;
      const left = c ? daysLeft(c) : 0;
      return {
        tone: 'ok',
        text: c
          ? `Verified from ${name}: day ${c.days ?? 0} of ${c.needed}. ${left === 1 ? 'One more day' : `${left} more days`} to become a Verified Resident.`
          : `Checked in from ${name}.`,
      };
    }
    case 'found':
      return { tone: 'ok', text: `You are in ${name}.` };
    case 'other_community':
      return { tone: 'warn', text: `You are in ${name}, not your community.` };
    case 'not_needed':
      return { tone: 'ok', text: name ? `You are in ${name}.` : 'You are already a Verified Resident.' };
    case 'limit':
      return { tone: 'warn', text: 'That is enough location checks for today. Try again tomorrow.' };
    case 'inaccurate':
      return { tone: 'warn', text: `Location is not accurate here: try on your phone. ${PHONE_HINT}` };
    case 'no_community':
      return { tone: 'warn', text: 'You are not inside a Calgary residential community right now.' };
    case 'current_community':
      return { tone: 'warn', text: 'This is the community you are moving from. Verify from your new home.' };
  }
}

/** Why picking a community did not work. */
export function chooseProblemMessage(problem: string, can: CanMove): string {
  if (problem === 'cooldown' || problem === 'moving') return moveAvailability(can);
  if (problem === 'not_residential') return 'That is not a residential community. Please pick another one.';
  return 'Your community could not be changed right now.';
}

/** Whether automatic checks keep quiet about this community (7 days after "no", §6.3). */
export function switchQuiet(declined: { communityId: string; day: string } | null, communityId: string, today: string): boolean {
  if (!declined || declined.communityId !== communityId) return false;
  // Calendar days between two server Calgary days (date strings, no time zones involved).
  const days = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${declined.day}T00:00:00Z`)) / 86_400_000;
  return days >= 0 && days < 7;
}

/** Why changing my community (a move) is not available, or what kind of move it will be. */
export function moveAvailability(can: CanMove): string {
  if (can.allowed) {
    return can.free_correction
      ? `Free correction: you can move once without waiting, until ${formatDay(can.correction_until ?? '')}.`
      : 'You can move to another community.';
  }
  switch (can.reason) {
    case 'cooldown':
      return `You can move again on ${formatDay(can.available_on ?? '')}.`;
    case 'moving':
      return 'You are already moving.';
    case 'not_verified':
      return 'Become a Verified Resident first.';
  }
}

export const MOVE_EXPLAINER =
  'You stay a resident of your current community until you verify you live in the new one on 3 different days within 7 days. ' +
  'Nothing is lost: your current community keeps what you built, and your badges come with you. ' +
  'If you do not finish within 7 days, the move is cancelled.';

/** Short chip label while a Visitor of my community or moving; null otherwise. */
export function chipLabel(s: ServerResidency): string | null {
  const c = s.my_community;
  if (s.status === 'verifying' && c) return `Verify I live here (${c.days ?? 0}/${c.needed})`;
  if (s.status === 'moving') return c ? `Moving ${c.days ?? 0}/${c.needed}` : 'Moving';
  return null;
}
