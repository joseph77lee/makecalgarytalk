/** Shapes of the code-built community buildings, by catalogue key. */
import { PALETTE } from './modelKit';

/** Every key in construction.catalogue (supabase/migrations/…_construction_core.sql). */
export type BuildingKey =
  | 'well' | 'general_store' | 'bakery' | 'blacksmith' | 'stable' | 'bandstand' | 'post_office' | 'schoolhouse' | 'ferry_landing' | 'hotel'
  | 'village_green' | 'village_store' | 'village_bakery' | 'playground' | 'village_rink' | 'village_school' | 'library' | 'fire_hall'
  | 'beach_house' | 'boathouse' | 'lookout' | 'clock_tower' | 'food_hall' | 'rink_hall' | 'splash_pavilion' | 'clubhouse'
  | 'observation_tower' | 'exhibition_hall' | 'landmark' | 'union_hall';

type Extra = 'chimney' | 'bell' | 'tower' | 'false_front' | 'gazebo' | 'pier' | 'rink' | 'well' | 'awning' | 'none';
interface Spec {
  w: number;
  d: number;
  h: number;
  wall: string;
  roof: string;
  extra: Extra;
}

export const RED = '#a8432f';
export const WHITE = '#efe6d3';
const BLUE = '#3f6fa0';
const GREEN = '#4f7f45';
export const STONE = '#9a958c';

export const SPECS: Record<BuildingKey, Spec> = {
  well: { w: 1.6, d: 1.6, h: 0.8, wall: STONE, roof: PALETTE.roof, extra: 'well' },
  general_store: { w: 3.2, d: 2.8, h: 2, wall: PALETTE.log, roof: PALETTE.roof, extra: 'false_front' },
  bakery: { w: 2.8, d: 2.4, h: 1.8, wall: WHITE, roof: RED, extra: 'chimney' },
  blacksmith: { w: 3, d: 2.6, h: 1.7, wall: PALETTE.dark, roof: PALETTE.roof, extra: 'chimney' },
  stable: { w: 4, d: 2.8, h: 1.8, wall: RED, roof: PALETTE.roof, extra: 'none' },
  bandstand: { w: 2.8, d: 2.8, h: 0.4, wall: WHITE, roof: RED, extra: 'gazebo' },
  post_office: { w: 3, d: 2.6, h: 2.1, wall: WHITE, roof: BLUE, extra: 'false_front' },
  schoolhouse: { w: 3.6, d: 2.6, h: 2, wall: RED, roof: PALETTE.roof, extra: 'bell' },
  ferry_landing: { w: 3.4, d: 1.6, h: 0.3, wall: PALETTE.log, roof: PALETTE.roof, extra: 'pier' },
  hotel: { w: 4.2, d: 3, h: 3.4, wall: WHITE, roof: PALETTE.roof, extra: 'false_front' },
  village_green: { w: 4, d: 4, h: 0.3, wall: GREEN, roof: WHITE, extra: 'gazebo' },
  village_store: { w: 3.2, d: 2.6, h: 2, wall: BLUE, roof: PALETTE.roof, extra: 'awning' },
  village_bakery: { w: 2.8, d: 2.4, h: 1.8, wall: WHITE, roof: RED, extra: 'chimney' },
  playground: { w: 3.6, d: 3.6, h: 0.2, wall: '#c9963a', roof: RED, extra: 'gazebo' },
  village_rink: { w: 4.4, d: 3, h: 0.2, wall: '#dfeaf2', roof: WHITE, extra: 'rink' },
  village_school: { w: 3.8, d: 2.6, h: 2.1, wall: RED, roof: PALETTE.roof, extra: 'bell' },
  library: { w: 3.6, d: 2.8, h: 2.4, wall: STONE, roof: BLUE, extra: 'none' },
  fire_hall: { w: 3.4, d: 3, h: 2.4, wall: RED, roof: PALETTE.dark, extra: 'tower' },
  beach_house: { w: 3, d: 2.4, h: 1.7, wall: '#f2e2b8', roof: BLUE, extra: 'pier' },
  boathouse: { w: 3.2, d: 2.6, h: 1.6, wall: PALETTE.log, roof: GREEN, extra: 'pier' },
  lookout: { w: 1.8, d: 1.8, h: 4.2, wall: PALETTE.log, roof: PALETTE.roof, extra: 'tower' },
  clock_tower: { w: 1.8, d: 1.8, h: 4.8, wall: RED, roof: PALETTE.dark, extra: 'tower' },
  food_hall: { w: 4.2, d: 2.8, h: 2, wall: '#e0a458', roof: RED, extra: 'awning' },
  rink_hall: { w: 4.4, d: 3.2, h: 2.2, wall: BLUE, roof: WHITE, extra: 'none' },
  splash_pavilion: { w: 3.2, d: 3.2, h: 0.3, wall: '#7fc4d8', roof: WHITE, extra: 'gazebo' },
  clubhouse: { w: 3.8, d: 2.8, h: 2, wall: WHITE, roof: GREEN, extra: 'awning' },
  observation_tower: { w: 1.6, d: 1.6, h: 6.4, wall: STONE, roof: BLUE, extra: 'tower' },
  exhibition_hall: { w: 4.6, d: 3.2, h: 2.4, wall: '#c8ccd2', roof: BLUE, extra: 'none' },
  landmark: { w: 3, d: 3, h: 3, wall: STONE, roof: RED, extra: 'tower' },
  union_hall: { w: 4.2, d: 3.2, h: 2.4, wall: WHITE, roof: PALETTE.roof, extra: 'bell' },
};

export const isBuildingKey = (k: string): k is BuildingKey => k in SPECS;

