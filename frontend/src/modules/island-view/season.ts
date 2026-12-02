/**
 * Seasonal looks of places (requirement.md v1.55 §7.6c): ice follows the date, not the weather, so
 * a warm day never melts a rink. Rinks are frozen about December to February. The day comes from
 * the server (`calgary_day`, YYYY-MM-DD); the client never works out Calgary time itself.
 */
export function iceSeason(calgaryDay: string): boolean {
  const month = Number(calgaryDay.slice(5, 7));
  if (!month) return true; // unknown day: the winter launch look
  return month === 12 || month <= 2;
}
