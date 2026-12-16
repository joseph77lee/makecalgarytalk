/**
 * The map's NPCs drawn as voxel citizens (a dev preview: `?people=voxel`). The NPC simulation is the
 * same; only the drawing changes. Each NPC's job, age, skin, hair and clothes become a voxel look,
 * and the voxel figure follows the NPC's position, heading and what it is doing (walk, sit, a tap
 * reaction, or standing).
 */
import * as THREE from 'three';
import { personKey } from './lifeModels';
import { JOB_LOOK, dressFor, type NpcSpec, type NpcState } from './npcSim';
import type { MapSeason } from './scene';
import type { MapWeatherState } from './weatherLook';
import {
  VOXEL_AGE_SCALE,
  buildVoxelCitizen,
  poseVoxelCitizen,
  setVoxelExpression,
  voxelGait,
  type VoxelAction,
  type VoxelCitizen,
  type VoxelCitizenSpec,
  type VoxelHat,
} from './voxelCitizen';

/** Whether the dev preview is on (`?people=voxel`, development builds only). */
export function voxelPeopleOn(): boolean {
  return import.meta.env.DEV && typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('people') === 'voxel';
}

/**
 * An adult's height to the top of the head on the map. The voxel figure is much stockier than the
 * Polyfork people (about 1.1 with hair), so at the same height it read as too big beside the houses
 * (operator review 2026-12-15): drawn about a quarter smaller.
 */
export const VOXEL_MAP_HEIGHT = 0.78;

const HAT: Record<string, VoxelHat | undefined> = { campaign: 'campaign', bonnet: 'bonnet', toque: 'toque', cap: 'flatCap' };

/** The voxel look of one NPC in this season and weather (pure). */
export function voxelSpecForNpc(spec: NpcSpec, era: string, season: MapSeason, weather: MapWeatherState): VoxelCitizenSpec {
  const key = personKey(spec, era);
  const woman = key.endsWith('.f') || key.includes('woman') || key.includes('shopkeeper');
  const age = spec.age === 'kid' ? 'child' : spec.age === 'elder' ? 'elder' : 'adult';
  const dress = dressFor(spec, season, weather);
  const job = spec.job;
  const r = (k: number) => (((spec.seed * 9301 + k * 49297) % 233280) + 233280) % 233280 / 233280;
  const hat = dress.hat === 'brim' ? (job === 'farmer' || job === 'fisher' || job === 'elder' ? 'straw' : 'bowler') : HAT[dress.hat];
  const hairStyle = woman ? (age === 'child' ? 'braids' : r(1) < 0.5 ? 'bun' : 'long') : age === 'elder' && r(2) < 0.6 ? 'balding' : r(3) < 0.5 ? 'sidePart' : 'short';
  const working = JOB_LOOK[job].work;
  const prop = job === 'blacksmith' ? 'hammer' : job === 'farmer' ? 'spade' : spec.cane ? 'cane' : undefined;
  return {
    id: `npc-${spec.id}`,
    label: job,
    age,
    skin: spec.skin,
    hair: spec.hair,
    hairStyle,
    beard: !woman && age !== 'child' ? (r(4) < 0.35 ? 'full' : r(4) < 0.55 ? 'moustache' : undefined) : undefined,
    glasses: age === 'elder' && r(5) < 0.5,
    outfit: {
      top: dress.top,
      sleeves: working === 'hammer' || working === 'chop' || job === 'farmer' ? 'rolled' : 'long',
      vest: !woman && age === 'adult' && (job === 'trader' || job === 'shopkeeper' || job === 'carpenter') ? '#5a4232' : undefined,
      bottom: woman
        ? { kind: 'skirt', color: spec.bottom }
        : age === 'child'
          ? { kind: 'knickers', color: spec.bottom }
          : { kind: 'trousers', color: spec.bottom, stripe: job === 'nwmp' ? '#d8b23a' : undefined },
      legs: woman || age === 'child' ? '#2f2a26' : undefined,
      apron: job === 'blacksmith' ? '#4a3426' : woman && (job === 'cook' || job === 'laundress' || job === 'farmer') ? '#e8e1d2' : undefined,
      suspenders: age === 'child' && !woman ? '#5a3d26' : undefined,
      collar: job === 'nwmp' ? '#1d2233' : woman ? '#ece4d4' : undefined,
      belt: job === 'nwmp' ? '#6b4423' : undefined,
      shoes: { kind: age === 'elder' ? 'shoes' : 'boots', color: '#5a3a22' },
      hat: hat ? { kind: hat, color: hat === 'campaign' ? '#b89c72' : hat === 'straw' ? '#d8c08a' : hat === 'bonnet' ? '#e8e1d2' : '#3a3530' } : undefined,
      prop,
    },
  };
}

/** What the voxel figure does for this NPC state (the NPC simulation's modes and poses). */
export function voxelActionFor(s: NpcState, moving: boolean, sitting: boolean): VoxelAction {
  if (moving) return 'walk';
  if (sitting) return 'sit';
  if (s.mode === 'react') return 'wave';
  return 'idle';
}

/** The voxel figures of the NPCs on screen: made the first time each is shown, rebuilt when its look changes. */
export class VoxelPeople {
  private figures = new Map<number, { c: VoxelCitizen; look: string }>();
  private parent: THREE.Object3D;
  constructor(parent: THREE.Object3D) {
    this.parent = parent;
  }

  show(
    spec: NpcSpec,
    s: NpcState,
    pose: { x: number; y: number; z: number; heading: number; moving: boolean; sit: boolean },
    look: { era: string; season: MapSeason; weather: MapWeatherState },
    time: number,
  ): void {
    const vspec = voxelSpecForNpc(spec, look.era, look.season, look.weather);
    const lookKey = JSON.stringify(vspec);
    let f = this.figures.get(spec.id);
    if (!f || f.look !== lookKey) {
      if (f) this.drop(spec.id);
      // The NPC's own scale already makes children small; undo the figure's age scale so it is not applied twice.
      const c = buildVoxelCitizen(vspec, (VOXEL_MAP_HEIGHT * spec.scale) / VOXEL_AGE_SCALE[vspec.age]);
      this.parent.add(c.root);
      f = { c, look: lookKey };
      this.figures.set(spec.id, f);
    }
    const c = f.c;
    c.root.visible = true;
    c.root.position.set(pose.x, pose.y, pose.z);
    c.root.rotation.set(0, pose.heading, 0);
    const action = voxelActionFor(s, pose.moving, pose.sit);
    // Walking follows the simulation's own stride phase, so the steps keep pace with the ground.
    const t = action === 'walk' ? s.stride / (2 * Math.PI * voxelGait('walk').rate) : time + spec.seed * 3;
    poseVoxelCitizen(c, action, t);
    const cycle = (time + spec.seed * 7) % 4.3;
    setVoxelExpression(c, s.mode === 'react' ? 'happy' : 'neutral', cycle < 0.13 ? Math.sin((cycle / 0.13) * Math.PI) : 0);
  }

  /** Hides everyone not in `shown`. */
  hideExcept(shown: Set<number>): void {
    for (const [id, f] of this.figures) if (!shown.has(id)) f.c.root.visible = false;
  }

  drop(id: number): void {
    const f = this.figures.get(id);
    if (!f) return;
    f.c.root.removeFromParent();
    f.c.dispose();
    this.figures.delete(id);
  }

  dispose(): void {
    for (const id of [...this.figures.keys()]) this.drop(id);
  }
}
