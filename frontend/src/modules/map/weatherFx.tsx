/**
 * Weather on the map (requirement.md v2.3 §4.3, §4.4, §15): rain and snow as GPU point shaders,
 * lightning, drifting low-poly clouds with shadows, the chinook arch, and water waves / ice.
 * Everything per frame runs in useFrame with refs (no React state); the values come from the
 * server (weather_now) through MapView.
 */
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { seeded } from './scene';
import { CLOUD_SPAN, CLOUD_SPEED, cloudPuffs, WATER_UNIFORMS, WEATHER_LOOK, type MapWeather, type MapWeatherState } from './weatherLook';

/** The part of drei's MapControls this file uses. */
type Controls = { target: THREE.Vector3 } | null;

const small = () => typeof window !== 'undefined' && window.innerWidth < 700;

// --- rain and snow ------------------------------------------------------------------------------

const PRECIP_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uSpeed;
  uniform float uScale;
  uniform float uSize;
  uniform float uMaxSize;
  uniform float uSnow;
  uniform vec3 uCentre;
  attribute float aSeed;
  void main() {
    vec3 p = position * uScale;
    float h = 40.0 * uScale;
    float y = mod(p.y - uTime * uSpeed * (0.75 + 0.5 * aSeed) * uScale, h);
    float sway = uSnow * sin(uTime * 1.3 + aSeed * 31.0) * 0.9;
    vec3 world = vec3(uCentre.x + p.x + sway, uCentre.y + y - 2.0, uCentre.z + p.z + uSnow * cos(uTime * 0.9 + aSeed * 17.0) * 0.7);
    vec4 mv = viewMatrix * vec4(world, 1.0);
    gl_Position = projectionMatrix * mv;
    // Smaller with distance, but never a big blob right in front of the camera.
    gl_PointSize = min(uSize * (220.0 / -mv.z), uMaxSize);
  }
`;

const PRECIP_FRAGMENT = /* glsl */ `
  uniform float uSnow;
  uniform vec3 uColour;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    if (uSnow > 0.5) {
      if (length(c) > 0.5) discard;
      gl_FragColor = vec4(uColour, 0.9);
    } else {
      // A thin falling streak.
      if (abs(c.x) > 0.07) discard;
      gl_FragColor = vec4(uColour, 0.55);
    }
  }
`;

/** Falling rain or snow in a box that follows the view (one draw call, animated on the GPU). */
export function Precipitation({ kind, heavy = false }: { kind: 'rain' | 'snow'; heavy?: boolean }) {
  const count = (kind === 'rain' ? 4200 : 3000) * (small() ? 0.5 : 1) * (heavy ? 1.4 : 1);
  const geometry = useMemo(() => {
    const rnd = seeded(kind === 'rain' ? 5 : 9);
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (rnd() - 0.5) * 90;
      pos[i * 3 + 1] = rnd() * 40;
      pos[i * 3 + 2] = (rnd() - 0.5) * 90;
      seed[i] = rnd();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    return g;
  }, [count, kind]);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: PRECIP_VERTEX,
        fragmentShader: PRECIP_FRAGMENT,
        transparent: true,
        depthWrite: false,
        uniforms: {
          uTime: { value: 0 },
          uSpeed: { value: kind === 'rain' ? (heavy ? 34 : 26) : 3.2 },
          uScale: { value: 1 },
          uSize: { value: kind === 'rain' ? 1.6 : 0.55 },
          // Pixels (device pixel ratio included).
          uMaxSize: { value: (kind === 'rain' ? 14 : 6) * Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio : 1) },
          uSnow: { value: kind === 'snow' ? 1 : 0 },
          uCentre: { value: new THREE.Vector3() },
          uColour: { value: new THREE.Color(kind === 'rain' ? '#c7d6e2' : '#ffffff') },
        },
      }),
    [kind, heavy],
  );
  useEffect(() => () => {
    geometry.dispose();
    material.dispose();
  }, [geometry, material]);
  const points = useRef<THREE.Points>(null);
  useFrame((state, dt) => {
    const t = (state.controls as unknown as Controls)?.target;
    const mat = points.current?.material as THREE.ShaderMaterial | undefined;
    if (!t || !mat) return;
    const u = mat.uniforms;
    u.uTime.value += Math.min(dt, 0.1);
    // The box grows when zoomed out so it still fills the view.
    u.uScale.value = Math.min(8, Math.max(1, state.camera.position.distanceTo(t) / 55));
    u.uCentre.value.copy(t);
  });
  return <points ref={points} geometry={geometry} material={material} frustumCulled={false} />;
}

// --- lightning ----------------------------------------------------------------------------------

/** Lightning: a bright flash (often doubled) every few seconds during a storm. */
export function Lightning() {
  const light = useRef<THREE.AmbientLight>(null);
  const next = useRef(3);
  const flash = useRef(0);
  useFrame((_, dt) => {
    if (!light.current) return;
    next.current -= dt;
    if (next.current <= 0) {
      flash.current = 0.32;
      // Irregular gaps between flashes (the clock's fraction is random enough here).
      next.current = 4 + ((performance.now() / 997) % 1) * 7;
    }
    flash.current = Math.max(0, flash.current - dt);
    // Two pulses within one flash.
    const f = flash.current;
    light.current.intensity = f > 0.22 ? 5 : f > 0.16 ? 0.6 : f > 0 ? 3.5 * (f / 0.16) : 0;
  });
  return <ambientLight ref={light} color="#dfe8ff" intensity={0} />;
}

// --- clouds -------------------------------------------------------------------------------------

/**
 * Drifting clouds that follow the weather (more and darker when it is grey). Close up only their
 * shadows show (the camera is below them); zoomed out they show over the land.
 */
export function Clouds({ state, night }: { state: MapWeatherState; night: boolean }) {
  const look = WEATHER_LOOK[state];
  const puffs = useMemo(() => cloudPuffs(look.clouds), [look.clouds]);
  const mesh = useRef<THREE.InstancedMesh>(null);
  const material = useMemo(() => new THREE.MeshStandardMaterial({ flatShading: true, roughness: 1, transparent: true }), []);
  useEffect(() => () => material.dispose(), [material]);
  useLayoutEffect(() => {
    const c = new THREE.Color('#ffffff').multiplyScalar(look.cloudShade * (night ? 0.45 : 1));
    material.color.copy(c);
  }, [look.cloudShade, night, material]);
  const drift = useRef(0);
  const m = useMemo(() => new THREE.Matrix4(), []);
  const q = useMemo(() => new THREE.Quaternion(), []);
  const v = useMemo(() => new THREE.Vector3(), []);
  const s = useMemo(() => new THREE.Vector3(), []);
  useFrame((st, dt) => {
    const t = (st.controls as unknown as Controls)?.target;
    if (!mesh.current || !t) return;
    drift.current += Math.min(dt, 0.1) * CLOUD_SPEED;
    const span = CLOUD_SPAN * 2;
    puffs.forEach((p, i) => {
      // Wrap around the view centre so there are always clouds overhead.
      const x = ((((p.x + drift.current - t.x + CLOUD_SPAN) % span) + span) % span) - CLOUD_SPAN + t.x;
      const z = ((((p.z - t.z + CLOUD_SPAN) % span) + span) % span) - CLOUD_SPAN + t.z;
      m.compose(v.set(x, p.y, z), q.identity(), s.set(p.sx, p.sy, p.sz));
      mesh.current!.setMatrixAt(i, m);
    });
    mesh.current.instanceMatrix.needsUpdate = true;
    // Close up the camera is below the clouds: draw only their shadows.
    const d = st.camera.position.distanceTo(t);
    const show = Math.min(1, Math.max(0, (d - 90) / 90));
    const mat = mesh.current.material as THREE.MeshStandardMaterial;
    mat.opacity = 0.92 * show;
    mat.colorWrite = show > 0.02;
    mat.depthWrite = show > 0.6;
  });
  if (!puffs.length) return null;
  return (
    <instancedMesh key={puffs.length} ref={mesh} args={[undefined, material, puffs.length]} castShadow frustumCulled={false}>
      <icosahedronGeometry args={[1, 0]} />
    </instancedMesh>
  );
}

/**
 * The chinook arch: a long band of cloud along the west with clear sky under it. The map's camera
 * looks down at the land, so it shows from mid zoom outward (close up the camera is below it).
 */
export function ChinookArch() {
  const group = useRef<THREE.Group>(null);
  const blobs = useMemo(() => {
    const rnd = seeded(77);
    return Array.from({ length: 18 }, (_, i) => ({ z: (i - 8.5) * 34, y: 52 + Math.cos(((i - 8.5) / 9) * 1.3) * 10, s: 20 + rnd() * 8 }));
  }, []);
  useFrame((st) => {
    const t = (st.controls as unknown as Controls)?.target;
    if (group.current && t) group.current.position.set(t.x - 200, 0, t.z);
  });
  return (
    <group ref={group}>
      {blobs.map((b, i) => (
        <mesh key={i} position={[0, b.y, b.z]} scale={[b.s * 0.6, b.s * 0.22, b.s]}>
          <icosahedronGeometry args={[1, 0]} />
          <meshStandardMaterial color="#eef1f4" flatShading roughness={1} fog={false} />
        </mesh>
      ))}
    </group>
  );
}

// --- water --------------------------------------------------------------------------------------

export function WaterClock({ frozen }: { frozen: boolean }) {
  useFrame((_, dt) => {
    WATER_UNIFORMS.uTime.value += Math.min(dt, 0.1);
    WATER_UNIFORMS.uWave.value = frozen ? 0 : 1;
  });
  return null;
}

/** All weather effects for a state. */
export function WeatherEffects({ weather, night }: { weather: MapWeather; night: boolean }) {
  const s = weather.state;
  return (
    <>
      <Clouds state={s} night={night} />
      {(s === 'rain' || s === 'storm') && <Precipitation kind="rain" heavy={s === 'storm'} />}
      {s === 'snow' && <Precipitation kind="snow" />}
      {s === 'storm' && <Lightning />}
      {s === 'chinook' && <ChinookArch />}
    </>
  );
}
