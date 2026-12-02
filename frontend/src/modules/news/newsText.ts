/** Newspaper texts (pure functions, tested). */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-07" → "Dec 6" (the news is about the day before). No time zone math. */
export function yesterdayLabel(calgaryDay: string): string {
  const [y, m, d] = calgaryDay.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d - 1));
  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`;
}

/** Buildings that hold the newspaper (requirement.md v1.55 §7.6, §11): the Community Hall, once built (none before). */
export function newsBuildingKeys(builtKeys: Iterable<string>): string[] {
  for (const k of builtKeys) if (k === 'community-hall') return ['community-hall'];
  return [];
}

/** Whether tapping this building opens the newspaper (the Welcome sign opens attendance, §7.6d). */
export function opensNews(key: string): boolean {
  return key === 'community-hall';
}

