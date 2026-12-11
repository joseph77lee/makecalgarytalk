/**
 * The weather-sync Edge Function's ECCC parser (supabase/functions/weather-sync/parse.ts), tested
 * here because CI has no Deno. The sample is a real GeoMet answer for Calgary (2026-12-11).
 */
import { describe, expect, it } from 'vitest';
import { ECCC_URL, parseCityPage } from '../../../supabase/functions/weather-sync/parse.ts';
import sample from './eccc-calgary.sample.json';

describe('ECCC parser', () => {
  it('reads Calgary’s current conditions', () => {
    const o = parseCityPage(sample);
    expect(o.observedAt).toBe('2026-12-11T02:00:00.000Z');
    expect(o.condition).toBe('Partly Cloudy');
    expect(o.tempC).toBe(6.6);
    expect(o.windBearing).toBe(204);
    expect(o.windKmh).toBe(22);
  });
  it('asks GeoMet for Calgary (ab-52)', () => expect(ECCC_URL).toContain('identifier=ab-52'));
  it('keeps missing numbers empty instead of zero', () => {
    const o = parseCityPage({ features: [{ properties: { currentConditions: { timestamp: { en: '2026-12-11T02:00:00Z' }, condition: { en: ' Light Snow ' }, temperature: { value: { en: '' } } } } }] });
    expect(o).toMatchObject({ condition: 'Light Snow', tempC: null, windBearing: null, windKmh: null });
  });
  it('refuses an answer without a time or a condition (the server keeps the last weather)', () => {
    expect(() => parseCityPage({})).toThrow();
    expect(() => parseCityPage({ features: [{ properties: { currentConditions: { condition: { en: 'Sunny' } } } }] })).toThrow('no observation time');
    expect(() => parseCityPage({ features: [{ properties: { currentConditions: { timestamp: { en: '2026-12-11T02:00:00Z' }, condition: { en: '' } } } }] })).toThrow('no condition');
  });
});
