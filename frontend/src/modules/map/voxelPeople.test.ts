import { describe, expect, it } from 'vitest';
import { personKey } from './lifeModels';
import { initialState, type NpcSpec } from './npcSim';
import { voxelActionFor, voxelSpecForNpc } from './voxelPeople';

const base: NpcSpec = {
  id: 1,
  job: 'nwmp',
  age: 'adult',
  home: [0, 0],
  work: [0, 0],
  skin: '#c68b62',
  hair: '#2b1d14',
  top: '#b3262a',
  bottom: '#2a2f3a',
  winterTop: '#5a3a2a',
  hat: 'campaign',
  scale: 1,
  speed: 1,
  seed: 0.1,
  lantern: false,
  cane: false,
  community: null,
};

describe('voxelSpecForNpc', () => {
  it('dresses the Mounted Police in red with the yellow stripe and the campaign hat', () => {
    const v = voxelSpecForNpc(base, 'fort', 'summer', 'clear');
    expect(v.outfit.top).toBe('#b3262a');
    expect(v.outfit.bottom).toMatchObject({ kind: 'trousers', stripe: '#d8b23a' });
    expect(v.outfit.hat?.kind).toBe('campaign');
  });

  it('follows the map model choice for women (a skirt) and children (smaller, knickers or a skirt)', () => {
    for (let k = 0; k < 40; k++) {
      const spec = { ...base, job: 'trader' as const, hat: 'brim' as const, seed: k / 40 };
      const woman = /\.f$|woman|shopkeeper/.test(personKey(spec, 'fort'));
      expect(voxelSpecForNpc(spec, 'fort', 'summer', 'clear').outfit.bottom.kind).toBe(woman ? 'skirt' : 'trousers');
    }
    const kid = voxelSpecForNpc({ ...base, job: 'kids', age: 'kid', hat: 'none' }, 'fort', 'summer', 'clear');
    expect(kid.age).toBe('child');
    expect(['knickers', 'skirt']).toContain(kid.outfit.bottom.kind);
  });

  it('wears the winter coat colour and a toque in the cold, but keeps the campaign hat', () => {
    const farmer = voxelSpecForNpc({ ...base, job: 'farmer', hat: 'brim' }, 'fort', 'winter', 'clear');
    expect(farmer.outfit.top).toBe('#5a3a2a');
    expect(farmer.outfit.hat?.kind).toBe('toque');
    expect(voxelSpecForNpc(base, 'fort', 'winter', 'clear').outfit.hat?.kind).toBe('campaign');
  });

  it('gives the blacksmith a hammer and leather apron, the farmer a spade', () => {
    const smith = voxelSpecForNpc({ ...base, job: 'blacksmith', hat: 'none' }, 'fort', 'summer', 'clear');
    expect(smith.outfit.prop).toBe('hammer');
    expect(smith.outfit.apron).toBe('#4a3426');
    expect(voxelSpecForNpc({ ...base, job: 'farmer', hat: 'brim' }, 'fort', 'summer', 'clear').outfit.prop).toBe('spade');
  });
});

describe('voxelActionFor', () => {
  it('walks when moving, sits when seated, waves when tapped, otherwise stands', () => {
    const s = initialState(base);
    expect(voxelActionFor(s, true, false)).toBe('walk');
    expect(voxelActionFor(s, false, true)).toBe('sit');
    expect(voxelActionFor({ ...s, mode: 'react' }, false, false)).toBe('wave');
    expect(voxelActionFor({ ...s, mode: 'idle' }, false, false)).toBe('idle');
  });
});
