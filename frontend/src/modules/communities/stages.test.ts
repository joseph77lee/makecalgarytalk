import { describe, expect, it } from 'vitest';
import { parseStages, progressLine } from './stages';

const row = (o: Record<string, unknown>) => ({
  code: 'MAH', name: 'Mahogany', stage: 'alley', residents: 9, active: 18, union_id: null, union_members: null,
  to_independence: 7, next_stage: 'village', to_next: 7, ...o,
});

describe('stages', () => {
  it('parses a community', () => {
    const [s] = parseStages([row({})]);
    expect(s).toMatchObject({ code: 'MAH', stage: 'alley', toIndependence: 7, unionId: null });
  });
  it('rejects unknown stages', () => expect(() => parseStages([row({ stage: 'city' })])).toThrow(/communities/));
  it('says how many to go', () => {
    expect(progressLine(parseStages([row({})])[0])).toBe('Mahogany independence: 7 to go');
    expect(progressLine(parseStages([row({ stage: 'village', to_independence: null, next_stage: 'growing', to_next: 35 })])[0])).toBe(
      'Independent village · 35 to a growing village',
    );
    expect(progressLine(parseStages([row({ union_id: 'u1', union_members: ['AUB', 'MAH'], to_independence: null })])[0])).toBe(
      'Mahogany shares a union village · 7 to its own independence',
    );
    expect(progressLine(parseStages([row({ stage: 'town', to_independence: null, next_stage: null, to_next: null })])[0])).toBe('Town');
  });
});
