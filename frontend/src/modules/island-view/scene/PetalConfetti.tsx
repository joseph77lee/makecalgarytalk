/**
 * Petal confetti for a newly finished place (requirement.md v1.60 §7.6): one shower of petals and
 * pollen falls over the island, fluttering and swaying, and fades out near the ground. One Points
 * draw call moved entirely on the GPU (a time uniform), like the rain and snow; it is only mounted
 * while the shower lasts.
 */
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BufferAttribute, BufferGeometry, ShaderMaterial } from 'three';
import { useSceneFx } from './islandContext';

/** How long one shower lasts (s): petals start over the first ~1.6 s and land within it. */
export const CONFETTI_S = 6.5;
const TOP = 11;
/** Petal size in tiles. */
const PETAL_TILES = 0.22;
const PETALS: [number, number, number][] = [
  [1, 0.62, 0.78], // pink
  [1, 0.82, 0.4], // yellow
  [1, 1, 1], // white
  [0.79, 0.65, 1], // lilac
  [1, 0.56, 0.64], // rose
  [1, 0.9, 0.4], // pollen gold
];

const VERTEX = /* glsl */ `
attribute vec4 aSeed;
attribute vec3 aColor;
uniform float uTime;
uniform float uR;
uniform float uSize;
varying vec3 vColor;
varying float vFade;
varying float vAngle;
varying float vFlat;
void main() {
  float t = max(0.0, uTime - aSeed.w * 1.6);
  float speed = 1.8 + 1.4 * aSeed.z;
  float y = ${TOP.toFixed(1)} + aSeed.y * 3.0 - t * speed;
  float a = aSeed.x * 6.2832;
  float r = sqrt(aSeed.z) * uR;
  vec3 p = vec3(cos(a) * r, y, sin(a) * r);
  // swaying side to side as it falls
  p.x += sin(t * (1.6 + aSeed.y) + aSeed.x * 30.0) * 0.45;
  p.z += cos(t * (1.3 + aSeed.z) + aSeed.y * 30.0) * 0.45;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  // a petal turning over: its width breathes; pollen (aSeed.y > 0.85) stays a small dot
  float pollen = step(0.85, aSeed.y);
  vFlat = mix(0.35 + 0.65 * abs(sin(t * (3.0 + 3.0 * aSeed.x) + aSeed.z * 9.0)), 1.0, pollen);
  gl_PointSize = uSize * mix(0.8 + 0.6 * aSeed.z, 0.45, pollen);
  vAngle = t * (1.5 + 2.0 * aSeed.y) + aSeed.x * 6.2832;
  vColor = aColor;
  // not started yet → hidden; fades in at the top and out just above the ground
  vFade = step(0.001, uTime - aSeed.w * 1.6) * smoothstep(-0.4, 0.8, y) * smoothstep(${(TOP + 3).toFixed(1)}, ${(TOP + 1).toFixed(1)}, y);
}`;

const FRAGMENT = /* glsl */ `
uniform float uOpacity;
varying vec3 vColor;
varying float vFade;
varying float vAngle;
varying float vFlat;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float s = sin(vAngle), k = cos(vAngle);
  c = vec2(k * c.x - s * c.y, s * c.x + k * c.y);
  c.x /= max(0.2, vFlat);
  // a soft oval petal
  float a = 1.0 - smoothstep(0.32, 0.5, length(vec2(c.x, c.y * 1.6)));
  a *= vFade * uOpacity;
  if (a < 0.03) discard;
  gl_FragColor = vec4(vColor, a);
}`;

function Shower({ count, radius, startedAt, onDone }: { count: number; radius: number; startedAt: number; onDone: () => void }) {
  const geometry = useMemo(() => {
    let s = Math.floor(startedAt) % 100000 + 7;
    const r = () => {
      s = (s * 16807) % 2147483647;
      return s / 2147483647;
    };
    const g = new BufferGeometry();
    const seeds = new Float32Array(count * 4);
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      for (let j = 0; j < 4; j++) seeds[i * 4 + j] = r();
      const c = PETALS[Math.floor(r() * PETALS.length)]!;
      colors.set(c, i * 3);
    }
    g.setAttribute('aSeed', new BufferAttribute(seeds, 4));
    g.setAttribute('aColor', new BufferAttribute(colors, 3));
    // positions are computed in the shader; a dummy attribute keeps three.js happy
    g.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3));
    return g;
  }, [count, startedAt]);
  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        depthWrite: false,
        uniforms: { uTime: { value: 0 }, uR: { value: radius }, uSize: { value: 10 }, uOpacity: { value: 0.95 } },
      }),
    [radius],
  );
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );
  const done = useRef(false);
  const mat = useRef<ShaderMaterial>(null);
  useFrame(({ camera, gl }) => {
    if (!mat.current) return;
    const t = (performance.now() - startedAt) / 1000;
    const u = mat.current.uniforms;
    u.uTime!.value = t;
    // orthographic zoom = pixels per world unit: a petal is about a fifth of a tile
    u.uSize!.value = PETAL_TILES * camera.zoom * gl.getPixelRatio();
    if (t > CONFETTI_S && !done.current) {
      done.current = true;
      onDone();
    }
  });
  // the island's bounding sphere does not cover the shower; never cull it
  return (
    <points geometry={geometry} frustumCulled={false} renderOrder={5}>
      <primitive object={material} ref={mat} attach="material" />
    </points>
  );
}

/** Mounted with the island; shows a shower each time `celebrateNewBuilding` starts one. */
export function PetalConfetti({ radius, lowQuality }: { radius: number; lowQuality: boolean }) {
  const startedAt = useSceneFx((s) => s.confettiAt);
  const [doneFor, setDoneFor] = useState(0);
  if (startedAt === 0 || doneFor === startedAt) return null;
  return <Shower key={startedAt} count={lowQuality ? 140 : 320} radius={radius} startedAt={startedAt} onDone={() => setDoneFor(startedAt)} />;
}
