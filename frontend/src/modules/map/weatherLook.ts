/**
 * Weather looks as data (requirement.md v2.3 §4.3, §15): how each state dims the light, how close
 * fog comes, how many clouds drift, and the water ripple shader patch. No React here.
 */
import * as THREE from 'three';
import { seeded } from './scene';

export type MapWeatherState = 'clear' | 'cloudy' | 'rain' | 'snow' | 'fog' | 'storm' | 'chinook';
export interface MapWeather {
  state: MapWeatherState;
  /** Snow cover 0..1 (server). */
  snow: number;
}

/** How each weather dims the sun and the sky, how close fog comes, and its clouds. */
export const WEATHER_LOOK: Record<MapWeatherState, { sun: number; sky: number; fog: number; clouds: number; cloudShade: number }> = {
  clear: { sun: 1, sky: 0, fog: 1, clouds: 8, cloudShade: 1 },
  cloudy: { sun: 0.6, sky: 0.45, fog: 0.85, clouds: 34, cloudShade: 0.86 },
  rain: { sun: 0.45, sky: 0.6, fog: 0.7, clouds: 44, cloudShade: 0.66 },
  snow: { sun: 0.55, sky: 0.5, fog: 0.6, clouds: 36, cloudShade: 0.9 },
  fog: { sun: 0.55, sky: 0.65, fog: 0.32, clouds: 6, cloudShade: 0.85 },
  storm: { sun: 0.35, sky: 0.75, fog: 0.6, clouds: 52, cloudShade: 0.5 },
  chinook: { sun: 0.95, sky: 0, fog: 1, clouds: 6, cloudShade: 1 },
};

/** The overcast sky colour skies blend toward. */
export const OVERCAST = '#9aa4ad';

export const CLOUD_SPAN = 420;
export const CLOUD_HEIGHT = 44;
/** Clouds drift east (Calgary's westerly wind), in units a second. */
export const CLOUD_SPEED = 1.6;

export interface Puff {
  x: number;
  z: number;
  y: number;
  sx: number;
  sy: number;
  sz: number;
}

/** Puffs of up to `n` clouds (each 3–5 flattened low-poly blobs), always the same. */
export function cloudPuffs(n: number, seed = 31): Puff[] {
  const rnd = seeded(seed);
  const out: Puff[] = [];
  for (let c = 0; c < n; c++) {
    const cx = (rnd() - 0.5) * CLOUD_SPAN * 2;
    const cz = (rnd() - 0.5) * CLOUD_SPAN * 2;
    const cy = CLOUD_HEIGHT + rnd() * 10;
    const size = 5 + rnd() * 7;
    const blobs = 3 + Math.floor(rnd() * 3);
    for (let b = 0; b < blobs; b++) {
      const s = size * (0.6 + rnd() * 0.5);
      out.push({ x: cx + (b - blobs / 2) * size * 0.7, z: cz + (rnd() - 0.5) * size * 0.8, y: cy + rnd() * 2, sx: s, sy: s * 0.45, sz: s * 0.8 });
    }
  }
  return out;
}

/** Ice on the rivers in winter once snow lies (not during a chinook). */
export function riverFrozen(season: string, w: MapWeather): boolean {
  return season === 'winter' && w.snow >= 0.3 && w.state !== 'chinook';
}
export const ICE = '#dbe7ee';

/**
 * Adds moving ripples to a water material on the GPU (normals wobble with time); `uWave` 0 stops
 * them (ice). Call from the material's onBeforeCompile and drive `uniforms.uTime` per frame.
 */
export function addWaterWaves(shader: { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string }, uniforms: { uTime: THREE.IUniform; uWave: THREE.IUniform }) {
  shader.uniforms.uTime = uniforms.uTime;
  shader.uniforms.uWave = uniforms.uWave;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec2 vWaveXZ;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWaveXZ = (modelMatrix * vec4(position, 1.0)).xz;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec2 vWaveXZ;\nuniform float uTime;\nuniform float uWave;')
    .replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
      vec2 wp = vWaveXZ;
      float wa = sin(wp.x * 1.9 + uTime * 1.6) + sin(wp.y * 2.3 - uTime * 1.2) * 0.8 + sin((wp.x + wp.y) * 4.1 + uTime * 2.4) * 0.35;
      float wb = cos(wp.y * 1.7 + uTime * 1.3) + cos(wp.x * 2.6 - uTime * 1.7) * 0.7;
      normal = normalize(normal + (viewMatrix * vec4(wa * 0.06, 0.0, wb * 0.06, 0.0)).xyz * uWave);`,
    );
}

/** Shared ripple clock for every water material. */
export const WATER_UNIFORMS = { uTime: { value: 0 }, uWave: { value: 1 } };

