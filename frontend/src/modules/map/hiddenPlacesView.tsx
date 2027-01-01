/**
 * Draws the hidden places of the city map (requirement.md §16; spots and timelines in
 * hiddenPlaces.ts). Only the one near the view centre is built at all, only up to the houses' own
 * detail distance, and it moves only at alley zoom, so five of the six cost nothing at any time.
 * Every per-frame change goes through refs. A tap starts the place's little scene and reports it.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { HiddenPlace } from '../discovery';
import { BISON_HOME, bisonAt, BURROWS, beaverAt, doorAt, ladderAt, mooseAt, owlAt, paintingAt, PLACE_SPOTS, rattleAt, SLAPS, squirrelUp } from './hiddenPlaces';
import { LOD_DISTANCE } from './houseInstances';
import { lifeLink } from './lifeLink';
import { groundSpeed, hasWinterLook, loadLifeModel, makeActor, posePerson, type Actor, type LifeModel } from './lifeModels';
import { makeTreeMaterial } from './natureAssets';
import { drawPast, drawToday, PAINTING_H, PAINTING_W } from './paintings';
import { REST, type BodyPose } from './personPose';
import { dropProps, newPersonProps, placeProps } from './personProps';
import { bankDistance, LEAVES, seeded, terrainHeight, waterLevel, type MapSeason } from './scene';
import { ALLEY_DISTANCE } from './zoom';

type Controls = { target: THREE.Vector3 } | null;

/** How near the view centre a place must be to be built (units). */
const NEAR = 110;

/** Seconds since the tap (null: nothing going on), the map's clock, and whether things move now. */
interface Scene {
  t: number | null;
  clock: number;
  dt: number;
  moving: boolean;
}
type SceneRef = RefObject<Scene>;

interface Look {
  season: MapSeason;
  snow: number;
  glow: number;
  frozen: boolean;
}
type PlaceProps = Look & { scene: SceneRef };

// --- shapes: one merged mesh per solid thing -------------------------------------------------------

/** Wood, rock and leaves: the map trees' shader, so snow settles on top and leaves follow the season. */
const SOLID = makeTreeMaterial();
/** Animals and dark holes: no snow settles on these. */
const BARE = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.92 });
const GLOW = new THREE.MeshStandardMaterial({ color: '#f2c877', emissive: '#ffb347', emissiveIntensity: 0 });

type Triple = [number, number, number];
/** One coloured piece of a merged shape. */
function piece(g: THREE.BufferGeometry, hex: string, at: Triple = [0, 0, 0], turn: Triple = [0, 0, 0], leaf = false): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  out.rotateX(turn[0]).rotateY(turn[1]).rotateZ(turn[2]).translate(...at);
  const c = new THREE.Color(hex);
  const n = out.attributes.position.count;
  const colours = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colours.set([c.r, c.g, c.b], i * 3);
  out.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  out.setAttribute('foliage', new THREE.BufferAttribute(new Float32Array(n).fill(leaf ? 1 : 0), 1));
  out.deleteAttribute('uv');
  return out;
}
function merged(pieces: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(pieces)!;
  g.computeVertexNormals();
  return g;
}
const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);
const rod = (top: number, bottom: number, height: number, sides = 6) => new THREE.CylinderGeometry(top, bottom, height, sides);
/** A lumpy ball: each corner pushed in or out a little, the same way every time. */
function lump(r: number, seed: number, rough: number, detail = 1): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(r, detail);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  const pushed = new Map<string, number>();
  const rnd = seeded(seed);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
    if (!pushed.has(key)) pushed.set(key, 1 + (rnd() - 0.5) * rough);
    v.multiplyScalar(pushed.get(key)!);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

function Solid({ make, bare = false }: { make: () => THREE.BufferGeometry; bare?: boolean }) {
  // The shape never changes while the place is on screen.
  const [geometry] = useState(make);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <mesh geometry={geometry} material={bare ? BARE : SOLID.material} castShadow receiveShadow />;
}

/** One animal or person model, shown as a light clone once it is loaded. */
function useActor(key: string, look: 'base' | 'winter' = 'base', prepare?: (a: Actor) => void): Actor | null {
  const [model, setModel] = useState<LifeModel | null>(null);
  useEffect(() => {
    let alive = true;
    void loadLifeModel(key, look).then((m) => alive && setModel(m));
    return () => {
      alive = false;
    };
  }, [key, look]);
  return useMemo(() => {
    if (!model) return null;
    const a = makeActor(model);
    prepare?.(a);
    return a;
  }, [model, prepare]);
}

const show = (a: Actor, on: boolean) => {
  a.root.visible = on;
};

/** Ground height beside a place, from its own ground. */
const step = (place: HiddenPlace, x: number, z: number) => terrainHeight(PLACE_SPOTS[place].x + x, PLACE_SPOTS[place].z + z) - terrainHeight(PLACE_SPOTS[place].x, PLACE_SPOTS[place].z);

// --- Nose Hill: the boulder and the bison ------------------------------------------------------------

const boulder = () =>
  merged([
    piece(lump(1.45, 4, 0.34, 2).scale(1.12, 0.92, 0.95), '#8d8a84', [0, 0.72, 0]),
    piece(lump(0.62, 9, 0.4), '#9b978f', [-1.75, 0.22, 0.5]),
    piece(lump(0.34, 12, 0.4), '#7f7c76', [1.7, 0.1, -0.75]),
    piece(lump(0.24, 15, 0.4), '#a19d94', [-1.2, 0.1, 1.35]),
  ]);

function Boulder({ scene }: PlaceProps) {
  const bison = useActor('animal.bison');
  useFrame(() => {
    if (!bison) return;
    const s = scene.current;
    const b = bisonAt(s.t);
    const y = step('boulder', b.x, b.z);
    const sway = Math.sin(s.clock * 5.5) * b.rub;
    bison.root.position.set(b.x + sway * 0.2, y, b.z);
    bison.root.scale.setScalar(1.25);
    bison.root.rotation.set(0, b.heading, Math.cos(s.clock * 5.5) * 0.05 * b.rub);
    if (!s.moving) return;
    bison.move(b.rub > 0 ? 0 : groundSpeed(bison, b.x, b.z, s.dt));
    bison.update(s.dt);
  });
  return (
    <>
      <Solid make={boulder} />
      {bison && <primitive object={bison.root} />}
    </>
  );
}

// --- Scotsman's Hill: the painter ---------------------------------------------------------------------

const easel = () =>
  merged([
    piece(rod(0.025, 0.03, 1.5), '#8a5f34', [-0.3, 0.72, 0.02], [0.1, 0, -0.12]),
    piece(rod(0.025, 0.03, 1.5), '#8a5f34', [0.3, 0.72, 0.02], [0.1, 0, 0.12]),
    piece(rod(0.025, 0.03, 1.45), '#7a5230', [0, 0.7, -0.26], [-0.26, 0, 0]),
    piece(box(0.86, 0.05, 0.12), '#8a5f34', [0, 0.62, 0.08]),
    // A stool with paint pots.
    piece(rod(0.17, 0.17, 0.05, 8), '#9a6d3e', [-0.85, 0.34, 0.45]),
    piece(rod(0.03, 0.03, 0.34, 4), '#7a5230', [-0.95, 0.17, 0.45]),
    piece(rod(0.03, 0.03, 0.34, 4), '#7a5230', [-0.75, 0.17, 0.45]),
    piece(rod(0.045, 0.045, 0.08), '#2f6fb0', [-0.91, 0.4, 0.42]),
    piece(rod(0.045, 0.045, 0.08), '#d2452f', [-0.79, 0.4, 0.42]),
    piece(rod(0.045, 0.045, 0.08), '#e6b63a', [-0.85, 0.4, 0.54]),
  ]);

const PIC_W = 0.92;
const PIC_H = (PIC_W * PAINTING_H) / PAINTING_W;
const PIC_REST = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.12, 0, 0));
const _look = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);
const ZERO = new THREE.Vector3();

function pictureTexture(draw: () => HTMLCanvasElement | null): THREE.CanvasTexture | null {
  const c = draw();
  if (!c) return null;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function Painter({ scene, season, glow }: PlaceProps) {
  const look = season === 'winter' && hasWinterLook('person.elder') ? 'winter' : 'base';
  const person = useActor('person.elder', look);
  const picture = useRef<THREE.Group>(null);
  const today = useRef<THREE.MeshBasicMaterial>(null);
  const hands = useRef<THREE.Group>(null);
  const [props] = useState(newPersonProps);
  const [art] = useState(() => ({ past: pictureTexture(drawPast), today: pictureTexture(drawToday) }));
  useEffect(() => () => dropProps(props), [props, person]);
  useEffect(
    () => () => {
      art.past?.dispose();
      art.today?.dispose();
    },
    [art],
  );
  // Unlit, so the picture reads at any hour; a little darker by lamplight.
  const light = glow > 1 ? '#b9b4c4' : '#ffffff';
  useFrame((state) => {
    const s = scene.current;
    const k = paintingAt(s.t);
    const { x, z } = PLACE_SPOTS.painter;
    const g = picture.current;
    if (g) {
      // It lifts off the easel, grows and turns square to the viewer.
      const y0 = terrainHeight(x, z);
      _look.set(state.camera.position.x - x, state.camera.position.y - y0 - 1.5, state.camera.position.z - z);
      _q.setFromRotationMatrix(_m.lookAt(_look, ZERO, UP));
      g.quaternion.slerpQuaternions(PIC_REST, _q, k);
      g.position.set(0, 0.98 + k * 1.15, 0.12 + k * 0.5);
      g.scale.setScalar(1 + k * 2);
    }
    if (today.current) today.current.opacity = THREE.MathUtils.smoothstep(k, 0.45, 1);
    if (!person || !hands.current) return;
    // The painter stands to the right of the canvas, and steps further aside to show it.
    const px = 0.62 + k * 2;
    const pz = 0.72 + k * 0.1;
    const towardCanvas = Math.atan2(-px * 0.8, -pz);
    const toViewer = Math.atan2(state.camera.position.x - x - px, state.camera.position.z - z - pz);
    const turn = Math.atan2(Math.sin(toViewer - towardCanvas), Math.cos(toViewer - towardCanvas));
    const heading = towardCanvas + turn * k;
    person.root.position.set(px, step('painter', px, pz), pz);
    person.root.rotation.set(0, heading, 0);
    if (s.moving) {
      person.move(groundSpeed(person, px, pz, s.dt));
      person.update(s.dt);
    }
    // Dabbing at the canvas; then an open arm toward the picture.
    const dab = Math.sin(s.clock * 3.4) * 0.12;
    const body: BodyPose = k > 0.05 ? { ...REST, armR: -1.25 * k, armSideR: -0.55 * k, foreR: -0.25 } : { ...REST, armR: -1.15 + dab, foreR: -0.55 - dab, twist: Math.sin(s.clock * 0.9) * 0.06, nod: 0.08 };
    if (s.moving) posePerson(person, body);
    placeProps(person, { heading, scale: 1, tool: 'brush', umbrella: false, lantern: false, beanie: false, hair: false, cap: false }, props, hands.current);
  });
  const { x, z } = PLACE_SPOTS.painter;
  return (
    <>
      <Solid make={easel} />
      <group ref={picture}>
        <mesh position={[0, 0, -0.02]} castShadow>
          <boxGeometry args={[PIC_W + 0.06, PIC_H + 0.06, 0.03]} />
          <meshStandardMaterial color="#e9dfc8" />
        </mesh>
        <mesh>
          <planeGeometry args={[PIC_W, PIC_H]} />
          <meshBasicMaterial map={art.past} color={light} toneMapped={false} />
        </mesh>
        <mesh position={[0, 0, 0.004]}>
          <planeGeometry args={[PIC_W, PIC_H]} />
          <meshBasicMaterial ref={today} map={art.today} color={light} transparent opacity={0} toneMapped={false} />
        </mesh>
      </group>
      {person && <primitive object={person.root} />}
      {/* Held things are placed in world space, from the hand bones. */}
      <group ref={hands} position={[-x, -terrainHeight(x, z), -z]} />
    </>
  );
}

// --- the western woods: the cabin in the tree -----------------------------------------------------------

const DECK = 2.7;
const treehouse = () => {
  const bark = '#6b4c31';
  const log = '#a3784a';
  const parts = [
    piece(rod(0.34, 0.62, 5.2, 8), bark, [0, 2.6, 0]),
    piece(rod(0.1, 0.18, 2, 5), bark, [-0.95, 4.1, -0.3], [0, 0, 0.85]),
    piece(rod(0.1, 0.18, 1.8, 5), bark, [0.85, 4.6, -0.5], [0, 0, -0.8]),
    // Deck, its braces and a railing.
    piece(box(2.5, 0.1, 2.3), '#8a6238', [0, DECK, 0.35]),
    piece(rod(0.05, 0.05, 1.5, 4), bark, [-0.65, DECK - 0.55, 0.75], [0.6, 0, 0.55]),
    piece(rod(0.05, 0.05, 1.5, 4), bark, [0.65, DECK - 0.55, 0.75], [0.6, 0, -0.55]),
    // The cabin.
    piece(box(1.6, 0.95, 1.35), log, [0, DECK + 0.52, 0.1]),
    piece(box(1.68, 0.05, 1.43), '#8a6238', [0, DECK + 0.32, 0.1]),
    piece(box(1.68, 0.05, 1.43), '#8a6238', [0, DECK + 0.68, 0.1]),
    piece(box(0.4, 0.72, 0.05), '#5a3d22', [0.36, DECK + 0.42, 0.79]),
    piece(box(1.95, 0.08, 1.05), '#5b4430', [0, DECK + 1.24, 0.55], [0.62, 0, 0]),
    piece(box(1.95, 0.08, 1.05), '#5b4430', [0, DECK + 1.24, -0.27], [-0.62, 0, 0]),
  ];
  for (const x of [-1.2, -0.55, 1.2]) parts.push(piece(rod(0.03, 0.03, 0.5, 4), '#8a6238', [x, DECK + 0.28, 1.45]));
  parts.push(piece(box(0.7, 0.05, 0.05), '#8a6238', [-0.88, DECK + 0.5, 1.45]));
  const crown: [number, number, number, number][] = [[0, 6.1, -0.35, 1.5], [-1.45, 5.15, -0.5, 1.1], [1.35, 5.45, -0.7, 1.15], [0.1, 5.2, -1.5, 1.15], [-0.5, 7, -0.4, 0.95]];
  crown.forEach(([x, y, z, r], i) => parts.push(piece(lump(r, 40 + i, 0.3), '#5f9e46', [x, y, z], [0, 0, 0], true)));
  return merged(parts);
};
const LADDER_LENGTH = DECK - 0.1;
const ladder = () => {
  const parts = [-0.17, 0.17].map((x) => piece(rod(0.016, 0.016, LADDER_LENGTH, 4), '#d8c49a', [x, -LADDER_LENGTH / 2, 0]));
  for (let y = 0.25; y < LADDER_LENGTH; y += 0.3) parts.push(piece(rod(0.024, 0.024, 0.4, 5), '#9a6d3e', [0, -y, 0], [0, 0, Math.PI / 2]));
  return merged(parts);
};
const owlBody = () =>
  merged([
    piece(lump(0.17, 60, 0.06).scale(1, 1.3, 0.95), '#8b6a48', [0, 0.2, 0]),
    piece(lump(0.12, 61, 0.05).scale(0.9, 1.1, 0.5), '#e2d2b0', [0, 0.18, 0.1]),
    piece(lump(0.15, 62, 0.05), '#97744f', [0, 0.46, 0.01]),
    piece(new THREE.ConeGeometry(0.035, 0.1, 4), '#6f5236', [-0.08, 0.61, 0], [0, 0, 0.25]),
    piece(new THREE.ConeGeometry(0.035, 0.1, 4), '#6f5236', [0.08, 0.61, 0], [0, 0, -0.25]),
    piece(rod(0.05, 0.05, 0.02, 8), '#f6e27a', [-0.06, 0.48, 0.135], [Math.PI / 2, 0, 0]),
    piece(rod(0.05, 0.05, 0.02, 8), '#f6e27a', [0.06, 0.48, 0.135], [Math.PI / 2, 0, 0]),
    piece(rod(0.024, 0.024, 0.03, 6), '#1d1712', [-0.06, 0.48, 0.14], [Math.PI / 2, 0, 0]),
    piece(rod(0.024, 0.024, 0.03, 6), '#1d1712', [0.06, 0.48, 0.14], [Math.PI / 2, 0, 0]),
    piece(new THREE.ConeGeometry(0.022, 0.06, 4), '#d99a35', [0, 0.43, 0.16], [Math.PI * 0.75, 0, 0]),
  ]);
const wing = (side: 1 | -1) => () => merged([piece(box(0.42, 0.025, 0.22), '#7a5a3a', [side * 0.21, 0, 0]), piece(box(0.16, 0.02, 0.14), '#5f452c', [side * 0.46, 0, -0.03])]);
const PERCH: Triple = [-0.62, DECK + 1.5, 0.14];

function Treehouse({ scene }: PlaceProps) {
  const rope = useRef<THREE.Group>(null);
  const owl = useRef<THREE.Group>(null);
  const left = useRef<THREE.Group>(null);
  const right = useRef<THREE.Group>(null);
  useFrame(() => {
    const s = scene.current;
    const down = ladderAt(s.t);
    if (rope.current) {
      rope.current.scale.y = Math.max(0.05, down);
      rope.current.rotation.x = down > 0 ? Math.sin(s.clock * 3) * 0.05 * down : 0;
    }
    const f = owlAt(s.t);
    if (owl.current) {
      owl.current.position.set(PERCH[0] + (f?.x ?? 0), PERCH[1] + (f?.y ?? 0), PERCH[2] + (f?.z ?? 0));
      owl.current.rotation.set(f ? 0.5 : 0, f ? f.heading : Math.sin(s.clock * 0.6) * 0.5, 0);
    }
    const flap = f ? Math.sin(s.clock * 13) * 0.7 : -1.35;
    if (left.current) left.current.rotation.z = -flap;
    if (right.current) right.current.rotation.z = flap;
  });
  return (
    <>
      <Solid make={treehouse} />
      <mesh position={[-0.38, DECK + 0.52, 0.785]} material={GLOW}>
        <boxGeometry args={[0.38, 0.34, 0.04]} />
      </mesh>
      <group ref={rope} position={[0.36, DECK + 0.02, 1.53]}>
        <Solid make={ladder} />
      </group>
      <group ref={owl} position={PERCH}>
        <Solid bare make={owlBody} />
        <group ref={left} position={[-0.13, 0.33, 0]}>
          <Solid bare make={wing(-1)} />
        </group>
        <group ref={right} position={[0.13, 0.33, 0]}>
          <Solid bare make={wing(1)} />
        </group>
      </group>
    </>
  );
}

// --- Fish Creek: the beaver dam ---------------------------------------------------------------------------

/** The water across the creek at the dam, from its middle (out to the ground on each side). */
function creekSpan(): [number, number] {
  const { x, z } = PLACE_SPOTS.beaver_dam;
  let a = 0;
  let b = 0;
  const wet = (dx: number) => bankDistance(x + dx, z) < 1.1;
  while (a > -7 && wet(a)) a -= 0.25;
  while (b < 7 && wet(b)) b += 0.25;
  // The drawn water lies a little west of the bank line here: a low meadow on the east side stays dry.
  return [a - 1.5, b - 1.2];
}
const dam = (from: number, to: number) => () => {
  const rnd = seeded(77);
  const parts: THREE.BufferGeometry[] = [];
  const wood = ['#8a6238', '#75522f', '#a07a4c', '#64472a'];
  const span = to - from;
  for (let i = 0; i < 84; i++) {
    const k = rnd();
    const row = rnd();
    parts.push(piece(rod(0.05 + rnd() * 0.05, 0.07 + rnd() * 0.05, 1.2 + rnd() * 1.3, 5), wood[i % 4], [from + k * span, -0.15 + row * 0.55, (rnd() - 0.5) * (1.4 - row)], [0, (rnd() - 0.5) * 0.9, Math.PI / 2 + (rnd() - 0.5) * 0.35]));
  }
  // Mud along its foot, then sticks poking up.
  for (let i = 0; i < 9; i++) parts.push(piece(lump(0.6, 80 + i, 0.3, 0).scale(1.2, 0.5, 0.9), '#6a5238', [from + ((i + 0.5) / 9) * span, -0.12, 0]));
  for (let i = 0; i < 9; i++) parts.push(piece(rod(0.025, 0.04, 0.8, 4), wood[i % 4], [from + rnd() * span, 0.32, (rnd() - 0.5) * 0.4], [(rnd() - 0.5) * 1.2, 0, (rnd() - 0.5) * 1.2]));
  return merged(parts);
};
/** The lodge: a dome of mud and sticks. */
const lodge = () => {
  const rnd = seeded(91);
  const parts = [piece(lump(0.95, 90, 0.22, 1).scale(1.05, 0.85, 1), '#6a5238')];
  // Sticks laid up its sides, leaning to the top like thatch.
  for (let i = 0; i < 34; i++) {
    const a = (i / 34) * Math.PI * 2 + rnd() * 0.3;
    const lean = 0.75 + rnd() * 0.35;
    const g = rod(0.03, 0.05, 0.85 + rnd() * 0.35, 4).rotateZ(lean).translate(0.68, 0.38 + rnd() * 0.14, 0);
    parts.push(piece(g, ['#8a6238', '#a07a4c', '#75522f'][i % 3], [0, 0, 0], [(rnd() - 0.5) * 0.1, a, 0]));
  }
  return merged(parts);
};
const beaverBody = () =>
  merged([
    piece(lump(0.25, 70, 0.06).scale(0.9, 0.8, 1.45), '#6d4526', [0, 0.13, 0]),
    piece(lump(0.16, 71, 0.05), '#7a4f2d', [0, 0.27, 0.38]),
    piece(box(0.1, 0.07, 0.08), '#8f6440', [0, 0.23, 0.53]),
    piece(box(0.05, 0.05, 0.02), '#f4ead2', [0, 0.18, 0.56]),
    piece(lump(0.045, 72, 0, 0), '#5a381e', [-0.11, 0.4, 0.33]),
    piece(lump(0.045, 73, 0, 0), '#5a381e', [0.11, 0.4, 0.33]),
    piece(lump(0.024, 74, 0, 0), '#15100c', [-0.075, 0.31, 0.51]),
    piece(lump(0.024, 75, 0, 0), '#15100c', [0.075, 0.31, 0.51]),
  ]);
const beaverTail = () => merged([piece(lump(0.24, 76, 0, 1).scale(0.75, 0.13, 1.3), '#3c2a1c', [0, 0, -0.28])]);
/** The pond side of the dam, where the beaver floats and the lodge stands; the beaver's size. */
const POND = 2.1;
const BEAVER = 1.7;

function BeaverDam({ scene, frozen }: PlaceProps) {
  const [[from, to]] = useState(creekSpan);
  const beaver = useRef<THREE.Group>(null);
  const tail = useRef<THREE.Group>(null);
  const slapped = useRef(0);
  const { x, z } = PLACE_SPOTS.beaver_dam;
  // This place stands on the water, not on the creek bed (baseHeight).
  const surface = waterLevel(x, z);
  const lodgeAt: Triple = [3.6, -0.1, POND + 1.9];
  useFrame(() => {
    const s = scene.current;
    const b = beaverAt(s.t);
    const g = beaver.current;
    if (g) {
      // It bobs in open water and dives; on the ice it sits, then slips into its lodge.
      const bob = frozen ? 0.03 : Math.sin(s.clock * 1.7) * 0.03 - 0.05;
      const [hx, hz] = [0.4, POND];
      const k = frozen ? b.hidden : b.hidden * 0.35;
      g.position.set(hx + (lodgeAt[0] - hx) * k, bob - (frozen ? 0 : b.hidden * 1.1), hz + (lodgeAt[2] - hz) * k);
      g.rotation.set(frozen ? 0 : b.hidden * 0.7, frozen && b.hidden > 0.02 ? 1.05 : 0.5 + Math.sin(s.clock * 0.5) * 0.25, 0);
      g.visible = b.hidden < 0.97;
    }
    if (tail.current) tail.current.rotation.x = b.tail * 1.15;
    // A ripple for each slap (counted, so a slow frame never skips or repeats one).
    const done = s.t === null ? 0 : SLAPS.filter((at) => s.t! >= at).length;
    if (done > slapped.current && !frozen) for (let i = 0; i < 2; i++) lifeLink.waterTapped(x + 0.1 - i * 0.2, surface + 0.03, z + POND - 0.9);
    slapped.current = done;
  });
  return (
    <>
      <Solid make={dam(from, to)} />
      <group position={lodgeAt}>
        <Solid make={lodge} />
      </group>
      <group ref={beaver} scale={BEAVER}>
        <Solid bare make={beaverBody} />
        <group ref={tail} position={[0, 0.1, -0.3]}>
          <Solid bare make={beaverTail} />
        </group>
      </group>
    </>
  );
}

// --- the eastern prairie: the ground squirrel town --------------------------------------------------------------

const mounds = () => {
  const parts: THREE.BufferGeometry[] = [];
  BURROWS.forEach(([x, z], i) => {
    const y = step('squirrel_town', x, z);
    parts.push(piece(rod(0.26, 0.6, 0.2, 9), i % 2 ? '#b08d5c' : '#a5834f', [x, y + 0.06, z], [0, i, 0]));
  });
  return merged(parts);
};
const holes = () => merged(BURROWS.map(([x, z]) => piece(rod(0.17, 0.17, 0.02, 9), '#3a2a1a', [x, step('squirrel_town', x, z) + 0.165, z])));
const squirrel = () =>
  merged([
    piece(lump(0.14, 100, 0.04).scale(0.9, 1.7, 0.85), '#c39a62', [0, 0.23, 0]),
    piece(lump(0.1, 101, 0.04).scale(0.8, 1.7, 0.6), '#ead3a4', [0, 0.22, 0.06]),
    piece(lump(0.115, 102, 0.03), '#c39a62', [0, 0.53, 0.02]),
    piece(box(0.07, 0.05, 0.06), '#ead3a4', [0, 0.5, 0.13]),
    piece(lump(0.018, 103, 0, 0), '#2a1c12', [0, 0.52, 0.165]),
    piece(lump(0.022, 104, 0, 0), '#15100c', [-0.06, 0.56, 0.11]),
    piece(lump(0.022, 105, 0, 0), '#15100c', [0.06, 0.56, 0.11]),
    piece(lump(0.035, 106, 0, 0), '#a57d49', [-0.08, 0.63, 0]),
    piece(lump(0.035, 107, 0, 0), '#a57d49', [0.08, 0.63, 0]),
    piece(rod(0.025, 0.025, 0.14, 4), '#b38a54', [-0.07, 0.33, 0.12], [1.1, 0, -0.3]),
    piece(rod(0.025, 0.025, 0.14, 4), '#b38a54', [0.07, 0.33, 0.12], [1.1, 0, 0.3]),
  ]);
/** A small red toque for the one who gets up in winter. */
const toque = () => merged([piece(rod(0.075, 0.125, 0.12, 8), '#c0392b', [0, 0.66, 0]), piece(rod(0.135, 0.135, 0.05, 8), '#f2ece0', [0, 0.6, 0]), piece(lump(0.045, 108, 0, 0), '#f2ece0', [0, 0.75, 0])]);
/** How deep a squirrel stands in its hole when it is down. */
const SQUIRREL = 1.3;
const HOLE = 0.78 * SQUIRREL;

function SquirrelTown({ scene, season }: PlaceProps) {
  const winter = season === 'winter';
  const all = useRef<(THREE.Group | null)[]>([]);
  useFrame(() => {
    const s = scene.current;
    BURROWS.forEach((_, i) => {
      const g = all.current[i];
      if (!g) return;
      const up = squirrelUp(i, s.t, s.clock, winter);
      g.visible = up > 0.01;
      g.position.y = step('squirrel_town', BURROWS[i][0], BURROWS[i][1]) + 0.14 - HOLE * (1 - up);
      // Looking about; the winter one nods off.
      g.rotation.set(winter ? 0.12 + Math.sin(s.clock * 1.6) * 0.1 : 0, 0.5 + i * 0.7 + Math.sin(s.clock * 2.3 + i * 2) * 0.6 * (winter ? 0.1 : 1), 0);
    });
  });
  return (
    <>
      <Solid make={mounds} />
      <Solid bare make={holes} />
      {BURROWS.map(([x, z], i) => (
        <group key={i} scale={SQUIRREL} ref={(g) => void (all.current[i] = g)} position={[x, -HOLE, z]} visible={false}>
          <Solid bare make={squirrel} />
          {winter && i === 0 && <Solid bare make={toque} />}
        </group>
      ))}
    </>
  );
}

// --- the lonely field: the outhouse and the moose ------------------------------------------------------------------

const OUT_H = 1.75;
const outhouse = () => {
  const plank = ['#9a7650', '#8d6a45', '#a5815a'];
  const parts = [
    piece(box(1.15, 0.08, 1.15), '#6f5236', [0, 0.04, 0]),
    // Dark inside, so the open door shows a doorway.
    piece(box(0.96, OUT_H - 0.1, 0.03), '#20170f', [0, OUT_H / 2, -0.43]),
    piece(box(0.12, OUT_H, 0.06), '#7d5c3a', [-0.47, OUT_H / 2, 0.5]),
    piece(box(0.12, OUT_H, 0.06), '#7d5c3a', [0.47, OUT_H / 2, 0.5]),
    piece(box(1.06, 0.14, 0.06), '#7d5c3a', [0, OUT_H - 0.05, 0.5]),
    piece(box(1.35, 0.07, 1.45), '#5b4430', [0, OUT_H + 0.12, 0], [0.13, 0, 0]),
  ];
  for (let i = 0; i < 6; i++) {
    const o = -0.42 + i * 0.168;
    parts.push(piece(box(0.16, OUT_H, 0.05), plank[i % 3], [o, OUT_H / 2, -0.5]));
    parts.push(piece(box(0.05, OUT_H, 0.16), plank[(i + 1) % 3], [-0.5, OUT_H / 2, o]));
    parts.push(piece(box(0.05, OUT_H, 0.16), plank[(i + 2) % 3], [0.5, OUT_H / 2, o]));
  }
  return merged(parts);
};
/** The door, hinged at its left edge. */
const door = () => {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) parts.push(piece(box(0.155, OUT_H - 0.2, 0.05), i % 2 ? '#a9805a' : '#9c734c', [0.085 + i * 0.163, OUT_H / 2 - 0.02, 0]));
  parts.push(piece(box(0.8, 0.07, 0.03), '#6f5236', [0.41, 0.45, 0.035]), piece(box(0.8, 0.07, 0.03), '#6f5236', [0.41, 1.3, 0.035]), piece(lump(0.035, 110, 0, 0), '#3a3a3c', [0.72, 0.85, 0.05]));
  return merged(parts);
};
/** The crescent cut in the door, lit from inside at night. */
const crescent = () => {
  const s = new THREE.Shape();
  s.absarc(0, 0, 0.105, Math.PI * 0.35, Math.PI * 1.65, false);
  s.absarc(0.07, 0, 0.1, Math.PI * 1.52, Math.PI * 0.48, true);
  return new THREE.ShapeGeometry(s, 8);
};

/** A moose from the deer model: much darker, with broad flat antlers. */
function toMoose(a: Actor) {
  a.root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const dark = (mat: THREE.Material) => {
      const c = (mat as THREE.MeshStandardMaterial).clone();
      c.color.multiply(new THREE.Color('#6b5344'));
      return c;
    };
    m.material = Array.isArray(m.material) ? m.material.map(dark) : dark(m.material);
  });
  const head = a.bones.get('Head');
  if (!head) return;
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    parts.push(piece(rod(0.02, 0.025, 0.16, 5), '#c9ab7c', [side * 0.06, 0.02, 0], [0, 0, side * -0.9]));
    parts.push(piece(lump(0.14, 121, 0.1).scale(1.05, 0.2, 0.75), '#d6bb8c', [side * 0.2, 0.1, -0.02], [0.35, 0, side * 0.6]));
    for (let i = 0; i < 4; i++) parts.push(piece(new THREE.ConeGeometry(0.022, 0.14, 4), '#e3cda4', [side * (0.16 + i * 0.05), 0.17 + i * 0.03, 0.08 - i * 0.05], [0.3, 0, side * (-0.1 - i * 0.22)]));
  }
  const antlers = new THREE.Mesh(merged(parts), new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9 }));
  antlers.castShadow = true;
  // Upright and in map units whatever the bone's own turn and scale, on top of the head.
  a.root.updateMatrixWorld(true);
  const inverse = head.matrixWorld.clone().invert();
  const at = new THREE.Vector3().setFromMatrixPosition(head.matrixWorld);
  antlers.matrixAutoUpdate = false;
  antlers.matrix.copy(inverse).multiply(new THREE.Matrix4().makeTranslation(at.x, at.y + 0.1, at.z));
  head.add(antlers);
}
const MOOSE_SIZE = 1.7;

function Outhouse({ scene }: PlaceProps) {
  const moose = useActor('animal.deer', 'base', toMoose);
  const shed = useRef<THREE.Group>(null);
  const hinge = useRef<THREE.Group>(null);
  const [moon] = useState(crescent);
  useEffect(() => () => moon.dispose(), [moon]);
  useFrame(() => {
    const s = scene.current;
    if (shed.current) {
      const r = rattleAt(s.t, s.clock);
      shed.current.rotation.z = r;
      shed.current.position.x = r * 0.5;
    }
    if (hinge.current) hinge.current.rotation.y = -doorAt(s.t) * 1.95;
    if (!moose) return;
    const m = mooseAt(s.t);
    show(moose, !!m);
    if (!m) return;
    const z = 0.1 + m.out;
    moose.root.position.set(0, step('outhouse', 0, z), z);
    moose.root.rotation.set(0, m.heading, 0);
    moose.root.scale.setScalar(m.size * MOOSE_SIZE);
    if (!s.moving) return;
    moose.move(groundSpeed(moose, 0, z, s.dt) / MOOSE_SIZE);
    moose.update(s.dt);
  });
  return (
    <>
      <group ref={shed}>
        <Solid make={outhouse} />
        <group ref={hinge} position={[-0.41, 0.02, 0.51]}>
          <Solid make={door} />
          <mesh geometry={moon} material={GLOW} position={[0.41, 1.1, 0.03]} />
        </group>
      </group>
      {moose && <primitive object={moose.root} />}
    </>
  );
}

// --- all of them ---------------------------------------------------------------------------------------------------

const PLACES: Record<HiddenPlace, (p: PlaceProps) => ReactNode> = {
  boulder: Boulder,
  painter: Painter,
  treehouse: Treehouse,
  beaver_dam: BeaverDam,
  squirrel_town: SquirrelTown,
  outhouse: Outhouse,
};
/** The easy-to-tap box over each place: size and centre. */
const TAP_BOX: Record<HiddenPlace, { size: Triple; at: Triple }> = {
  boulder: { size: [4.2, 2.4, 3.4], at: [0, 1, 0] },
  painter: { size: [2.6, 2, 1.8], at: [0.1, 0.9, 0.35] },
  treehouse: { size: [3.6, 7.6, 3.4], at: [0, 3.8, 0] },
  beaver_dam: { size: [7.5, 1.8, 8], at: [0.4, 0, 1.4] },
  squirrel_town: { size: [6.2, 1, 5.8], at: [0.5, 0.4, 0] },
  outhouse: { size: [1.7, 2.4, 1.7], at: [0, 1.1, 0] },
};
/** Where the speech bubble points: above whoever speaks. */
const BUBBLE_AT: Record<HiddenPlace, Triple> = {
  boulder: [0.2, 2.6, 1.7],
  painter: [3.6, 1.5, 0.9],
  treehouse: [PERCH[0], PERCH[1] + 1.2, PERCH[2]],
  beaver_dam: [0.4, 1.3, POND],
  squirrel_town: [0, 1.2, 0.3],
  outhouse: [0, 2.5, 0],
};
const WINTER_SQUIRREL = 'Brr… back to bed.';

export function HiddenPlaces({ onFind, ...look }: Look & { onFind: (place: HiddenPlace) => void }) {
  const { season, snow, glow } = look;
  const [near, setNear] = useState<HiddenPlace | null>(null);
  useEffect(() => {
    const u = SOLID.uniforms;
    u.uTint.value.set(LEAVES[season][0]);
    u.uTintMix.value = season === 'winter' ? 0.35 : 0.8;
    u.uWinterCrown.value = season === 'winter' ? 0.72 + snow * 0.24 : 0;
    u.uSnow.value = snow * 0.85;
    GLOW.emissiveIntensity = glow;
  }, [season, snow, glow]);
  useFrame((state) => {
    const t = (state.controls as unknown as Controls)?.target;
    if (!t) return;
    let best: HiddenPlace | null = null;
    if (state.camera.position.distanceTo(t) < LOD_DISTANCE) {
      let bd = NEAR;
      for (const key of Object.keys(PLACE_SPOTS) as HiddenPlace[]) {
        const d = Math.hypot(PLACE_SPOTS[key].x - t.x, PLACE_SPOTS[key].z - t.z);
        if (d < bd) {
          bd = d;
          best = key;
        }
      }
    }
    if (best !== near) setNear(best);
  });
  return near && <Place key={near} place={near} look={look} onFind={onFind} />;
}

/** The height a place stands at: its ground, or the water for the beaver dam. */
const baseHeight = (place: HiddenPlace) => (place === 'beaver_dam' ? waterLevel : terrainHeight)(PLACE_SPOTS[place].x, PLACE_SPOTS[place].z);

function Place({ place, look, onFind }: { place: HiddenPlace; look: Look; onFind: (place: HiddenPlace) => void }) {
  const spot = PLACE_SPOTS[place];
  const y = baseHeight(place);
  const scene = useRef<Scene>({ t: null, clock: 0, dt: 0, moving: false });
  const Drawn = PLACES[place];
  // Runs before the places' own frame callbacks would need it (a frame late at most).
  useFrame((state, raw) => {
    const s = scene.current;
    const t = (state.controls as unknown as Controls)?.target;
    s.dt = Math.min(raw, 0.1);
    s.moving = !!t && state.camera.position.distanceTo(t) < ALLEY_DISTANCE;
    if (!s.moving) return;
    s.clock += s.dt;
    if (s.t !== null) s.t = s.t + s.dt > spot.seconds ? null : s.t + s.dt;
  });
  const tap = (e: ThreeEvent<MouseEvent>) => {
    const s = scene.current;
    // From further out it is only scenery: come closer first (like the people).
    if (e.delta > 6 || !s.moving) return;
    e.stopPropagation();
    if (s.t !== null) return;
    s.t = 0;
    const [bx, by, bz] = BUBBLE_AT[place];
    const line = place === 'squirrel_town' && look.season === 'winter' ? WINTER_SQUIRREL : spot.line;
    lifeLink.say(line, '!', spot.x + bx, y + by, spot.z + bz, 3.6);
    onFind(place);
  };
  const { size, at } = TAP_BOX[place];
  return (
    <group position={[spot.x, y, spot.z]}>
      <Drawn {...look} scene={scene} />
      <mesh position={at} visible={false} onClick={tap}>
        <boxGeometry args={size} />
      </mesh>
      {place === 'boulder' && (
        <mesh position={[BISON_HOME[0], 0.8, BISON_HOME[1]]} visible={false} onClick={tap}>
          <boxGeometry args={[2.2, 1.6, 2.2]} />
        </mesh>
      )}
    </group>
  );
}
