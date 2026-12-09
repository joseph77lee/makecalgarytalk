import { describe, expect, it } from 'vitest';
import { clockOffset, dayPhase, GOLDEN_AFTER_MS, GOLDEN_BEFORE_MS, parseServerTime } from './serverTime';

const raw = {
  now: '2026-12-09T21:07:19.883838+00:00',
  calgary_day: '2026-12-09',
  next_day_start: '2026-12-10T06:00:00+00:00',
  season: 'winter',
  sunrise: '2026-12-09T15:27:39.702605+00:00',
  sunset: '2026-12-09T23:29:57.932446+00:00',
};

describe('parseServerTime', () => {
  it('parses the RPC result', () => {
    const t = parseServerTime(raw);
    expect(t.calgaryDay).toBe('2026-12-09');
    expect(t.season).toBe('winter');
    expect(t.nextDayStart.toISOString()).toBe('2026-12-10T06:00:00.000Z');
    expect(t.sunset.getTime()).toBeGreaterThan(t.sunrise.getTime());
  });

  it.each([
    ['not an object', null],
    ['missing calgary_day', { ...raw, calgary_day: undefined }],
    ['bad calgary_day', { ...raw, calgary_day: '12/09/2026' }],
    ['unknown season', { ...raw, season: 'monsoon' }],
    ['bad instant', { ...raw, sunrise: 'soon' }],
    ['missing next_day_start', { ...raw, next_day_start: undefined }],
  ])('rejects %s', (_, value) => {
    expect(() => parseServerTime(value)).toThrow(/server time/);
  });
});

describe('clockOffset', () => {
  it('is zero when the device clock matches (half the round trip each way)', () => {
    expect(clockOffset(new Date(1_000_500), 1_000_000, 1_001_000)).toBe(0);
  });
  it('is positive when the device clock is behind', () => {
    expect(clockOffset(new Date(1_060_500), 1_000_000, 1_001_000)).toBe(60_000);
  });
});

describe('dayPhase', () => {
  const sunrise = new Date('2026-12-09T15:27:00Z');
  const sunset = new Date('2026-12-09T23:30:00Z');
  const at = (ms: number) => new Date(ms);
  const rise = sunrise.getTime();
  const set = sunset.getTime();

  it.each([
    ['midnight', at(rise - 9 * 3_600_000), 'night'],
    ['just before dawn light', at(rise - GOLDEN_AFTER_MS - 1), 'night'],
    ['dawn light starts', at(rise - GOLDEN_AFTER_MS), 'sunset'],
    ['sunrise', at(rise), 'sunset'],
    ['dawn light ends', at(rise + GOLDEN_AFTER_MS), 'day'],
    ['noon', at((rise + set) / 2), 'day'],
    ['just before evening light', at(set - GOLDEN_BEFORE_MS - 1), 'day'],
    ['evening light starts', at(set - GOLDEN_BEFORE_MS), 'sunset'],
    ['sunset', at(set), 'sunset'],
    ['last evening light', at(set + GOLDEN_AFTER_MS - 1), 'sunset'],
    ['night starts', at(set + GOLDEN_AFTER_MS), 'night'],
  ])('%s → %s', (_, now, phase) => {
    expect(dayPhase(now, sunrise, sunset)).toBe(phase);
  });
});
