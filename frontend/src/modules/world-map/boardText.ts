/** Calgary Board texts and the per-device "seen" mark (requirement.md v1.59 §9). */
import type { BoardPost } from './api';

export const BOARD_ICON: Record<BoardPost['kind'], string> = { notice: '📢', event: '🎉', maintenance: '🛠' };

const SEEN_KEY = 'mct.board.seen';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The newest announcement id this device has opened the board with (0 when none or no storage). */
export function readSeen(): number {
  try {
    return Number(globalThis.localStorage?.getItem(SEEN_KEY)) || 0;
  } catch {
    return 0;
  }
}

export function writeSeen(id: number) {
  try {
    globalThis.localStorage?.setItem(SEEN_KEY, String(id));
  } catch {
    // private mode: the dot simply shows again next time
  }
}

/** A red dot when the board holds an announcement newer than the one last seen here. */
export function hasUnseen(posts: BoardPost[], seen: number): boolean {
  return posts.some((p) => p.id > seen);
}

/** "Dec 10 – Dec 12" for events, nothing for open-ended posts. */
export function boardDates(p: BoardPost): string {
  if (!p.ends_on) return '';
  // plain calendar dates from the server (YYYY-MM-DD): no time zone involved
  const f = (d: string) => `${MONTHS[Number(d.slice(5, 7)) - 1] ?? ''} ${Number(d.slice(8, 10))}`;
  return p.starts_on === p.ends_on ? f(p.starts_on) : `${f(p.starts_on)} – ${f(p.ends_on)}`;
}
