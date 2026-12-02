import { describe, expect, it } from 'vitest';
import { iceSeason } from './season';

describe('iceSeason', () => {
  it('is frozen from December to February', () => {
    expect(iceSeason('2026-12-01')).toBe(true);
    expect(iceSeason('2027-01-15')).toBe(true);
    expect(iceSeason('2027-02-28')).toBe(true);
  });
  it('thaws from March to November', () => {
    expect(iceSeason('2027-03-01')).toBe(false);
    expect(iceSeason('2027-07-04')).toBe(false);
    expect(iceSeason('2026-11-30')).toBe(false);
  });
  it('keeps the winter look when the day is unknown', () => {
    expect(iceSeason('')).toBe(true);
  });
});
