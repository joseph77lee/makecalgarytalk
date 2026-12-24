/**
 * Per-user, per-Calgary-day dismiss state for the daily Town Crier card (requirement.md v2.8 §7.1).
 * Keyed by `userKey` so dismissing on one account never hides the card for another player in the
 * same browser, and keyed by the server's `calgaryDay` so tomorrow's question reappears automatically.
 */
const PREFIX = 'mct.crierDismissed.';

export function isCrierDismissed(userKey: string, calgaryDay: string | null): boolean {
  if (!calgaryDay) return false;
  try {
    return localStorage.getItem(`${PREFIX}${userKey}`) === calgaryDay;
  } catch {
    return false;
  }
}

export function setCrierDismissed(userKey: string, calgaryDay: string | null, dismissed: boolean): void {
  try {
    const key = `${PREFIX}${userKey}`;
    if (dismissed && calgaryDay) localStorage.setItem(key, calgaryDay);
    else localStorage.removeItem(key);
  } catch {
    // Private browsing or unavailable storage: keep in-memory state only.
  }
}
