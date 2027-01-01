import { describe, expect, it } from 'vitest';
import { PLAZA } from './cityData';
import { buildNpcWorld, buildObstacles } from './lifeWorld';
import { AGAIN, answer, ANSWERS, doingOf, newTaps, ownLines, TURN, type Doing } from './npcAnswers';
import { FORT_TRIVIA, RUMOURS, TALK_HINTS } from './npcLines';
import { initialState, population, react, REACTIONS, settle, stepNpc, type NpcContext } from './npcSim';
import { railwayFootprints, railwaySpots } from './railwayLine';

const ctx: NpcContext = { phase: 'day', weather: 'clear', season: 'summer', festival: false, part: 'morning', day: '2026-07-01' };
const line = { season: 'summer', weather: 'clear', part: 'morning', rumours: ['boulder'] } as const;
const worldOf = (era: 'fort' | 'railway') => buildNpcWorld([], [], PLAZA, buildObstacles({ houses: [], buildings: [], halls: [], villages: [], trees: [], signposts: [], extra: era === 'railway' ? railwayFootprints() : [] }), era === 'railway' ? railwaySpots() : undefined);
const fort = population(worldOf('fort'), 'fort');
const rail = population(worldOf('railway'), 'railway');
const who = (job: string, list = fort) => list.find((p) => p.job === job)!;
const DOINGS = Object.keys(ANSWERS) as Doing[];

describe('what a tapped NPC answers', () => {
  it.each(DOINGS)('%s: friendly first, playful only from the third tap, then it starts over', (doing) => {
    const t = newTaps();
    const kinds = Array.from({ length: 12 }, (_, i) => answer(who('carpenter'), doing, t, i, line).kind);
    expect(kinds.slice(0, 3)).toEqual(['first', 'line', 'playful']);
    expect(kinds.lastIndexOf('first')).toBeGreaterThan(2);
  });
  it('is friendly again after half a minute, and stays playful within it', () => {
    const t = newTaps();
    const tap = (now: number) => answer(who('blacksmith'), 'build', t, now, line).kind;
    expect([tap(0), tap(AGAIN), tap(AGAIN * 2)]).toEqual(['first', 'line', 'playful']);
    expect(tap(AGAIN * 3 + 0.1)).toBe('first');
  });
  it('fits what they are doing, and does not say the same thing on the next visit when there is more to say', () => {
    const t = newTaps();
    const said = [0, 100, 200].map((now) => answer(who('cook'), 'cook', t, now, line).text);
    expect(ANSWERS.cook.lines).toContain(said[0]);
    expect(said[1]).not.toBe(said[0]);
    expect(said[2]).toBe(said[0]);
  });
  it('greets by the time of day', () => {
    const say = (part: 'morning' | 'afternoon' | 'evening') => answer(who('farmer'), 'greet', newTaps(), 0, { ...line, part }).text;
    expect(say('morning')).toMatch(/^Morning/);
    expect(say('evening')).toMatch(/evening/i);
    expect(say('afternoon')).toMatch(/day/);
  });
  it('keeps trivia, rumours, weather and Talk hints coming in between', () => {
    const t = newTaps();
    const lines: string[] = [];
    for (let i = 0; lines.length < TURN.length; i++) {
      const a = answer(who('farmer'), 'feed', t, i, line);
      if (a.kind === 'line') lines.push(a.text);
    }
    expect(lines.filter((l) => TALK_HINTS.includes(l)).length).toBe(2);
    expect(lines.filter((l) => FORT_TRIVIA.includes(l)).length).toBe(2);
    expect(lines).toContain(RUMOURS.boulder);
    // Different people begin at different places.
    expect(new Set([0, 1, 2, 3].map((id) => { const x = newTaps(id); answer(who('farmer'), 'feed', x, 0, line); return answer(who('farmer'), 'feed', x, 1, line).text; })).size).toBe(4);
  });
  it('has short lines that fit the bubble, and only known movements', () => {
    const all = Object.values(ANSWERS).flatMap((a) => [...a.lines, ...a.again.map((x) => x.text)]).concat([...fort, ...rail].flatMap((p) => [...ownLines(p)]));
    for (const l of all) expect(l.length, l).toBeLessThanOrEqual(85);
    for (const a of Object.values(ANSWERS)) for (const m of [a.move, ...a.again.map((x) => x.move)]) expect(REACTIONS).toContain(m);
  });
});

describe('who says it', () => {
  it('tells who belongs with whom, in the right family only', () => {
    const kids = fort.filter((p) => p.job === 'kids');
    expect(kids.map((k) => ownLines(k)[0]).sort()).toEqual(['Ma’s the teacher. I can’t get away with anything.', 'Ma’s the teacher. I can’t get away with anything.', 'Pa cut that whole pile. I stacked it.']);
    expect(ownLines({ ...who('carpenter'), look: undefined }).join()).not.toMatch(/wife/);
    expect(ownLines({ ...who('kids'), community: 'X' }).join()).not.toMatch(/Ma|Pa/);
  });
  it('changes with the era', () => {
    expect(ownLines(who('trader', rail)).join()).toMatch(/In my day/);
    expect(ownLines(who('trader', rail)).join()).not.toMatch(/next cart train/);
    expect(ownLines(who('porter', rail))[0]).toMatch(/play tag/);
    expect(ownLines(who('carpenter', rail)).join()).not.toMatch(/floated/);
  });
  it('knows no bell or school in the Fort Era', () => {
    for (const p of fort) expect(ownLines(p).join(), p.job).not.toMatch(/bell|school|train(?! arrives)|station/i);
  });
});

describe('what someone is doing', () => {
  const w = worldOf('fort');
  const now = { night: false, scene: null, chatting: false };
  it('is read from their day', () => {
    const at = (job: string, part: NpcContext['part'], weather: NpcContext['weather'] = 'clear') => {
      const p = who(job);
      const s = initialState(p);
      settle(p, s, { ...ctx, part, weather }, w);
      return doingOf(p, s, now);
    };
    expect(at('blacksmith', 'morning')).toBe('build');
    expect(at('teacher', 'morning')).toBe('teach');
    expect(at('elder', 'morning')).toBe('rest');
    expect(at('elder', 'evening')).toBe('fire');
    expect(at('nwmp', 'morning')).toBe('guard');
    expect(at('fisher', 'morning')).toBe('fish');
    expect(at('kids', 'dusk')).toBe('play');
    expect(at('blacksmith', 'midday')).toBe('eat');
  });
  it('sees loads, scenes, talk and the night round first', () => {
    const p = who('nwmp');
    const s = initialState(p);
    settle(p, s, ctx, w);
    expect(doingOf(p, s, { ...now, night: true })).toBe('lantern');
    expect(doingOf(p, s, { ...now, chatting: true })).toBe('chat');
    expect(doingOf(p, s, { ...now, scene: 'chess' })).toBe('chess');
    s.load = 'water';
    expect(doingOf(p, s, { ...now, night: true })).toBe('water');
  });
  it('does not say the children are listening when none are there', () => {
    const p = who('teacher');
    const s = initialState(p);
    settle(p, s, ctx, w);
    expect(doingOf(p, s, { ...now, pupils: false })).toBe('pupils');
    expect(doingOf(p, s, { ...now, pupils: true })).toBe('teach');
  });
  it('stops work for about a second, then looks the same way as before', () => {
    const p = who('farmer');
    const s = initialState(p);
    settle(p, s, ctx, w);
    s.heading = 0.7;
    const { secs, move } = ANSWERS.feed;
    expect(secs).toBeLessThan(1.6);
    react(s, move, 2.5, secs);
    react(s, move, 2.9, secs);
    for (let t = 0; t < secs + 0.2; t += 0.1) stepNpc(p, s, ctx, w, 0.1);
    expect([s.mode, s.heading]).toEqual(['work', 0.7]);
  });
  it('leaves whoever sits facing as they were', () => {
    const p = who('elder');
    const s = initialState(p);
    settle(p, s, ctx, w);
    const h = s.heading;
    react(s, 'pat', null, 1);
    expect(s.heading).toBe(h);
  });
});
