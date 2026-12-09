/**
 * Server time values (requirement.md v2.0 §15.1). The server owns Calgary dates, seasons and
 * sunrise/sunset; the client only compares instants. No time zone math here (architecture test).
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export type DayPhase = 'day' | 'sunset' | 'night';

export interface ServerTime {
  /** Server instant when the values were made. */
  now: Date;
  /** Calgary day as `YYYY-MM-DD` (a label from the server, never parsed into a local date). */
  calgaryDay: string;
  nextDayStart: Date;
  season: Season;
  sunrise: Date;
  sunset: Date;
}

const SEASONS: readonly Season[] = ['spring', 'summer', 'autumn', 'winter'];

function instant(value: unknown, field: string): Date {
  const d = typeof value === 'string' ? new Date(value) : new Date(Number.NaN);
  if (Number.isNaN(d.getTime())) throw new Error(`server time: bad ${field}`);
  return d;
}

/** Parses `public.common_server_time()`; throws on any missing or malformed field. */
export function parseServerTime(raw: unknown): ServerTime {
  if (typeof raw !== 'object' || raw === null) throw new Error('server time: not an object');
  const r = raw as Record<string, unknown>;
  if (typeof r.calgary_day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.calgary_day)) {
    throw new Error('server time: bad calgary_day');
  }
  if (!SEASONS.includes(r.season as Season)) throw new Error('server time: bad season');
  return {
    now: instant(r.now, 'now'),
    calgaryDay: r.calgary_day,
    nextDayStart: instant(r.next_day_start, 'next_day_start'),
    season: r.season as Season,
    sunrise: instant(r.sunrise, 'sunrise'),
    sunset: instant(r.sunset, 'sunset'),
  };
}

export async function fetchServerTime(client: SupabaseClient): Promise<ServerTime> {
  const { data, error } = await client.rpc('common_server_time');
  if (error) throw new Error(`server time: ${error.message}`);
  return parseServerTime(data);
}

/**
 * Milliseconds to add to the device clock to get server time. Uses the middle of the request so
 * network delay counts half each way.
 */
export function clockOffset(serverNow: Date, sentAt: number, receivedAt: number): number {
  return serverNow.getTime() - (sentAt + receivedAt) / 2;
}

const MIN = 60_000;
/** The warm light starts this long before sunset and lasts until this long after it (and around sunrise). */
export const GOLDEN_BEFORE_MS = 45 * MIN;
export const GOLDEN_AFTER_MS = 30 * MIN;

/**
 * Day phase for the map's light: `sunset` covers the warm light around sunrise and sunset,
 * `night` is between them, `day` the rest.
 */
export function dayPhase(now: Date, sunrise: Date, sunset: Date): DayPhase {
  const t = now.getTime();
  const rise = sunrise.getTime();
  const set = sunset.getTime();
  if (t >= set - GOLDEN_BEFORE_MS && t < set + GOLDEN_AFTER_MS) return 'sunset';
  if (t >= rise - GOLDEN_AFTER_MS && t < rise + GOLDEN_AFTER_MS) return 'sunset';
  if (t < rise - GOLDEN_AFTER_MS || t >= set + GOLDEN_AFTER_MS) return 'night';
  return 'day';
}
