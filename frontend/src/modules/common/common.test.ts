import { describe, expect, it } from 'vitest';
import { readSupabaseConfig } from './env';
import { mapLoadStage } from './loadStage';
import { formatCountdown, msUntil } from './time';

describe('readSupabaseConfig', () => {
  const url = 'http://127.0.0.1:55421';
  const key = 'sb_publishable_abc';

  it('returns the config when both values are set', () => {
    expect(
      readSupabaseConfig({ VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: key }),
    ).toEqual({ ok: true, config: { url, publishableKey: key } });
  });

  it('trims whitespace', () => {
    const result = readSupabaseConfig({ VITE_SUPABASE_URL: ` ${url} `, VITE_SUPABASE_PUBLISHABLE_KEY: ` ${key}\n` });
    expect(result).toEqual({ ok: true, config: { url, publishableKey: key } });
  });

  it('lists every missing or blank value', () => {
    expect(readSupabaseConfig({})).toEqual({
      ok: false,
      missing: ['VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY'],
    });
    expect(readSupabaseConfig({ VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: '   ' })).toEqual({
      ok: false,
      missing: ['VITE_SUPABASE_PUBLISHABLE_KEY'],
    });
  });

  it('resolves a path URL (phone testing through the dev proxy) against the page origin', () => {
    expect(readSupabaseConfig({ VITE_SUPABASE_URL: '/supabase', VITE_SUPABASE_PUBLISHABLE_KEY: key }, 'https://192.168.1.20:5181')).toEqual({
      ok: true,
      config: { url: 'https://192.168.1.20:5181/supabase', publishableKey: key },
    });
    expect(readSupabaseConfig({ VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: key }, 'https://x')).toEqual({
      ok: true,
      config: { url, publishableKey: key },
    });
  });

  it.each(['sb_secret_123', 'eyJ.role-service_role.sig'])('refuses a secret key (%s)', (secret) => {
    expect(() => readSupabaseConfig({ VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: secret })).toThrow(
      /secret Supabase key/,
    );
  });
});

describe('msUntil', () => {
  it('measures the distance to a future instant', () => {
    expect(msUntil(new Date('2026-11-19T06:00:00Z'), new Date('2026-11-18T18:00:00Z'))).toBe(12 * 3_600_000);
  });

  it('is 0 once the instant has passed (e.g. the day already rolled over)', () => {
    expect(msUntil(new Date('2026-11-19T06:00:00Z'), new Date('2026-11-19T06:00:01Z'))).toBe(0);
  });
});

describe('formatCountdown', () => {
  it.each([
    [0, 'under 1m'],
    [59_999, 'under 1m'],
    [60_000, '1m'],
    [59 * 60_000 + 59_999, '59m'],
    [60 * 60_000, '1h 00m'],
    [3 * 3_600_000 + 5 * 60_000, '3h 05m'],
    [24 * 3_600_000, '24h 00m'],
  ])('%i ms → %s', (ms, expected) => {
    expect(formatCountdown(ms)).toBe(expected);
  });

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY])('rejects %s', (bad) => {
    expect(() => formatCountdown(bad)).toThrow(RangeError);
  });
});

describe('mapLoadStage', () => {
  it('progresses monotonically from chunk load to scene frame to assets done', () => {
    const s0 = mapLoadStage(false, false, 0, false);
    const s1 = mapLoadStage(true, false, 0, true);
    const s2 = mapLoadStage(true, false, 50, true);
    const s3 = mapLoadStage(true, true, 60, true);
    const s4 = mapLoadStage(true, true, 100, false);
    expect(s0.done).toBe(false);
    expect(s1.pct).toBeGreaterThan(s0.pct);
    expect(s2.pct).toBeGreaterThan(s1.pct);
    expect(s3.pct).toBeGreaterThan(s2.pct);
    expect(s3.done).toBe(false);
    expect(s4).toEqual({ pct: 100, label: 'Ready', done: true });
  });

  it('clamps non-finite or out-of-range asset progress', () => {
    expect(mapLoadStage(true, false, Number.NaN, true).pct).toBe(28);
    expect(mapLoadStage(true, false, 500, true).pct).toBe(75);
  });
});
