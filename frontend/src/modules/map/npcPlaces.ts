/**
 * Where the fort's NPCs live and work (requirement.md v2.48 §4a "A living society"): their own
 * cabins, so nobody lives in a resident's house, and the shared places of the day. Fixed spots that
 * keep off every lot, lane, road, trail and rail any community can have (npcPlaces.test.ts). Pure data.
 * Who lives where and what they do there: docs/npc-life.md.
 */
import type { Vec2 } from './scene';

export type HouseholdKey = 'carpenter' | 'farmer' | 'blacksmith' | 'store' | 'bunkhouse';

export interface Cabin {
  at: Vec2;
  /** Which way the door faces (0 = +z, south). */
  rotation: number;
}

/** Half of a cabin's footprint. */
export const CABIN_HALF = 1.3;
/** Top of a cabin's chimney above the ground. */
export const CABIN_TOP = 1.75;

/** Three cabins between the fort and the Bow, doors toward the fort; two east of the fort, by the smithy. */
export const CABINS: Record<HouseholdKey, Cabin> = {
  carpenter: { at: [0, -9], rotation: 0 },
  farmer: { at: [3.8, -9.6], rotation: 0 },
  bunkhouse: { at: [7.6, -9], rotation: 0 },
  store: { at: [8.3, -4.9], rotation: -Math.PI / 2 },
  blacksmith: { at: [8.3, -1.1], rotation: -Math.PI / 2 },
};

/** Shared places: the evening fire by the plaza, where water is drawn, where firewood is cut. */
export const COMMON_PLACES = {
  fire: [-5.6, 7.6] as Vec2,
  water: [2, -13] as Vec2,
  woodlot: [-20, -13] as Vec2,
  /** Firewood stacked near the fire, the table with the day's food, the horses' trough. */
  woodpile: [-8.6, 9] as Vec2,
  table: [-7.4, 4.9] as Vec2,
  trough: [-11.3, 0.5] as Vec2,
  /** The chess board, between the fire and the fort's gate. */
  chess: [-1.9, 8] as Vec2,
  /** Where the water cart stands when nobody pulls it. */
  cart: [4.2, -12.6] as Vec2,
};
/** The settlement's other buildings: the horses' stable, the hens' coop and (Railway Era) the log school. */
export interface Outbuilding {
  at: Vec2;
  /** Which way the door faces. */
  rotation: number;
  /** Half the width across the front, and half the depth. */
  hx: number;
  hz: number;
  /** Top of the roof above the ground. */
  top: number;
}
/** Northwest of the fort, its open front to the south, a short walk from the paddock. */
export const STABLE: Outbuilding = { at: [-8.7, -6.3], rotation: 0, hx: 1.65, hz: 1.15, top: 2.1 };
/** Beside the hens' yard. */
export const COOP: Outbuilding = { at: [11.9, -8.9], rotation: -1.03, hx: 0.5, hz: 0.42, top: 0.95 };
/** East of the stores, its door toward the plaza (the first school opened in 1884, docs/npc-lines.md). */
export const SCHOOL: Outbuilding = { at: [13.3, 12.8], rotation: -Math.PI / 2, hx: 1.35, hz: 1.7, top: 2.3 };
/** The December festival's snowmen by the plaza (drawn by lifeView.tsx; people walk round them). */
export const snowmen = ([x, z]: Vec2): Vec2[] => [
  [x + 3.2, z + 2.4],
  [x - 3.4, z + 2],
];
/** The children's snowman on a snowy day. People always walk round its spot, so that no one has to be moved when the snow starts. */
export const snowDaySnowman = ([x, z]: Vec2): Vec2 => [x + 1.2, z - 2.6];
/** In front of a building's door, `out` beyond the wall. */
export const doorway = (b: Outbuilding, out = 0.6): Vec2 => [b.at[0] + Math.sin(b.rotation) * (b.hz + out), b.at[1] + Math.cos(b.rotation) * (b.hz + out)];
export const footprintOf = (b: Outbuilding) => ({ x: b.at[0], z: b.at[1], hx: b.hx, hz: b.hz, rotation: b.rotation });
/** Which way the parked cart's handles point. */
export const CART_TURN = 0.7;
