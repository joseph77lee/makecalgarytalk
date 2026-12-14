import { describe, expect, it } from 'vitest';
import { sampleTrack, stationSpot, trackAt, trainFront, TRAIN, TRACK_STEP } from './railwayLine';
import { bankDistance, waterLevel } from './scene';
import { PLAZA } from './cityData';

const track = sampleTrack();

describe('the CPR main line', () => {
  it('runs the whole line in short even steps', () => {
    expect(track.length).toBeGreaterThan(1000);
    for (let i = 1; i < track.length; i++) expect(track[i].s - track[i - 1].s).toBeLessThanOrEqual(TRACK_STEP + 1e-6);
  });

  it('crosses rivers on bridges that clear the water, with no steps in the rails', () => {
    const bridges = track.filter((p) => p.bridge);
    expect(bridges.length).toBeGreaterThan(10);
    for (const p of bridges) expect(p.y).toBeGreaterThan(waterLevel(p.x, p.z) + 0.6);
    for (let i = 1; i < track.length; i++) expect(Math.abs(track[i].y - track[i - 1].y)).toBeLessThan(0.35);
  });

  it('crosses the Elbow by the fort on a bridge', () => {
    const elbow = track.filter((p) => p.bridge && Math.hypot(p.x - 15, p.z - 23) < 5);
    expect(elbow.length).toBeGreaterThan(3);
  });

  it('has its station south of the plaza, on dry land beside the track, facing it', () => {
    const st = stationSpot(track)!;
    expect(Math.hypot(st.x - PLAZA[0], st.z - PLAZA[1])).toBeLessThan(10);
    expect(st.z).toBeGreaterThan(PLAZA[1]);
    expect(bankDistance(st.x, st.z)).toBeGreaterThan(2);
    const p = trackAt(track, st.s);
    // The front (+z turned by rotation) points back to the track.
    const fx = Math.sin(st.rotation);
    const fz = Math.cos(st.rotation);
    expect((p.x - st.x) * fx + (p.z - st.z) * fz).toBeGreaterThan(0.9);
  });

  it('brings a train in, stops it at the station, and sends it on', () => {
    const st = stationSpot(track)!;
    const samples = Array.from({ length: 600 }, (_, i) => trainFront(st.s, i * 0.25));
    expect(samples.some((f) => !f.moving && Math.abs(f.s - st.s) < 1e-6)).toBe(true);
    expect(Math.min(...samples.map((f) => f.s))).toBeLessThan(st.s - TRAIN.approach + 5);
    expect(Math.max(...samples.map((f) => f.s))).toBeGreaterThan(st.s + 100);
    // Never runs backwards within a run.
    for (let i = 1; i < samples.length; i++) if (samples[i].s < samples[i - 1].s) expect(samples[i].s).toBeLessThan(st.s - 100);
  });
});
