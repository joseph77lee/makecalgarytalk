/**
 * Accent-insensitive filtering and grouping for the Places list (requirement.md v2.8 §7.1).
 */
export interface NamedPlace {
  name: string;
  line: string;
}

export function normalizePlaceQuery(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function matchesPlaceQuery(item: NamedPlace, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true;
  const hay = normalizePlaceQuery(`${item.name} ${item.line}`);
  return hay.includes(normalizedQuery);
}

/** Threshold above which the Community Halls section starts collapsed when not searching. */
export const HALLS_COLLAPSE_THRESHOLD = 4;

export function shouldShowHallsExpanded(hallCount: number, userExpanded: boolean | null, normalizedQuery: string): boolean {
  if (normalizedQuery.length > 0) return true;
  if (userExpanded !== null) return userExpanded;
  return hallCount <= HALLS_COLLAPSE_THRESHOLD;
}
