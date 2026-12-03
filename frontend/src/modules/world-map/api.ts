/** World Map data: the static shapes file and the one-request status list. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { isShapes, type MapShapes } from './geometry';

export interface CommunityStatus {
  code: string;
  id: string;
  /** 0 unsettled … 4 (requirement.md v1.29 §9). */
  level: number;
  vitality: number | null;
  residents: number;
  /** The signature landmark's build map key at level 4 (drawn on the map, §9); null below. */
  landmark: string | null;
  /** Build-map keys built and under construction (v1.59 §9: the diorama shows the community's island). */
  built: string[];
  building: string[];
}

/** A Calgary Board announcement (v1.59 §9, §11). */
export interface BoardPost {
  id: number;
  kind: 'notice' | 'event' | 'maintenance';
  title: string;
  body: string;
  starts_on: string;
  ends_on: string | null;
}

export function isBoard(v: unknown): v is BoardPost[] {
  return (
    Array.isArray(v) &&
    v.every((p) => Number.isInteger(p?.id) && ['notice', 'event', 'maintenance'].includes(p?.kind) && typeof p?.title === 'string' && typeof p?.body === 'string' && typeof p?.starts_on === 'string' && (p?.ends_on === null || typeof p?.ends_on === 'string'))
  );
}

/** The board's posts and the server's Calgary day (the map's season before anyone signs in). */
export async function fetchBoard(c: SupabaseClient): Promise<{ calgaryDay: string; posts: BoardPost[] }> {
  const { data, error } = await c.rpc('news_calgary_board');
  if (error) throw new Error(error.message);
  const o = data as { calgary_day?: unknown; posts?: unknown } | null;
  if (!o || typeof o.calgary_day !== 'string' || !isBoard(o.posts)) throw new Error('Unexpected server response: Calgary Board');
  return { calgaryDay: o.calgary_day, posts: o.posts };
}

export async function loadShapes(fetchFn: typeof fetch = fetch): Promise<MapShapes> {
  const res = await fetchFn('/worldmap/calgary.json');
  if (!res.ok) throw new Error(`World map shapes: HTTP ${res.status}`);
  const data: unknown = await res.json();
  if (!isShapes(data)) throw new Error('World map shapes are malformed');
  return data;
}

export function isStatusList(v: unknown): v is CommunityStatus[] {
  return (
    Array.isArray(v) &&
    v.every(
      (s) =>
        typeof s?.code === 'string' &&
        typeof s?.id === 'string' &&
        Number.isInteger(s?.level) &&
        s.level >= 0 &&
        s.level <= 4 &&
        (s?.vitality === null || typeof s?.vitality === 'number') &&
        Number.isInteger(s?.residents) &&
        (s?.landmark === undefined || s.landmark === null || typeof s.landmark === 'string') &&
        (s?.built === undefined || (Array.isArray(s.built) && s.built.every((k: unknown) => typeof k === 'string'))),
    )
  );
}

export async function fetchStatuses(c: SupabaseClient): Promise<CommunityStatus[]> {
  const { data, error } = await c.rpc('gamecore_world_map');
  if (error) throw new Error(error.message);
  if (!isStatusList(data)) throw new Error('Unexpected server response: world map');
  return data.map((s) => ({ ...s, landmark: s.landmark ?? null, built: s.built ?? [], building: s.building ?? [] }));
}
