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
 * Water on the GPU: ripples that drift downstream along each river (the mesh's aFlow attribute:
 * direction and strength, still on lakes), a light shore band with moving foam (aShore), and both
 * stopped under ice (`uWave` 0). Call from the material's onBeforeCompile and drive
 * `uniforms.uTime` per frame (WaterClock).
 */
export function addWaterWaves(shader: { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string }, uniforms: { uTime: THREE.IUniform; uWave: THREE.IUniform }) {
  shader.uniforms.uTime = uniforms.uTime;
  shader.uniforms.uWave = uniforms.uWave;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec3 aFlow;\nattribute float aShore;\nvarying vec2 vWaveXZ;\nvarying vec3 vFlow;\nvarying float vShore;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWaveXZ = (modelMatrix * vec4(position, 1.0)).xz;\nvFlow = aFlow;\nvShore = aShore;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec2 vWaveXZ;\nvarying vec3 vFlow;\nvarying float vShore;\nuniform float uTime;\nuniform float uWave;')
    .replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      {
        vec2 dir = length(vFlow.xy) > 0.01 ? normalize(vFlow.xy) : vec2(1.0, 0.0);
        float along = dot(vWaveXZ, dir);
        float across = dot(vWaveXZ, vec2(-dir.y, dir.x));
        float speed = 0.4 + 2.2 * vFlow.z;
        // Streaks drifting downstream (longer along the flow than across it).
        float streak = sin(along * 1.1 - uTime * speed * 1.4 + sin(across * 0.7) * 1.5) * sin(across * 1.6 + along * 0.25);
        diffuseColor.rgb += vec3(0.05, 0.07, 0.08) * smoothstep(0.7, 1.0, streak) * (0.4 + vFlow.z) * uWave;
        // A light shore band with foam that comes and goes.
        float foam = 0.5 + 0.5 * sin(along * 3.7 - uTime * speed * 1.3 + across * 2.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.92, 0.95), vShore * (0.18 + 0.22 * foam * uWave));
      }`,
    )
    .replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
      {
        vec2 dir = length(vFlow.xy) > 0.01 ? normalize(vFlow.xy) : vec2(1.0, 0.0);
        float speed = 0.4 + 2.2 * vFlow.z;
        vec2 wp = vWaveXZ - dir * uTime * speed;
        float wa = sin(wp.x * 1.3 + uTime * 0.8) + sin(wp.y * 1.6 - uTime * 0.6) * 0.8 + sin((wp.x + wp.y) * 2.9 + uTime * 1.2) * 0.2;
        float wb = cos(wp.y * 1.2 + uTime * 0.7) + cos(wp.x * 1.8 - uTime * 0.9) * 0.7;
        normal = normalize(normal + (viewMatrix * vec4(wa * 0.045, 0.0, wb * 0.045, 0.0)).xyz * uWave);
      }`,
    );
}

/** Shared ripple clock for every water material. */
export const WATER_UNIFORMS = { uTime: { value: 0 }, uWave: { value: 1 } };

