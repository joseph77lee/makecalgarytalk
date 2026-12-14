/**
 * The city's era status (requirement.md v2.5 §5): which era the city is in, the next one with its
 * threshold and teaser, every transition, the museum, the arrival still to watch, the marketplace
 * switch. Parsed from `eras_status`; the server decides everything (eras never go backward).
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export type EraKey = 'fort' | 'railway' | 'sandstone' | 'stampede' | 'oil' | 'olympic' | 'skyline' | 'future';

export interface Era {
  n: number;
  key: EraKey;
  name: string;
  years: string;
}

export interface NextEra extends Era {
  threshold: number;
  /** Residents still needed. */
  left: number;
  /** The next era's teaser shows (silhouettes on the map, the board countdown). */
  teaser: boolean;
  /** Reached in residents but not built yet: "coming soon". */
  comingSoon: boolean;
}

export interface EraStatus {
  residents: number;
  era: Era;
  next: NextEra | null;
  reached: { n: number; key: EraKey; calgaryDay: string; residents: number }[];
  /** Eras whose city is kept in the museum (the city as it stood when that era ended). */
  museum: { n: number; key: EraKey; name: string; calgaryDay: string }[];
  /** An era this resident has not watched arrive yet (the cutscene plays once). */
  arrival: { n: number; key: EraKey; name: string } | null;
  marketOpen: boolean;
}

const KEYS: EraKey[] = ['fort', 'railway', 'sandstone', 'stampede', 'oil', 'olympic', 'skyline', 'future'];
type Obj = Record<string, unknown>;

const fail = (what: string): never => {
  throw new Error(`eras: bad ${what}`);
};
const num = (o: Obj, k: string) => (typeof o[k] === 'number' ? (o[k] as number) : fail(k));
const str = (o: Obj, k: string) => (typeof o[k] === 'string' ? (o[k] as string) : fail(k));
const key = (o: Obj) => {
  const k = str(o, 'key');
  return (KEYS as string[]).includes(k) ? (k as EraKey) : fail(`era key ${k}`);
};
const obj = (v: unknown, what: string): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : fail(what));
const list = (v: unknown, what: string): Obj[] => (Array.isArray(v) ? v.map((x) => obj(x, what)) : fail(what));

function era(v: unknown): Era {
  const o = obj(v, 'era');
  return { n: num(o, 'n'), key: key(o), name: str(o, 'name'), years: str(o, 'years') };
}

export function parseEraStatus(raw: unknown): EraStatus {
  const o = obj(raw, 'status');
  const next = o.next == null ? null : obj(o.next, 'next');
  const arrival = o.arrival == null ? null : obj(o.arrival, 'arrival');
  return {
    residents: num(o, 'residents'),
    era: era(o.era),
    next: next && {
      ...era(next),
      threshold: num(next, 'threshold'),
      left: num(next, 'left'),
      teaser: next.teaser === true,
      comingSoon: next.coming_soon === true,
    },
    reached: list(o.reached, 'reached').map((r) => ({ n: num(r, 'n'), key: key(r), calgaryDay: str(r, 'calgary_day'), residents: num(r, 'residents') })),
    museum: list(o.museum, 'museum').map((m) => ({ n: num(m, 'n'), key: key(m), name: str(m, 'name'), calgaryDay: str(m, 'calgary_day') })),
    arrival: arrival && { n: num(arrival, 'n'), key: key(arrival), name: str(arrival, 'name') },
    marketOpen: o.market_open === true,
  };
}

export async function fetchEraStatus(client: SupabaseClient): Promise<EraStatus> {
  const { data, error } = await client.rpc('eras_status');
  if (error) throw new Error(error.message);
  return parseEraStatus(data);
}

export async function markArrivalSeen(client: SupabaseClient, n: number): Promise<void> {
  const { error } = await client.rpc('eras_mark_seen', { era_n: n });
  if (error) throw new Error(error.message);
}

/** "Ch. 2 · Railway & Town 1883" — the chapter chip on the top card. */
export const chapterLabel = (e: Era) => `Ch. ${e.n} · ${e.name} ${e.years.slice(0, 4)}`;

/**
 * The progress line on the top card: how far to the next era, or that it is coming soon. The
 * railway gets its own words (it is the one the city is waiting for in v1.0).
 */
export function progressLine(s: EraStatus): string {
  const n = s.next;
  const people = `${s.residents} resident${s.residents === 1 ? '' : 's'}`;
  if (!n) return people;
  if (n.comingSoon) return `${people} · ${n.name} is coming soon`;
  if (n.key === 'railway') return n.left > 0 ? `${people} · ${n.left} more until the railway arrives` : `${people} · the railway is on its way`;
  return `${people} · ${n.name} at ${n.threshold.toLocaleString('en-CA')} residents`;
}

/** Share of the way from this era's start (the count when it was reached) to the next era (0–100). */
export function progressPercent(s: EraStatus): number {
  const n = s.next;
  if (!n) return 100;
  const from = s.era.n <= 1 ? 0 : (s.reached.find((r) => r.n === s.era.n)?.residents ?? 0);
  const span = Math.max(1, n.threshold - from);
  return Math.max(0, Math.min(100, Math.round(((s.residents - from) / span) * 100)));
}

/** Development only: `?era=fort|railway` shows the map in that era without changing the server. */
export function devEraOverride(search: string, dev: boolean): EraKey | null {
  if (!dev) return null;
  const k = new URLSearchParams(search).get('era');
  return k && (KEYS as string[]).includes(k) ? (k as EraKey) : null;
}
