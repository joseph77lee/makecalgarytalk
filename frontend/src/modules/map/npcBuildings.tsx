/**
 * The settlement's own outbuildings (npcPlaces.ts): the horses' stable, the hens' coop, and in the
 * Railway Era the log school east of the stores. Code-built, each merged into two meshes: the walls,
 * and what the snow lies on. The animals that go in are not drawn while they are inside (lifeSim.ts).
 */
import { useEffect, useMemo } from 'react';
import type { ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { DayPart } from '../common';
import { lifeLink } from './lifeLink';
import { prismGeometry } from './modelKit';
import { COOP, SCHOOL, STABLE, type Outbuilding } from './npcPlaces';
import { terrainHeight } from './scene';

const LOG = '#8b623f';
const LOG_DARK = '#7a5435';
const TRIM = '#5c3e26';
const DARK = '#1f1812';
const PLANK = '#9a7347';

const paint = (g: THREE.BufferGeometry, hex: string): THREE.BufferGeometry => {
  const out = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(hex);
  const n = out.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
  out.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  out.deleteAttribute('uv');
  return out;
};
const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: string, turn = 0) => paint(new THREE.BoxGeometry(w, h, d).rotateY(turn).translate(x, y, z), hex);
const join = (parts: THREE.BufferGeometry[]) => {
  const g = mergeGeometries(parts)!;
  g.computeVertexNormals();
  return g;
};

/** Log walls round a closed box: alternating courses, their ends crossing at the corners. */
function logWalls(w: number, d: number, h: number): THREE.BufferGeometry[] {
  const out = [box(w - 0.1, h, d - 0.1, 0, h / 2, 0, LOG_DARK)];
  const r = 0.085;
  const rows = Math.round(h / (r * 1.9));
  for (let i = 0; i < rows; i++) {
    const y = ((i + 0.5) * h) / rows;
    const hex = i % 2 ? LOG : '#946a45';
    for (const s of [-1, 1]) {
      out.push(paint(new THREE.CylinderGeometry(r, r, w + 0.14, 6).rotateZ(Math.PI / 2).translate(0, y, (s * (d - r)) / 2), hex));
      out.push(paint(new THREE.CylinderGeometry(r, r, d + 0.14, 6).rotateX(Math.PI / 2).translate((s * (w - r)) / 2, y, 0), hex));
    }
  }
  return out;
}
/** The boarded triangle under each end of the roof. */
const gables = (w: number, d: number, h: number, y: number) => paint(prismGeometry(w - 0.08, d - 0.06, h).translate(0, y, 0), PLANK);

/** Walls (and everything the snow does not cover) and roof of each building, front toward +z. */
function stable(shut: boolean) {
  const [w, d, h] = [STABLE.hx * 2 - 0.25, STABLE.hz * 2 - 0.25, 1.25];
  const front = d / 2;
  const leaf = 0.56;
  const door = (side: number) => {
    // Shut for the night, or folded back flat against the wall.
    const x = shut ? (side * leaf) / 2 : side * leaf * 1.52;
    return [
      box(leaf - 0.02, 1.06, 0.05, x, 0.55, front + 0.09, PLANK),
      box(leaf - 0.06, 0.07, 0.07, x, 0.2, front + 0.1, TRIM),
      box(leaf - 0.06, 0.07, 0.07, x, 0.9, front + 0.1, TRIM),
    ];
  };
  const walls = [
    ...logWalls(w, d, h),
    gables(w, d, 0.72, h),
    box(leaf * 2, 1.08, 0.06, 0, 0.55, front + 0.03, DARK),
    box(leaf * 2 + 0.2, 0.1, 0.12, 0, 1.13, front + 0.06, TRIM),
    ...door(-1),
    ...door(1),
    // Straw spilling out of the door, and a hitching rail.
    paint(new THREE.CylinderGeometry(0.5, 0.56, 0.03, 9).scale(1, 1, 0.45).translate(0, 0.02, front + 0.22), '#cfae5f'),
    paint(new THREE.CylinderGeometry(0.035, 0.035, 0.9, 5).rotateZ(Math.PI / 2).translate(-w / 2 - 0.02, 0.55, front + 0.5), TRIM),
    ...[-0.4, 0.4].map((x) => box(0.06, 0.58, 0.06, -w / 2 - 0.02 + x, 0.29, front + 0.5, TRIM)),
  ];
  return { walls: join(walls), roof: prismGeometry(w + 0.35, d + 0.4, 0.86).translate(0, h - 0.02, 0) };
}
function coop() {
  const [w, d] = [COOP.hx * 2 - 0.1, COOP.hz * 2 - 0.12];
  const walls = [
    ...[-1, 1].flatMap((x) => [-1, 1].map((z) => box(0.06, 0.22, 0.06, x * (w / 2 - 0.06), 0.11, z * (d / 2 - 0.06), TRIM))),
    box(w, 0.42, d, 0, 0.4, 0, PLANK),
    ...[-0.3, -0.1, 0.1, 0.3].map((x) => box(0.02, 0.42, d + 0.02, x, 0.4, 0, '#7f5c38')),
    gables(w, d, 0.24, 0.61),
    box(0.2, 0.25, 0.03, 0.12, 0.36, d / 2 + 0.01, DARK),
    // The hens' ramp up to their door.
    paint(new THREE.BoxGeometry(0.18, 0.025, 0.5).rotateX(0.5).translate(0.12, 0.12, d / 2 + 0.22), LOG),
    ...[0.1, 0.22, 0.34].map((z, i) => box(0.18, 0.02, 0.02, 0.12, 0.215 - i * 0.065, d / 2 + z, TRIM)),
  ];
  return { walls: join(walls), roof: prismGeometry(w + 0.2, d + 0.22, 0.32).translate(0, 0.6, 0) };
}
function school() {
  const [w, d, h] = [SCHOOL.hx * 2 - 0.25, SCHOOL.hz * 2 - 0.25, 1.35];
  const front = d / 2;
  const walls = logWalls(w, d, h);
  // Gable to the front: the ridge runs from the door back.
  walls.push(paint(prismGeometry(d - 0.08, w - 0.06, 0.74).rotateY(Math.PI / 2).translate(0, h, 0), PLANK));
  // Door, step and frame.
  walls.push(box(0.62, 1.08, 0.07, 0, 0.56, front + 0.05, TRIM), box(0.5, 1, 0.07, 0, 0.53, front + 0.07, '#4b6a58'), box(0.03, 0.06, 0.04, 0.17, 0.52, front + 0.12, '#c9a24a'), box(0.8, 0.09, 0.34, 0, 0.045, front + 0.2, PLANK));
  // The name board over the door.
  walls.push(box(0.86, 0.19, 0.04, 0, 1.45, front + 0.03, '#efe6d3'), box(0.6, 0.05, 0.045, 0, 1.45, front + 0.035, '#3c3a36'));
  // Two windows on each long side: frame, dark glass, a bar across.
  for (const s of [-1, 1])
    for (const z of [-0.62, 0.55]) walls.push(box(0.06, 0.58, 0.52, (s * w) / 2, 0.8, z, '#efe6d3'), box(0.08, 0.46, 0.4, (s * w) / 2, 0.8, z, '#33444c'), box(0.1, 0.03, 0.42, (s * w) / 2, 0.8, z, '#efe6d3'));
  // The stovepipe.
  walls.push(paint(new THREE.CylinderGeometry(0.07, 0.07, 0.75, 7).translate(-0.45, h + 0.72, -0.9), '#3a3a3e'));
  return { walls: join(walls), roof: prismGeometry(d + 0.35, w + 0.4, 0.88).rotateY(Math.PI / 2).translate(0, h - 0.02, 0) };
}

const WALLS = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95 });
const SNOW = new THREE.Color('#eef3f7');

function Building({ spot, model, roof, snow, line }: { spot: Outbuilding; model: { walls: THREE.BufferGeometry; roof: THREE.BufferGeometry }; roof: string; snow: number; line: string }) {
  useEffect(() => () => {
    model.walls.dispose();
    model.roof.dispose();
  }, [model]);
  const colour = useMemo(() => new THREE.Color(roof).lerp(SNOW, snow * 0.88).getStyle(), [roof, snow]);
  const [x, z] = spot.at;
  const y = terrainHeight(x, z);
  const tap = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 6) return;
    e.stopPropagation();
    lifeLink.say(line, '♥', x, y + spot.top + 0.3, z, 3.2);
  };
  return (
    <group position={[x, y, z]} rotation={[0, spot.rotation, 0]}>
      <mesh geometry={model.walls} material={WALLS} castShadow receiveShadow />
      <mesh geometry={model.roof} castShadow receiveShadow>
        <meshStandardMaterial color={colour} flatShading roughness={0.95} />
      </mesh>
      <mesh position={[0, spot.top / 2, 0]} visible={false} onClick={tap}>
        <boxGeometry args={[Math.max(1.2, spot.hx * 2), spot.top, Math.max(1.2, spot.hz * 2)]} />
      </mesh>
    </group>
  );
}

export function NpcBuildings({ era, snow, part }: { era: 'fort' | 'railway'; snow: number; part: DayPart }) {
  const shut = part === 'evening' || part === 'night';
  const horses = useMemo(() => stable(shut), [shut]);
  const hens = useMemo(() => coop(), []);
  const lessons = useMemo(() => (era === 'railway' ? school() : null), [era]);
  return (
    <group>
      <Building spot={STABLE} model={horses} roof="#523a29" snow={snow} line="The stable. The horses sleep here." />
      <Building spot={COOP} model={hens} roof="#6a4a33" snow={snow} line="The hens’ house. They go in at dusk." />
      {lessons && <Building spot={SCHOOL} model={lessons} roof="#5a4030" snow={snow} line="The log school. Lessons are in the morning." />}
    </group>
  );
}
