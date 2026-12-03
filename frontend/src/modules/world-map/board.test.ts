import { describe, expect, it } from 'vitest';
import { isBoard, type BoardPost } from './api';
import { boardDates, hasUnseen } from './boardText';

const post = (id: number, over: Partial<BoardPost> = {}): BoardPost => ({ id, kind: 'notice', title: 'Hi', body: '', starts_on: '2026-12-10', ends_on: null, ...over });

describe('Calgary Board (v1.59 §9)', () => {
  it('a red dot only for an announcement newer than the one last seen here', () => {
    expect(hasUnseen([post(3), post(5)], 0)).toBe(true);
    expect(hasUnseen([post(3), post(5)], 5)).toBe(false);
    expect(hasUnseen([], 0)).toBe(false);
  });
  it('event dates, none for open-ended posts', () => {
    expect(boardDates(post(1, { ends_on: '2026-12-12' }))).toBe('Dec 10 – Dec 12');
    expect(boardDates(post(1, { ends_on: '2026-12-10' }))).toBe('Dec 10');
    expect(boardDates(post(1))).toBe('');
  });
  it('checks the server answer', () => {
    expect(isBoard([post(1, { kind: 'event' })])).toBe(true);
    expect(isBoard([{ ...post(1), kind: 'party' }])).toBe(false);
  });
});
