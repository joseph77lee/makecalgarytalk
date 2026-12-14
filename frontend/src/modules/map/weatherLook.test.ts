import { describe, expect, it } from 'vitest';
import { mixHex, roadStyle, seasonColour } from './roadAssets';
import { GROUND, groundColours, WINTER_BARE } from './scene';
import { cloudPuffs, riverFrozen, WEATHER_LOOK } from './weatherLook';

describe('weather looks', () => {
  it('has more and darker clouds on grey days than on clear ones', () => {
    expect(WEATHER_LOOK.cloudy.clouds).toBeGreaterThan(WEATHER_LOOK.clear.clouds);
    expect(WEATHER_LOOK.storm.clouds).toBeGreaterThan(WEATHER_LOOK.cloudy.clouds);
    expect(WEATHER_LOOK.storm.cloudShade).toBeLessThan(WEATHER_LOOK.cloudy.cloudShade);
    expect(WEATHER_LOOK.rain.sun).toBeLessThan(WEATHER_LOOK.clear.sun);
    expect(WEATHER_LOOK.fog.fog).toBeLessThan(0.5);
  });
  it('makes the same clouds every time, with 3–5 puffs each', () => {
    expect(cloudPuffs(10)).toEqual(cloudPuffs(10));
    const n = cloudPuffs(10).length;
    expect(n).toBeGreaterThanOrEqual(30);
    expect(n).toBeLessThanOrEqual(50);
  });
  it('freezes the rivers in winter once snow lies, never in a chinook or another season', () => {
    expect(riverFrozen('winter', { state: 'snow', snow: 0.6 })).toBe(true);
    expect(riverFrozen('winter', { state: 'clear', snow: 0.3 })).toBe(true);
    expect(riverFrozen('winter', { state: 'clear', snow: 0.29 })).toBe(false);
    expect(riverFrozen('winter', { state: 'chinook', snow: 0.9 })).toBe(false);
    expect(riverFrozen('spring', { state: 'snow', snow: 1 })).toBe(false);
  });
  it('blends the ground from bare to snow with the server’s snow cover', () => {
    const hex = (c: { getHexString: () => string }) => `#${c.getHexString()}`;
    expect(groundColours('winter', 0).map(hex)).toEqual(WINTER_BARE);
    expect(groundColours('winter', 1).slice(0, 4).map(hex)).toEqual(GROUND.winter.slice(0, 4));
    expect(groundColours('summer', 0).map(hex)).toEqual(GROUND.summer);
    // The river bed never turns white.
    expect(hex(groundColours('winter', 1)[4])).toBe(GROUND.winter[4]);
  });
  it('blends road colours the same way', () => {
    expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080');
    const trail = roadStyle('road.fort.trail').colour;
    expect(seasonColour(trail, 'winter', 0)).toBe(trail.autumn);
    expect(seasonColour(trail, 'winter', 1)).toBe(trail.winter);
    expect(seasonColour(trail, 'summer', 0)).toBe(trail.summer);
  });
});
