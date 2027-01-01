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
/** Which way the parked cart's handles point. */
export const CART_TURN = 0.7;
