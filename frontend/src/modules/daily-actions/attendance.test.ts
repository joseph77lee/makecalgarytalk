import { describe, expect, it } from 'vitest';
import { assertAttendanceBoard, type AttendanceBoard } from './api';
import { checkInText, monthName } from './attendanceText';

const board = (patch: Partial<AttendanceBoard> = {}): AttendanceBoard => ({
  calgary_day: '2027-01-02',
  month: '2027-01',
  verified_only: false,
  top: [{ rank: 1, nickname: 'Aspen Owl', days: 2, me: false }],
  last_month_top: null,
  me: { days: 1, rank: 2, attended_today: true, can_attend: true },
  ...patch,
});

describe('attendance board (v1.55 §7.6d)', () => {
  it('names the month without any time zone math', () => {
    expect(monthName('2027-01')).toBe('January');
    expect(monthName('2026-12')).toBe('December');
  });

  it('says what the check-in did', () => {
    expect(checkInText(board({ result: 'checked_in', me: { days: 4, rank: 1, attended_today: true, can_attend: true } }))).toBe('✓ Checked in! Day 4 this month.');
    expect(checkInText(board({ result: 'already' }))).toMatch(/checked in today/);
    expect(checkInText(board({ result: 'not_yet' }))).toMatch(/Come back tomorrow and tap it to check in/);
    expect(checkInText(board())).toBeNull();
  });

  it('checks the server answer, and accepts a player with no community', () => {
    expect(() => assertAttendanceBoard(board())).not.toThrow();
    expect(() => assertAttendanceBoard({ ...board(), top: [{ rank: 'one' }] })).toThrow();
    const none: unknown = { result: 'no_community' };
    assertAttendanceBoard(none);
    expect((none as AttendanceBoard).top).toEqual([]);
  });
});
