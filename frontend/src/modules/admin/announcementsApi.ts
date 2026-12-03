/** Calgary Board announcements for operators (requirement.md v1.59 §11, §21), from the news RPCs. */
import type { SupabaseClient } from '@supabase/supabase-js';

export type AnnouncementKind = 'notice' | 'event' | 'maintenance';

export interface Announcement {
  id: number;
  kind: AnnouncementKind;
  title: string;
  body: string;
  starts_on: string;
  ends_on: string | null;
  ended: boolean;
}

export interface AnnouncementDraft {
  id: number | null;
  kind: AnnouncementKind;
  title: string;
  body: string;
  starts_on: string;
  ends_on: string;
}

export const SAVE_PROBLEMS: Record<string, string> = {
  kind: 'Pick a kind.',
  title: 'The title needs 1–80 characters.',
  body: 'The text can have at most 500 characters.',
  dates: 'The end date cannot be before the start date.',
  not_found: 'That announcement is gone.',
};

export function isAnnouncementList(v: unknown): v is Announcement[] {
  return (
    Array.isArray(v) &&
    v.every((a) => Number.isInteger(a?.id) && typeof a?.title === 'string' && typeof a?.body === 'string' && typeof a?.starts_on === 'string' && typeof a?.ended === 'boolean')
  );
}

export async function listAnnouncements(c: SupabaseClient): Promise<Announcement[]> {
  const { data, error } = await c.rpc('news_admin_announcements');
  if (error) throw new Error(error.message);
  if (!isAnnouncementList(data)) throw new Error('Unexpected server response: announcements');
  return data;
}

/** Null when saved, else the message to show. */
export async function saveAnnouncement(c: SupabaseClient, d: AnnouncementDraft): Promise<string | null> {
  const { data, error } = await c.rpc('news_admin_save_announcement', {
    p_id: d.id,
    p_kind: d.kind,
    p_title: d.title,
    p_body: d.body,
    p_starts_on: d.starts_on,
    p_ends_on: d.ends_on || null,
  });
  if (error) return error.message;
  const r = data as { ok?: boolean; problem?: string } | null;
  return r?.ok ? null : (SAVE_PROBLEMS[r?.problem ?? ''] ?? 'Could not save.');
}

export async function endAnnouncement(c: SupabaseClient, id: number): Promise<void> {
  const { error } = await c.rpc('news_admin_end_announcement', { p_id: id });
  if (error) throw new Error(error.message);
}
