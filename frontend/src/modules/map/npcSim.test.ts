import { describe, expect, it } from 'vitest';
import { FORT_JOB_KEYS } from '../discovery';
import { dressFor, goalFor, holdsSpot, initialState, PLAY_RADIUS, population, react, REACT_SECONDS, roomOf, route, settle, settlementExtra, stepNpc, stepPlay, villagePeople, walkFactor, type NpcContext } from './npcSim';
import { planFor } from './npcLife';
import { npcLine, seasonLine, TALK_HINTS } from './npcLines';
import { animatedCap, animals, BOAT_GAP, boats, boatsAshore, nearest, stepAnimal, stepBoat, stepTraveller, takeOff, travellerAt, travellers } from './lifeSim';
import { buildAnimalWorld, buildNpcWorld, buildObstacles, catSpot, crossesWater, doorOf, nearbyTrails, walkable, type LifeHouse } from './lifeWorld';
import { separate } from './obstacles';
import { isFestival } from './festival';
import { PLAZA } from './cityData';
import { bankDistance, seeded } from './scene';

const house = (i: number, code = 'XXX', dormant = false): LifeHouse => ({ id: `h${i}`, x: -20 + (i % 6) * 6, z: 25 + Math.floor(i / 6) * 6, rotation: 0, communityCode: code, dormant, top: 1.2, half: 1.2 });
const world = (n = 12, villages: { codes: string[]; x: number; z: number }[] = []) => buildNpcWorld(Array.from({ length: n }, (_, i) => house(i)), villages, PLAZA);
const day: NpcContext = { phase: 'day', weather: 'clear', season: 'summer', festival: false, part: 'morning', day: '2026-07-01' };

describe('NPC population (requirement v2.5 §4a)', () => {
  it('has every Fort Era job at least once, always the same', () => {
    const w = world();
    const a = population(w, 'fort');
    expect(new Set(a.map((s) => s.job))).toEqual(new Set(FORT_JOB_KEYS));
    expect(population(w, 'fort')).toEqual(a);
    expect(a.filter((s) => s.job === 'nwmp').length).toBeGreaterThanOrEqual(2);
    expect(a.filter((s) => s.job === 'kids').every((s) => s.age === 'kid' && s.scale < 0.75)).toBe(true);
  });
  it('grows with the active residents (density follows activity), dormant houses do not count', () => {
    expect(settlementExtra(0)).toBe(0);
    expect(settlementExtra(3)).toBe(0);
    expect(settlementExtra(4)).toBe(1);
    expect(settlementExtra(1000)).toBe(12);
    expect(villagePeople(0)).toBe(0);
    expect(villagePeople(1)).toBe(1);
    expect(villagePeople(100)).toBe(6);
    const few = population(world(4), 'fort').length;
    const many = population(world(40), 'fort').length;
    expect(many).toBeGreaterThan(few);
    const sleepy = buildNpcWorld(Array.from({ length: 40 }, (_, i) => house(i, 'XXX', true)), [], PLAZA);
    expect(population(sleepy, 'fort').length).toBe(few - settlementExtra(4) + settlementExtra(0));
  });
  it('puts a village’s people around its hall, by its own active residents', () => {
    const w = buildNpcWorld([...Array.from({ length: 6 }, (_, i) => house(i, 'MAH'))], [{ codes: ['MAH'], x: 238, z: 470 }], PLAZA);
    const people = population(w, 'fort').filter((s) => s.community === 'MAH');
    expect(people.length).toBe(villagePeople(6));
    for (const p of people) expect(Math.hypot(p.home[0] - 238, p.home[1] - 470)).toBeLessThan(20);
  });
  it('gives people of every skin tone, and never picks skin by job', () => {
    const a = population(world(40), 'fort');
    expect(new Set(a.map((s) => s.skin)).size).toBeGreaterThanOrEqual(4);
  });
  it('keeps homes and work spots on dry land outside the fort', () => {
    for (const s of population(world(), 'fort')) {
      expect(walkable(...s.work), `${s.job} work`).toBe(true);
      expect(walkable(...s.home), `${s.job} home`).toBe(true);
    }
  });
});

describe('the daily schedule and weather', () => {
  const w = world();
  const people = population(w, 'fort');
  const cook = people.find((s) => s.job === 'cook')!;
  const nwmp = people.find((s) => s.job === 'nwmp')!;
  const kid = people.find((s) => s.job === 'kids')!;
  it('works by day, is home in bed at night', () => {
    const smith = people.find((s) => s.job === 'blacksmith')!;
    expect(goalFor(smith, planFor(smith, day)[0], w)).toMatchObject({ at: smith.work, mode: 'work', act: 'hammer' });
    expect(goalFor(cook, planFor(cook, { ...day, part: 'night' })[0], w)).toMatchObject({ at: cook.home, mode: 'indoors' });
  });
  it('keeps a lantern carrier out at night', () => {
    const out = people.filter((s) => planFor(s, { ...day, part: 'night' }).some((x) => x.act !== 'indoors'));
    expect(out.length).toBeGreaterThanOrEqual(1);
    expect(out.every((s) => s.lantern)).toBe(true);
    expect(planFor(nwmp, { ...day, part: 'night' }).length).toBeGreaterThan(1);
  });
  it('sends everyone indoors in a storm, children out to play in the snow, hurries people in the rain', () => {
    for (const part of ['dawn', 'morning', 'midday', 'afternoon', 'dusk', 'evening', 'night'] as const)
      expect(people.every((s) => planFor(s, { ...day, part, weather: 'storm' }).every((x) => x.act === 'indoors')), part).toBe(true);
    expect(planFor(kid, { ...day, part: 'dusk', weather: 'snow' })[0].act).toBe('play');
    expect(walkFactor('rain')).toBeGreaterThan(1);
    expect(walkFactor('clear')).toBe(1);
  });
  it('dresses for winter (coats and toques) and takes coats off in a chinook', () => {
    expect(dressFor(cook, 'winter', 'snow')).toEqual({ top: cook.winterTop, hat: 'toque' });
    expect(dressFor(cook, 'winter', 'chinook').top).toBe(cook.top);
    expect(dressFor(nwmp, 'winter', 'snow').hat).toBe('campaign');
    expect(dressFor(cook, 'summer', 'clear')).toEqual({ top: cook.top, hat: cook.hat });
  });
  it('gathers carollers at the plaza on festival evenings', () => {
    const carollers = people.filter((s) => {
      const g = goalFor(s, planFor(s, { ...day, part: 'evening', festival: true })[0], w);
      return Math.hypot(g.at[0] - PLAZA[0], g.at[1] - PLAZA[1]) < 4;
    });
    expect(carollers.length).toBeGreaterThanOrEqual(3);
  });
});

describe('the NPC state machine', () => {
  const w = world();
  const people = population(w, 'fort');
  const blacksmith = people.find((s) => s.job === 'blacksmith')!;
  it('walks home to work and then works', () => {
    const s = initialState(blacksmith);
    for (let i = 0; i < 2000 && s.mode !== 'work'; i++) stepNpc(blacksmith, s, day, w, 0.1);
    expect(s.mode).toBe('work');
    expect(Math.hypot(s.x - blacksmith.work[0], s.z - blacksmith.work[1])).toBeLessThan(0.1);
  });
  it('settles straight at its goal when the map opens', () => {
    const s = initialState(blacksmith);
    settle(blacksmith, s, day, w);
    expect([s.x, s.z]).toEqual(blacksmith.work);
    expect(s.mode).toBe('work');
  });
  it('stops for a tap reaction, faces the camera, then carries on', () => {
    const s = initialState(blacksmith);
    settle(blacksmith, s, day, w);
    react(s, 'wave', 1.2);
    expect(s.mode).toBe('react');
    expect(s.heading).toBe(1.2);
    for (let t = 0; t < REACT_SECONDS - 0.2; t += 0.1) stepNpc(blacksmith, s, day, w, 0.1);
    expect(s.mode).toBe('react');
    stepNpc(blacksmith, s, day, w, 0.5);
    expect(s.reaction).toBeNull();
    // Back to work (people used to stand idle after a tap).
    expect(s.mode).toBe('work');
  });
  it('walks on to where it was going after a tap on the way', () => {
    const s = initialState(blacksmith);
    for (let i = 0; i < 20; i++) stepNpc(blacksmith, s, day, w, 0.1);
    expect(s.mode).toBe('walk');
    react(s, 'wave', 0);
    for (let i = 0; i < 2000 && s.mode !== 'work'; i++) stepNpc(blacksmith, s, day, w, 0.1);
    expect(s.mode).toBe('work');
    expect(Math.hypot(s.x - blacksmith.work[0], s.z - blacksmith.work[1])).toBeLessThan(0.1);
  });
  it('goes through the steps of its day one after another', () => {
    const cook = people.find((p) => p.job === 'cook')!;
    const s = initialState(cook);
    settle(cook, s, day, w);
    const seen = new Set<string>();
    for (let i = 0; i < 6000; i++) {
      stepNpc(cook, s, day, w, 0.1);
      if (s.mode !== 'walk') seen.add(`${s.goal!.at}`);
    }
    expect(seen.size).toBe(planFor(cook, day).length);
  });
  it('does not change plans all at once when the part of the day turns', () => {
    const states = people.map((p) => {
      const s = initialState(p);
      settle(p, s, day, w);
      return s;
    });
    const noon = { ...day, part: 'midday' as const };
    people.forEach((p, i) => stepNpc(p, states[i], noon, w, 0.1));
    const first = states.filter((s) => s.planKey!.includes('midday')).length;
    expect(first).toBeLessThan(people.length / 2);
    for (let k = 0; k < 110; k++) people.forEach((p, i) => stepNpc(p, states[i], noon, w, 0.1));
    expect(states.every((s) => s.planKey!.includes('midday'))).toBe(true);
  });
  it('routes around water by way of the plaza', () => {
    let wet: [number, number] | null = null;
    for (let z = 0; z > -80 && !wet; z -= 1) if (bankDistance(0, z) < -1) wet = [0, z - 40];
    expect(wet).not.toBeNull();
    expect(crossesWater(PLAZA, wet!)).toBe(true);
    expect(route(w, PLAZA, wet!)).toEqual([PLAZA, wet]);
    const a: [number, number] = [PLAZA[0] + 1, PLAZA[1]];
    const b: [number, number] = [PLAZA[0] - 2, PLAZA[1] + 2];
    expect(route(w, a, b)).toEqual([b]);
  });
});

describe('NPC lines (reviewed list)', () => {
  it('rotates own lines, trivia, a weather line and a gentle Talk hint', () => {
    const ctx = { season: 'winter' as const, weather: 'chinook' as const };
    const lines = Array.from({ length: 12 }, (_, n) => npcLine('blacksmith', n, ctx));
    expect(new Set(lines).size).toBeGreaterThanOrEqual(6);
    expect(lines.filter((l) => TALK_HINTS.includes(l)).length).toBe(3);
    expect(lines).toContain(seasonLine('winter', 'chinook'));
    expect(seasonLine('summer', 'clear')).toMatch(/prairie/);
  });
});

describe('animals, travellers and boats', () => {
  const aw = buildAnimalWorld(PLAZA);
  it('has horses, chickens, dogs, deer, bison and birds, all on land (birds aside)', () => {
    const herd = animals(aw, [0, 1]);
    const kinds = new Set(herd.map((a) => a.kind));
    for (const k of ['horse', 'chicken', 'dog', 'deer', 'bison', 'bird']) expect(kinds.has(k as never), k).toBe(true);
    const rnd = seeded(1);
    for (let i = 0; i < 400; i++) for (const a of herd) stepAnimal(a, 0.1, aw, rnd, null);
    for (const a of herd.filter((x) => x.kind !== 'bird')) expect(walkable(a.target[0], a.target[1]) || (a.target[0] === a.home[0] && a.target[1] === a.home[1])).toBe(true);
  });
  it('lets a dog follow its owner', () => {
    const dog = animals(aw, [3]).find((a) => a.kind === 'dog' && a.owner === 3)!;
    for (let i = 0; i < 200; i++) stepAnimal(dog, 0.1, aw, seeded(2), () => [PLAZA[0] + 5, PLAZA[1] + 5]);
    expect(Math.hypot(dog.x - (PLAZA[0] + 4.3), dog.z - (PLAZA[1] + 4.5))).toBeLessThan(0.5);
  });
  it('moves riders and carts along a trail and back', () => {
    const list = travellers([
      [
        [0, 0],
        [10, 0],
      ],
    ]);
    expect(list.map((t) => t.kind)).toEqual(['rider', 'rider', 'cart', 'cart']);
    expect(list.filter((t) => t.job).map((t) => t.job)).toEqual(['mail_rider', 'nwmp']);
    const r = list[0];
    for (let i = 0; i < 200; i++) stepTraveller(r, 0.1);
    const p = travellerAt(r);
    expect(p.x).toBeGreaterThanOrEqual(0);
    expect(p.x).toBeLessThanOrEqual(10);
    expect(p.z).toBe(0);
  });
  it('drifts boats downstream on the water and starts them over when they leave', () => {
    const b = boats([[-80, -62]])[0];
    const start: [number, number] = [b.x, b.z];
    const flow = (): [number, number, number] => [1, 0, 1];
    const bank = (x: number) => (x < 200 ? -3 : 1);
    for (let i = 0; i < 10; i++) stepBoat(b, 0.5, { flow, bank }, 150);
    expect(b.x).toBeGreaterThan(start[0]);
    for (let i = 0; i < 2000; i++) stepBoat(b, 0.5, { flow, bank }, 150);
    expect(Math.max(Math.abs(b.x), Math.abs(b.z))).toBeLessThanOrEqual(151);
  });
  it('keeps boats apart, the faster one behind the slower', () => {
    const fleet = boats([[0, 0], [60, 0], [5, 0]]);
    const world = { flow: (): [number, number, number] => [1, 0, 1], bank: () => -5 };
    let least = Infinity;
    for (let i = 0; i < 600; i++) {
      for (const b of fleet) stepBoat(b, 0.1, world, 150, false, fleet);
      least = Math.min(least, Math.hypot(fleet[0].x - fleet[2].x, fleet[0].z - fleet[2].z));
    }
    expect(fleet[0].x).toBeGreaterThan(20);
    expect(least).toBeGreaterThan(BOAT_GAP * 0.9);
  });
  it('is off the river in the dark and in a storm, and on it otherwise', () => {
    for (const part of ['evening', 'night'] as const) expect(boatsAshore(part, 'clear')).toBe(true);
    for (const part of ['dawn', 'morning', 'dusk'] as const) expect(boatsAshore(part, 'rain')).toBe(false);
    expect(boatsAshore('morning', 'storm')).toBe(true);
  });
  it('pulls boats up at the bank for a storm and sets out again after it', () => {
    const b = boats([[0, 0], [90, 0]])[0];
    const world = { flow: (): [number, number, number] => [1, 0, 0.5], bank: (_: number, z: number) => Math.abs(z) - 4 };
    b.z = 0.5;
    stepBoat(b, 0.1, world, 150, true);
    expect(b.away).toBe(false);
    for (let i = 0; i < 100 && !b.away; i++) stepBoat(b, 0.1, world, 150, true);
    expect(b.away).toBe(true);
    expect(world.bank(b.x, b.z)).toBeLessThan(0.1);
    stepBoat(b, 0.1, world, 150, true);
    expect(b.away).toBe(true);
    stepBoat(b, 0.1, world, 150, false);
    expect(b.away).toBe(false);
    expect(Math.hypot(b.x, b.z)).toBeLessThan(1);
  });
  it('waits to set out while another boat is at the start', () => {
    const [a, , c] = boats([[0, 0], [90, 0], [1, 0]]);
    const world = { flow: (): [number, number, number] => [0, 0, 0.5], bank: () => -5 };
    takeOff(a);
    stepBoat(a, 0.1, world, 150, false, [a, c]);
    expect(a.away).toBe(true);
    c.x = 20;
    stepBoat(a, 0.1, world, 150, false, [a, c]);
    expect(a.away).toBe(false);
  });
  it('caps animated things: about 30 on a phone, 60 on a desktop, nearest first', () => {
    expect(animatedCap(true)).toBe(30);
    expect(animatedCap(false)).toBe(60);
    expect(
      nearest(
        [
          [10, 0],
          [1, 0],
          [5, 0],
        ],
        0,
        0,
        2,
      ),
    ).toEqual([1, 2]);
  });
});

describe('the cat, trails and the festival', () => {
  const houses = Array.from({ length: 10 }, (_, i) => house(i));
  it('hides the cat behind a different house on different days, the same all day', () => {
    const a = catSpot('2026-12-12', houses);
    expect(catSpot('2026-12-12', houses)).toEqual(a);
    const days = ['2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16'].map((d) => JSON.stringify(catSpot(d, houses)));
    expect(new Set(days).size).toBeGreaterThan(1);
    expect(catSpot('2026-12-12', [])).toBeNull();
    expect(walkable(...a!)).toBe(true);
  });
  it('keeps only trail pieces near the fort', () => {
    const pieces = nearbyTrails([
      { key: 'road.fort.trail', points: [[0, 0], [50, 0], [200, 0], [210, 0]] },
      { key: 'road.fort.lane', points: [[0, 0], [5, 0]] },
    ]);
    expect(pieces).toEqual([
      [
        [0, 0],
        [50, 0],
      ],
    ]);
  });
  it('is festival time in December (server date)', () => {
    expect(isFestival('2026-12-01')).toBe(true);
    expect(isFestival('2026-11-30')).toBe(false);
    expect(isFestival(null)).toBe(false);
  });
});


describe('walking around things (no overlaps)', () => {
  const houses = Array.from({ length: 12 }, (_, i) => house(i));
  const things = { houses, buildings: [], halls: [], villages: [], trees: [], signposts: [] };
  const obstacles = buildObstacles(things);
  const w = buildNpcWorld(houses, [], PLAZA, obstacles);

  it('puts every home door outside its house, on open ground', () => {
    for (const h of houses) {
      const d = doorOf(h);
      expect(obstacles.covered(d[0], d[1])).toBe(false);
    }
    for (const s of population(w, 'fort')) expect(obstacles.covered(...s.home), s.job).toBe(false);
  });

  it('works routes out a few per frame (no stall at sunset), and still serves everyone', () => {
    const specs = population(w, 'fort');
    const states = specs.map(initialState);
    w.routeBudget?.refill();
    specs.forEach((s, i) => stepNpc(s, states[i], day, w, 0.1));
    expect(states.filter((st) => st.goal).length).toBe(3);
  });

  it('routes people around houses rather than through them', () => {
    // From one side of a row of houses to the other, straight through the second house.
    const h = houses[1];
    const a: [number, number] = [h.x, h.z - 3.5];
    const b: [number, number] = [h.x, h.z + 3.5];
    expect(obstacles.clear(a, b)).toBe(false);
    const r = route(w, a, b);
    let cur = a;
    for (const p of r) {
      expect(obstacles.clear(cur, p)).toBe(true);
      cur = p;
    }
  });

  it('a walking NPC never steps inside a house on its way to work', () => {
    const specs = population(w, 'fort');
    const states = specs.map(initialState);
    const inside: string[] = [];
    // Through the day and into the evening (everyone walks home).
    const arrived = new Set<number>();
    for (let t = 0; t < 1600; t++) {
      const ctx: NpcContext = t < 800 ? day : { ...day, phase: 'sunset', part: 'dusk' };
      w.routeBudget?.refill();
      specs.forEach((s, i) => {
        stepNpc(s, states[i], ctx, w, 0.1);
        if (obstacles.covered(states[i].x, states[i].z)) inside.push(`${s.job}@${t}`);
      });
      states.forEach((st, i) => t > 0 && st.goal && st.mode !== 'walk' && arrived.add(i));
    }
    expect(inside).toEqual([]);
    // Everyone really got somewhere (the route budget only spreads the work over frames).
    expect(arrived.size).toBe(states.length);
  });

  it('keeps work spots and animal targets out of footprints', () => {
    for (const s of population(w, 'fort')) expect(obstacles.covered(s.work[0], s.work[1])).toBe(false);
    const aw = buildAnimalWorld(PLAZA, obstacles);
    const herd = animals(aw, []);
    const rnd = seeded(5);
    const start = herd.map((a) => [a.x, a.z]);
    for (let t = 0; t < 600; t++) for (const a of herd) stepAnimal(a, 0.1, aw, rnd, null);
    for (const a of herd) if (a.kind !== 'bird') expect(obstacles.covered(a.x, a.z)).toBe(false);
    // ...and they still wander (blocked steps make them choose again, not freeze).
    expect(herd.filter((a, i) => a.kind !== 'bird' && Math.hypot(a.x - start[i][0], a.z - start[i][1]) > 0.5).length).toBeGreaterThan(herd.length / 2);
  });
});

describe('people sharing a place of work', () => {
  it('makes room for both, and lets nobody else push a worker away', () => {
    const specs = population(world(), 'fort').filter((s) => s.age !== 'kid').slice(0, 4);
    const states = specs.map(initialState);
    // Three at work on one spot, one walking past.
    states.forEach((s, i) => Object.assign(s, { x: 0.05 * i, z: 0.02 * i * i, mode: i < 3 ? 'work' : 'walk' }));
    expect(states.map((_, i) => holdsSpot(specs, states, i))).toEqual([true, false, false, false]);
    for (let n = 0; n < 300; n++) {
      const bodies = states.map((s, i) => ({ x: s.x, z: s.z, r: roomOf(specs[i]), fixed: holdsSpot(specs, states, i) }));
      separate(bodies, () => true);
      bodies.forEach((b, i) => Object.assign(states[i], { x: b.x, z: b.z }));
    }
    const workers = states.slice(0, 3);
    workers.forEach((a, i) => workers.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(0.36)));
    expect([states[0].x, states[0].z]).toEqual([0, 0]);
    expect(Math.hypot(states[2].x, states[2].z)).toBeLessThan(1);
  });
});

describe('character models for people', async () => {
  const { personKey, PERSON_KEYS } = await import('./lifeModels');
  const manifest = (await import('./polyforkModels.json')).default as { models: Record<string, unknown> };

  it('gives every person a model that exists, always the same one', () => {
    const specs = population(world(), 'fort');
    for (const s of specs) {
      const k = personKey(s);
      expect(PERSON_KEYS).toContain(k);
      expect(manifest.models[k]).toBeTruthy();
      expect(personKey(s)).toBe(k);
    }
    for (const k of PERSON_KEYS) expect(manifest.models[k]).toBeTruthy();
  });

  it('dresses the Railway Era: uniforms for the railway, 1880s dress for the town, the rest unchanged', async () => {
    const { RAILWAY_PERSON_KEYS } = await import('./lifeModels');
    const specs = population(world(40), 'railway');
    const all = [...PERSON_KEYS, ...RAILWAY_PERSON_KEYS];
    for (const s of specs) {
      const k = personKey(s, 'railway');
      expect(all).toContain(k);
      expect(manifest.models[k]).toBeTruthy();
      if (s.job === 'station_master' || s.job === 'porter') expect(k).toBe('person.railway.official');
      if (s.job === 'telegraph_operator') expect(k).toBe('person.railway.clerk');
      if (s.job === 'shopkeeper') expect(k).toBe('person.railway.shopkeeper');
      if (s.job === 'nwmp') expect(k).toBe('person.officer');
      if (s.age === 'kid') expect(k).toBe(personKey(s));
    }
    // The railway's people really appear, and townsfolk change dress.
    expect(specs.some((s) => s.job === 'station_master')).toBe(true);
    expect(specs.some((s) => personKey(s) !== personKey(s, 'railway') && !['station_master', 'porter', 'telegraph_operator', 'shopkeeper'].includes(s.job))).toBe(true);
  });

  it('lets the wind take only hats that are really worn', async () => {
    const { wearsHat } = await import('./lifeModels');
    const fort = population(world(), 'fort');
    const of = (job: string) => wearsHat(fort.find((s) => s.job === job && s.community === null)!);
    expect(['nwmp', 'trader', 'fisher', 'mail_rider'].map(of)).toEqual([true, true, true, true]);
    // A headscarf, a cap and bare heads.
    expect(['cook', 'elder', 'farmer', 'carpenter', 'kids'].map(of)).toEqual([false, false, false, false, false]);
    const gusty: NpcContext = { ...day, weather: 'chinook' };
    for (const hatted of [true, false]) {
      const w = world();
      const sp = { ...fort.find((s) => s.job === 'farmer')!, hatted };
      const s = initialState(sp);
      let lost = false;
      for (let i = 0; i < 6000; i++) {
        w.routeBudget?.refill();
        stepNpc(sp, s, gusty, w, 0.05);
        lost ||= s.hatOff !== null;
      }
      expect(lost).toBe(hatted);
    }
  });

  it('dresses the NWMP as officers and children as children', () => {
    const specs = population(world(), 'fort');
    for (const s of specs.filter((x) => x.job === 'nwmp')) expect(personKey(s)).toBe('person.officer');
    for (const s of specs.filter((x) => x.age === 'kid')) expect(['person.child', 'person.child.f']).toContain(personKey(s));
    // Women and men both appear (except where 1875 says otherwise: the Mounted Police are men).
    const keys = specs.map((s) => personKey(s));
    expect(keys.some((k) => k.endsWith('.f') || k === 'person.woman')).toBe(true);
    expect(keys.some((k) => !k.endsWith('.f') && k !== 'person.woman')).toBe(true);
    // A mix of people, not one model for everyone.
    expect(new Set(specs.map((s) => personKey(s))).size).toBeGreaterThanOrEqual(5);
  });

  it('dresses the town women in three looks, each in use', () => {
    // One trader with many seeds: the women among them share the three looks about evenly.
    const trader = population(world(), 'fort').find((s) => s.job === 'trader')!;
    const specs = Array.from({ length: 300 }, (_, i) => ({ ...trader, look: undefined, seed: (i + 0.5) / 300 }));
    const looks = ['person.settler.f', 'person.townwoman', 'person.youngwoman'];
    const keys = specs.map((s) => personKey(s)).filter((k) => k !== 'person.settler');
    expect(keys.length).toBeGreaterThan(100);
    for (const k of keys) expect(looks).toContain(k);
    for (const k of looks) expect(keys.filter((x) => x === k).length).toBeGreaterThan(keys.length / 5);
    // Their Railway Era look: the settler dress changes, the coat and the young woman stay.
    for (const s of specs) {
      const k = personKey(s);
      if (k === 'person.settler.f') expect(personKey(s, 'railway')).toBe('person.railway.woman');
      if (k === 'person.townwoman' || k === 'person.youngwoman') expect(personKey(s, 'railway')).toBe(k);
    }
  });
});

describe('children playing tag', () => {
  const w = world();
  const kids = population(w, 'fort')
    .filter((sp) => sp.job === 'kids')
    .slice(0, 4);
  const spot: [number, number] = [w.plaza[0], w.plaza[1] + 6];
  const play = () => kids.map((spec, i) => ({ spec, s: { ...initialState(spec), x: spot[0] + i * 0.6, z: spot[1], mode: 'play' as const } }));

  it('has one child who is "it" at a time, and "it" changes as children are tagged', () => {
    const group = play();
    expect(group.length).toBeGreaterThanOrEqual(2);
    const its = new Set<number>();
    for (let t = 0; t < 1200; t++) {
      stepPlay(group, spot, w, 0.05, t * 0.05);
      expect(group.filter((k) => k.s.play.it).length).toBe(1);
      its.add(group.findIndex((k) => k.s.play.it));
    }
    expect(its.size).toBeGreaterThan(1);
  });

  it('runs, walks and pauses rather than circling, and stays in the play area on open ground', () => {
    const group = play();
    const speeds = new Set<string>();
    let paused = 0;
    let moved = 0;
    for (let t = 0; t < 1200; t++) {
      const before = group.map((k) => [k.s.x, k.s.z]);
      stepPlay(group, spot, w, 0.05, t * 0.05);
      group.forEach((k, i) => {
        const v = Math.hypot(k.s.x - before[i][0], k.s.z - before[i][1]) / 0.05;
        if (v < 0.01) paused++;
        else {
          moved++;
          speeds.add(v > 1.8 ? 'run' : v > 1 ? 'jog' : 'walk');
        }
        expect(Math.hypot(k.s.x - spot[0], k.s.z - spot[1])).toBeLessThanOrEqual(PLAY_RADIUS + 0.7);
        expect(w.walkable(k.s.x, k.s.z)).toBe(true);
      });
    }
    expect(speeds).toEqual(new Set(['run', 'jog', 'walk']));
    expect(paused).toBeGreaterThan(50);
    expect(moved).toBeGreaterThan(paused);
  });
});
