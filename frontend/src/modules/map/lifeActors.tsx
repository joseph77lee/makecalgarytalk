/**
 * The animals, the riders' horses, the carts and the canoes as animated Polyfork models
 * (lifeModels.ts). Each is a light clone with its own AnimationMixer, playing Walk / Run / Idle
 * (birds: Fly) from what the life simulation says it is doing. Only the nearest ones within the
 * animated cap show and update (§4.4); anything whose model is missing keeps its code-built
 * stand-in in lifeView.tsx (`modelled` tells it which).
 */
import { useEffect, useMemo, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { Animal, AnimalKind, Boat, Traveller } from './lifeSim';
import { animalPose, animalsShown, travellerAt } from './lifeSim';
import { addReins, groundSpeed, loadLifeModel, makeActor, seatAt, WAGON_HITCH, type Actor, type LifeModel } from './lifeModels';
import { CREW_KEYS, makeRaft, makeShaft, placeCrew } from './boatCrew';
import { drivePose, ridePose } from './personPose';
import { terrainHeight, waterLevel, type Vec2 } from './scene';
import { ALLEY_DISTANCE } from './zoom';

type Controls = { target: THREE.Vector3 } | null;

const KIND_KEY: Record<AnimalKind, string> = {
  horse: 'animal.horse',
  dog: 'animal.dog',
  deer: 'animal.deer',
  bison: 'animal.bison',
  chicken: 'animal.chicken',
  bird: 'animal.bird',
};
const KEYS = [...Object.values(KIND_KEY), 'animal.ridinghorse', 'animal.drafthorse', 'cart.fort', 'boat.canoe', 'animal.cat', 'person.officer', 'person.settler', 'person.man'];
/** Who rides or drives: the Mounted Police officer, the mail rider, a freighter on the wagon seat. */
const riderKey = (r: Traveller) => (r.kind === 'cart' ? 'person.man' : r.job === 'nwmp' ? 'person.officer' : 'person.settler');

/** Boats farther than this from the view's centre are not drawn (scene units). */
const BOAT_SIGHT = 80;

/** Which things are drawn as models (the rest keep their code-built stand-ins). */
export interface Modelled {
  kinds: Set<string>;
  riders: boolean;
  /** The riders themselves are character models (no code-built body on the horse). */
  riderPeople: boolean;
  carts: boolean;
  canoes: boolean;
  /** The boats' crews are character models. */
  crews: boolean;
  cat: boolean;
}

export function LifeActors({ herd, riders, fleet, catSpot, cap, modelledRef }: { herd: Animal[]; riders: Traveller[]; fleet: Boat[]; catSpot: Vec2 | null; cap: number; modelledRef: { current: Modelled } }) {
  const [models, setModels] = useState<Record<string, LifeModel | null>>({});
  useEffect(() => {
    let alive = true;
    for (const k of KEYS) void loadLifeModel(k).then((m) => alive && setModels((prev) => ({ ...prev, [k]: m })));
    return () => {
      alive = false;
    };
  }, []);

  // One actor per animal, rider, cart (wagon + horse), canoe and the cat, once their models are in.
  const actors = useMemo(() => {
    const make = (key: string) => (models[key] ? makeActor(models[key]!) : null);
    return {
      animals: herd.map((a) => make(KIND_KEY[a.kind])),
      riders: riders.map((r) => (r.kind === 'rider' ? make('animal.ridinghorse') : null)),
      wagons: riders.map((r) => {
        const w = r.kind === 'cart' ? make('cart.fort') : null;
        if (w) addReins(w);
        return w;
      }),
      teams: riders.map((r) => (r.kind === 'cart' ? make('animal.drafthorse') : null)),
      people: riders.map((r) => make(riderKey(r))),
      canoes: fleet.map((b) => (b.kind === 'canoe' ? make('boat.canoe') : null)),
      rafts: fleet.map((b) => (b.kind === 'raft' ? makeRaft() : null)),
      crews: fleet.map((b) => CREW_KEYS[b.kind].map(make)),
      shafts: fleet.map((b) => CREW_KEYS[b.kind].map(() => makeShaft(b.kind))),
      cats: [catSpot ? make('animal.cat') : null],
    };
  }, [models, herd, riders, fleet, catSpot]);

  useEffect(() => {
    modelledRef.current = {
      kinds: new Set(herd.filter((_, i) => actors.animals[i]).map((a) => a.kind)),
      riders: actors.riders.some(Boolean),
      riderPeople: actors.riders.some(Boolean) && actors.people.some(Boolean),
      carts: actors.wagons.some(Boolean) && actors.teams.some(Boolean),
      canoes: actors.canoes.some(Boolean),
      crews: actors.crews.length > 0 && actors.crews.flat().every(Boolean),
      cat: !!actors.cats[0],
    };
  }, [actors, herd, modelledRef]);

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const t = (state.controls as unknown as Controls)?.target;
    if (!t) return;
    const close = state.camera.position.distanceTo(t) < ALLEY_DISTANCE;
    const keep = animalsShown(herd, t.x, t.z, cap);
    herd.forEach((a, i) => {
      const actor = actors.animals[i];
      if (!actor) return;
      const on = close && keep.has(a.id);
      actor.root.visible = on;
      if (!on) return;
      const p = animalPose(a);
      actor.root.position.set(p.x, a.kind === 'bird' ? a.y : terrainHeight(a.x, a.z) + p.up, p.z);
      actor.root.rotation.set(a.tapped > 0 && a.kind === 'horse' ? -Math.sin(a.tapped * 9) * 0.12 : 0, a.heading, a.tapped > 0 && a.kind === 'dog' ? Math.sin(a.tapped * 30) * 0.08 : 0);
      if (a.kind === 'bird') {
        animate(actor, 'Fly', 1, dt);
        return;
      }
      const v = groundSpeed(actor, a.x, a.z, dt);
      actor.move(a.held === null ? v : 0);
      actor.update(dt);
    });
    riders.forEach((r, i) => {
      // Waiting out a storm under a roof.
      const shown = close && !r.away;
      const p = travellerAt(r);
      const y = terrainHeight(p.x, p.z);
      const moving = r.rest <= 0;
      const horse = actors.riders[i] ?? actors.teams[i];
      if (horse) {
        horse.root.visible = shown;
        if (shown) {
          // A cart's horse walks ahead of its wagon.
          const ahead = actors.teams[i] ? WAGON_HITCH : 0;
          const hx = p.x + Math.sin(p.heading) * ahead;
          const hz = p.z + Math.cos(p.heading) * ahead;
          horse.root.position.set(hx, y, hz);
          horse.root.rotation.set(0, p.heading, 0);
          horse.move(moving ? groundSpeed(horse, hx, hz, dt) : 0);
          horse.update(dt);
        }
      }
      const wagon = actors.wagons[i];
      if (wagon) {
        wagon.root.visible = shown;
        wagon.root.position.set(p.x, y, p.z);
        wagon.root.rotation.set(0, p.heading, 0);
      }
      // The officer or mail rider in the saddle; the freighter on the wagon seat.
      const person = actors.people[i];
      const mount = r.kind === 'cart' ? wagon : actors.riders[i];
      if (person) {
        person.root.visible = shown && !!mount;
        if (shown && mount) seatAt(mount, person, r.kind === 'cart' ? drivePose(state.clock.elapsedTime, i) : ridePose(state.clock.elapsedTime, i), dt);
      }
    });
    fleet.forEach((b, i) => {
      const hull = actors.canoes[i]?.root ?? actors.rafts[i];
      // Far boats are not drawn: each has people of its own to animate.
      const shown = close && !b.away && Math.hypot(b.x - t.x, b.z - t.z) < BOAT_SIGHT;
      if (hull) {
        hull.visible = shown;
        hull.position.set(b.x, Math.max(waterLevel(b.x, b.z), terrainHeight(b.x, b.z)) + (b.kind === 'canoe' ? -0.06 : 0.03) + Math.sin(state.clock.elapsedTime * 1.5 + i) * 0.02, b.z);
        hull.rotation.set(0, b.heading, 0);
      }
      actors.crews[i].forEach((person, n) => {
        const shaft = actors.shafts[i][n];
        shaft.visible = false;
        if (!person) return;
        person.root.visible = false;
        if (hull && shown) placeCrew(b, hull, n, person, shaft, dt);
      });
    });
    actors.cats.forEach((cat) => {
      if (!cat || !catSpot) return;
      cat.root.visible = close;
      cat.root.position.set(catSpot[0], terrainHeight(catSpot[0], catSpot[1]), catSpot[1]);
      cat.root.rotation.set(0, 0.8, 0);
      animate(cat, 'Idle', 1, dt);
    });
  });

  const all = [...actors.animals, ...actors.riders, ...actors.wagons, ...actors.teams, ...actors.people, ...actors.canoes, ...actors.crews.flat(), ...actors.cats].filter((a): a is Actor => !!a);
  return (
    <group>
      {all.map((a) => (
        <primitive key={a.root.uuid} object={a.root} />
      ))}
      {[...actors.rafts, ...actors.shafts.flat()].map((m) => m && <primitive key={m.uuid} object={m} />)}
    </group>
  );
}

function animate(actor: Actor, clip: string, speed: number, dt: number) {
  actor.play(clip, speed);
  actor.update(dt);
}
