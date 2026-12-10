import { describe, expect, it } from 'vitest';
import { filterCommunities, parseCommunities, searchKey, type Community } from './communities';

const list: Community[] = [
  { code: 'AUB', name: 'Auburn Bay', sector: 'Southeast' },
  { code: 'MAH', name: 'Mahogany', sector: 'Southeast' },
  { code: 'SAN', name: 'St. Andrews Heights', sector: 'Centre' },
  { code: 'BAY', name: 'Bayview', sector: 'South' },
];

describe('searchKey', () => {
  it('ignores case, accents and punctuation', () => {
    expect(searchKey('St. Andrews')).toBe('st andrews');
    expect(searchKey('Évêché')).toBe('eveche');
  });
});

describe('filterCommunities', () => {
  it('returns everything for an empty query', () => expect(filterCommunities(list, '  ')).toHaveLength(4));
  it('finds by the start of any word', () => expect(filterCommunities(list, 'bay').map((c) => c.code)).toEqual(['AUB', 'BAY']));
  it('ignores punctuation in names', () => expect(filterCommunities(list, 'st andrews').map((c) => c.code)).toEqual(['SAN']));
  it('puts word starts before inner matches', () => {
    expect(filterCommunities(list, 'an').map((c) => c.code)).toEqual(['SAN', 'MAH']);
  });
  it('finds nothing for a non-match', () => expect(filterCommunities(list, 'zzz')).toEqual([]));
});

describe('parseCommunities', () => {
  it('parses rows', () => expect(parseCommunities([{ code: 'MAH', name: 'Mahogany', sector: 'Southeast' }])).toHaveLength(1));
  it.each([null, {}, [{ code: 'MAH' }]])('rejects %j', (raw) => expect(() => parseCommunities(raw)).toThrow(/communities/));
});
