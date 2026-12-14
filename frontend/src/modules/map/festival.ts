/**
 * Is it the December festival (requirement.md v2.5 §16)? From the server's Calgary date only (no
 * time-zone math on the client). No imports, so the app shell can use it without loading the map.
 */
export const isFestival = (calgaryDay: string | null): boolean => !!calgaryDay && calgaryDay.slice(5, 7) === '12';
