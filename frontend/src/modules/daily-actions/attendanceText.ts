/** Attendance sheet texts (pure, tested; v1.55 §7.6d). */
import type { AttendanceBoard } from './api';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "2026-12" → "December" (a label, no time zone math). */
export const monthName = (month: string): string => MONTHS[Number(month.slice(5, 7)) - 1] ?? month;

/** What the check-in says (v1.55 §7.6d). */
export function checkInText(b: AttendanceBoard): string | null {
  if (b.result === 'checked_in') return `✓ Checked in! Day ${b.me?.days ?? 1} this month.`;
  if (b.result === 'already') return '✓ You checked in today. See you tomorrow!';
  if (b.result === 'not_yet') return 'You just built it! Come back tomorrow and tap it to check in.';
  return null;
}
