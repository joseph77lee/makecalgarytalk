import { describe, expect, it } from 'vitest';
import { devWeatherOverride, HOLD_MS, holdProgress, parseWeather, visitorsLine, weatherLine } from './weather';

const raw = { state: 'snow', stale: false, condition: 'Light Snow', temp_c: -8.4, severe: false, chinook: false, snow_cover: 0.62, wall: { open: false, defenders: 0, mine: false } };

describe('weather', () => {
  it('parses weather_now', () => {
    expect(parseWeather(raw)).toEqual({ state: 'snow', stale: false, condition: 'Light Snow', tempC: -8.4, severe: false, chinook: false, snowCover: 0.62, wall: { open: false, defenders: 0, mine: false } });
  });
  it('reads numbers sent as strings (Postgres numeric) and a stale fallback without temperature', () => {
    const w = parseWeather({ ...raw, state: 'clear', stale: true, condition: null, temp_c: null, snow_cover: '0.80' });
    expect(w).toMatchObject({ state: 'clear', stale: true, tempC: null, snowCover: 0.8 });
  });
  it('refuses unknown states and snow cover outside 0..1', () => {
    expect(() => parseWeather({ ...raw, state: 'hail' })).toThrow('bad state');
    expect(() => parseWeather({ ...raw, snow_cover: 1.2 })).toThrow('bad snow cover');
    expect(() => parseWeather(null)).toThrow();
  });
  it('writes the ticker lines', () => {
    expect(weatherLine(parseWeather(raw))).toBe('Calgary now · -8°C · Light snow');
    expect(weatherLine(parseWeather({ ...raw, state: 'chinook', chinook: true, condition: 'Mainly Clear', temp_c: 9.6 }))).toBe('Calgary now · 10°C · Chinook');
    expect(visitorsLine(1)).toBe('1 neighbour visited today');
    expect(visitorsLine(12)).toBe('12 neighbours visited today');
  });
  it('lets development force the weather and snow, never production', () => {
    const w = parseWeather(raw);
    expect(devWeatherOverride(w, '?weather=storm&snow=0.2', true)).toMatchObject({ state: 'storm', snowCover: 0.2 });
    expect(devWeatherOverride(w, '?weather=chinook', true)).toMatchObject({ state: 'chinook', chinook: true });
    expect(devWeatherOverride(w, '?weather=storm', false)).toBe(w);
    expect(devWeatherOverride(w, '', true)).toBe(w);
    expect(devWeatherOverride(null, '?snow=5', true)?.snowCover).toBe(1);
  });
  it('fills the Hold the Wall button over exactly 10 seconds', () => {
    expect(holdProgress(null, 5000)).toBe(0);
    expect(holdProgress(1000, 1000 + HOLD_MS / 2)).toBe(0.5);
    expect(holdProgress(1000, 1000 + HOLD_MS - 1)).toBeLessThan(1);
    expect(holdProgress(1000, 1000 + HOLD_MS)).toBe(1);
    expect(holdProgress(1000, 1000 + HOLD_MS * 3)).toBe(1);
  });
});
