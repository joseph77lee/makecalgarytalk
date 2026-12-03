import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { isStatusList } from './api';
import { bbox, communityAt, inCommunity, isShapes, mapCtrain, type MapCommunity } from './geometry';
import { levelText, searchCommunities } from './mapText';

const FILE = join(dirname(fileURLToPath(import.meta.url)), '../../../public/worldmap/calgary.json');
const shapes: unknown = JSON.parse(readFileSync(FILE, 'utf8'));

const square: MapCommunity = { code: 'SQR', name: 'Square', area: 4e6, label: [1000, 1000], rings: [[0, 0, 2000, 0, 2000, 2000, 0, 2000]] };

describe('the stored map shapes', () => {
  it('has all 223 residential communities, valid and small', () => {
    expect(isShapes(shapes)).toBe(true);
    if (!isShapes(shapes)) return;
    expect(shapes.communities).toHaveLength(223);
    expect(readFileSync(FILE).length).toBeLessThan(200 * 1024);
  });
  it('every label point lies inside its community', () => {
    if (!isShapes(shapes)) return;
    for (const c of shapes.communities) expect(inCommunity(c, c.label[0], c.label[1]), c.code).toBe(true);
  });
  it('every community can be tapped at its label point', () => {
    if (!isShapes(shapes)) return;
    const list = shapes.communities.map((c) => ({ c, box: bbox(c) }));
    for (const c of shapes.communities) expect(communityAt(list, c.label[0], c.label[1])?.code, c.code).toBe(c.code);
  });
});

describe('map geometry', () => {
  it('point in community and hit test', () => {
    expect(inCommunity(square, 10, 10)).toBe(true);
    expect(inCommunity(square, -10, 10)).toBe(false);
    expect(communityAt([{ c: square, box: bbox(square) }], 2500, 100)).toBeNull();
  });



});

describe('map texts and data', () => {
  it('levels', () => {
    expect(levelText(0)).toBe('Not settled yet');
    expect(levelText(4)).toBe('Flourishing');
    expect(levelText(9)).toBe('Flourishing');
  });
  it('search by name, name starts first', () => {
    const list = [
      { code: 'MAH', name: 'Mahogany' },
      { code: 'MKT', name: 'McKenzie Towne' },
      { code: 'CRA', name: 'Cranston' },
    ];
    expect(searchCommunities(list, 'mah').map((c) => c.code)).toEqual(['MAH']);
    expect(searchCommunities(list, 'n').map((c) => c.code)).toEqual(['CRA', 'MAH', 'MKT']);
    expect(searchCommunities(list, '  ')).toEqual([]);
  });
  it('status list checks', () => {
    expect(isStatusList([{ code: 'MAH', id: 'x', level: 2, vitality: 60, residents: 4 }])).toBe(true);
    expect(isStatusList([{ code: 'MAH', id: 'x', level: 7, vitality: null, residents: 4 }])).toBe(false);
    // the level-4 landmark key (§9): a string, null, or missing from an older server
    expect(isStatusList([{ code: 'BEL', id: 'x', level: 4, vitality: 80, residents: 60, landmark: 'place.lake.lighthouse' }])).toBe(true);
    expect(isStatusList([{ code: 'BEL', id: 'x', level: 4, vitality: 80, residents: 60, landmark: null }])).toBe(true);
    expect(isStatusList([{ code: 'BEL', id: 'x', level: 4, vitality: 80, residents: 60, landmark: 7 }])).toBe(false);
    expect(isStatusList(null)).toBe(false);
  });
});

describe('CTrain on the World Map (requirement.md §7.9)', () => {
  const file = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../../public/worldmap/calgary.json'), 'utf8'));

  it('the map file carries both lines and every station inside the map area', () => {
    const c = mapCtrain(file)!;
    expect(c.lines.map((l) => l.line).sort()).toEqual(['Blue', 'Red']);
    expect(c.stations.length).toBeGreaterThanOrEqual(40);
    for (const st of c.stations) {
      expect(st.at[0]).toBeGreaterThanOrEqual(0);
      expect(st.at[0]).toBeLessThanOrEqual(file.width);
      expect(st.at[1]).toBeGreaterThanOrEqual(0);
      expect(st.at[1]).toBeLessThanOrEqual(file.height);
    }
  });

  it('a missing or broken CTrain part is ignored (the map still works)', () => {
    expect(mapCtrain({})).toBeNull();
    expect(mapCtrain({ ctrain: { lines: [{ line: 'Red', colour: '#f00', points: [1] }], stations: [] } })).toBeNull();
  });
});
