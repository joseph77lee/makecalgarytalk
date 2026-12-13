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
import { nearest, travellerAt } from './lifeSim';
import { loadLifeModel, makeActor, type Actor, type LifeModel } from './lifeModels';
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
const KEYS = [...Object.values(KIND_KEY), 'animal.ridinghorse', 'animal.drafthorse', 'cart.fort', 'boat.canoe', 'animal.cat'];

/** Which things are drawn as models (the rest keep their code-built stand-ins). */
export interface Modelled {
  kinds: Set<string>;
  riders: boolean;
  carts: boolean;
  canoes: boolean;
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
      wagons: riders.map((r) => (r.kind === 'cart' ? make('cart.fort') : null)),
      teams: riders.map((r) => (r.kind === 'cart' ? make('animal.drafthorse') : null)),
      canoes: fleet.map((b) => (b.kind === 'canoe' ? make('boat.canoe') : null)),
      cats: [catSpot ? make('animal.cat') : null],
    };
  }, [models, herd, riders, fleet, catSpot]);

  useEffect(() => {
    modelledRef.current = {
      kinds: new Set(herd.filter((_, i) => actors.animals[i]).map((a) => a.kind)),
      riders: actors.riders.some(Boolean),
      carts: actors.wagons.some(Boolean) && actors.teams.some(Boolean),
      canoes: actors.canoes.some(Boolean),
      cat: !!actors.cats[0],
    };
  }, [actors, herd, modelledRef]);

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const t = (state.controls as unknown as Controls)?.target;
    if (!t) return;
    const close = state.camera.position.distanceTo(t) < ALLEY_DISTANCE;
    const keep = new Set(nearest(herd.map((a) => [a.x, a.z] as Vec2), t.x, t.z, cap));
    herd.forEach((a, i) => {
      const actor = actors.animals[i];
      if (!actor) return;
      const on = close && keep.has(a.id);
      actor.root.visible = on;
      if (!on) return;
      const y = a.kind === 'bird' ? a.y : terrainHeight(a.x, a.z);
      actor.root.position.set(a.x, y, a.z);
      actor.root.rotation.set(a.tapped > 0 && a.kind === 'horse' ? -Math.sin(a.tapped * 9) * 0.12 : 0, a.heading, a.tapped > 0 && a.kind === 'dog' ? Math.sin(a.tapped * 30) * 0.08 : 0);
      const moving = a.kind === 'bird' || (a.wait <= 0 && Math.hypot(a.target[0] - a.x, a.target[1] - a.z) > 0.1);
      animate(actor, a.kind === 'bird' ? 'Fly' : moving ? (a.running ? 'Run' : 'Walk') : 'Idle', a.kind === 'chicken' && moving ? 0 : 1, dt);
      if (a.kind === 'chicken') actor.root.rotation.x = moving ? 0 : Math.max(0, Math.sin(state.clock.elapsedTime * 8 + a.id)) * 0.35;
    });
    riders.forEach((r, i) => {
      const p = travellerAt(r);
      const y = terrainHeight(p.x, p.z);
      const moving = r.rest <= 0;
      const horse = actors.riders[i] ?? actors.teams[i];
      if (horse) {
        horse.root.visible = close;
        if (close) {
          // A cart's horse walks ahead of its wagon.
          const ahead = actors.teams[i] ? 1.55 : 0;
          horse.root.position.set(p.x + Math.sin(p.heading) * ahead, y, p.z + Math.cos(p.heading) * ahead);
          horse.root.rotation.set(0, p.heading, 0);
          animate(horse, moving ? (r.kind === 'rider' && r.speed > 3 ? 'Run' : 'Walk') : 'Idle', 1, dt);
        }
      }
      const wagon = actors.wagons[i];
      if (wagon) {
        wagon.root.visible = close;
        wagon.root.position.set(p.x, y, p.z);
        wagon.root.rotation.set(0, p.heading, 0);
      }
    });
    fleet.forEach((b, i) => {
      const c = actors.canoes[i];
      if (!c) return;
      c.root.visible = close;
      c.root.position.set(b.x, Math.max(waterLevel(b.x, b.z), terrainHeight(b.x, b.z)) + 0.03 + Math.sin(state.clock.elapsedTime * 1.5 + i) * 0.02, b.z);
      c.root.rotation.set(0, b.heading, 0);
    });
    actors.cats.forEach((cat) => {
      if (!cat || !catSpot) return;
      cat.root.visible = close;
      cat.root.position.set(catSpot[0], terrainHeight(catSpot[0], catSpot[1]), catSpot[1]);
      cat.root.rotation.set(0, 0.8, 0);
      animate(cat, 'Idle', 1, dt);
    });
  });

  const all = [...actors.animals, ...actors.riders, ...actors.wagons, ...actors.teams, ...actors.canoes, ...actors.cats].filter((a): a is Actor => !!a);
  return (
    <group>
      {all.map((a) => (
        <primitive key={a.root.uuid} object={a.root} />
      ))}
    </group>
  );
}

function animate(actor: Actor, clip: string, speed: number, dt: number) {
  actor.play(clip, speed);
  actor.mixer?.update(dt);
}
