/**
 * The NPCs' own homes and shared places (requirement.md v2.48 §4a, npcPlaces.ts): five cabins that
 * belong to the fort's people (never a resident's house), the cook's fire where everyone eats and
 * sits in the evening, and the cutting place in the woods. Tapping a cabin says who lives there.
 */
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { DayPart } from '../common';
import { houseKey } from './houseAssets';
import { HouseInstances } from './houseInstances';
import { lifeLink } from './lifeLink';
import { fireLit, SEATS } from './npcLife';
import { NpcBuildings } from './npcBuildings';
import { CABIN_HALF, CABIN_TOP, CABINS, COMMON_PLACES, type HouseholdKey } from './npcPlaces';
import { fireSeat } from './npcSim';
import { groundHeight, terrainHeight } from './scene';

const WHO: Record<'fort' | 'railway', Record<HouseholdKey, string>> = {
  fort: {
    carpenter: 'The carpenter’s family lives here.',
    farmer: 'The farmer and the teacher live here.',
    blacksmith: 'The blacksmith and his father live here.',
    store: 'The trader and the cook live here.',
    bunkhouse: 'The bunkhouse. The doctor, the mail rider and the fisher share it.',
  },
  railway: {
    carpenter: 'The carpenter’s family lives here.',
    farmer: 'The farmer and the teacher live here.',
    blacksmith: 'The blacksmith and his father live here.',
    store: 'The shopkeeper and the cook live here.',
    bunkhouse: 'The bunkhouse. The doctor and the mail rider share it.',
  },
};
const KEYS = Object.keys(CABINS) as HouseholdKey[];

export function NpcHomes({ era, glow, snow, part, weather }: { era: 'fort' | 'railway'; glow: number; snow: number; part: DayPart; weather: string }) {
  const items = useMemo(() => KEYS.map((k) => ({ id: `npc-${k}`, key: houseKey('fort', 2), x: CABINS[k].at[0], y: terrainHeight(...CABINS[k].at), z: CABINS[k].at[1], rotation: CABINS[k].rotation, colour: null })), []);
  const tap = (k: HouseholdKey) => (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 6) return;
    e.stopPropagation();
    const [x, z] = CABINS[k].at;
    lifeLink.houseTapped(`npc-${k}`);
    lifeLink.say(WHO[era][k], '♥', x, terrainHeight(x, z) + CABIN_TOP + 0.3, z, 3.2);
  };
  return (
    <group>
      <HouseInstances items={items} glow={glow} snow={snow} />
      {KEYS.map((k) => (
        <mesh key={k} position={[CABINS[k].at[0], terrainHeight(...CABINS[k].at) + 0.9, CABINS[k].at[1]]} visible={false} onClick={tap(k)}>
          <boxGeometry args={[CABIN_HALF * 2, 1.9, CABIN_HALF * 2]} />
        </mesh>
      ))}
      <NpcBuildings era={era} snow={snow} part={part} />
      <Hearth lit={fireLit(part, weather)} bright={glow} open={part === 'dusk' || part === 'evening'} small={era === 'railway'} />
      <Woodlot />
    </group>
  );
}

const LOG = new THREE.CylinderGeometry(0.1, 0.1, 1, 7).rotateZ(Math.PI / 2);
const STOOL = new THREE.CylinderGeometry(0.17, 0.19, 0.19, 8).translate(0, 0.095, 0);
const STONE = new THREE.DodecahedronGeometry(0.1, 0);
const FLAME = new THREE.ConeGeometry(0.13, 0.5, 6).translate(0, 0.25, 0);
const WOOD = new THREE.MeshStandardMaterial({ color: '#7f5a3a', flatShading: true, roughness: 0.95 });
const CHAR = new THREE.MeshStandardMaterial({ color: '#3a2b20', flatShading: true, roughness: 1 });
const ROCK = new THREE.MeshStandardMaterial({ color: '#86827b', flatShading: true, roughness: 1 });
const IRON = new THREE.MeshStandardMaterial({ color: '#2f2f33', flatShading: true, roughness: 0.7, metalness: 0.3 });

/** The cook's fire: a ring of stones, a pot on a tripod by day, log seats round it and a warm pool of light at night. */
function Hearth({ lit, bright, open, small }: { lit: boolean; bright: number; open: boolean; small: boolean }) {
  const [x, z] = COMMON_PLACES.fire;
  const y = groundHeight(x, z);
  const flames = useRef<THREE.Group>(null);
  const pool = useRef<THREE.Mesh>(null);
  const mats = useMemo(
    () => ({
      flame: new THREE.MeshBasicMaterial({ color: '#ffb04a', toneMapped: false }),
      core: new THREE.MeshBasicMaterial({ color: '#ffe08a', toneMapped: false }),
      // Light on the ground round the fire, fading outward (no extra light source: every lit material would pay for it).
      pool: new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -8,
        polygonOffsetUnits: -16,
        blending: THREE.AdditiveBlending,
        uniforms: { uOn: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'uniform float uOn; varying vec2 vUv; void main(){ float d = length(vUv - 0.5) * 2.0; float a = pow(max(0.0, 1.0 - d), 1.6); gl_FragColor = vec4(1.0, 0.5, 0.16, a * uOn); }',
      }),
    }),
    [],
  );
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);
  // The pool of light follows the ground, so no part of it sinks under a slope.
  const poolGeo = useMemo(() => {
    const g = new THREE.RingGeometry(0.01, 4.2, 32, 8).rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, groundHeight(x + p.getX(i), z + p.getZ(i)) - y + 0.05);
    return g;
  }, [x, y, z]);
  useEffect(() => () => poolGeo.dispose(), [poolGeo]);
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const flicker = 0.85 + Math.sin(t * 9) * 0.08 + Math.sin(t * 23) * 0.07;
    const f = flames.current;
    if (f) {
      f.visible = lit;
      // With the trains in, more people spend the evening at the station: a smaller fire.
      const size = open ? (small ? 1.05 : 1.45) : 0.8;
      f.scale.set(size, size * flicker, size);
      f.rotation.y = t * 0.6;
    }
    if (pool.current) {
      pool.current.visible = lit && bright > 0.3;
      (pool.current.material as THREE.ShaderMaterial).uniforms.uOn.value = Math.min(0.75, bright * 0.45) * flicker;
    }
  });
  return (
    <group position={[x, y, z]}>
      {Array.from({ length: 9 }, (_, i) => {
        const a = (i / 9) * Math.PI * 2;
        return <mesh key={i} geometry={STONE} material={ROCK} position={[Math.cos(a) * 0.34, 0.05, Math.sin(a) * 0.34]} rotation={[a, a * 2, 0]} castShadow />;
      })}
      {[0, 1, 2].map((i) => (
        <mesh key={i} geometry={LOG} material={CHAR} scale={[0.5, 0.5, 0.5]} position={[0, 0.07, 0]} rotation={[0, (i * Math.PI) / 3, 0.12]} />
      ))}
      <group ref={flames} position={[0, 0.06, 0]}>
        <mesh geometry={FLAME} material={mats.flame} position={[0.05, 0, 0.02]} />
        <mesh geometry={FLAME} material={mats.flame} position={[-0.07, 0, -0.05]} scale={[0.8, 0.75, 0.8]} />
        <mesh geometry={FLAME} material={mats.core} position={[0, 0, 0.03]} scale={[0.5, 0.6, 0.5]} />
      </group>
      {/* The pot hangs over the fire by day; in the evening people sit round the open flames. */}
      <group visible={!open}>
        {[0, 1, 2].map((i) => {
          const a = (i / 3) * Math.PI * 2 + 0.5;
          return (
            <mesh key={i} material={CHAR} position={[Math.cos(a) * 0.2, 0.48, Math.sin(a) * 0.2]} rotation={[Math.sin(a) * -0.4, 0, Math.cos(a) * 0.4]}>
              <cylinderGeometry args={[0.018, 0.018, 1.05, 5]} />
            </mesh>
          );
        })}
        <mesh material={IRON} position={[0, 0.5, 0]} castShadow>
          <cylinderGeometry args={[0.15, 0.11, 0.2, 9]} />
        </mesh>
      </group>
      <mesh ref={pool} geometry={poolGeo} material={mats.pool} renderOrder={3} />
      {Array.from({ length: SEATS }, (_, i) => {
        const [sx, sz] = fireSeat(i);
        return <mesh key={i} geometry={STOOL} material={WOOD} position={[sx - x, groundHeight(sx, sz) - y, sz - z]} castShadow receiveShadow />;
      })}
    </group>
  );
}

/** Where firewood is cut: a few felled logs and a chopping block (the map's own trees are never felled). */
function Woodlot() {
  const [x, z] = COMMON_PLACES.woodlot;
  const y = groundHeight(x, z);
  return (
    <group position={[x, y, z]}>
      {[
        [0, 0.1, -0.1, 2.4],
        [0.1, 0.1, 0.12, 2.1],
        [0.05, 0.28, 0, 2.2],
      ].map(([lx, ly, lz, len], i) => (
        <mesh key={i} geometry={LOG} material={WOOD} position={[lx, ly, lz]} scale={[len, 1, 1]} castShadow receiveShadow />
      ))}
      <mesh geometry={STOOL} material={WOOD} position={[1.5, 0, 0.7]} scale={[1.2, 1.3, 1.2]} castShadow />
    </group>
  );
}
