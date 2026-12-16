import { describe, expect, it } from 'vitest';
import manifest from './polyforkModels.json';
import { DRESSING_KINDS, houseDressing, TREE_DRESSING_SHARE, treeDressing } from './dressing';
import { cityTreeSpots, treeSpots } from './scene';

const MODELS = manifest.models as Record<string, unknown>;

describe('ground dressing', () => {
  it('has every model in the manifest', () => {
    for (const k of DRESSING_KINDS) expect(MODELS[k], k).toBeTruthy();
  });

  it('puts something at the foot of about a third of the trees, outside the trunk, always the same', () => {
    const spots = [...treeSpots(), ...cityTreeSpots()];
    const d = treeDressing(spots);
    expect(d.length / spots.length).toBeGreaterThan(TREE_DRESSING_SHARE - 0.05);
    expect(d.length / spots.length).toBeLessThan(TREE_DRESSING_SHARE + 0.05);
    expect(treeDressing(spots)).toEqual(d);
    expect(new Set(d.map((x) => x.kind))).toEqual(new Set(['rock.large', 'rock.medium', 'rock.small', 'plant.grass', 'plant.wildflower']));
    // Every piece is near a tree (its own may not be the nearest in thick woods) and in no trunk.
    const maxScale = Math.max(...spots.map((t) => t.scale));
    for (const p of d.slice(0, 300)) {
      const nearest = Math.min(...spots.map((t) => Math.hypot(t.x - p.x, t.z - p.z)));
      expect(nearest).toBeGreaterThan(0.25 * maxScale);
      expect(nearest).toBeLessThanOrEqual(1.71 * maxScale);
    }
  });

  it('puts firewood or a barrel beside some houses, against a side wall and not inside the house', () => {
    const houses = Array.from({ length: 200 }, (_, i) => ({ id: `house-${i}`, x: i * 10, z: 0, rotation: (i % 8) * (Math.PI / 4), width: 3 }));
    const d = houseDressing(houses);
    const firewood = d.filter((x) => x.kind === 'prop.firewood').length;
    const barrels = d.filter((x) => x.kind === 'prop.barrel').length;
    expect(firewood).toBeGreaterThan(70);
    expect(barrels).toBeGreaterThan(30);
    expect(firewood + barrels).toBeLessThan(180);
    for (const p of d) {
      const h = houses.reduce((a, b) => (Math.hypot(b.x - p.x, b.z - p.z) < Math.hypot(a.x - p.x, a.z - p.z) ? b : a));
      // Into the house's own space: beside it (|x| past half its width), near its front half.
      const dx = p.x - h.x;
      const dz = p.z - h.z;
      const lx = dx * Math.cos(h.rotation) - dz * Math.sin(h.rotation);
      const lz = dx * Math.sin(h.rotation) + dz * Math.cos(h.rotation);
      expect(Math.abs(lx)).toBeCloseTo(h.width / 2 + 0.4, 5);
      expect(lz).toBeCloseTo(0.35, 5);
    }
    expect(houseDressing(houses)).toEqual(d);
  });
});
