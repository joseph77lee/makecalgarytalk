import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fittingNames, nameLines, seasonOf, type NameShapes } from './cityRules';

const shapes = JSON.parse(readFileSync(join(__dirname, '../../../../../public/worldmap/calgary.json'), 'utf8')) as NameShapes & { communities: { rings: number[][] }[] };
const tops = shapes.communities.map(() => 0.8);
const areas = shapes.communities.map((_, k) => 1000 - k);

/** Screen rectangles of the shown names (the same estimate the rule uses). */
function rects(shown: Set<number>, zoom: number) {
  return [...shown].map((k) => {
    const c = shapes.communities[k]!;
    const lines = nameLines(c.name);
    const w = Math.max(...lines.map((l) => l.length)) * 7, h = lines.length * 14;
    const x = (c.label[0] / 250) * zoom, y = ((70 * (c.label[1] / 250) - 90 * 1.15) / 114) * zoom;
    return [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
  });
}

describe('city diorama rules (v1.59 §9)', () => {
  it('seasons follow the Calgary day; winter when unknown', () => {
    expect(['2026-12-03', '2027-03-01', '2027-07-04', '2027-10-15', ''].map(seasonOf)).toEqual(['winter', 'spring', 'summer', 'fall', 'winter']);
  });

  it('long names go on two lines', () => {
    expect(nameLines('Mahogany')).toEqual(['Mahogany']);
    expect(nameLines('Downtown Commercial Core')).toEqual(['Downtown', 'Commercial Core']);
  });

  it('shown names never overlap, and more fit when zoomed in', () => {
    const far = fittingNames(shapes, tops, areas, 4, null, '');
    const near = fittingNames(shapes, tops, areas, 24, null, '');
    expect(near.size).toBeGreaterThan(far.size);
    for (const z of [4, 24]) {
      const r = rects(z === 4 ? far : near, z);
      for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) {
        const [a, b] = [r[i]!, r[j]!];
        expect(a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]).toBe(false);
      }
    }
  });

  it('the picked community always shows; my community has its own tag instead', () => {
    const k = shapes.communities.findIndex((c) => c.code === 'BOW');
    expect(fittingNames(shapes, tops, areas, 4, k, '').has(k)).toBe(true);
    const mah = shapes.communities.findIndex((c) => c.code === 'MAH');
    expect(fittingNames(shapes, tops, areas, 24, null, 'MAH').has(mah)).toBe(false);
  });
});
