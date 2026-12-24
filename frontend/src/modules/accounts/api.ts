import type { SupabaseClient } from '@supabase/supabase-js';

export interface Profile {
  userId: string;
  displayName: string | null;
  communityCode: string | null;
  communityName: string | null;
  /** When the community can next be changed; null = it can be changed now. */
  communityChangeFrom: Date | null;
}

function optionalText(value: unknown, field: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') throw new Error(`profile: bad ${field}`);
  return value;
}

export function parseProfile(raw: unknown): Profile {
  if (typeof raw !== 'object' || raw === null) throw new Error('profile: not an object');
  const r = raw as Record<string, unknown>;
  if (typeof r.user_id !== 'string') throw new Error('profile: bad user_id');
  const changeFrom = optionalText(r.community_change_from, 'community_change_from');
  const changeDate = changeFrom === null ? null : new Date(changeFrom);
  if (changeDate && Number.isNaN(changeDate.getTime())) throw new Error('profile: bad community_change_from');
  return {
    userId: r.user_id,
    displayName: optionalText(r.display_name, 'display_name'),
    communityCode: optionalText(r.community_code, 'community_code'),
    communityName: optionalText(r.community_name, 'community_name'),
    communityChangeFrom: changeDate,
  };
}

export async function fetchMe(client: SupabaseClient): Promise<Profile> {
  const { data, error } = await client.rpc('accounts_me');
  if (error) throw new Error(error.message);
  return parseProfile(data);
}

export async function saveDisplayName(client: SupabaseClient, name: string): Promise<Profile> {
  const { data, error } = await client.rpc('accounts_set_display_name', { name });
  if (error) throw new Error(error.message);
  return parseProfile(data);
}

export async function saveCommunity(client: SupabaseClient, code: string): Promise<Profile> {
  const { data, error } = await client.rpc('accounts_set_community', { code });
  if (error) throw new Error(error.message);
  return parseProfile(data);
}

/** Where email links and Google send the user back to: this page without query or hash. */
export function returnUrl(): string {
  return window.location.origin + window.location.pathname;
}

export async function sendEmailLink(client: SupabaseClient, email: string, captchaToken: string): Promise<void> {
  const { error } = await client.auth.signInWithOtp({
    email: email.trim(),
    options: { shouldCreateUser: true, emailRedirectTo: returnUrl(), captchaToken },
  });
  if (error) throw new Error(error.message);
}

/** Verifies the 6-digit email OTP code sent by `sendEmailLink` (avoids mobile browser-switch friction). */
export async function verifyEmailOtp(client: SupabaseClient, email: string, token: string): Promise<void> {
  const { error } = await client.auth.verifyOtp({
    email: email.trim(),
    token: token.trim(),
    type: 'email',
  });
  if (error) throw new Error(error.message);
}

export async function signInWithGoogle(client: SupabaseClient): Promise<void> {
  const { error } = await client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: returnUrl() } });
  if (error) throw new Error(error.message);
}

export async function signInWithApple(client: SupabaseClient): Promise<void> {
  const { error } = await client.auth.signInWithOAuth({ provider: 'apple', options: { redirectTo: returnUrl() } });
  if (error) throw new Error(error.message);
}

export async function signOut(client: SupabaseClient): Promise<void> {
  const { error } = await client.auth.signOut({ scope: 'local' });
  if (error) throw new Error(error.message);
}

/** Everything the site keeps about me (requirement §18). */
export async function exportMyData(client: SupabaseClient): Promise<unknown> {
  const { data, error } = await client.rpc('accounts_export');
  if (error) throw new Error(error.message);
  return data;
}

/** Deletes my account for good; `confirm` must be "DELETE". */
export async function deleteMyAccount(client: SupabaseClient, confirm: string): Promise<void> {
  const { error } = await client.rpc('accounts_delete_me', { confirm });
  if (error) throw new Error(error.message);
}
