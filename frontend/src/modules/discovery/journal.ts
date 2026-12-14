import type { SupabaseClient } from '@supabase/supabase-js';

export interface Journal {
  jobs: string[];
  met: string[];
  metAll: boolean;
  /** Met every Railway Era job (only listed in `jobs` once that era is reached). */
  metAllRailway: boolean;
  foundCat: boolean;
  /** Set by meet/findCat when that call earned the badge. */
  newBadge?: boolean;
}

/** Parses discovery_journal / discovery_meet / discovery_find_cat. */
export function parseJournal(raw: unknown): Journal {
  const o = (raw ?? {}) as Record<string, unknown>;
  const strings = (v: unknown, what: string): string[] => {
    if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) throw new Error(`discovery: bad ${what}`);
    return v as string[];
  };
  return {
    jobs: strings(o.jobs, 'jobs'),
    met: strings(o.met, 'met'),
    metAll: o.met_all === true,
    metAllRailway: o.met_all_railway === true,
    foundCat: o.found_cat === true,
    ...(typeof o.new_badge === 'boolean' ? { newBadge: o.new_badge } : {}),
  };
}

export async function fetchJournal(client: SupabaseClient): Promise<Journal> {
  const { data, error } = await client.rpc('discovery_journal');
  if (error) throw new Error(error.message);
  return parseJournal(data);
}

export async function meetJob(client: SupabaseClient, job: string): Promise<Journal> {
  const { data, error } = await client.rpc('discovery_meet', { job });
  if (error) throw new Error(error.message);
  return parseJournal(data);
}

export async function findCat(client: SupabaseClient): Promise<Journal> {
  const { data, error } = await client.rpc('discovery_find_cat');
  if (error) throw new Error(error.message);
  return parseJournal(data);
}
