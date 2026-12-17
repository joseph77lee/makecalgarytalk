/**
 * Per-user hidden state for quick polls (requirement.md v2.8 §12.2).
 * Keyed by `userKey` so hiding a poll on one account never hides it for another player in the same browser.
 */
const PREFIX = 'mct.hiddenPolls.';

function readSet(userKey: string): Set<string> {
  try {
    const raw = localStorage.getItem(`${PREFIX}${userKey}`);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function isPollHidden(userKey: string, pollId: string): boolean {
  return readSet(userKey).has(pollId);
}

export function setPollHidden(userKey: string, pollId: string, hidden: boolean): void {
  try {
    const next = readSet(userKey);
    if (hidden) next.add(pollId);
    else next.delete(pollId);
    const arr = [...next].slice(-30);
    if (arr.length === 0) localStorage.removeItem(`${PREFIX}${userKey}`);
    else localStorage.setItem(`${PREFIX}${userKey}`, JSON.stringify(arr));
  } catch {
    // Private mode: keep in-memory state only.
  }
}
