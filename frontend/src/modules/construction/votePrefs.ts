/**
 * Per-user hidden state for building votes (requirement.md v2.8 §12.2).
 * Keyed by `userKey` so hiding a vote on one account never hides it for another player in the same browser.
 */
const PREFIX = 'mct.hiddenVotes.';

function readSet(userKey: string): Set<string> {
  try {
    const raw = localStorage.getItem(`${PREFIX}${userKey}`);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function isVoteHidden(userKey: string, voteId: string): boolean {
  return readSet(userKey).has(voteId);
}

export function setVoteHidden(userKey: string, voteId: string, hidden: boolean): void {
  try {
    const next = readSet(userKey);
    if (hidden) next.add(voteId);
    else next.delete(voteId);
    // Keep only the most recent 20 ids so storage stays tiny.
    const arr = [...next].slice(-20);
    if (arr.length === 0) localStorage.removeItem(`${PREFIX}${userKey}`);
    else localStorage.setItem(`${PREFIX}${userKey}`, JSON.stringify(arr));
  } catch {
    // Private mode: keep in-memory state only.
  }
}
