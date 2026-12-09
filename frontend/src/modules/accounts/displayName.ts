/**
 * Display name rules, mirrored from `accounts.clean_display_name` (the server is the referee;
 * this only gives instant feedback while typing).
 */
export const NAME_MIN = 2;
export const NAME_MAX = 24;

export type NameCheck = { ok: true; name: string } | { ok: false; reason: string };

export function checkDisplayName(raw: string): NameCheck {
  const name = raw.trim().replace(/\s+/g, ' ');
  if (name.length < NAME_MIN || name.length > NAME_MAX) {
    return { ok: false, reason: `Use ${NAME_MIN} to ${NAME_MAX} characters.` };
  }
  if (!/^[\p{L}\p{N} ._'-]+$/u.test(name)) {
    return { ok: false, reason: "Use letters, numbers, spaces and . _ ' - only." };
  }
  return { ok: true, name };
}

/** A light email shape check before asking Turnstile and the server. */
export function looksLikeEmail(raw: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw.trim());
}
