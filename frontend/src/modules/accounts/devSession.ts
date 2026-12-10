/**
 * Local development only (never in production builds): the app signs in as a user seeded by
 * supabase/seed.sql so testing skips sign-in. Dev One (Ann, Mahogany) by default; the Dev panel
 * or `?devuser=1|2|visitor` switches to Dev Two (Ben, Auburn Bay) or to a signed-out visitor.
 * The choice is remembered on the device.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export const DEV_USERS = {
  '1': 'dev@makecalgarytalk.local',
  '2': 'dev2@makecalgarytalk.local',
} as const;
export type DevUser = keyof typeof DEV_USERS;
const DEV_PASSWORD = 'dev-password'; // local seed only, not a secret

export type DevChoice = DevUser | 'visitor';
export const DEV_CHOICE_KEY = 'mct.devuser';

export function devUserFromSearch(search: string): DevChoice | null {
  const v = new URLSearchParams(search).get('devuser');
  return v === '1' || v === '2' || v === 'visitor' ? v : null;
}

/** The URL wins, then the remembered choice, then Dev One. */
export function resolveDevChoice(fromUrl: DevChoice | null, remembered: string | null): DevChoice {
  if (fromUrl) return fromUrl;
  return remembered === '1' || remembered === '2' || remembered === 'visitor' ? remembered : '1';
}

export function readRememberedChoice(): string | null {
  try {
    return localStorage.getItem(DEV_CHOICE_KEY);
  } catch {
    return null;
  }
}

export function rememberChoice(choice: DevChoice): void {
  try {
    localStorage.setItem(DEV_CHOICE_KEY, choice);
  } catch {
    // Private mode: the choice just isn't remembered.
  }
}

/** True when already signed in as that dev user; otherwise signs in (needs a captcha token). */
export async function isDevSession(client: SupabaseClient, user: DevUser): Promise<boolean> {
  const { data } = await client.auth.getSession();
  return data.session?.user.email === DEV_USERS[user];
}

export async function signInDevUser(client: SupabaseClient, user: DevUser, captchaToken: string): Promise<void> {
  const email = DEV_USERS[user];
  // No sign-out first: signing in replaces the stored session (a sign-out call returned 403).
  const { error } = await client.auth.signInWithPassword({ email, password: DEV_PASSWORD, options: { captchaToken } });
  if (error) throw new Error(`Dev sign-in failed (${email}): ${error.message}. Run "supabase db reset" to seed dev users.`);
}
