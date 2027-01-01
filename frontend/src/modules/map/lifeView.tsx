/**
 * Life on the map at alley zoom (requirement.md v2.5 §4a, §4.2–4.4, §16): the fort's people with a
 * procedural walk cycle and work animations, dogs, horses, chickens, deer, bison and birds, riders
 * and carts on the trails, canoes and a raft on the rivers, chimney smoke, the hidden cat and the
 * December festival. Only at alley zoom and within the animated caps; every per-frame update is in
 * useFrame on instanced meshes through refs (no React state per frame). Client only.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { DayPart } from '../common';
import type { HiddenPlace, Job } from '../discovery';
import { separate, type Body } from './obstacles';
import { ANIMAL_SAYS, animalPose, animalsShown, animatedCap, animals as makeAnimals, boats as makeBoats, boatsAshore, hail, nearest, tapAnimal as startle, stepAnimal, stepBoat, stepTraveller, takeOff, travellerAt, travellers as makeTravellers, type Animal, type AnimalWorld, type Boat, type Traveller } from './lifeSim';
import { lifeLink } from './lifeLink';
import type { LifeEra, Work } from './npcLife';
import { LifeActors, type Modelled } from './lifeActors';
import { groundSpeed, hasWinterLook, loadLifeModel, makeActor, WAGON_HITCH, PERSON_KEYS, personKey, RAILWAY_PERSON_KEYS, posePerson, sitDrop, wearsHat, type Actor, type LifeModel, type PersonBody } from './lifeModels';
import { bendPose, chatPose, eatPose, greetPose, handPose, idlePose, loadPose, nodPose, reactionPose, REST, scenePose, seated, sitPose, withUmbrella, workPose, type BodyPose } from './personPose';
import { snowDaySnowman, snowmen } from './npcPlaces';
import { dropProps, hideProps, LOAD_PROPS, newPersonProps, PERSON_SCALE, placeProps, PROP_PARTS, workTool, type PersonProps } from './personProps';
import { answer, doingOf, newTaps, type Taps } from './npcAnswers';
import { BOAT_LINES, npcLine } from './npcLines';
import { newStagehand, sceneOf, SCENE_KINDS, stepScenes, type SceneKind } from './npcScenes';
import { NpcTraces } from './npcTraces';
import { BEND, GIVE, newSettlement, stepHands, type Settlement } from './npcWork';
import {
  dressFor,
  initialState,
  JOB_LOOK,
  population,
  react,
  settle,
  stepNpc,
  PLAY_RADIUS,
  PLAY_RUN,
  HAT_DRIFT,
  HAT_FLIGHT,
  PUDDLE,
  stepPlay,
  usesUmbrella,
  type NpcContext,
  type NpcSpec,
  type NpcState,
  type NpcWorld,
  holdsSpot,
  roomOf,
} from './npcSim';
import { seeded, terrainHeight, waterLevel, type MapSeason, type Vec2 } from './scene';
import { trainTimes } from './railwayLine';
import { waterFlow } from './terrainMesh';
import type { MapWeatherState } from './weatherLook';
import { ALLEY_DISTANCE } from './zoom';

type Controls = { target: THREE.Vector3 } | null;
const isPhone = () => typeof window !== 'undefined' && window.innerWidth < 700;

export interface Chimney {
  id: string;
  x: number;
  z: number;
  /** Height of the chimney top above the ground. */
  top: number;
}

export interface LifeProps {
  npcWorld: NpcWorld;
  animalWorld: AnimalWorld;
  /** Trail lines near the fort (riders and carts travel them). */
  trails: Vec2[][];
  /** Where canoes and the raft start (upstream in the rivers by the fort). */
  boatStarts: Vec2[];
  bank: (x: number, z: number) => number;
  chimneys: Chimney[];
  /** Where the cat hides today (behind a house). */
  catSpot: Vec2 | null;
  phase: 'day' | 'sunset' | 'night';
  /** The part of the NPCs' day and the Calgary date (npcLife.ts). */
  part: DayPart;
  day: string;
  season: MapSeason;
  weather: MapWeatherState;
  /** The rivers are ice (weatherLook.ts riverFrozen): no boats. */
  frozen: boolean;
  festival: boolean;
  onMeet: (job: Job) => void;
  onFindCat: () => void;
  /** Hidden places not found yet: people hint at these. */
  rumours: readonly HiddenPlace[];
  /** The speech bubble is drawn by the map's label layer (HTML over the canvas): this shows/hides it ... */
  onBubble: (bubble: LifeBubble | null) => void;
  /** ... and the life layer moves its anchor with the speaker every frame. */
  bubbleAtRef: { current: [number, number, number] };
  /** Railway Era: logs drift down the Bow to the sawmills (requirement §4a river traffic). */
  logDrive?: boolean;
  /** The city's era: people dress for it (lifeModels personKey). */
  era?: LifeEra;
}

export interface LifeBubble {
  key: number;
  text: string;
  emote: string;
}

// --- the person rig (one instanced mesh per body part) ------------------------------------------

const ANIMAL_SCALE = 1.3;
const HIP = 0.27;
const SHOULDER = 0.5;
const PARTS = {
  leg: new THREE.BoxGeometry(0.075, 0.27, 0.085).translate(0, -0.135, 0),
  arm: new THREE.BoxGeometry(0.055, 0.22, 0.06).translate(0, -0.11, 0),
  torso: new THREE.BoxGeometry(0.2, 0.25, 0.12).translate(0, 0.125, 0),
  head: new THREE.IcosahedronGeometry(0.078, 1),
  hair: new THREE.SphereGeometry(0.082, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.55),
  ...PROP_PARTS,
  // Generous, so a person is easy to tap on a phone at the default zoom.
  hit: new THREE.BoxGeometry(1.2, 1.3, 1.2).translate(0, 0.55, 0),
};

const HAT_COLOUR: Record<string, string> = { campaign: '#6b5132', brim: '#4a3a2a', bonnet: '#e9e0cc', toque: '#a8322c', cap: '#3d3a36', none: '#000' };


/** Mutable per-frame matrices. */
const M = new THREE.Matrix4();
const P = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const V = new THREE.Vector3();
const S = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

function setPart(mesh: THREE.InstancedMesh | null, i: number, base: THREE.Matrix4, x: number, y: number, z: number, rx: number, ry: number, rz: number, sx = 1, sy = sx, sz = sx) {
  if (!mesh) return;
  P.compose(V.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), S.set(sx, sy, sz));
  M.multiplyMatrices(base, P);
  mesh.setMatrixAt(i, M);
}
const hide = (mesh: THREE.InstancedMesh | null, i: number) => {
  if (!mesh) return;
  M.makeScale(0, 0, 0);
  mesh.setMatrixAt(i, M);
};

function Part({ geometry, count, material, refSet, onClick }: { geometry: THREE.BufferGeometry; count: number; material: THREE.Material; refSet: (m: THREE.InstancedMesh | null) => void; onClick?: (e: ThreeEvent<MouseEvent>) => void }) {
  return <instancedMesh ref={refSet} args={[geometry, material, count]} frustumCulled={false} castShadow={!onClick} onClick={onClick} visible={!onClick} />;
}

export function Life(props: LifeProps) {
  const { npcWorld, animalWorld, trails, boatStarts, bank, chimneys, catSpot, phase, part, day, season, weather, frozen, festival, onMeet, onFindCat, rumours, onBubble, bubbleAtRef, logDrive = false, era = 'fort' } = props;
  const cap = animatedCap(isPhone());
  const specs = useMemo(() => population(npcWorld, era).map((p) => ({ ...p, hatted: wearsHat(p, era) })), [npcWorld, era]);
  const states = useMemo(() => specs.map(initialState), [specs]);
  // When the map opens everyone is already where the time of day and the weather put them.
  const settled = useRef(false);
  const pick = useRef(0);
  /** What the day's work has left: woodpile, buckets, washing... (npcWork.ts). */
  const settlement = useRef<Settlement | null>(null);
  /** The small scenes between people (npcScenes.ts), and who is chatting with whom just now. */
  const stage = useRef(newStagehand());
  const chatting = useRef(new Map<number, number>());
  const snowballs = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    // The people change when the map's houses arrive: settle the new ones and choose again.
    settled.current = false;
    pick.current = 0;
  }, [states]);
  const dogOwners = useMemo(() => specs.filter((s) => s.community === null && (s.job === 'farmer' || s.job === 'kids' || s.job === 'elder')).slice(0, 2).map((s) => s.id), [specs]);
  const herd = useMemo(() => makeAnimals(animalWorld, dogOwners), [animalWorld, dogOwners]);
  const riders = useMemo(() => makeTravellers(trails), [trails]);
  const fleet = useMemo(() => makeBoats(boatStarts), [boatStarts]);
  const ctx = useRef<NpcContext>({ phase, part, day, weather, season, festival });
  useEffect(() => {
    ctx.current = { phase, part, day, weather, season, festival };
  }, [phase, part, day, weather, season, festival]);
  const callbacks = useRef({ onMeet, onFindCat, onBubble });
  useEffect(() => {
    callbacks.current = { onMeet, onFindCat, onBubble };
  }, [onMeet, onFindCat, onBubble]);

  // People: N instances of each part (legs and arms twice).
  const N = Math.min(cap, specs.length);
  const parts = useRef<Record<string, THREE.InstancedMesh | null>>({});
  const set = (k: string) => (m: THREE.InstancedMesh | null) => {
    parts.current[k] = m;
  };
  const materials = useMemo(
    () => ({
      solid: new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.9 }),
      glow: new THREE.MeshStandardMaterial({ color: '#ffcf7a', emissive: '#ffb347', emissiveIntensity: 1.6 }),
      hit: new THREE.MeshBasicMaterial({ visible: false }),
    }),
    [],
  );
  useEffect(() => () => Object.values(materials).forEach((m) => m.dispose()), [materials]);

  /** Which NPC each person instance shows this second (nearest to the view centre, within the cap). */
  const shown = useRef<number[]>([]);
  const taps = useRef(new Map<number, Taps>());
  const riderTaps = useRef(new Map<number, number>());
  const boatTaps = useRef(new Map<number, number>());
  const bubbleKey = useRef(0);
  /** The bubble shown now: whom it follows and how long it stays. */
  const bubble = useRef<{ at: () => THREE.Vector3 | null; left: number; overheard: boolean } | null>(null);
  /** The camera, for what is well inside the picture (clear of its edges and the cards at the top). */
  const eye = useRef<THREE.Camera | null>(null);
  const visible = useRef(false);
  const group = useRef<THREE.Group>(null);
  const rnd = useMemo(() => seeded(3), []);
  const colourDirty = useRef(true);
  useEffect(() => {
    colourDirty.current = true;
  }, [season, weather]);

  // Animals, travellers and boats share the cap with people: a third of it at most.
  const otherCap = Math.max(8, Math.floor(cap / 2));
  const modelled = useRef<Modelled>({ kinds: new Set(), riders: false, riderPeople: false, carts: false, canoes: false, crews: false, cat: false });

  // People as Polyfork character models (lifeModels.ts); anyone whose model is missing keeps the code-built rig.
  const [personModels, setPersonModels] = useState<Record<string, LifeModel | null>>({});
  useEffect(() => {
    let alive = true;
    for (const k of era === 'fort' ? PERSON_KEYS : [...PERSON_KEYS, ...RAILWAY_PERSON_KEYS]) void loadLifeModel(k).then((m) => alive && setPersonModels((prev) => ({ ...prev, [k]: m })));
    return () => {
      alive = false;
    };
  }, [era]);
  // Winter looks (coat, scarf, headwear: ModelSpec.winter), loaded once winter comes.
  const [winterModels, setWinterModels] = useState<Record<string, LifeModel | null>>({});
  const winterNow = season === 'winter';
  useEffect(() => {
    if (!winterNow) return;
    let alive = true;
    for (const k of era === 'fort' ? PERSON_KEYS : [...PERSON_KEYS, ...RAILWAY_PERSON_KEYS])
      if (hasWinterLook(k)) void loadLifeModel(k, 'winter').then((m) => alive && setWinterModels((prev) => ({ ...prev, [k]: m })));
    return () => {
      alive = false;
    };
  }, [era, winterNow]);
  /** One animated model per person, made the first time they are shown. */
  const personActors = useRef(new Map<number, Actor>());
  const modelGroup = useRef<THREE.Group>(null);
  /** Each shown person's tools, umbrella, lantern, beanie and hair. */
  const personProps = useRef(new Map<number, PersonProps>());
  useEffect(() => {
    // New people (the map's houses arrived): drop the old models and their props.
    const actors = personActors.current;
    const props = personProps.current;
    return () => {
      for (const a of actors.values()) a.root.removeFromParent();
      for (const pr of props.values()) dropProps(pr);
      actors.clear();
      props.clear();
    };
  }, [specs, era]);

  // --- speech bubbles ------------------------------------------------------------------------------
  const say = (text: string, emote: string, at: () => THREE.Vector3 | null, seconds = 3.2, overheard = false) => {
    bubbleKey.current += 1;
    bubble.current = { at, left: seconds, overheard };
    const p = at();
    if (p) bubbleAtRef.current.splice(0, 3, p.x, p.y, p.z);
    callbacks.current.onBubble({ key: bubbleKey.current, text, emote });
  };
  /** Just above someone's head, wherever they go. */
  const over = (id: number) => () => V.set(states[id].x, terrainHeight(states[id].x, states[id].z) + (isSeated(states[id]) ? 0.8 : 0.95) * specs[id].scale, states[id].z).clone();
  /** What people in a scene say to each other: only well inside the picture, and never over an answer to a tap. */
  const overhear = (id: number, text: string) => {
    if (bubble.current && !bubble.current.overheard) return;
    if (!shown.current.includes(id) || !eye.current) return;
    const p = over(id)().project(eye.current);
    const phone = isPhone();
    if (Math.abs(p.x) > (phone ? 0.45 : 0.75) || p.y < -0.7 || p.y > (phone ? 0 : 0.6)) return;
    say(text, '♪', over(id), 3.4, true);
  };

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const t = (state.controls as unknown as Controls)?.target;
    if (!t || !group.current) return;
    eye.current = state.camera;
    const b = bubble.current;
    if (b) {
      b.left -= dt;
      const p = b.at();
      if (p) bubbleAtRef.current.splice(0, 3, p.x, p.y, p.z);
      if (b.left <= 0) {
        bubble.current = null;
        callbacks.current.onBubble(null);
      }
    }
    const close = state.camera.position.distanceTo(t) < ALLEY_DISTANCE;
    const now = ctx.current;
    raiseFlag(now.weather !== 'storm' && now.part !== 'evening' && now.part !== 'night' && !(now.part === 'dusk' && stage.current.lowered));
    group.current.visible = close;
    visible.current = close;
    if (!close) return;
    const c = ctx.current;
    if (!settled.current) {
      settled.current = true;
      stage.current = newStagehand();
      taps.current.clear();
      settlement.current = newSettlement({ part: c.part, weather: c.weather, era });
      for (let i = 0; i < specs.length; i++) settle(specs[i], states[i], c, npcWorld);
      if (boatsAshore(c.part, c.weather)) for (const b of fleet) takeOff(b);
    }
    // Choose who is shown (once a second): the people nearest the view centre.
    pick.current -= dt;
    if (pick.current <= 0 || shown.current.length === 0) {
      pick.current = 1;
      shown.current = nearest(
        states.map((s) => [s.x, s.z] as Vec2),
        t.x,
        t.z,
        N,
      );
      colourDirty.current = true;
    }
    // Simulate everyone (cheap), draw only the shown ones.
    npcWorld.routeBudget?.refill();
    for (let i = 0; i < specs.length; i++) stepNpc(specs[i], states[i], c, npcWorld, dt);
    stepHands(specs, states, settlement.current!, { part: c.part, weather: c.weather, era }, dt);
    stepScenes(stage.current, { specs, states, world: npcWorld, ctx: c, herd, train: era === 'railway' ? trainTimes(state.clock.elapsedTime) : undefined }, [t.x, t.z], dt, overhear);
    // Children at the same play spot play tag together.
    const groups = new Map<string, { spec: NpcSpec; s: NpcState }[]>();
    for (let i = 0; i < specs.length; i++) {
      const st = states[i];
      if (st.mode !== 'play' || !st.goal) continue;
      const key = `${st.goal.at[0]},${st.goal.at[1]}`;
      const list = groups.get(key);
      if (list) list.push({ spec: specs[i], s: st });
      else groups.set(key, [{ spec: specs[i], s: st }]);
    }
    for (const kids of groups.values()) stepPlay(kids, kids[0].s.goal!.at, npcWorld, dt, state.clock.elapsedTime);
    const p = parts.current;
    const time = state.clock.elapsedTime;
    // Social idles (§4a): two people standing near each other turn to each other and chat.
    const talkTo = chatting.current;
    talkTo.clear();
    const idle = shown.current.filter((id) => states[id].mode === 'idle' && !states[id].scene && !states[id].goal?.face && states[id].goal?.act !== 'sit' && !states[id].load && !states[id].hand);
    for (const a of idle) {
      if (talkTo.has(a)) continue;
      let best = -1;
      let bd = 1.8 * 1.8;
      for (const b of idle) {
        if (b === a || talkTo.has(b)) continue;
        const d = (states[a].x - states[b].x) ** 2 + (states[a].z - states[b].z) ** 2;
        if (d < bd) {
          bd = d;
          best = b;
        }
      }
      if (best >= 0) {
        talkTo.set(a, best);
        talkTo.set(best, a);
      }
    }
    const onScreen = new Set<number>();
    shown.current.forEach((id, i) => {
      const other = talkTo.get(id);
      const face = other === undefined ? null : Math.atan2(states[other].x - states[id].x, states[other].z - states[id].z);
      const key = personKey(specs[id], era);
      const cold = c.season === 'winter' && c.weather !== 'chinook';
      const winterModel = cold ? winterModels[key] : undefined;
      const model = winterModel ?? personModels[key];
      const pose = drawPerson(p, i, specs[id], states[id], c, face, !!model, hatHolder(specs, states, states[id].hatWith));
      if (!model?.person || !pose || !modelGroup.current) return;
      let actor = personActors.current.get(id);
      if (actor && actor.model !== model) {
        // The season changed the look: a new copy of the other model.
        actor.root.removeFromParent();
        actor = undefined;
      }
      if (!actor) {
        actor = makeActor(model);
        personActors.current.set(id, actor);
        modelGroup.current.add(actor.root);
      }
      onScreen.add(id);
      let props = personProps.current.get(id);
      if (!props) {
        props = newPersonProps();
        personProps.current.set(id, props);
      }
      dressModel(actor, model.person, specs[id], states[id], c, pose, dt, props, modelGroup.current, !!winterModel);
    });
    for (const [id, actor] of personActors.current) {
      if (onScreen.has(id)) continue;
      hideActor(actor);
      const props = personProps.current.get(id);
      if (props) hideProps(props);
    }
    for (let i = shown.current.length; i < N; i++) for (const k of Object.keys(p)) hidePerson(p, i, k);
    for (const k of Object.keys(p)) {
      const m = p[k];
      if (!m) continue;
      m.instanceMatrix.needsUpdate = true;
    }
    if (colourDirty.current) {
      colourDirty.current = false;
      shown.current.forEach((id, i) => colourPerson(p, i, specs[id], c));
      for (const k of Object.keys(p)) if (p[k]?.instanceColor) p[k]!.instanceColor!.needsUpdate = true;
    }
    // Animals, travellers, boats.
    const ownerAt = (i: number): Vec2 | null => (states[i] && (states[i].mode === 'walk' || (states[i].mode === 'play' && states[i].play.moving)) ? [states[i].x, states[i].z] : null);
    const sky = { part: c.part, weather: c.weather };
    for (const a of herd) stepAnimal(a, dt, animalWorld, rnd, ownerAt, sky);
    keepApart(specs, states, herd, riders, animalWorld.walkable);
    for (const r of riders) stepTraveller(r, dt, c.weather === 'storm');
    for (const b of fleet) {
      if (frozen) takeOff(b);
      stepBoat(b, dt, { flow: waterFlow, bank }, 150, frozen || boatsAshore(c.part, c.weather), fleet);
    }
    drawAnimals(animalRefs.current, herd, t, otherCap, time, modelled.current.kinds);
    drawTravellers(travellerRefs.current, riders, time, modelled.current);
    drawBoats(boatRefs.current, fleet, time, modelled.current);
    if (snowballs.current) drawSnowballs(snowballs.current, shown.current.map((id) => ({ s: states[id], scale: specs[id].scale })));
  });

  // Development only: where the shown people are on screen (screen checks tap them precisely).
  const three = useThree();
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const w = window as unknown as { __lifePeople?: () => { job: string; mode: string; x: number; y: number; at: Vec2; load: string | null; hand: string | null; scene: string | null; act: string | null }[]; __lifeHerd?: () => { kind: string; at: Vec2; inside: boolean; lying: number; scene: boolean; act: string | null; x: number; y: number }[]; __lifeScene?: (kind?: SceneKind | null) => { running: string[]; kinds: string[]; snowballs: number } };
    // Asks for one kind of scene next (null: back to the day's own order), and says what is going on.
    w.__lifeScene = (kind) => {
      if (kind !== undefined) Object.assign(stage.current, { ask: kind, wait: 0, far: 0 });
      return { running: stage.current.scenes.map((x) => `${x.kind}:${x.stage}:${x.near ? 'near' : 'far'}`), kinds: SCENE_KINDS, snowballs: snowballs.current?.count ?? 0 };
    };
    w.__lifeHerd = () =>
      herd.map((a) => {
        const p = animalPose(a);
        const v = new THREE.Vector3(p.x, a.kind === 'bird' ? a.y : terrainHeight(a.x, a.z) + p.up + 0.3, p.z).project(three.camera);
        const r = three.gl.domElement.getBoundingClientRect();
        return { kind: a.kind, at: [a.x, a.z] as Vec2, inside: a.inside, lying: a.lying, scene: a.scene, act: a.plan?.act ?? null, x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
      });
    w.__lifePeople = () =>
      shown.current.flatMap((id) => {
        const s = states[id];
        if (!s || s.mode === 'indoors') return [];
        const v = new THREE.Vector3(s.x, terrainHeight(s.x, s.z) + 0.45, s.z).project(three.camera);
        const r = three.gl.domElement.getBoundingClientRect();
        return [{ job: specs[id].job, mode: s.mode, at: [s.x, s.z] as Vec2, load: s.load, hand: s.hand?.role ?? null, scene: sceneOf(stage.current, id), act: s.cue?.act ?? null, x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height }];
      });
    const f = window as unknown as { __lifeFleet?: () => { kind: string; at: Vec2; heading: number; away: boolean }[] };
    f.__lifeFleet = () => fleet.map((b) => ({ kind: b.kind, at: [b.x, b.z] as Vec2, heading: b.heading, away: b.away }));
    // How many people and animals stand inside a footprint, and how many pairs overlap (screen checks).
    const o = window as unknown as { __lifeOverlap?: () => { inside: string[]; pairs: number; people: number; animals: number } };
    o.__lifeOverlap = () => {
      const open = animalWorld.walkable;
      const out: { x: number; z: number; r: number; what: string }[] = [];
      states.forEach((st, i) => st.mode !== 'indoors' && out.push({ x: st.x, z: st.z, r: roomOf(specs[i]), what: `${specs[i].job}:${st.mode}` }));
      herd.forEach((a) => a.kind !== 'bird' && !a.inside && a.held === null && out.push({ x: a.x, z: a.z, r: ANIMAL_ROOM[a.kind], what: a.kind }));
      let pairs = 0;
      for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) if (Math.hypot(out[i].x - out[j].x, out[i].z - out[j].z) < (out[i].r + out[j].r) * 0.9) pairs++;
      return { inside: out.filter((b) => !open(b.x, b.z)).map((b) => `${b.what}@${b.x.toFixed(1)},${b.z.toFixed(1)}`), pairs, people: states.filter((st) => st.mode !== 'indoors').length, animals: herd.length };
    };
    return () => {
      delete w.__lifePeople;
      delete w.__lifeHerd;
      delete f.__lifeFleet;
      delete w.__lifeScene;
      delete o.__lifeOverlap;
    };
  }, [three, specs, states, herd, fleet, animalWorld]);

  // --- taps --------------------------------------------------------------------------------------
  const tapPerson = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 6 || e.instanceId === undefined) return;
    e.stopPropagation();
    const id = shown.current[e.instanceId];
    const spec = specs[id];
    const s = states[id];
    if (!spec || !s || s.mode === 'indoors') return;
    let mine = taps.current.get(id);
    if (!mine) taps.current.set(id, (mine = newTaps(id)));
    const other = chatting.current.get(id);
    const { part: partNow, phase: light, season: inSeason, weather: sky } = ctx.current;
    const doing = doingOf(spec, s, { night: light === 'night', scene: sceneOf(stage.current, id), chatting: other !== undefined, pupils: specs.some((p, i) => p.job === 'kids' && states[i].mode === 'idle' && Math.hypot(states[i].x - s.x, states[i].z - s.z) < 2) });
    const a = answer(spec, doing, mine, nowSeconds(), { part: partNow, season: inSeason, weather: sky, rumours });
    const toCamera = (p: NpcState) => Math.atan2(e.camera.position.x - p.x, e.camera.position.z - p.z);
    // A child running home or racing waves without stopping; whoever sits stays seated, facing as they were.
    if (s.mode === 'walk' && (doing === 'home' || doing === 'race' || doing === 'log')) waveOnTheWay(s, a.secs);
    else react(s, a.move, isSeated(s) ? null : toCamera(s), a.secs);
    if (s.mode === 'react' && doing === 'play') runOff(s, toCamera(s));
    // Two who talk both turn round.
    if (other !== undefined && !states[other].reaction) react(states[other], 'look', toCamera(states[other]), a.secs);
    say(a.text, a.emote, over(id), 3.6);
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator && /Android/i.test(navigator.userAgent)) navigator.vibrate?.(12);
    callbacks.current.onMeet(spec.job);
  };
  const tapAnimal = (kind: Animal['kind']) => (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 6 || e.instanceId === undefined) return;
    e.stopPropagation();
    const list = herd.filter((a) => a.kind === kind);
    const a = list[e.instanceId];
    if (!a) return;
    startle(a, Math.atan2(e.camera.position.x - a.x, e.camera.position.z - a.z), animalWorld);
    const { text, emote } = ANIMAL_SAYS[kind];
    say(text, emote, () => {
      const p = animalPose(a);
      return V.set(p.x, kind === 'bird' ? a.y + 0.3 : terrainHeight(a.x, a.z) + p.up + BUBBLE_ABOVE[kind], p.z).clone();
    }, 1.8);
  };
  const tapRider = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 6 || e.instanceId === undefined) return;
    e.stopPropagation();
    const r = riders.filter((x) => x.kind === 'rider')[e.instanceId];
    if (!r?.job) return;
    const n = riderTaps.current.get(r.id) ?? 0;
    riderTaps.current.set(r.id, n + 1);
    r.rest = Math.max(r.rest, 2.5);
    say(npcLine(r.job, n, { season: ctx.current.season, weather: ctx.current.weather, rumours }), '!', () => {
      const p = travellerAt(r);
      return V.set(p.x, terrainHeight(p.x, p.z) + 1.5, p.z).clone();
    });
    callbacks.current.onMeet(r.job);
  };

  const tapBoat = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 6 || e.instanceId === undefined) return;
    const b = fleet[e.instanceId];
    if (!b || b.away) return;
    e.stopPropagation();
    const n = boatTaps.current.get(b.id) ?? b.id;
    boatTaps.current.set(b.id, n + 1);
    hail(b);
    const lines = BOAT_LINES[b.kind];
    say(lines[n % lines.length], '', () => V.set(b.x, Math.max(waterLevel(b.x, b.z), terrainHeight(b.x, b.z)) + (b.kind === 'raft' ? 1.5 : 1.15), b.z).clone());
  };

  // Hidden places speak through the same bubble (hiddenPlacesView.tsx).
  useEffect(() => {
    lifeLink.say = (text, emote, x, y, z, seconds) => say(text, emote, () => new THREE.Vector3(x, y, z), seconds);
    return () => {
      lifeLink.say = () => {};
    };
  });

  // Effects from other parts of the map (house, water, tree taps).
  const puffs = useRef<Effect[]>([]);
  useEffect(() => {
    lifeLink.houseTapped = (id) => {
      const c = chimneys.find((h) => h.id === id);
      if (c) for (let k = 0; k < 4; k++) puffs.current.push({ x: c.x, y: terrainHeight(c.x, c.z) + c.top, z: c.z, born: nowSeconds() + k * 0.15, kind: 'smoke' });
    };
    lifeLink.waterTapped = (x, y, z) => puffs.current.push({ x, y, z, born: nowSeconds(), kind: 'ripple' });
    lifeLink.treeTapped = (x, y, z, snowy) => {
      if (snowy) for (let k = 0; k < 8; k++) puffs.current.push({ x: x + (k % 3 - 1) * 0.3, y: y + (k % 2) * 0.4, z: z + ((k >> 1) % 3 - 1) * 0.3, born: nowSeconds() + k * 0.04, kind: 'snow' });
    };
    return () => {
      lifeLink.houseTapped = () => {};
      lifeLink.waterTapped = () => {};
      lifeLink.treeTapped = () => {};
    };
  }, [chimneys]);

  // --- animals, travellers and boats: instanced bodies -------------------------------------------
  const animalRefs = useRef<Record<string, THREE.InstancedMesh | null>>({});
  const travellerRefs = useRef<Record<string, THREE.InstancedMesh | null>>({});
  const boatRefs = useRef<Record<string, THREE.InstancedMesh | null>>({});
  const puddle = useMemo(() => PUDDLE(npcWorld), [npcWorld]);
  const kinds = ['dog', 'horse', 'deer', 'bison', 'chicken', 'bird'] as const;
  const countOf = (k: string) => herd.filter((a) => a.kind === k).length;

  return (
    <group ref={group}>
      {/* People */}
      <group ref={modelGroup} />
      <Part geometry={PARTS.leg} count={N * 2} material={materials.solid} refSet={set('leg')} />
      <Part geometry={PARTS.arm} count={N * 2} material={materials.solid} refSet={set('arm')} />
      <Part geometry={PARTS.torso} count={N} material={materials.solid} refSet={set('torso')} />
      <Part geometry={PARTS.head} count={N} material={materials.solid} refSet={set('head')} />
      <Part geometry={PARTS.hair} count={N} material={materials.solid} refSet={set('hair')} />
      <Part geometry={PARTS.hatTop} count={N} material={materials.solid} refSet={set('hatTop')} />
      <Part geometry={PARTS.hatBrim} count={N} material={materials.solid} refSet={set('hatBrim')} />
      <Part geometry={PARTS.umbrella} count={N} material={materials.solid} refSet={set('umbrella')} />
      <Part geometry={PARTS.stick} count={N} material={materials.solid} refSet={set('stick')} />
      <Part geometry={PARTS.tool} count={N} material={materials.solid} refSet={set('tool')} />
      <Part geometry={PARTS.lantern} count={N} material={materials.glow} refSet={set('lantern')} />
      <Part geometry={PARTS.hit} count={N} material={materials.hit} refSet={set('hit')} onClick={tapPerson} />
      {/* Animals */}
      {kinds.map((k) => (
        <AnimalMeshes key={k} kind={k} count={countOf(k)} meshesRef={animalRefs} onTap={tapAnimal(k)} />
      ))}
      <TravellerMeshes riders={riders.filter((r) => r.kind === 'rider').length} carts={riders.filter((r) => r.kind === 'cart').length} meshesRef={travellerRefs} onTap={tapRider} />
      <BoatMeshes count={fleet.length} meshesRef={boatRefs} onTap={tapBoat} />
      {logDrive && !frozen && boatStarts.length > 0 && <LogDrive start={boatStarts[0]} bank={bank} fleet={fleet} />}
      <LifeActors herd={herd} riders={riders} fleet={fleet} catSpot={catSpot} cap={otherCap} modelledRef={modelled} />
      <Smoke chimneys={chimneys} puffsRef={puffs} weather={weather} />
      <JobProps specs={specs} era={era} />
      <NpcTraces world={npcWorld} specs={specs} states={states} era={era} settlement={settlement} />
      {catSpot && <Cat at={catSpot} modelledRef={modelled} onTap={() => { say('Mrrp!', '♥', () => V.set(catSpot[0], terrainHeight(catSpot[0], catSpot[1]) + 0.5, catSpot[1]).clone(), 2); callbacks.current.onFindCat(); }} />}
      {festival && <Festival plaza={npcWorld.plaza} />}
      {weather === 'snow' && <Snowman at={snowDaySnowman(npcWorld.plaza)} />}
      {season === 'winter' && (
        <instancedMesh ref={snowballs} args={[undefined, undefined, SNOWBALLS]} frustumCulled={false}>
          <icosahedronGeometry args={[1, 0]} />
          <meshStandardMaterial color="#ffffff" />
        </instancedMesh>
      )}
      {(weather === 'rain' || weather === 'storm') && <Puddle at={puddle} />}
    </group>
  );
}

// --- drawing people ---------------------------------------------------------------------------------

/** On a seat: by the fire, on the bench, at the chess board. */
const isSeated = (s: NpcState) => (s.cue ? s.cue.seated && !s.path.length : s.path.length === 0 && (s.goal?.seated === true || s.goal?.act === 'sit') && s.mode !== 'walk');
/** Answers without stopping (hands full: only the line). */
function waveOnTheWay(s: NpcState, secs: number): void {
  if (!s.load && s.cue?.act !== 'shoulder') s.greet = secs;
}
/** A tapped child at play darts off, away from whoever tapped. */
function runOff(s: NpcState, face: number): void {
  const spot = s.goal?.at;
  if (!spot) return;
  const to: Vec2 = [s.x - Math.sin(face) * 3, s.z - Math.cos(face) * 3];
  const d = Math.hypot(to[0] - spot[0], to[1] - spot[1]);
  const k = Math.min(1, (PLAY_RADIUS * 0.9) / Math.max(0.01, d));
  Object.assign(s.play, { to: [spot[0] + (to[0] - spot[0]) * k, spot[1] + (to[1] - spot[1]) * k], speed: PLAY_RUN, wait: 0 });
}
/** Raises or lowers the fort's flag (upgradedLandmarks.tsx slides it). */
const raiseFlag = (up: boolean) => {
  lifeLink.flagUp = up;
};
/** Where the hand is of whoever has picked up a blown-off hat. */
function hatHolder(specs: NpcSpec[], states: NpcState[], id: number | null): [number, number, number] | null {
  if (id === null) return null;
  const s = states[id];
  const size = specs[id].scale * PERSON_SCALE;
  return [s.x + Math.sin(s.heading) * 0.3 * size, terrainHeight(s.x, s.z) + 0.42 * size, s.z + Math.cos(s.heading) * 0.3 * size];
}
const PERSON_PARTS = ['leg', 'arm', 'torso', 'head', 'hair', 'hatTop', 'hatBrim', 'umbrella', 'stick', 'tool', 'lantern', 'hit'];
function hidePerson(p: Record<string, THREE.InstancedMesh | null>, i: number, k: string) {
  if (k === 'leg' || k === 'arm') {
    hide(p[k], i * 2);
    hide(p[k], i * 2 + 1);
  } else hide(p[k], i);
}

const BASE = new THREE.Matrix4();
/** Where a person stands this frame and how they hold themselves (null: indoors, not drawn). */
export interface Pose {
  x: number;
  y: number;
  z: number;
  heading: number;
  body: BodyPose;
  /** Walking or running (the clip carries the legs). */
  moving: boolean;
  umbrella: boolean;
}

/**
 * Poses one person. Code-built rig: every part. Character model (`modelled`): only the tap box and a
 * hat blown off by a chinook; the caller poses the model (posePerson) and places its props
 * (personProps) from the returned pose. Both use the same body numbers (personPose.ts).
 */
function drawPerson(p: Record<string, THREE.InstancedMesh | null>, i: number, spec: NpcSpec, s: NpcState, ctx: NpcContext, chatFace: number | null, modelled = false, hatAt: [number, number, number] | null = null): Pose | null {
  if (s.mode === 'indoors') {
    for (const k of PERSON_PARTS) hidePerson(p, i, k);
    return null;
  }
  const look = JOB_LOOK[spec.job];
  let x = s.x;
  let z = s.z;
  let heading = s.heading;
  // Walking, or children running about in a game of tag (stepPlay moves them).
  const moving = s.mode === 'walk' || (s.mode === 'play' && s.play.moving);
  const stride = s.stride;
  const y = terrainHeight(x, z);
  const sc = spec.scale;
  const t = s.t;
  let body: BodyPose;
  const load = s.load;
  // The mail bag hangs at the hip: the hands are free.
  const full = load !== null && load !== 'mailbag';
  if (s.mode === 'react' && s.reaction) {
    body = full && !s.down ? nodPose(load, t) : reactionPose(s.reaction, t);
    if (isSeated(s)) body = seated(body);
  } else if (s.greet > 0 && moving) body = full ? { ...loadPose(load), nod: 0.25 * Math.min(1, s.greet * 4) } : greetPose(s.greet);
  else if (s.cue) {
    const { act } = s.cue;
    if (act === 'shoulder') body = loadPose('log');
    else if (moving) body = load ? loadPose(load) : REST;
    // A letter is held out or read; anything larger fills both arms.
    else if (full && load !== 'letter' && !s.down && act !== 'bend') body = { ...loadPose(load), nod: 0.1 + 0.1 * Math.sin(t * 2) };
    else body = scenePose(act, t, spec.seed);
    if (s.cue.seated && !moving) body = seated(body);
  }
  else if (s.bend > 0) body = bendPose(Math.sin((Math.min(s.bend, BEND) / BEND) * Math.PI));
  else if (s.hand) body = handBody(s);
  else if (moving) body = load ? loadPose(load) : REST;
  else if (full) body = loadPose(load);
  else if (s.mode === 'work') body = workPose(s.goal?.act as Work, t);
  else if (chatFace !== null) {
    heading = chatFace;
    body = chatPose(t, spec.seed);
  } else if (s.mode === 'idle' && s.goal?.act === 'sit') body = sitPose(t, spec.seed);
  else if (s.mode === 'idle' && s.goal?.act === 'eat') body = eatPose(t, spec.seed, !!s.goal.seated);
  // Round the fire people talk now and then, each in their turn.
  else if (s.goal?.face && Math.sin(t * 0.35 + spec.seed * 40) > 0.55) body = chatPose(t, spec.seed);
  else body = idlePose(t, spec.seed);
  const umbrella = usesUmbrella(spec, ctx.weather) && s.mode !== 'react' && !full && !s.hand;
  if (umbrella) body = withUmbrella(body);
  const dress = dressFor(spec, ctx.season, ctx.weather);
  if (modelled) {
    BASE.compose(V.set(x, y, z), Q.setFromAxisAngle(UP, heading), S.setScalar(sc * PERSON_SCALE));
    for (const k of MODEL_HIDES) hidePerson(p, i, k);
    if (s.hatOff !== null && dress.hat !== 'none') flyingHat(p, i, s, sc * PERSON_SCALE, hatAt);
    setPart(p.hit, i, BASE, 0, 0, 0, 0, 0, 0);
    return { x, y, z, heading, body, moving, umbrella };
  }
  // The code-built rig swings its own legs and arms when walking.
  let { armL, armR, lean, twist, legL, legR } = body;
  const { armSideL, armSideR, lift, hatLift, tool, sit } = body;
  if (moving) {
    const swing = spec.age === 'elder' ? 0.35 : 0.6;
    legL = Math.sin(stride) * swing;
    legR = -legL;
    if (!body.steady) {
      armL = -Math.sin(stride) * swing * 0.8;
      armR = -armL;
    }
    twist = Math.sin(stride) * 0.05;
    lean = 0;
  }
  if (spec.cane && moving) armR = -0.35;
  const bob = moving ? Math.abs(Math.sin(stride)) * 0.02 : 0;
  BASE.compose(V.set(x, y - (sit ? 0.12 * sc * PERSON_SCALE : 0) + (lift + bob) * PERSON_SCALE, z), Q.setFromAxisAngle(UP, heading), S.setScalar(sc * PERSON_SCALE));
  // legs
  setPart(p.leg, i * 2, BASE, -0.05, HIP, 0, legL, 0, 0);
  setPart(p.leg, i * 2 + 1, BASE, 0.05, HIP, 0, legR, 0, 0);
  // torso leans and twists around the hip
  const torsoBase = new THREE.Matrix4().multiplyMatrices(BASE, P.compose(V.set(0, HIP, 0), Q.setFromEuler(E.set(lean, twist, 0)), S.set(1, 1, 1)).clone());
  setPart(p.torso, i, torsoBase, 0, 0, 0, 0, 0, 0);
  setPart(p.arm, i * 2, torsoBase, -0.13, SHOULDER - HIP, 0, armL, 0, armSideL);
  setPart(p.arm, i * 2 + 1, torsoBase, 0.13, SHOULDER - HIP, 0, armR, 0, armSideR);
  setPart(p.head, i, torsoBase, 0, 0.34, 0, 0, 0, 0);
  setPart(p.hair, i, torsoBase, 0, 0.345, -0.005, -0.15, 0, 0);
  if (dress.hat === 'none') {
    hide(p.hatTop, i);
    hide(p.hatBrim, i);
  } else if (s.hatOff !== null) flyingHat(p, i, s, sc * PERSON_SCALE, hatAt);
  else {
    const tall = dress.hat === 'toque' ? 1.6 : dress.hat === 'campaign' ? 1.3 : dress.hat === 'bonnet' ? 1.1 : dress.hat === 'cap' ? 0.6 : 1;
    setPart(p.hatTop, i, torsoBase, 0, 0.39 + hatLift, 0, 0, 0, 0, 1, tall, 1);
    if (dress.hat === 'toque' || dress.hat === 'cap') hide(p.hatBrim, i);
    else setPart(p.hatBrim, i, torsoBase, 0, 0.395 + hatLift, 0, dress.hat === 'bonnet' ? -0.5 : 0, 0, 0, dress.hat === 'campaign' ? 1.15 : 1);
  }
  // umbrella in the rain (held up in the left hand)
  if (umbrella) {
    setPart(p.umbrella, i, torsoBase, -0.06, 0.62, 0.02, 0, 0, 0);
    setPart(p.stick, i, torsoBase, -0.06, 0.62, 0.02, 0, 0, 0);
  } else if (spec.cane && spec.age === 'elder' && !sit) {
    hide(p.umbrella, i);
    setPart(p.stick, i, BASE, 0.17, 0.42, 0.12, 0.15, 0, 0);
  } else {
    hide(p.umbrella, i);
    hide(p.stick, i);
  }
  // tool in the right hand while working
  if (tool) {
    P.compose(V.set(0.13, SHOULDER - HIP, 0), Q.setFromEuler(E.set(armR, 0, armSideR)), S.set(1, 1, 1));
    const hand = new THREE.Matrix4().multiplyMatrices(torsoBase, P).multiply(new THREE.Matrix4().makeTranslation(0, -0.22, 0));
    setPart(p.tool, i, hand, 0, 0, 0.04, look.work === 'fish' ? 1.2 : 1.5, 0, 0, 1, look.work === 'fish' ? 3 : 1, 1);
  } else hide(p.tool, i);
  // lantern on night rounds
  if (ctx.phase === 'night' && spec.lantern) setPart(p.lantern, i, torsoBase, 0.15, 0.02, 0.06, 0, 0, 0);
  else hide(p.lantern, i);
  setPart(p.hit, i, BASE, 0, 0, 0, 0, 0, 0);
  return { x, y, z, heading, body, moving, umbrella };
}

const BAG_AND_LETTER = [...LOAD_PROPS.mailbag, ...LOAD_PROPS.letter];
/** Loads held in front, held out to the other person; the rest stay on the shoulder or in the fists. */
const HELD_OUT = new Set<string>(['basket', 'crate', 'washing', 'fish', 'letter']);
function handBody(s: NpcState): BodyPose {
  const h = s.hand!;
  if (h.role === 'give') return HELD_OUT.has(h.item) ? handPose(Math.min(1, h.t / GIVE)) : loadPose(h.item);
  return s.load ? loadPose(s.load) : handPose(0.8);
}

const HAT = new THREE.Matrix4();
/** A hat blown off by a chinook gust: it tumbles away from where it was lost, comes down and lies there, or is in the hand of whoever picked it up. */
function flyingHat(p: Record<string, THREE.InstancedMesh | null>, i: number, s: NpcState, size: number, held: [number, number, number] | null) {
  const [fx, fz, turn] = s.hatFrom;
  let spin = 0;
  if (held) HAT.compose(V.set(...held), Q.identity(), S.setScalar(size));
  else {
    const k = Math.min(s.hatOff ?? 0, HAT_FLIGHT);
    const [lx, lz] = [HAT_DRIFT[0] * k * size, HAT_DRIFT[1] * k * size];
    const x = fx + lx * Math.cos(turn) + lz * Math.sin(turn);
    const z = fz - lx * Math.sin(turn) + lz * Math.cos(turn);
    const up = Math.max(0.02, 0.42 + Math.sin(Math.min(k, 2.5) * 1.2) * 0.8 - Math.max(0, k - 2.5) * 0.28);
    // Turning over ever slower until it lies flat.
    spin = (1 - k / HAT_FLIGHT) * Math.PI * 4;
    HAT.compose(V.set(x, terrainHeight(x, z) + up * size, z), Q.setFromAxisAngle(UP, turn), S.setScalar(size));
  }
  setPart(p.hatTop, i, HAT, 0, 0, 0, spin, 0, spin * 0.75);
  setPart(p.hatBrim, i, HAT, 0, 0, 0, spin, 0, spin * 0.75);
}

const SNOWBALLS = 8;
/** A thrown snowball leaves the hand this long into the throw (personPose.ts `throw`) and flies this long. */
const LEAVES = 0.35;
const FLIES = 0.55;
function drawSnowballs(mesh: THREE.InstancedMesh, people: { s: NpcState; scale: number }[]) {
  let n = 0;
  for (const { s, scale } of people) {
    const aim = s.cue?.act === 'throw' ? s.cue.aim : undefined;
    const k = (s.t - LEAVES) / FLIES;
    if (!aim || s.path.length || k < 0 || k > 1 || n >= SNOWBALLS) continue;
    const size = scale * PERSON_SCALE;
    const x = s.x + (aim[0] - s.x) * k;
    const z = s.z + (aim[1] - s.z) * k;
    M.compose(V.set(x, terrainHeight(x, z) + (0.55 - 0.2 * k) * size + Math.sin(k * Math.PI) * 0.35, z), Q.identity(), S.setScalar(0.07));
    mesh.setMatrixAt(n++, M);
  }
  mesh.count = n;
  mesh.instanceMatrix.needsUpdate = true;
}

/** Code-built parts the character model replaces (its props are placed from its bones instead). */
const MODEL_HIDES = ['leg', 'arm', 'torso', 'head', 'hair', 'hatTop', 'hatBrim', 'tool', 'umbrella', 'stick', 'lantern'];

/** Railway uniforms wear a peaked cap (personProps `cap`). */
const UNIFORM_CAP = new Set<string>(['station_master', 'porter']);

const hideActor = (a: Actor) => {
  a.root.visible = false;
};

/**
 * One person as a character model this frame: stands it at the pose, plays Walk/Run at its real
 * pace (or Idle), lays the body pose over the clip, dresses it for the season (winter coat colour,
 * a beanie instead of its own hat; while a chinook has the hat, the hat is hidden and hair shows) and
 * puts its tool, umbrella and lantern in its hands (personProps.ts).
 */
function dressModel(actor: Actor, person: PersonBody, spec: NpcSpec, s: NpcState, ctx: NpcContext, pose: Pose, dt: number, props: PersonProps, world: THREE.Object3D, wintered = false) {
  const body = pose.body;
  actor.root.visible = true;
  actor.root.position.set(pose.x, pose.y + body.lift * PERSON_SCALE - (body.sit ? sitDrop(person) : 0), pose.z);
  actor.root.rotation.set(0, pose.heading, 0);
  const speed = groundSpeed(actor, pose.x, pose.z, dt);
  actor.move(pose.moving ? speed : 0);
  actor.update(dt);
  posePerson(actor, body);
  const dress = dressFor(spec, ctx.season, ctx.weather);
  const cold = ctx.season === 'winter' && ctx.weather !== 'chinook';
  // A model with its own winter look is already dressed (coat, scarf, headwear); others get the winter coat colour and a beanie.
  const beanie = dress.hat === 'toque' && !wintered;
  const gust = s.hatOff !== null && person.hasHat;
  actor.dress(cold && !wintered ? dress.top : null, gust || (beanie && person.hasHat), 0);
  // Tools stay in hand while they look up at a tap.
  const mode = s.mode === 'react' && !s.path.length ? s.goal?.mode : s.mode;
  const busy = !s.scene && (mode === 'work' || (mode === 'idle' && s.goal?.act === 'eat'));
  const tool = s.cue?.act === 'eat' && s.mode === 'scene' ? 'bowl' : s.cue?.act === 'nail' && !s.path.length ? 'hammer' : busy && !s.load && !s.hand && s.bend <= 0 ? workTool(s.goal?.act as Work) : null;
  const load = s.load ? (s.hand?.role === 'give' && s.hand.item === 'letter' ? BAG_AND_LETTER : LOAD_PROPS[s.load]) : undefined;
  placeProps(actor, { heading: pose.heading, scale: spec.scale, tool, load, down: s.down, umbrella: pose.umbrella, lantern: ctx.phase === 'night' && !!spec.lantern, beanie, hair: gust && !beanie, cap: UNIFORM_CAP.has(spec.job) && !person.hasHat && !beanie }, props, world);
}

const C = new THREE.Color();
function colourPerson(p: Record<string, THREE.InstancedMesh | null>, i: number, spec: NpcSpec, ctx: NpcContext) {
  const dress = dressFor(spec, ctx.season, ctx.weather);
  const paint = (k: string, idx: number, colour: string) => p[k]?.setColorAt(idx, C.set(colour));
  paint('leg', i * 2, spec.bottom);
  paint('leg', i * 2 + 1, spec.bottom);
  paint('arm', i * 2, dress.top);
  paint('arm', i * 2 + 1, dress.top);
  paint('torso', i, dress.top);
  paint('head', i, spec.skin);
  paint('hair', i, spec.hair);
  paint('hatTop', i, HAT_COLOUR[dress.hat] ?? '#444');
  paint('hatBrim', i, HAT_COLOUR[dress.hat] ?? '#444');
  paint('umbrella', i, ['#2f3a5a', '#5a2f2f', '#2f4a3a', '#3a3a3a'][spec.id % 4]);
  paint('stick', i, '#3b2c20');
  paint('tool', i, '#5a4a3a');
}

// --- animals ---------------------------------------------------------------------------------------

const ANIMAL_LOOK: Record<string, { body: [number, number, number]; colour: string; legH: number; head: number; neck: number }> = {
  dog: { body: [0.16, 0.13, 0.36], colour: '#8a6a4a', legH: 0.14, head: 0.09, neck: 0.12 },
  horse: { body: [0.32, 0.32, 0.8], colour: '#6b4a32', legH: 0.42, head: 0.13, neck: 0.4 },
  deer: { body: [0.22, 0.24, 0.55], colour: '#a07a52', legH: 0.38, head: 0.09, neck: 0.3 },
  bison: { body: [0.5, 0.48, 0.95], colour: '#4a3626', legH: 0.3, head: 0.2, neck: 0.15 },
  chicken: { body: [0.1, 0.1, 0.13], colour: '#e9e2d0', legH: 0.06, head: 0.045, neck: 0.08 },
  bird: { body: [0.06, 0.04, 0.12], colour: '#4a4a52', legH: 0, head: 0.03, neck: 0.04 },
};
/** A bubble this far above the ground the animal stands on. */
const BUBBLE_ABOVE: Record<Animal['kind'], number> = { dog: 0.6, horse: 1.1, deer: 1.1, bison: 1.3, chicken: 0.45, bird: 0.3 };
const BOX = new THREE.BoxGeometry(1, 1, 1);
const LEG = new THREE.BoxGeometry(1, 1, 1).translate(0, -0.5, 0);
const WING = new THREE.BoxGeometry(1, 0.1, 1).translate(0.5, 0, 0);

function AnimalMeshes({ kind, count, meshesRef, onTap }: { kind: string; count: number; meshesRef: { current: Record<string, THREE.InstancedMesh | null> }; onTap?: (e: ThreeEvent<MouseEvent>) => void }) {
  const material = useMemo(() => new THREE.MeshStandardMaterial({ color: ANIMAL_LOOK[kind].colour, flatShading: true, roughness: 1 }), [kind]);
  const hit = useMemo(() => new THREE.MeshBasicMaterial({ visible: false }), []);
  useEffect(() => () => {
    material.dispose();
    hit.dispose();
  }, [material, hit]);
  if (!count) return null;
  const r = (k: string) => (m: THREE.InstancedMesh | null) => {
    meshesRef.current[`${kind}.${k}`] = m;
  };
  return (
    <group>
      <instancedMesh ref={r('body')} args={[BOX, material, count]} castShadow frustumCulled={false} />
      <instancedMesh ref={r('head')} args={[BOX, material, count]} castShadow frustumCulled={false} />
      {kind === 'bird' ? <instancedMesh ref={r('wing')} args={[WING, material, count * 2]} frustumCulled={false} /> : <instancedMesh ref={r('leg')} args={[LEG, material, count * 4]} frustumCulled={false} />}
      {(kind === 'horse' || kind === 'dog') && <instancedMesh ref={r('tail')} args={[LEG, material, count]} frustumCulled={false} />}
      {onTap && <instancedMesh ref={r('hit')} args={[BOX, hit, count]} frustumCulled={false} visible={false} onClick={onTap} />}
    </group>
  );
}

function drawAnimals(refs: Record<string, THREE.InstancedMesh | null>, herd: Animal[], t: THREE.Vector3, cap: number, time: number, asModels: Set<string>) {
  const idx: Record<string, number> = {};
  // Only the nearest `cap` animals move and show; the rest are hidden.
  const keep = animalsShown(herd, t.x, t.z, cap);
  for (const a of herd) {
    const look = ANIMAL_LOOK[a.kind];
    const at = animalPose(a);
    const i = (idx[a.kind] = (idx[a.kind] ?? -1) + 1);
    const k = (part: string) => refs[`${a.kind}.${part}`];
    // Drawn as a Polyfork model (lifeActors.tsx): only the tap box stays here.
    const model = asModels.has(a.kind);
    if (!keep.has(a.id) || model) {
      for (const part of ['body', 'head', 'tail']) hide(k(part), i);
      if (!keep.has(a.id)) hide(k('hit'), i);
      for (let l = 0; l < 4; l++) hide(k('leg'), i * 4 + l);
      hide(k('wing'), i * 2);
      hide(k('wing'), i * 2 + 1);
      if (model && keep.has(a.id)) {
        const look2 = ANIMAL_LOOK[a.kind];
        BASE.compose(V.set(at.x, a.kind === 'bird' ? a.y : terrainHeight(a.x, a.z) + Math.max(0, at.up), at.z), Q.setFromAxisAngle(UP, a.heading), S.setScalar(ANIMAL_SCALE));
        setPart(k('hit'), i, BASE, 0, look2.legH + look2.body[1] / 2, 0, 0, 0, 0, Math.max(0.6, look2.body[0] * 2), Math.max(0.6, look2.body[1] * 2), Math.max(0.8, look2.body[2] * 1.4));
      }
      continue;
    }
    const ground = a.kind === 'bird' ? a.y : terrainHeight(a.x, a.z) + at.up;
    const [bw, bh, bl] = look.body;
    BASE.compose(V.set(at.x, ground, at.z), Q.setFromAxisAngle(UP, a.heading), S.setScalar(a.kind === 'bird' ? 0.45 : ANIMAL_SCALE));
    const L = look.legH;
    setPart(k('body'), i, BASE, 0, L + bh / 2, 0, 0, 0, 0, bw, bh, bl);
    // Grazing animals lower the head now and then; a tapped horse tosses it.
    const graze = (a.kind === 'horse' || a.kind === 'deer' || a.kind === 'bison') && a.wait > 0 ? 0.5 + Math.sin(time * 0.7 + a.id) * 0.3 : 0;
    const toss = a.tapped > 0 ? Math.sin(a.tapped * 9) * 0.5 : 0;
    const peck = a.kind === 'chicken' && a.wait > 0 ? Math.max(0, Math.sin(time * 8 + a.id)) * 0.6 : 0;
    const hy = bh + look.neck * Math.cos(graze + peck) - (graze > 0.3 ? look.neck * 0.9 : 0);
    setPart(k('head'), i, BASE, 0, L + Math.max(0.02, hy), bl / 2 + look.head * 0.8, -graze - peck + toss, 0, 0, look.head * 1.2, look.head, look.head * 1.6);
    if (a.kind === 'bird') {
      const flap = Math.sin(a.stride) * 0.8;
      setPart(k('wing'), i * 2, BASE, bw / 2, L + bh / 2, 0, 0, 0, flap, 0.22, 1, 0.1);
      setPart(k('wing'), i * 2 + 1, BASE, -bw / 2, L + bh / 2, 0, 0, Math.PI, flap, 0.22, 1, 0.1);
    } else {
      const moving = a.wait <= 0 && a.held === null && a.lying < 0.1;
      const swing = moving ? Math.sin(a.stride) * (a.running ? 0.9 : 0.5) : 0;
      const lw = Math.max(0.03, bw * 0.22);
      [
        [-bw / 3, bl / 2.6, swing],
        [bw / 3, bl / 2.6, -swing],
        [-bw / 3, -bl / 2.6, -swing],
        [bw / 3, -bl / 2.6, swing],
      ].forEach(([lx, lz, r], l) => setPart(k('leg'), i * 4 + l, BASE, lx, L + 0.02, lz, r, 0, 0, lw, look.legH + 0.02, lw));
      // Tails swish (horses) or wag (dogs, fast when tapped).
      const wag = a.kind === 'dog' ? Math.sin(time * (a.tapped > 0 ? 22 : 6) + a.id) * 0.6 : Math.sin(time * 1.3 + a.id) * 0.3;
      setPart(k('tail'), i, BASE, 0, L + bh * 0.9, -bl / 2, -0.5, wag, 0, 0.04, a.kind === 'horse' ? 0.4 : 0.16, 0.04);
    }
    setPart(k('hit'), i, BASE, 0, L + bh / 2, 0, 0, 0, 0, Math.max(0.6, bw * 2), Math.max(0.6, bh * 2), Math.max(0.8, bl * 1.4));
  }
  for (const key of Object.keys(refs)) if (refs[key]) refs[key]!.instanceMatrix.needsUpdate = true;
}

// --- travellers and boats ---------------------------------------------------------------------------

function TravellerMeshes({ riders, carts, meshesRef, onTap }: { riders: number; carts: number; meshesRef: { current: Record<string, THREE.InstancedMesh | null> }; onTap: (e: ThreeEvent<MouseEvent>) => void }) {
  const mats = useMemo(
    () => ({
      horse: new THREE.MeshStandardMaterial({ color: '#5a3d28', flatShading: true }),
      serge: new THREE.MeshStandardMaterial({ color: '#8a5a3a', flatShading: true }),
      wood: new THREE.MeshStandardMaterial({ color: '#8a6a44', flatShading: true }),
      ox: new THREE.MeshStandardMaterial({ color: '#7a6248', flatShading: true }),
      hit: new THREE.MeshBasicMaterial({ visible: false }),
    }),
    [],
  );
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);
  const r = (k: string) => (m: THREE.InstancedMesh | null) => {
    meshesRef.current[k] = m;
  };
  const wheel = useMemo(() => new THREE.CylinderGeometry(0.28, 0.28, 0.06, 10).rotateZ(Math.PI / 2), []);
  return (
    <group>
      {riders > 0 && (
        <>
          <instancedMesh ref={r('riderHorse')} args={[BOX, mats.horse, riders]} castShadow frustumCulled={false} />
          <instancedMesh ref={r('riderLegs')} args={[LEG, mats.horse, riders * 4]} frustumCulled={false} />
          <instancedMesh ref={r('riderBody')} args={[BOX, mats.serge, riders]} castShadow frustumCulled={false} />
          <instancedMesh ref={r('riderHit')} args={[BOX, mats.hit, riders]} frustumCulled={false} visible={false} onClick={onTap} />
        </>
      )}
      {carts > 0 && (
        <>
          <instancedMesh ref={r('cart')} args={[BOX, mats.wood, carts]} castShadow frustumCulled={false} />
          <instancedMesh ref={r('wheel')} args={[wheel, mats.wood, carts * 2]} frustumCulled={false} />
          <instancedMesh ref={r('ox')} args={[BOX, mats.ox, carts]} castShadow frustumCulled={false} />
          <instancedMesh ref={r('oxLegs')} args={[LEG, mats.ox, carts * 4]} frustumCulled={false} />
        </>
      )}
    </group>
  );
}

function drawTravellers(refs: Record<string, THREE.InstancedMesh | null>, list: Traveller[], time: number, asModels: Modelled) {
  let ri = 0;
  let ci = 0;
  for (const tr of list) {
    const { x, z, heading } = travellerAt(tr);
    const y = terrainHeight(x, z);
    BASE.compose(V.set(x, y, z), Q.setFromAxisAngle(UP, heading), S.setScalar(ANIMAL_SCALE));
    const moving = tr.rest <= 0;
    const swing = moving ? Math.sin(tr.stride * 2) * 0.6 : 0;
    if (tr.away) {
      // Waiting out the storm under a roof.
      const [parts4, parts1, at] = tr.kind === 'rider' ? [['riderLegs'], ['riderHorse', 'riderBody', 'riderHit'], ri++] : [['oxLegs'], ['cart', 'ox'], ci++];
      for (const k of parts1) hide(refs[k], at);
      for (const k of parts4) for (let l = 0; l < 4; l++) hide(refs[k], at * 4 + l);
      if (tr.kind === 'cart') for (let l = 0; l < 2; l++) hide(refs.wheel, at * 2 + l);
      continue;
    }
    if (tr.kind === 'rider' && asModels.riders) {
      // The horse is a model; the rider sits in its saddle (a character model when there is one).
      hide(refs.riderHorse, ri);
      for (let l = 0; l < 4; l++) hide(refs.riderLegs, ri * 4 + l);
      if (asModels.riderPeople) hide(refs.riderBody, ri);
      else setPart(refs.riderBody, ri, BASE, 0, 0.72 + (moving ? Math.abs(Math.sin(tr.stride * 2)) * 0.02 : 0), -0.05, 0, 0, 0, 0.2, 0.32, 0.14);
      if (refs.riderBody) refs.riderBody.setColorAt(ri, C.set(tr.job === 'nwmp' ? '#b3262a' : '#6a4a2f'));
      setPart(refs.riderHit, ri, BASE, 0, 0.7, 0, 0, 0, 0, 0.9, 1.6, 1.4);
      ri++;
    } else if (tr.kind === 'rider') {
      setPart(refs.riderHorse, ri, BASE, 0, 0.6, 0, 0, 0, 0, 0.3, 0.3, 0.8);
      [
        [-0.1, 0.3, swing],
        [0.1, 0.3, -swing],
        [-0.1, -0.3, -swing],
        [0.1, -0.3, swing],
      ].forEach(([lx, lz, r], l) => setPart(refs.riderLegs, ri * 4 + l, BASE, lx, 0.46, lz, r, 0, 0, 0.07, 0.46, 0.07));
      setPart(refs.riderBody, ri, BASE, 0, 0.98 + Math.abs(Math.sin(tr.stride * 2)) * 0.03, -0.05, 0, 0, 0, 0.2, 0.32, 0.14);
      if (refs.riderBody) refs.riderBody.setColorAt(ri, C.set(tr.job === 'nwmp' ? '#b3262a' : '#6a4a2f'));
      setPart(refs.riderHit, ri, BASE, 0, 0.7, 0, 0, 0, 0, 0.9, 1.6, 1.4);
      ri++;
    } else if (asModels.carts) {
      hide(refs.cart, ci);
      hide(refs.wheel, ci * 2);
      hide(refs.wheel, ci * 2 + 1);
      hide(refs.ox, ci);
      for (let l = 0; l < 4; l++) hide(refs.oxLegs, ci * 4 + l);
      ci++;
    } else {
      // A Red River cart: two big wheels, a box, an ox in front.
      setPart(refs.cart, ci, BASE, 0, 0.42, -0.3, 0, 0, 0, 0.6, 0.3, 0.8);
      setPart(refs.wheel, ci * 2, BASE, -0.36, 0.28, -0.3, tr.stride * 2, 0, 0);
      setPart(refs.wheel, ci * 2 + 1, BASE, 0.36, 0.28, -0.3, tr.stride * 2, 0, 0);
      setPart(refs.ox, ci, BASE, 0, 0.42, 0.6, 0, 0, 0, 0.34, 0.32, 0.7);
      [
        [-0.11, 0.85, swing],
        [0.11, 0.85, -swing],
        [-0.11, 0.35, -swing],
        [0.11, 0.35, swing],
      ].forEach(([lx, lz, r], l) => setPart(refs.oxLegs, ci * 4 + l, BASE, lx, 0.27, lz, r, 0, 0, 0.08, 0.27, 0.08));
      ci++;
    }
  }
  void time;
  for (const key of Object.keys(refs)) if (refs[key]) {
    refs[key]!.instanceMatrix.needsUpdate = true;
    if (refs[key]!.instanceColor) refs[key]!.instanceColor!.needsUpdate = true;
  }
}

function BoatMeshes({ count, meshesRef, onTap }: { count: number; meshesRef: { current: Record<string, THREE.InstancedMesh | null> }; onTap: (e: ThreeEvent<MouseEvent>) => void }) {
  const hit = useMemo(() => new THREE.MeshBasicMaterial({ visible: false }), []);
  useEffect(() => () => hit.dispose(), [hit]);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#8a5a32', flatShading: true }), []);
  const people = useMemo(() => new THREE.MeshStandardMaterial({ color: '#4a5a6a', flatShading: true }), []);
  useEffect(() => () => {
    mat.dispose();
    people.dispose();
  }, [mat, people]);
  if (!count) return null;
  return (
    <group>
      <instancedMesh ref={(m) => { meshesRef.current.hull = m; }} args={[BOX, mat, count]} castShadow frustumCulled={false} />
      <instancedMesh ref={(m) => { meshesRef.current.crew = m; }} args={[BOX, people, count * 2]} frustumCulled={false} />
      <instancedMesh ref={(m) => { meshesRef.current.paddle = m; }} args={[LEG, mat, count * 2]} frustumCulled={false} />
      <instancedMesh ref={(m) => { meshesRef.current.hit = m; }} args={[BOX, hit, count]} frustumCulled={false} visible={false} onClick={onTap} />
    </group>
  );
}

function drawBoats(refs: Record<string, THREE.InstancedMesh | null>, fleet: Boat[], time: number, asModels: Modelled) {
  fleet.forEach((b, i) => {
    for (const k of ['hull', 'hit']) hide(refs[k], i);
    for (const k of ['crew', 'paddle']) for (const n of [0, 1]) hide(refs[k], i * 2 + n);
    if (b.away) return;
    // Floating on the water surface, bobbing a little.
    const y = Math.max(waterLevel(b.x, b.z), terrainHeight(b.x, b.z)) + 0.05;
    BASE.compose(V.set(b.x, y + Math.sin(time * 1.5 + i) * 0.02, b.z), Q.setFromAxisAngle(UP, b.heading), S.setScalar(1));
    setPart(refs.hit, i, BASE, 0, 0.5, 0, 0, 0, 0, 1.1, 1.2, 2.3);
    // Stand-ins until the models are in (lifeActors.tsx, boatCrew.ts).
    if (b.kind === 'canoe') {
      if (!asModels.canoes) setPart(refs.hull, i, BASE, 0, 0, 0, 0, 0, 0, 0.45, 0.16, 2);
      if (asModels.crews) return;
      for (const [n, side] of [1, -1].entries()) {
        setPart(refs.crew, i * 2 + n, BASE, 0, 0.35, side * 0.45, 0, 0, 0, 0.2, 0.5, 0.16);
        setPart(refs.paddle, i * 2 + n, BASE, side * 0.28, 0.55, side * 0.45, Math.sin(b.paddle + n * Math.PI) * 0.5, 0, side * 0.3, 0.025, 0.6, 0.025);
      }
    } else if (!asModels.crews) setPart(refs.crew, i * 2, BASE, 0.34, 0.5, -0.35, 0, 0, 0, 0.22, 0.9, 0.16);
  });
  for (const key of Object.keys(refs)) if (refs[key]) refs[key]!.instanceMatrix.needsUpdate = true;
}

// --- smoke, ripples and snow puffs ---------------------------------------------------------------------

interface Effect {
  x: number;
  y: number;
  z: number;
  /** When it starts (seconds, performance clock). */
  born: number;
  kind: 'smoke' | 'snow' | 'ripple';
}
const nowSeconds = () => performance.now() / 1000;

const PUFFS_PER_CHIMNEY = 4;
const MAX_EFFECTS = 40;
function Smoke({ chimneys, puffsRef, weather }: { chimneys: Chimney[]; puffsRef: { current: Effect[] }; weather: MapWeatherState }) {
  const smoke = useRef<THREE.InstancedMesh>(null);
  const fx = useRef<THREE.InstancedMesh>(null);
  const ring = useRef<THREE.InstancedMesh>(null);
  const near = useRef<Chimney[]>([]);
  const every = useRef(0);
  const mats = useMemo(
    () => ({
      smoke: new THREE.MeshStandardMaterial({ color: '#d8d6d2', transparent: true, opacity: 0.55, roughness: 1, depthWrite: false }),
      snow: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1 }),
      ring: new THREE.MeshBasicMaterial({ color: '#e6f2f8', transparent: true, opacity: 0.7, depthWrite: false }),
    }),
    [],
  );
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);
  const ringGeo = useMemo(() => new THREE.RingGeometry(0.8, 1, 24).rotateX(-Math.PI / 2), []);
  const n = 16;
  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const t = (state.controls as unknown as Controls)?.target;
    if (!t || !smoke.current || !fx.current || !ring.current) return;
    every.current -= dt;
    if (every.current <= 0) {
      every.current = 1.5;
      near.current = nearest(chimneys.map((c) => [c.x, c.z] as Vec2), t.x, t.z, n).map((i) => chimneys[i]);
    }
    const time = state.clock.elapsedTime;
    const wind = weather === 'chinook' ? 1.4 : 0.5;
    for (let c = 0; c < n; c++) {
      const ch = near.current[c];
      for (let k = 0; k < PUFFS_PER_CHIMNEY; k++) {
        const i = c * PUFFS_PER_CHIMNEY + k;
        if (!ch) {
          hide(smoke.current, i);
          continue;
        }
        const life = (time * 0.35 + k / PUFFS_PER_CHIMNEY + c * 0.13) % 1;
        const s = 0.12 + life * 0.35;
        M.compose(V.set(ch.x + life * wind, terrainHeight(ch.x, ch.z) + ch.top + life * 1.6, ch.z + Math.sin(life * 6 + c) * 0.1), Q.identity(), S.setScalar(s * (1 - life * 0.3)));
        smoke.current.setMatrixAt(i, M);
      }
    }
    smoke.current.instanceMatrix.needsUpdate = true;
    // Effects from taps.
    const now = nowSeconds();
    puffsRef.current = puffsRef.current.filter((p) => now - p.born < (p.kind === 'ripple' ? 1.2 : 1.6)).slice(-MAX_EFFECTS);
    let si = 0;
    let ri = 0;
    let bi = 0;
    const base = n * PUFFS_PER_CHIMNEY;
    for (const p of puffsRef.current) {
      const age = now - p.born;
      if (age < 0) continue;
      if (p.kind === 'ripple') {
        M.compose(V.set(p.x, p.y + 0.03, p.z), Q.identity(), S.setScalar(0.2 + age * 1.4));
        ring.current.setMatrixAt(ri++, M);
      } else if (p.kind === 'snow') {
        M.compose(V.set(p.x, p.y - age * age * 1.6, p.z), Q.identity(), S.setScalar(0.06));
        fx.current.setMatrixAt(si++, M);
      } else if (bi < MAX_EFFECTS) {
        // A chimney puff from a tapped house.
        M.compose(V.set(p.x + age * 0.4, p.y + age * 1.2, p.z), Q.identity(), S.setScalar(0.2 + age * 0.4));
        smoke.current.setMatrixAt(base + bi++, M);
      }
    }
    for (let k = bi; k < MAX_EFFECTS; k++) hide(smoke.current, base + k);
    fx.current.count = si;
    ring.current.count = ri;
    fx.current.instanceMatrix.needsUpdate = true;
    ring.current.instanceMatrix.needsUpdate = true;
  });
  return (
    <group>
      <instancedMesh ref={smoke} args={[undefined, mats.smoke, n * PUFFS_PER_CHIMNEY + MAX_EFFECTS]} frustumCulled={false}>
        <icosahedronGeometry args={[1, 0]} />
      </instancedMesh>
      <instancedMesh ref={fx} args={[undefined, mats.snow, MAX_EFFECTS]} frustumCulled={false}>
        <icosahedronGeometry args={[1, 0]} />
      </instancedMesh>
      <instancedMesh ref={ring} args={[ringGeo, mats.ring, MAX_EFFECTS]} frustumCulled={false} />
    </group>
  );
}

// --- props at the work spots ---------------------------------------------------------------------------

function JobProps({ specs, era }: { specs: NpcSpec[]; era: LifeEra }) {
  const spots = useMemo(() => {
    const seen = new Set<string>();
    return specs.filter((s) => {
      const key = `${s.job}:${s.community ?? ''}`;
      if (s.community !== null || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [specs]);
  const at = (p: Vec2, children: ReactNode, key: string) => (
    <group key={key} position={[p[0], terrainHeight(p[0], p[1]), p[1]]}>
      {children}
    </group>
  );
  return (
    <group>
      {spots.map((s) => {
        const [x, z] = s.work;
        switch (s.job) {
          case 'blacksmith':
            return at([x + 0.35, z + 0.35], <><mesh position={[0, 0.12, 0]} castShadow><boxGeometry args={[0.18, 0.24, 0.18]} /><meshStandardMaterial color="#5a4a3a" /></mesh><mesh position={[0, 0.27, 0]} castShadow><boxGeometry args={[0.32, 0.08, 0.14]} /><meshStandardMaterial color="#3a3a3e" metalness={0.5} /></mesh></>, s.job);
          case 'carpenter':
            return at([x + 0.35, z + 0.3], <><mesh position={[0, 0.1, 0]} castShadow><cylinderGeometry args={[0.16, 0.18, 0.2, 7]} /><meshStandardMaterial color="#8a6a44" /></mesh><mesh position={[0.5, 0.08, 0]} rotation={[0, 0.4, Math.PI / 2]} castShadow><cylinderGeometry args={[0.08, 0.08, 0.9, 6]} /><meshStandardMaterial color="#7f5a3a" /></mesh></>, s.job);
          case 'laundress':
            return at([x + 0.2, z + 0.2], <><mesh position={[-0.6, 0.35, 0]}><cylinderGeometry args={[0.02, 0.02, 0.7, 4]} /><meshStandardMaterial color="#3b2c20" /></mesh><mesh position={[0.6, 0.35, 0]}><cylinderGeometry args={[0.02, 0.02, 0.7, 4]} /><meshStandardMaterial color="#3b2c20" /></mesh><mesh position={[0, 0.69, 0]}><boxGeometry args={[1.2, 0.012, 0.012]} /><meshStandardMaterial color="#d8d0bc" /></mesh></>, s.job);
          case 'elder':
            return at([x, z], <><mesh position={[0, 0.16, 0]} castShadow><boxGeometry args={[0.7, 0.05, 0.22]} /><meshStandardMaterial color="#7f5a3a" /></mesh>{[-0.3, 0.3].map((dx) => <mesh key={dx} position={[dx, 0.07, 0]}><boxGeometry args={[0.05, 0.14, 0.2]} /><meshStandardMaterial color="#3b2c20" /></mesh>)}</>, s.job);
          case 'teacher':
            // Lessons moved into the log school.
            return era === 'railway' ? null : at([x, z - 0.5], <><mesh position={[0, 0.55, 0]} rotation={[-0.15, 0, 0]}><boxGeometry args={[0.6, 0.4, 0.04]} /><meshStandardMaterial color="#2f3a33" /></mesh>{[-0.26, 0.26].map((dx) => <mesh key={dx} position={[dx, 0.3, -0.04]} rotation={[-0.15, 0, 0]}><boxGeometry args={[0.04, 0.62, 0.04]} /><meshStandardMaterial color="#7f5a3a" /></mesh>)}</>, s.job);
          case 'farmer':
            return at([x, z], <>{[-0.6, -0.2, 0.2, 0.6].map((dz) => <mesh key={dz} position={[0, 0.02, dz]} receiveShadow><boxGeometry args={[2.2, 0.04, 0.18]} /><meshStandardMaterial color="#6b5a3a" /></mesh>)}</>, s.job);
          default:
            return null;
        }
      })}
      {/* The horses' paddock is the rail fence around them (drawn by the horses' home). */}
    </group>
  );
}

// --- the hidden cat ----------------------------------------------------------------------------------

function Cat({ at, onTap, modelledRef }: { at: Vec2; onTap: () => void; modelledRef: { current: Modelled } }) {
  const tail = useRef<THREE.Mesh>(null);
  const body = useRef<THREE.Group>(null);
  useFrame((state) => {
    if (tail.current) tail.current.rotation.z = Math.sin(state.clock.elapsedTime * 2.2) * 0.5;
    // The Polyfork cat (lifeActors.tsx) replaces this one when it is loaded; the tap box stays.
    if (body.current) body.current.visible = !modelledRef.current.cat;
  });
  const y = terrainHeight(at[0], at[1]);
  return (
    <group position={[at[0], y, at[1]]} rotation={[0, 0.8, 0]}>
      <group ref={body}>
      <mesh position={[0, 0.08, 0]} castShadow>
        <boxGeometry args={[0.1, 0.1, 0.2]} />
        <meshStandardMaterial color="#d08a3a" flatShading />
      </mesh>
      <mesh position={[0, 0.17, 0.09]} castShadow>
        <boxGeometry args={[0.09, 0.08, 0.08]} />
        <meshStandardMaterial color="#d08a3a" flatShading />
      </mesh>
      {[-0.025, 0.025].map((x) => (
        <mesh key={x} position={[x, 0.225, 0.09]}>
          <coneGeometry args={[0.015, 0.04, 3]} />
          <meshStandardMaterial color="#b06a2a" />
        </mesh>
      ))}
      <mesh ref={tail} position={[0, 0.1, -0.1]}>
        <boxGeometry args={[0.02, 0.18, 0.02]} />
        <meshStandardMaterial color="#b06a2a" />
      </mesh>
      </group>
      {/* An easy-to-tap box around it. */}
      <mesh
        position={[0, 0.2, 0]}
        visible={false}
        onClick={(e) => {
          if (e.delta > 6) return;
          e.stopPropagation();
          onTap();
        }}
      >
        <boxGeometry args={[0.7, 0.6, 0.7]} />
      </mesh>
    </group>
  );
}

// --- December festival and snow play ------------------------------------------------------------------

const LIGHT_COLOURS = ['#ff5a4a', '#ffd34a', '#5ad16a', '#5aa8ff', '#ff8ad8'];
function Festival({ plaza }: { plaza: Vec2 }) {
  const lights = useRef<THREE.InstancedMesh>(null);
  // Unlit and not tone-mapped, so each bulb keeps its own bright colour day and night.
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ toneMapped: false }), []);
  useEffect(() => () => mat.dispose(), [mat]);
  const spots = useMemo(() => {
    const out: [number, number, number][] = [];
    // Along the palisade top (the fort is 9 units square) and around the plaza.
    for (let k = 0; k < 36; k++) {
      const side = Math.floor(k / 9);
      const f = (k % 9) / 9;
      const [x, z] = side === 0 ? [-4.5 + 9 * f, -4.5] : side === 1 ? [4.5, -4.5 + 9 * f] : side === 2 ? [4.5 - 9 * f, 4.5] : [-4.5, 4.5 - 9 * f];
      out.push([x, terrainHeight(x, z) + 3.1, z]);
    }
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      const x = plaza[0] + Math.cos(a) * 4.8;
      const z = plaza[1] + Math.sin(a) * 4.8;
      out.push([x, terrainHeight(x, z) + 0.9 + Math.sin(k * 1.7) * 0.08, z]);
    }
    return out;
  }, [plaza]);
  useEffect(() => {
    const m = lights.current;
    if (!m) return;
    spots.forEach((p, i) => {
      M.compose(V.set(...p), Q.identity(), S.setScalar(0.07));
      m.setMatrixAt(i, M);
      m.setColorAt(i, C.set(LIGHT_COLOURS[i % LIGHT_COLOURS.length]));
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [spots]);
  return (
    <group>
      <instancedMesh ref={lights} args={[undefined, mat, spots.length]} frustumCulled={false}>
        <icosahedronGeometry args={[1, 0]} />
      </instancedMesh>
      {snowmen(plaza).map((p) => (
        <Snowman key={`${p[0]}`} at={p} />
      ))}
    </group>
  );
}

function Snowman({ at }: { at: Vec2 }) {
  const y = terrainHeight(at[0], at[1]);
  return (
    <group position={[at[0], y, at[1]]}>
      <mesh position={[0, 0.2, 0]} castShadow>
        <icosahedronGeometry args={[0.22, 1]} />
        <meshStandardMaterial color="#f4f7fa" flatShading />
      </mesh>
      <mesh position={[0, 0.5, 0]} castShadow>
        <icosahedronGeometry args={[0.15, 1]} />
        <meshStandardMaterial color="#f4f7fa" flatShading />
      </mesh>
      <mesh position={[0, 0.5, 0.15]} rotation={[Math.PI / 2, 0, 0]}>
        <coneGeometry args={[0.025, 0.1, 5]} />
        <meshStandardMaterial color="#e07a2a" />
      </mesh>
    </group>
  );
}

/** A puddle on the green while it rains, lying on the ground (children splash in it). */
function Puddle({ at }: { at: Vec2 }) {
  const y = terrainHeight(at[0], at[1]);
  const geometry = useMemo(() => {
    const g = new THREE.CircleGeometry(1, 18).rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const [x, z] = [p.getX(i), p.getZ(i)];
      // An uneven edge, wider than deep.
      const k = 0.85 + Math.sin(Math.atan2(z, x) * 3 + 1) * 0.13;
      p.setXYZ(i, x * k * 0.95, terrainHeight(at[0] + x * k * 0.95, at[1] + z * k * 0.7) - y + 0.03, z * k * 0.7);
    }
    g.computeVertexNormals();
    return g;
  }, [at, y]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry} position={[at[0], y, at[1]]} receiveShadow renderOrder={2}>
      <meshStandardMaterial color="#6f8fa3" roughness={0.15} metalness={0.2} transparent opacity={0.85} polygonOffset polygonOffsetFactor={-8} polygonOffsetUnits={-16} />
    </mesh>
  );
}

/** How much room each body takes on the ground (radius, scene units). */
const ANIMAL_ROOM: Record<Animal['kind'], number> = { horse: 0.5, dog: 0.22, deer: 0.4, bison: 0.6, chicken: 0.12, bird: 0 };

/**
 * People and animals never stand inside each other: overlapping bodies are pushed apart a little each
 * frame (never into a house or the water). People at work keep their spot; others step around them.
 */
function keepApart(specs: NpcSpec[], states: NpcState[], herd: Animal[], riders: Traveller[], open: (x: number, z: number) => boolean) {
  const bodies: Body[] = [];
  const owners: (NpcState | Animal | null)[] = [];
  // Riders and carts keep to their trail: people and animals step out of their way.
  for (const r of riders) {
    if (r.away) continue;
    const p = travellerAt(r);
    bodies.push({ x: p.x, z: p.z, r: r.kind === 'cart' ? 0.75 : 0.5, fixed: true });
    owners.push(null);
    if (r.kind === 'cart') {
      bodies.push({ x: p.x + Math.sin(p.heading) * WAGON_HITCH, z: p.z + Math.cos(p.heading) * WAGON_HITCH, r: 0.5, fixed: true });
      owners.push(null);
    }
  }
  states.forEach((s, i) => {
    if (s.mode === 'indoors') return;
    bodies.push({ x: s.x, z: s.z, r: roomOf(specs[i]), fixed: holdsSpot(specs, states, i) });
    owners.push(s);
  });
  for (const a of herd) {
    if (a.kind === 'bird' || a.inside || a.held !== null) continue;
    bodies.push({ x: a.x, z: a.z, r: ANIMAL_ROOM[a.kind], fixed: a.scene || a.lying > 0.5 });
    owners.push(a);
  }
  separate(bodies, open);
  bodies.forEach((b, i) => {
    const o = owners[i];
    if (!o) return;
    o.x = b.x;
    o.z = b.z;
  });
}

/**
 * The Railway Era's log drive: logs floating down the Bow in a loose raft, turning with the current
 * (stepBoat, the same water flow as the canoes); each starts again upstream once it drifts away,
 * and they slide round the boats.
 */
function LogDrive({ start, bank, fleet }: { start: Vec2; bank: (x: number, z: number) => number; fleet: readonly Boat[] }) {
  const world = useMemo(() => ({ flow: waterFlow, bank }), [bank]);
  const logs = useMemo(() => {
    const rnd = seeded(41);
    return Array.from({ length: 16 }, (_, i) => {
      const at: Vec2 = [start[0] + (rnd() - 0.5) * 6, start[1] + (rnd() - 0.5) * 6];
      const b = { ...makeBoats([at])[0], id: i };
      // Spread them out along the river: each begins a little way into its drift.
      for (let n = 0; n < i * 10; n++) stepBoat(b, 0.25, world, 150);
      return { b, spin: rnd() * 6.28 };
    });
  }, [start, world]);
  const ref = useRef<THREE.InstancedMesh>(null);
  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const mesh = ref.current;
    if (!mesh) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    logs.forEach((l, i) => {
      stepBoat(l.b, dt, world, 150, false, fleet);
      const y = waterLevel(l.b.x, l.b.z) + 0.04 + Math.sin(state.clock.elapsedTime * 1.3 + i) * 0.02;
      // Lying across the current, turning slowly.
      e.set(0, l.b.heading + Math.PI / 2 + Math.sin(state.clock.elapsedTime * 0.2 + l.spin) * 0.5, Math.PI / 2);
      m.compose(new THREE.Vector3(l.b.x, y, l.b.z), q.setFromEuler(e), new THREE.Vector3().setScalar(l.b.away ? 0 : 1));
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, logs.length]} castShadow>
      <cylinderGeometry args={[0.1, 0.11, 1.2, 6]} />
      <meshStandardMaterial color="#6b4a2f" flatShading />
    </instancedMesh>
  );
}
