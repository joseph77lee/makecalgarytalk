/**
 * Modular Polyfork character built on `base.man` (`farm-worker-with-spade-base`) and `base.woman`
 * (`woman-with-shopping-bag-base`): the official 22-bone skeleton, smooth shading and the Idle /
 * Walk / Run clips, with five live customisation axes:
 *  1. Gender / base body (`man` | `woman`)
 *  2. Skin tone: the body's own colours re-tinted by ratio, so shading, lips and ears keep their
 *     contrast; eyes stay untouched (whites brightened, irises darkened so they read at a distance)
 *  3. Hairstyle + hair colour (+ beard on the man): real hair parts from other `-base` people
 *  4. Facial expression (`neutral`, `happy`, `laugh`, `surprised`, `sad`, `angry` + `blink`) via
 *     GPU morph targets
 *  5. Era × season × role wardrobe: past (Fort 1875, Railway 1883) and present, using real
 *     garment parts from other Polyfork people fitted onto this body by `garmentFit.ts`
 *
 * Donor models live in `showcaseModels.json` as `wardrobe.<name>` (dev showcase only for now).
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import {
  fitGarment,
  makeFitContext,
  slimTorso,
  tuckInner,
  tuckUnder,
  type FitContext,
  type RestCloud,
  type RestRig,
  type SlimOptions,
} from './garmentFit';

export type CharacterGender = 'man' | 'woman';
/** Past is split in two because the game's first two eras both need their own look. */
export type CharacterEra = 'fort' | 'railway' | 'present';
export type CharacterSeason = 'spring' | 'summer' | 'fall' | 'winter';
export type CharacterRole = 'citizen' | 'rcmp' | 'railway_official';
export type FacialExpression = 'neutral' | 'happy' | 'laugh' | 'surprised' | 'sad' | 'angry';
export type EthnicityId = 'east_asian' | 'european' | 'indigenous' | 'south_asian' | 'hispanic' | 'african';
export type HairColorId = 'black' | 'dark_brown' | 'chestnut' | 'auburn' | 'blonde' | 'silver';

export type ManHairId = 'side_part' | 'short_crop' | 'tousled' | 'frontier_back' | 'elder_classic';
export type WomanHairId = 'modern_bob' | 'long_waves' | 'classic_bun' | 'frontier_tuck' | 'short_pixie';
export type HairstyleId = ManHairId | WomanHairId;

export const CHARACTER_ERAS: { id: CharacterEra; label: string; group: 'past' | 'present' }[] = [
  { id: 'fort', label: 'Past · Fort 1875', group: 'past' },
  { id: 'railway', label: 'Past · Railway 1883', group: 'past' },
  { id: 'present', label: 'Present', group: 'present' },
];

export interface CharacterConfig {
  gender: CharacterGender;
  ethnicity: EthnicityId;
  hairstyle: HairstyleId;
  hairColor: HairColorId;
  beard: boolean;
  expression: FacialExpression;
  era: CharacterEra;
  season: CharacterSeason;
  role: CharacterRole;
}

export interface EthnicityPreset {
  id: EthnicityId;
  label: string;
  /** Main skin colour; every other skin and lip shade follows it by ratio. */
  skin: string;
  defaultHairColor: HairColorId;
}

export const ETHNICITY_PRESETS: Record<EthnicityId, EthnicityPreset> = {
  east_asian: { id: 'east_asian', label: 'East Asian', skin: '#e8c4a2', defaultHairColor: 'black' },
  european: { id: 'european', label: 'European', skin: '#f0c5aa', defaultHairColor: 'chestnut' },
  indigenous: { id: 'indigenous', label: 'Indigenous', skin: '#c4895e', defaultHairColor: 'black' },
  south_asian: { id: 'south_asian', label: 'South Asian', skin: '#a56b46', defaultHairColor: 'black' },
  hispanic: { id: 'hispanic', label: 'Hispanic / Latin', skin: '#d39f79', defaultHairColor: 'dark_brown' },
  african: { id: 'african', label: 'African / Black', skin: '#6e452e', defaultHairColor: 'black' },
};

export const HAIR_COLORS: Record<HairColorId, { label: string; hex: string }> = {
  black: { label: 'Black', hex: '#201c1a' },
  dark_brown: { label: 'Dark Brown', hex: '#3d281c' },
  chestnut: { label: 'Chestnut', hex: '#6e3f24' },
  auburn: { label: 'Auburn', hex: '#8f4426' },
  blonde: { label: 'Blonde', hex: '#caa25e' },
  silver: { label: 'Silver / Grey', hex: '#b6b3ae' },
};

export const EXPRESSIONS: { id: FacialExpression; label: string }[] = [
  { id: 'neutral', label: 'Neutral' },
  { id: 'happy', label: 'Happy' },
  { id: 'laugh', label: 'Laugh' },
  { id: 'surprised', label: 'Surprised' },
  { id: 'sad', label: 'Sad' },
  { id: 'angry', label: 'Stern / Angry' },
];

/** Polyfork people used as garment and hair donors (`public/models/showcase/wardrobe.<key>.glb`). */
export type WardrobeDonor =
  | 'older-woman-with-a-basket'
  | 'caroler'
  | 'elderly-audience-member'
  | 'warehouse-apprentice'
  | 'cowboy-extra'
  | 'lighthouse-keeper'
  | 'audience-gentleman'
  | 'conductor'
  | 'shopper'
  | 'older-person-with-stick'
  | 'man-walking'
  | 'young-father'
  | 'station-attendant'
  | 'police-officer'
  | 'opera-soprano'
  | 'office-worker'
  | 'makeup-artist'
  | 'leading-lady'
  | 'teen-audience-member'
  | 'kite-kid'
  | 'studio-guard';

export function wardrobeUrl(donor: WardrobeDonor): string {
  return `models/showcase/wardrobe.${donor}.glb`;
}

export interface HairstyleSpec {
  id: HairstyleId;
  label: string;
  gender: CharacterGender;
  /** `null` = the base model's own `garment-hair`. */
  donor: WardrobeDonor | null;
  part: string;
  /** Short hair stays on under hats and caps (the hat is fitted over it); longer styles come off. */
  underHat: boolean;
}

export const HAIRSTYLES: Record<CharacterGender, HairstyleSpec[]> = {
  man: [
    { id: 'side_part', label: 'Side Part (Base)', gender: 'man', donor: null, part: 'garment-hair', underHat: true },
    { id: 'short_crop', label: 'Short Crop', gender: 'man', donor: 'man-walking', part: 'garment-hair', underHat: true },
    { id: 'tousled', label: 'Curly Top', gender: 'man', donor: 'young-father', part: 'garment-hair', underHat: false },
    { id: 'frontier_back', label: 'Slicked Back', gender: 'man', donor: 'audience-gentleman', part: 'garment-hair', underHat: false },
    { id: 'elder_classic', label: 'Swept Back', gender: 'man', donor: 'conductor', part: 'garment-hair', underHat: false },
  ],
  woman: [
    { id: 'modern_bob', label: 'Layered Bob (Base)', gender: 'woman', donor: null, part: 'garment-hair', underHat: false },
    { id: 'long_waves', label: 'Long Waves', gender: 'woman', donor: 'leading-lady', part: 'garment-hair', underHat: false },
    { id: 'classic_bun', label: 'Victorian Updo', gender: 'woman', donor: 'opera-soprano', part: 'garment-hair', underHat: false },
    { id: 'frontier_tuck', label: 'Low Ponytail', gender: 'woman', donor: 'office-worker', part: 'garment-hair', underHat: false },
    { id: 'short_pixie', label: 'Tied Back', gender: 'woman', donor: 'makeup-artist', part: 'garment-hair', underHat: false },
  ],
};

export function defaultHairstyleFor(gender: CharacterGender): HairstyleId {
  return gender === 'man' ? 'side_part' : 'modern_bob';
}

export function isValidHairstyleFor(gender: CharacterGender, id: HairstyleId): boolean {
  return HAIRSTYLES[gender].some((h) => h.id === id);
}

export interface GarmentLayer {
  donor: WardrobeDonor;
  part: string;
  /** Re-tint (keeps the part's own light/dark details); omitted = the donor's colours. */
  color?: string;
  /** Hats, caps, toques, scarves over the head: fitted last, over any hair that stays on. */
  headwear?: boolean;
  /**
   * Worn under a skirt (this part name): cut away above the skirt's hem, where it is hidden anyway
   * and would otherwise poke through the skirt's wide, sparse panels.
   */
  underSkirt?: string;
  /**
   * Drop the donor's own skin that comes with this garment (a neck and chest patch in a low
   * neckline): it wrapped the character's neck a second time, making it look thick and long.
   */
  dropSkin?: boolean;
  /** Take in the torso (a dress cut for a stouter donor); see `slimTorso`. */
  slim?: SlimOptions;
}

export interface OutfitRecipe {
  label: string;
  /** The base model's own garments to keep, with an optional re-tint. */
  nativeParts: { part: string; color?: string }[];
  /** Donor garments, worn inside-out in this order (shirt before jacket before coat). */
  layers: GarmentLayer[];
}

/** True when the outfit covers the crown of the head. */
export function hasHeadwear(recipe: OutfitRecipe): boolean {
  return recipe.layers.some((l) => l.headwear);
}

/** Whether the chosen hairstyle shows with this outfit (long hair comes off under headwear). */
export function hairVisible(recipe: OutfitRecipe, hair: HairstyleSpec): boolean {
  return !hasHeadwear(recipe) || hair.underHat;
}

const L = (donor: WardrobeDonor, part: string, color?: string): GarmentLayer => ({ donor, part, color });
/** Colour token: the character's own skin tone (bare legs under a summer dress). */
export const SKIN = 'skin';
const HEAD = (donor: WardrobeDonor, part: string, color?: string): GarmentLayer => ({ donor, part, color, headwear: true });

/**
 * The long dresses come from stout elderly donors (the basket woman, the elderly audience member);
 * on the slimmer base woman their bust and shoulders stood out like two balloons, so their torso is
 * taken in and the collar pressed down onto the shoulders.
 */
const DRESS_SLIM: SlimOptions = { depth: 0.66, width: 0.86, rise: 0.45 };

function seasonPick<T>(season: CharacterSeason, v: { spring: T; summer: T; fall: T; winter: T }): T {
  return v[season];
}

const ERA_LABEL: Record<CharacterEra, string> = {
  fort: '1875 Fort',
  railway: '1883 Railway',
  present: 'Present',
};
const SEASON_LABEL: Record<CharacterSeason, string> = { spring: 'Spring', summer: 'Summer', fall: 'Autumn', winter: 'Winter' };

/**
 * The wardrobe for gender × era × season × role. Winter always adds a coat and something warm on
 * the head; the North-West Mounted Police wear red serge in the past eras (a buffalo coat and fur
 * cap in winter) and today's RCMP duty uniform (navy shirt, vest, gold-banded cap) in the present.
 */
export function resolveOutfit(
  gender: CharacterGender,
  era: CharacterEra,
  season: CharacterSeason,
  role: CharacterRole,
): OutfitRecipe {
  const winter = season === 'winter';
  const past = era === 'fort' || era === 'railway';
  const label = (what: string) => `${ERA_LABEL[era]} ${what} · ${SEASON_LABEL[season]}`;

  // --- Police: NWMP red serge (past), police uniform (present) ---
  if (role === 'rcmp') {
    if (!past) {
      return {
        label: label('Police'),
        nativeParts: [],
        // RCMP duty dress: long-sleeved navy shirt (the base woman has no forearms, so no short
        // sleeves), navy vest and trousers, the police cap with its own gold band and badge.
        layers: [
          L('studio-guard', 'garment-shirt', '#1c2540'),
          L('police-officer', 'garment-trousers', '#141b2e'),
          L('police-officer', 'garment-shoes'),
          L('police-officer', 'garment-vest', '#161d30'),
          L('police-officer', 'garment-belt'),
          L('police-officer', 'garment-holster'),
          ...(winter ? [L('shopper', 'garment-coat', '#1d2433'), L('caroler', 'garment-scarf', '#1d2433')] : []),
          HEAD('police-officer', 'garment-cap'),
        ],
      };
    }
    if (winter) {
      return {
        label: label('NWMP Buffalo Coat'),
        nativeParts: [],
        layers: [
          // Under a coat only thin layers: a bulky tunic (pockets, collar) shows through it.
          L('station-attendant', 'garment-shirt', '#b3261e'),
          L('police-officer', 'garment-trousers', '#141b2e'),
          L('lighthouse-keeper', 'garment-boots', '#5a3a22'),
          L('lighthouse-keeper', 'garment-coat', '#4a3424'),
          L('caroler', 'garment-scarf', '#a3271f'),
          L('caroler', 'garment-mittens', '#3a2a1e'),
          HEAD('warehouse-apprentice', 'garment-beanie', '#3a2a1e'),
        ],
      };
    }
    return {
      label: label('NWMP Red Serge'),
      nativeParts: [],
      // Red serge tunic buttoned to the collar, navy breeches, tall brown riding boots, brown
      // Sam Browne belt, tan campaign (Stetson) hat.
      layers: [
        L('studio-guard', 'garment-shirt', '#b3261e'),
        L('police-officer', 'garment-trousers', '#141b2e'),
        L('lighthouse-keeper', 'garment-boots', '#5a3a22'),
        L('police-officer', 'garment-belt', '#6b4423'),
        L('police-officer', 'garment-holster', '#6b4423'),
        HEAD('cowboy-extra', 'garment-hat', '#b89c72'),
      ],
    };
  }

  // --- Railway official: the station uniform, navy in the past, the donor's own colours today ---
  if (role === 'railway_official') {
    const navy = past ? '#1f2c48' : undefined;
    return {
      label: label(past ? 'CPR Official' : 'Station Staff'),
      nativeParts: [],
      layers: [
        L('station-attendant', 'garment-shirt'),
        L('station-attendant', 'garment-tie'),
        L('station-attendant', 'garment-trousers', navy),
        L('station-attendant', 'garment-shoes'),
        // In winter the coat replaces the jacket (a jacket under a coat shows through it).
        ...(winter ? [L('shopper', 'garment-coat', '#1c2640'), L('caroler', 'garment-scarf', '#8f2c26')] : [L('station-attendant', 'garment-jacket', navy)]),
        HEAD('station-attendant', 'garment-cap', navy),
      ],
    };
  }

  // --- Citizens ---
  if (gender === 'man') {
    if (era === 'fort') {
      if (winter) {
        return {
          label: label('Settler'),
          nativeParts: [
            { part: 'garment-trousers', color: '#3b3732' },
            { part: 'garment-boots', color: '#3b2618' },
          ],
          layers: [
            L('lighthouse-keeper', 'garment-sweater', '#c8b89a'),
            L('lighthouse-keeper', 'garment-coat', '#4c3829'),
            L('caroler', 'garment-scarf', '#8c2f27'),
            L('caroler', 'garment-mittens', '#5a3a26'),
            HEAD('warehouse-apprentice', 'garment-beanie', '#9c3226'),
          ],
        };
      }
      return {
        label: label('Settler'),
        nativeParts: [
          { part: 'garment-shirt', color: seasonPick(season, { spring: '#ddd2bc', summer: '#e4dac4', fall: '#c9a67a', winter: '' }) },
          { part: 'garment-gilet', color: seasonPick(season, { spring: '#525f4d', summer: '#6b4c34', fall: '#6f4228', winter: '' }) },
          { part: 'garment-trousers', color: season === 'fall' ? '#42382f' : '#4d5863' },
          { part: 'garment-boots', color: '#4a311f' },
        ],
        layers: season === 'fall' ? [L('cowboy-extra', 'garment-neckerchief', '#8a3e2b')] : [],
      };
    }
    if (era === 'railway') {
      if (winter) {
        return {
          label: label('Townsman'),
          nativeParts: [],
          layers: [
            L('audience-gentleman', 'garment-shirt'),
            L('audience-gentleman', 'garment-trousers', '#2b2d34'),
            L('audience-gentleman', 'garment-shoes'),
            L('shopper', 'garment-coat', '#283142'),
            L('caroler', 'garment-scarf', '#7a2b2b'),
            HEAD('older-person-with-stick', 'garment-cap', '#34302c'),
          ],
        };
      }
      if (season === 'summer') {
        // Shirt sleeves, a dark waistcoat and a bow tie (donor shirts are only collars under jackets).
        return {
          label: label('Townsman'),
          nativeParts: [
            { part: 'garment-shirt', color: '#ebe5d6' },
            { part: 'garment-gilet', color: '#33323a' },
            { part: 'garment-trousers', color: '#4a4038' },
            { part: 'garment-boots', color: '#2b211c' },
          ],
          layers: [L('conductor', 'garment-bow-tie', '#2b2320')],
        };
      }
      return {
        label: label('Townsman'),
        nativeParts: [],
        layers: [
          L('audience-gentleman', 'garment-shirt'),
          L('audience-gentleman', 'garment-bow-tie', '#2b2320'),
          L('audience-gentleman', 'garment-trousers', '#3a3631'),
          L('audience-gentleman', 'garment-shoes'),
          L('audience-gentleman', 'garment-jacket', season === 'fall' ? '#544134' : '#465266'),
        ],
      };
    }
    // Present
    if (winter) {
      return {
        label: label('Resident'),
        nativeParts: [],
        layers: [
          L('man-walking', 'garment-tee'),
          L('man-walking', 'garment-jeans'),
          L('man-walking', 'garment-shoes'),
          L('shopper', 'garment-coat', '#3a3f48'),
          L('caroler', 'garment-scarf', '#b03a2e'),
          HEAD('warehouse-apprentice', 'garment-beanie', '#2f3a4a'),
        ],
      };
    }
    if (season === 'summer') {
      return {
        label: label('Resident'),
        nativeParts: [],
        // Full-length trousers: the base man has no shins or feet under his boots.
        layers: [L('man-walking', 'garment-jeans', '#c2b49a'), L('young-father', 'garment-shoes'), L('young-father', 'garment-shirt')],
      };
    }
    return {
      label: label('Resident'),
      nativeParts: [],
      layers: [
        L('man-walking', 'garment-tee'),
        L('man-walking', 'garment-jeans'),
        L('man-walking', 'garment-shoes'),
        L('man-walking', 'garment-jacket', season === 'fall' ? '#6a4a36' : undefined),
      ],
    };
  }

  // Woman citizens
  if (era === 'fort') {
    if (winter) {
      return {
        label: label('Settler'),
        nativeParts: [],
        layers: [
          { ...L('older-woman-with-a-basket', 'garment-dress', '#38322e'), slim: DRESS_SLIM },
          L('older-woman-with-a-basket', 'garment-stockings', '#3b3430'),
          L('caroler', 'garment-boots', '#3c2618'),
          L('caroler', 'garment-coat', '#3e5344'),
          L('caroler', 'garment-scarf', '#9c342b'),
          L('caroler', 'garment-mittens', '#6a4a30'),
          HEAD('warehouse-apprentice', 'garment-beanie', '#7a5a3e'),
        ],
      };
    }
    return {
      label: label('Settler'),
      nativeParts: [],
      layers: [
        {
          ...L('older-woman-with-a-basket', 'garment-dress', seasonPick(season, { spring: '#5c7288', summer: '#4f6e5c', fall: '#7c4835', winter: '' })),
          slim: DRESS_SLIM,
        },
        L('older-woman-with-a-basket', 'garment-stockings', '#3b3430'),
        L('older-woman-with-a-basket', 'garment-shoes', '#3b261a'),
        L('older-woman-with-a-basket', 'garment-apron', '#ede5d5'),
        ...(season === 'fall' ? [L('caroler', 'garment-scarf', '#945338')] : []),
      ],
    };
  }
  if (era === 'railway') {
    const dress = seasonPick(season, { spring: '#4a5a6e', summer: '#5e4a6a', fall: '#6a3c44', winter: '#3c3438' });
    return {
      label: label('Townswoman'),
      nativeParts: [],
      layers: [
        { ...L('older-woman-with-a-basket', 'garment-stockings', '#2e2a2c'), underSkirt: 'garment-dress' },
        L('elderly-audience-member', 'garment-shoes', '#2c201b'),
        // The donor's neck patch wrapped the woman's own neck a second time (a thick, long neck).
        { ...L('elderly-audience-member', 'garment-dress', dress), slim: DRESS_SLIM, dropSkin: true },
        ...(winter
          ? [
              L('caroler', 'garment-coat', '#612d38'),
              L('caroler', 'garment-scarf', '#d8ccb4'),
              L('caroler', 'garment-mittens', '#3c252b'),
              HEAD('caroler', 'garment-beret', '#3c252b'),
            ]
          : season === 'fall'
            ? [L('caroler', 'garment-scarf', '#c8b48a')]
            : []),
      ],
    };
  }
  // Present: a dress with a short jacket (spring), a light dress (summer), hoodie and jeans
  // (autumn), the long coat (winter). Legs always covered: the base woman has none under her trousers.
  if (season === 'spring') {
    return {
      label: label('Resident'),
      nativeParts: [],
      layers: [
        { ...L('older-woman-with-a-basket', 'garment-stockings', '#2a2a30'), underSkirt: 'garment-dress' },
        L('teen-audience-member', 'garment-shoes'),
        L('teen-audience-member', 'garment-dress', '#3f5a78'),
        L('teen-audience-member', 'garment-jacket', '#d8cbb4'),
      ],
    };
  }
  if (season === 'summer') {
    return {
      label: label('Resident'),
      nativeParts: [],
      layers: [
        { ...L('older-woman-with-a-basket', 'garment-stockings', SKIN), underSkirt: 'garment-dress' },
        L('teen-audience-member', 'garment-shoes'),
        { ...L('elderly-audience-member', 'garment-dress', '#c98f86'), slim: DRESS_SLIM },
      ],
    };
  }
  if (season === 'fall') {
    return {
      label: label('Resident'),
      nativeParts: [],
      layers: [L('kite-kid', 'garment-jeans', '#2f4a6e'), L('kite-kid', 'garment-shoes'), L('kite-kid', 'garment-hoodie', '#8a3e34')],
    };
  }
  return {
    label: label('Resident'),
    nativeParts: [{ part: 'garment-shirt' }, { part: 'garment-trousers' }, { part: 'garment-coat', color: '#2f3a4a' }],
    layers: [
      L('caroler', 'garment-boots', '#3a2a20'),
      L('caroler', 'garment-scarf', '#b03a2e'),
      L('caroler', 'garment-mittens', '#b03a2e'),
      HEAD('warehouse-apprentice', 'garment-beanie', '#c8b89a'),
    ],
  };
}

// --- Loading & rest-pose measurement --------------------------------------------------------------

const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

interface LoadedModel {
  scene: THREE.Group;
  clips: THREE.AnimationClip[];
  rig: RestRig;
  /** Bone names in the order of the body's skeleton. */
  boneNames: string[];
  body: THREE.SkinnedMesh;
  bodyCloud: RestCloud;
  /** Standing rest-pose bounds of body + garments (no hand props), metres. */
  restBox: THREE.Box3;
  /** The body's main skin colour (linear RGB). */
  skinRef: [number, number, number];
}

const modelCache = new Map<string, Promise<LoadedModel>>();
const fitCache = new Map<string, FitContext>();

function assetUrl(relPath: string): string {
  const base = import.meta.env?.BASE_URL ?? '/';
  return `${base}${relPath.replace(/^\/+/, '')}`;
}

function skinMatrices(mesh: THREE.SkinnedMesh): THREE.Matrix4[] {
  const { bones, boneInverses } = mesh.skeleton;
  return bones.map((b, i) => (boneInverses[i] ? b.matrixWorld.clone().multiply(boneInverses[i]) : b.matrixWorld.clone()));
}

/**
 * Rest-pose positions and normals of a skinned mesh in its scene's world space, with weights
 * re-indexed to `boneOrder` (by bone name) so every part of one model shares one bone list.
 */
function restCloudOf(mesh: THREE.SkinnedMesh, boneOrder: string[]): RestCloud {
  const g = mesh.geometry;
  if (!g.attributes.normal) g.computeVertexNormals();
  const pos = g.attributes.position;
  const nrm = g.attributes.normal;
  const si = g.attributes.skinIndex;
  const sw = g.attributes.skinWeight;
  const n = pos.count;
  const mats = skinMatrices(mesh);
  const order = new Map(boneOrder.map((name, i) => [name, i]));
  const remap = mesh.skeleton.bones.map((b) => order.get(b.name) ?? 0);
  const out: RestCloud = {
    pos: new Float32Array(n * 3),
    nrm: new Float32Array(n * 3),
    idx: new Uint16Array(n * 4),
    wts: new Float32Array(n * 4),
  };
  const m = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const nm = new THREE.Matrix3();
  for (let i = 0; i < n; i++) {
    const me = m.elements;
    me.fill(0);
    let total = 0;
    for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(i, k);
      const b = Math.round(si.getComponent(i, k));
      out.idx[i * 4 + k] = remap[b] ?? 0;
      out.wts[i * 4 + k] = w;
      if (w <= 0 || !mats[b]) continue;
      const e = mats[b].elements;
      for (let j = 0; j < 16; j++) me[j] += e[j] * w;
      total += w;
    }
    if (total > 0) for (let j = 0; j < 16; j++) me[j] /= total;
    else m.copy(mesh.matrixWorld);
    m.multiply(mesh.bindMatrix);
    v.fromBufferAttribute(pos, i).applyMatrix4(m);
    out.pos.set([v.x, v.y, v.z], i * 3);
    v.fromBufferAttribute(nrm, i).applyMatrix3(nm.getNormalMatrix(m)).normalize();
    out.nrm.set([v.x, v.y, v.z], i * 3);
  }
  return out;
}

function rigOf(root: THREE.Object3D): RestRig {
  const rig: RestRig = { world: new Map(), parent: new Map(), children: new Map() };
  root.traverse((o) => {
    if (!(o as THREE.Bone).isBone) return;
    rig.world.set(o.name, o.matrixWorld.clone());
    const parentName = (o.parent as THREE.Bone | null)?.isBone ? o.parent!.name : null;
    rig.parent.set(o.name, parentName);
    if (parentName) rig.children.set(parentName, [...(rig.children.get(parentName) ?? []), o.name]);
  });
  return rig;
}

function loadModel(relPath: string): Promise<LoadedModel> {
  let p = modelCache.get(relPath);
  if (!p) {
    p = gltfLoader.loadAsync(assetUrl(relPath)).then((gltf) => {
      const scene = gltf.scene;
      scene.updateMatrixWorld(true);
      const body = scene.getObjectByName('body') as THREE.SkinnedMesh;
      const boneNames = body.skeleton.bones.map((b) => b.name);
      const restBox = new THREE.Box3();
      scene.traverse((o) => {
        const m = o as THREE.SkinnedMesh;
        if (!m.isSkinnedMesh || (m.name.startsWith('attach-') && !/(hair|hat|coat|top|bottom|feet|belt)-mesh$/.test(m.name))) return;
        const c = restCloudOf(m, boneNames);
        for (let i = 0; i < c.pos.length; i += 3) restBox.expandByPoint(new THREE.Vector3(c.pos[i], c.pos[i + 1], c.pos[i + 2]));
      });
      return {
        scene,
        clips: gltf.animations,
        rig: rigOf(scene),
        boneNames,
        body,
        bodyCloud: restCloudOf(body, boneNames),
        restBox,
        skinRef: dominantColor(colorsOf(body)),
      };
    });
    modelCache.set(relPath, p);
  }
  return p;
}

function fitContextFor(donorPath: string, donor: LoadedModel, targetPath: string, target: LoadedModel): FitContext {
  const key = `${donorPath}→${targetPath}`;
  let ctx = fitCache.get(key);
  if (!ctx) {
    ctx = makeFitContext(donor.rig, donor.boneNames, donor.bodyCloud, target.rig, target.boneNames, target.bodyCloud);
    fitCache.set(key, ctx);
  }
  return ctx;
}

// --- Face: colour classes, skin tone and expression morphs --------------------------------------

type FaceRegion = 'skin' | 'lip' | 'eyeDark' | 'sclera' | 'brow' | 'scalp';

interface BodyFaceMeta {
  regions: FaceRegion[];
  /** Original linear RGB per vertex. */
  baseColors: Float32Array;
  /** The body's main skin colour; skin and lip shades are re-tinted relative to it. */
  skinRef: [number, number, number];
  morphNames: (Exclude<FacialExpression, 'neutral'> | 'blink')[];
}

const MORPH_ORDER: (Exclude<FacialExpression, 'neutral'> | 'blink')[] = ['happy', 'laugh', 'surprised', 'sad', 'angry', 'blink'];

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

const lumOf = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

/**
 * Sorts the body's vertices into face regions by their original colour groups (Polyfork paints
 * each feature in one flat colour) and the group's place on the head: dark groups in the eye band
 * are eyes, the light group in the same band is the eye whites, dark groups above are brows,
 * tall dark groups are painted scalp hair, coloured groups low on the face are lips.
 */
export function classifyFaceColours(
  colors: Float32Array,
  headLocal: Float32Array,
  headWeight: Float32Array,
): { regions: FaceRegion[]; skinRef: [number, number, number] } {
  const n = headWeight.length;
  interface Group { members: number[]; head: number[]; r: number; g: number; b: number }
  const groups = new Map<string, Group>();
  for (let i = 0; i < n; i++) {
    const r = colors[i * 3];
    const g = colors[i * 3 + 1];
    const b = colors[i * 3 + 2];
    const key = `${Math.round(r * 500)},${Math.round(g * 500)},${Math.round(b * 500)}`;
    const grp = groups.get(key) ?? { members: [], head: [], r, g, b };
    grp.members.push(i);
    if (headWeight[i] > 0.5) grp.head.push(i);
    groups.set(key, grp);
  }
  let skin: Group | null = null;
  for (const grp of groups.values()) if (!skin || grp.members.length > skin.members.length) skin = grp;
  const skinRef: [number, number, number] = skin ? [skin.r, skin.g, skin.b] : [0.8, 0.55, 0.4];
  const skinLum = lumOf(...skinRef);

  let hMin = Infinity;
  let hMax = -Infinity;
  for (let i = 0; i < n; i++) {
    if (headWeight[i] <= 0.5) continue;
    hMin = Math.min(hMin, headLocal[i * 3 + 1]);
    hMax = Math.max(hMax, headLocal[i * 3 + 1]);
  }
  const span = Math.max(0.12, hMax - hMin);
  const stats = (ids: number[]) => {
    let y = 0;
    let z = 0;
    let yMin = Infinity;
    let yMax = -Infinity;
    for (const i of ids) {
      y += headLocal[i * 3 + 1];
      z += headLocal[i * 3 + 2];
      yMin = Math.min(yMin, headLocal[i * 3 + 1]);
      yMax = Math.max(yMax, headLocal[i * 3 + 1]);
    }
    return { y: y / ids.length, z: z / ids.length, yMin, yMax, yNorm: (y / ids.length - hMin) / span };
  };

  const regions: FaceRegion[] = new Array(n).fill('skin');
  const headGroups = [...groups.values()].filter((g) => g !== skin && g.head.length > g.members.length * 0.5);
  // Eyes first: dark, on the front of the face, in the upper half.
  let eyeMin = Infinity;
  let eyeMax = -Infinity;
  for (const g of headGroups) {
    const s = stats(g.head);
    if (lumOf(g.r, g.g, g.b) < 0.16 && s.z > 0.02 && s.yNorm > 0.45 && s.yNorm < 0.85 && s.yMax - s.yMin < 0.05) {
      for (const i of g.members) regions[i] = 'eyeDark';
      eyeMin = Math.min(eyeMin, s.yMin);
      eyeMax = Math.max(eyeMax, s.yMax);
    }
  }
  const eyeMid = Number.isFinite(eyeMin) ? (eyeMin + eyeMax) / 2 : hMin + span * 0.62;
  for (const g of headGroups) {
    if (regions[g.members[0]] !== 'skin') continue;
    const s = stats(g.head);
    const lum = lumOf(g.r, g.g, g.b);
    const front = s.z > 0.02;
    const small = g.members.length < n * 0.04;
    if (front && small && lum > 0.3 && Number.isFinite(eyeMin) && s.y >= eyeMin - 0.005 && s.y <= eyeMax + 0.005) {
      for (const i of g.members) regions[i] = 'sclera';
    } else if (lum < skinLum * 0.55 && s.yMax - s.yMin > 0.05) {
      for (const i of g.members) regions[i] = 'scalp';
    } else if (lum < skinLum * 0.55 && front && s.y > eyeMid + 0.006) {
      for (const i of g.members) regions[i] = 'brow';
    } else if (front && s.yNorm < 0.5 && s.y < eyeMid - 0.03) {
      for (const i of g.members) regions[i] = 'lip';
    }
  }
  return { regions, skinRef };
}

/** Builds face regions and the expression morph targets in `body`'s bind space. */
function buildBodyFaceMeta(body: THREE.SkinnedMesh, headWorld: THREE.Matrix4): BodyFaceMeta {
  const geom = body.geometry;
  const pos = geom.attributes.position as THREE.BufferAttribute;
  const col = geom.attributes.color as THREE.BufferAttribute | undefined;
  const si = geom.attributes.skinIndex as THREE.BufferAttribute;
  const sw = geom.attributes.skinWeight as THREE.BufferAttribute;
  const n = pos.count;
  const mats = skinMatrices(body);
  const headInv = headWorld.clone().invert();
  const headIdx = body.skeleton.bones.findIndex((b) => b.name === 'Head');

  const headLocal = new Float32Array(n * 3);
  const headWeights = new Float32Array(n);
  const baseColors = new Float32Array(n * 3);
  const restMats: THREE.Matrix4[] = new Array(n);
  const v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    baseColors[i * 3] = col ? col.getX(i) : 0.8;
    baseColors[i * 3 + 1] = col ? col.getY(i) : 0.6;
    baseColors[i * 3 + 2] = col ? col.getZ(i) : 0.45;
    const m = new THREE.Matrix4();
    const me = m.elements;
    me.fill(0);
    let total = 0;
    let hw = 0;
    for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(i, k);
      const b = Math.round(si.getComponent(i, k));
      if (b === headIdx) hw += w;
      if (w > 0 && mats[b]) {
        const e = mats[b].elements;
        for (let j = 0; j < 16; j++) me[j] += e[j] * w;
        total += w;
      }
    }
    if (total > 0) for (let j = 0; j < 16; j++) me[j] /= total;
    else m.copy(body.matrixWorld);
    m.multiply(body.bindMatrix);
    restMats[i] = m;
    headWeights[i] = hw;
    v.fromBufferAttribute(pos, i).applyMatrix4(m).applyMatrix4(headInv);
    headLocal.set([v.x, v.y, v.z], i * 3);
  }

  const { regions, skinRef } = classifyFaceColours(baseColors, headLocal, headWeights);

  // Feature anchors for the morphs.
  const anchor = (want: FaceRegion[]) => {
    let y = 0;
    let c = 0;
    let w = 0;
    for (let i = 0; i < n; i++) {
      if (!want.includes(regions[i]) || headWeights[i] <= 0.5) continue;
      y += headLocal[i * 3 + 1];
      w = Math.max(w, Math.abs(headLocal[i * 3]));
      c++;
    }
    return c ? { y: y / c, w } : null;
  };
  let hMin = Infinity;
  let hMax = -Infinity;
  for (let i = 0; i < n; i++) {
    if (headWeights[i] > 0.5) {
      hMin = Math.min(hMin, headLocal[i * 3 + 1]);
      hMax = Math.max(hMax, headLocal[i * 3 + 1]);
    }
  }
  const span = Math.max(0.18, hMax - hMin);
  const eye = anchor(['eyeDark', 'sclera']);
  const brow = anchor(['brow']);
  const mouth = anchor(['lip']);
  const eyeY = eye?.y ?? hMin + span * 0.6;
  const browY = brow?.y ?? eyeY + 0.022;
  const mouthY = mouth?.y ?? hMin + span * 0.33;
  const mouthW = Math.max(0.03, mouth?.w ?? 0.036);
  const browW = Math.max(0.055, brow?.w ?? 0.065);
  const eyeW = Math.max(0.045, eye?.w ?? 0.052);

  const headLinear3 = new THREE.Matrix3().setFromMatrix4(headWorld);
  const invSkinLin = new THREE.Matrix3();
  const dLocal = new THREE.Vector3();
  const morphBuffers = MORPH_ORDER.map(() => new Float32Array(n * 3));

  for (let i = 0; i < n; i++) {
    if (headWeights[i] <= 0.25) continue;
    const x = headLocal[i * 3];
    const y = headLocal[i * 3 + 1];
    const z = headLocal[i * 3 + 2];
    if (z < 0.025) continue; // only the front of the face moves
    const ax = Math.abs(x);
    const sx = x >= 0 ? 1 : -1;
    const hw = headWeights[i];

    const mouthCore = smoothstep(mouthW + 0.022, mouthW * 0.45, ax) * smoothstep(0.026, 0.004, Math.abs(y - mouthY)) * smoothstep(0.04, 0.085, z);
    const mouthCorner =
      smoothstep(mouthW * 0.25, mouthW * 0.92, ax) *
      smoothstep(mouthW + 0.022, mouthW * 0.85, ax) *
      smoothstep(0.022, 0.003, Math.abs(y - mouthY)) *
      smoothstep(0.04, 0.08, z);
    const lowerLip = mouthCore * smoothstep(mouthY + 0.002, mouthY - 0.007, y);
    const upperLip = mouthCore * smoothstep(mouthY - 0.002, mouthY + 0.006, y);
    const browMask = smoothstep(browW + 0.018, browW * 0.4, ax) * smoothstep(0.022, 0.005, Math.abs(y - browY)) * smoothstep(0.03, 0.06, z);
    const innerBrow = browMask * smoothstep(browW * 0.72, browW * 0.16, ax);
    const midBrow = browMask * smoothstep(0.005, browW * 0.45, ax) * smoothstep(browW + 0.012, browW * 0.55, ax);
    const outerBrow = browMask * smoothstep(browW * 0.45, browW * 0.95, ax);
    const eyeMask = smoothstep(eyeW + 0.014, eyeW * 0.35, ax) * smoothstep(0.015, 0.002, Math.abs(y - eyeY)) * smoothstep(0.035, 0.06, z);
    const upperEye = eyeMask * smoothstep(eyeY - 0.003, eyeY + 0.005, y);
    const lowerEye = eyeMask * smoothstep(eyeY + 0.003, eyeY - 0.006, y);
    const cheekSmile =
      smoothstep(0.015, 0.045, ax) * smoothstep(0.085, 0.055, ax) * smoothstep(0.022, 0.004, Math.abs(y - (eyeY - 0.015))) * smoothstep(0.04, 0.08, z);

    invSkinLin.setFromMatrix4(restMats[i]).invert();
    for (let mi = 0; mi < MORPH_ORDER.length; mi++) {
      dLocal.set(0, 0, 0);
      switch (MORPH_ORDER[mi]) {
        case 'happy':
          dLocal.x += sx * 0.0045 * mouthCorner;
          dLocal.y += 0.011 * mouthCorner + 0.0018 * upperLip + 0.0035 * cheekSmile + 0.0025 * lowerEye + 0.0035 * browMask;
          dLocal.z += -0.003 * mouthCorner + 0.002 * cheekSmile;
          break;
        case 'laugh':
          dLocal.x += sx * 0.0075 * mouthCorner;
          dLocal.y += 0.015 * mouthCorner + 0.004 * upperLip - 0.011 * lowerLip + 0.005 * lowerEye - 0.0035 * upperEye + 0.005 * cheekSmile + 0.006 * browMask;
          dLocal.z += -0.004 * mouthCorner - 0.002 * lowerLip;
          break;
        case 'surprised':
          dLocal.x += -sx * 0.0065 * mouthCorner;
          dLocal.y += 0.012 * midBrow + 0.009 * innerBrow + 0.006 * outerBrow + 0.0045 * upperEye - 0.003 * lowerEye + 0.003 * upperLip - 0.013 * lowerLip;
          dLocal.z += 0.002 * lowerLip;
          break;
        case 'sad':
          dLocal.y += -0.01 * mouthCorner + 0.0015 * upperLip + 0.009 * innerBrow - 0.007 * outerBrow - 0.002 * upperEye;
          dLocal.x += -sx * 0.0025 * innerBrow;
          break;
        case 'angry':
          dLocal.y += -0.012 * innerBrow + 0.004 * outerBrow - 0.005 * upperEye + 0.002 * lowerEye - 0.0065 * mouthCorner;
          dLocal.x += -sx * 0.0045 * innerBrow - sx * 0.002 * mouthCorner;
          dLocal.z += -0.003 * mouthCore;
          break;
        case 'blink': {
          const targetY = eyeY - 0.003;
          dLocal.y += (targetY - y) * 0.88 * upperEye + (targetY - y) * 0.35 * lowerEye;
          break;
        }
      }
      if (dLocal.lengthSq() > 1e-10) {
        dLocal.multiplyScalar(hw).applyMatrix3(headLinear3).applyMatrix3(invSkinLin);
        morphBuffers[mi].set([dLocal.x, dLocal.y, dLocal.z], i * 3);
      }
    }
  }
  geom.morphTargetsRelative = true;
  geom.morphAttributes.position = morphBuffers.map((arr) => new THREE.BufferAttribute(arr, 3));
  body.updateMorphTargets();
  return { regions, baseColors, skinRef, morphNames: MORPH_ORDER };
}

/** Linear-RGB eye white and iris colours: clear at a distance without looking painted on. */
const SCLERA = [0.82, 0.8, 0.76] as const;
const IRIS_DARKEN = 0.4;

/** Re-tints the body for a skin tone and hair colour (eyes stay clear, shading is kept). */
export function applyBodyPalette(body: THREE.SkinnedMesh, meta: BodyFaceMeta, ethnicity: EthnicityId, hairColor: HairColorId): void {
  const n = meta.regions.length;
  let attr = body.geometry.attributes.color as THREE.BufferAttribute | undefined;
  if (!attr || !(attr.array instanceof Float32Array) || attr.itemSize !== 3) {
    attr = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    body.geometry.setAttribute('color', attr);
  }
  const skin = new THREE.Color(ETHNICITY_PRESETS[ethnicity].skin);
  const hair = new THREE.Color(HAIR_COLORS[hairColor].hex);
  const [sr, sg, sb] = meta.skinRef;
  const c = meta.baseColors;
  for (let i = 0; i < n; i++) {
    const r = c[i * 3];
    const g = c[i * 3 + 1];
    const b = c[i * 3 + 2];
    switch (meta.regions[i]) {
      case 'skin':
      case 'lip':
        attr.setXYZ(i, Math.min(1, (skin.r * r) / sr), Math.min(1, (skin.g * g) / sg), Math.min(1, (skin.b * b) / sb));
        break;
      case 'eyeDark':
        attr.setXYZ(i, r * IRIS_DARKEN, g * IRIS_DARKEN, b * IRIS_DARKEN);
        break;
      case 'sclera':
        attr.setXYZ(i, SCLERA[0], SCLERA[1], SCLERA[2]);
        break;
      case 'brow':
        attr.setXYZ(i, hair.r * 0.85, hair.g * 0.85, hair.b * 0.85);
        break;
      case 'scalp':
        attr.setXYZ(i, hair.r, hair.g, hair.b);
        break;
    }
  }
  attr.needsUpdate = true;
}

export function applyFacialExpression(body: THREE.SkinnedMesh, expression: FacialExpression, blinkWeight = 0): void {
  const infl = body.morphTargetInfluences;
  if (!infl) return;
  for (let i = 0; i < MORPH_ORDER.length; i++) {
    const name = MORPH_ORDER[i];
    if (name === 'blink') infl[i] = Math.max(0, Math.min(1, blinkWeight));
    else infl[i] = name === expression ? 1 : 0;
  }
}

// --- Colour helpers for garments ------------------------------------------------------------------

/**
 * Re-tints vertex colours: the part's most common colour becomes `hex`, and every other colour keeps
 * its brightness relative to it (buttons, stripes and seams stay visible).
 */
export function retint(colors: Float32Array, hex: string, maxLift = 1.8): Float32Array {
  const counts = new Map<string, { n: number; lum: number }>();
  for (let i = 0; i < colors.length; i += 3) {
    const k = `${Math.round(colors[i] * 200)},${Math.round(colors[i + 1] * 200)},${Math.round(colors[i + 2] * 200)}`;
    const e = counts.get(k) ?? { n: 0, lum: lumOf(colors[i], colors[i + 1], colors[i + 2]) };
    e.n++;
    counts.set(k, e);
  }
  let ref = 0.5;
  let best = 0;
  for (const e of counts.values()) if (e.n > best) [best, ref] = [e.n, e.lum];
  const tint = new THREE.Color(hex);
  const out = new Float32Array(colors.length);
  for (let i = 0; i < colors.length; i += 3) {
    const f = Math.max(0.35, Math.min(maxLift, lumOf(colors[i], colors[i + 1], colors[i + 2]) / Math.max(ref, 1e-3)));
    out[i] = Math.min(1, tint.r * f);
    out[i + 1] = Math.min(1, tint.g * f);
    out[i + 2] = Math.min(1, tint.b * f);
  }
  return out;
}

/** Most common colour of a colour list. */
function dominantColor(colors: Float32Array): [number, number, number] {
  const counts = new Map<string, { n: number; c: [number, number, number] }>();
  for (let i = 0; i < colors.length; i += 3) {
    const k = `${Math.round(colors[i] * 200)},${Math.round(colors[i + 1] * 200)},${Math.round(colors[i + 2] * 200)}`;
    const e = counts.get(k) ?? { n: 0, c: [colors[i], colors[i + 1], colors[i + 2]] };
    e.n++;
    counts.set(k, e);
  }
  let best = { n: 0, c: [0.8, 0.6, 0.45] as [number, number, number] };
  for (const e of counts.values()) if (e.n > best.n) best = e;
  return best.c;
}

/**
 * The height a skirt's hem reaches all the way round: the highest of its lowest points in each of
 * 12 directions round its centre (an uneven hem rises at the back or sides). Legwear trimmed above
 * this still shows nowhere under the skirt; trimming at the lowest point left the calves bare
 * wherever the hem is higher.
 */
export function hemHeight(pos: Float32Array): number {
  const n = pos.length / 3;
  let minY = Infinity;
  let maxY = -Infinity;
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < n; i++) {
    minY = Math.min(minY, pos[i * 3 + 1]);
    maxY = Math.max(maxY, pos[i * 3 + 1]);
    cx += pos[i * 3];
    cz += pos[i * 3 + 2];
  }
  cx /= n;
  cz /= n;
  const sectors = new Array<number>(12).fill(Infinity);
  const lower = minY + (maxY - minY) * 0.4;
  for (let i = 0; i < n; i++) {
    const y = pos[i * 3 + 1];
    if (y > lower) continue;
    const a = Math.atan2(pos[i * 3] - cx, pos[i * 3 + 2] - cz);
    const s = Math.floor(((a + Math.PI) / (2 * Math.PI)) * 12) % 12;
    sectors[s] = Math.min(sectors[s], y);
  }
  const found = sectors.filter((v) => v < Infinity);
  return found.length ? Math.max(...found) : minY;
}

/**
 * The index of a garment without the triangles of its donor's skin patch that reach above `aboveY`
 * (the donor's neck; lower skin, over the shoulders, is kept to cover the character's missing skin).
 */
export function dropSkinTriangles(
  geom: THREE.BufferGeometry,
  colors: Float32Array,
  donorSkin: [number, number, number],
  aboveY = -Infinity,
): number[] {
  const pos = geom.attributes.position;
  const isSkin = (v: number) =>
    Math.abs(colors[v * 3] - donorSkin[0]) + Math.abs(colors[v * 3 + 1] - donorSkin[1]) + Math.abs(colors[v * 3 + 2] - donorSkin[2]) <= 0.12;
  const index = geom.index ? Array.from(geom.index.array) : Array.from({ length: geom.attributes.position.count }, (_, k) => k);
  const out: number[] = [];
  for (let t = 0; t + 2 < index.length; t += 3) {
    const tri = [index[t], index[t + 1], index[t + 2]];
    const skin = tri.some(isSkin);
    const high = tri.some((v) => pos.getY(v) > aboveY);
    if (!(skin && high)) out.push(...tri);
  }
  return out;
}

/**
 * Some garments carry a patch of their donor's skin (a neckline, a knee). Those vertices take the
 * character's own skin tone, keeping their shading relative to the donor's skin.
 */
export function reskin(original: Float32Array, tinted: Float32Array, donorSkin: [number, number, number], skinHex: string): Float32Array {
  const skin = new THREE.Color(skinHex);
  const out = tinted.slice();
  for (let i = 0; i < original.length; i += 3) {
    const d =
      Math.abs(original[i] - donorSkin[0]) + Math.abs(original[i + 1] - donorSkin[1]) + Math.abs(original[i + 2] - donorSkin[2]);
    if (d > 0.12) continue;
    out[i] = Math.min(1, (skin.r * original[i]) / donorSkin[0]);
    out[i + 1] = Math.min(1, (skin.g * original[i + 1]) / donorSkin[1]);
    out[i + 2] = Math.min(1, (skin.b * original[i + 2]) / donorSkin[2]);
  }
  return out;
}

function colorsOf(mesh: THREE.Mesh): Float32Array {
  const g = mesh.geometry;
  const n = g.attributes.position.count;
  const out = new Float32Array(n * 3);
  const attr = g.attributes.color;
  const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
  const base = mat?.color ?? new THREE.Color(1, 1, 1);
  for (let i = 0; i < n; i++) {
    out[i * 3] = (attr ? attr.getX(i) : 1) * base.r;
    out[i * 3 + 1] = (attr ? attr.getY(i) : 1) * base.g;
    out[i * 3 + 2] = (attr ? attr.getZ(i) : 1) * base.b;
  }
  return out;
}

export interface CalmWalkOptions {
  /** Share of the hips' side-to-side sway that is kept. */
  sway: number;
  /** Share of the hips' and chest's tilt and twist that is kept. */
  turn: number;
  /**
   * Degrees the chest is straightened up, split over Spine1 and Spine2; the neck tips forward by the
   * same amount so the head stays where it was (default 0).
   */
  upright?: number;
}

/**
 * The base rigs' Walk swings the hips and tilts the chest so much that walking reads as dancing.
 * It also leans the chest about 18° forward (Spine1 and Spine2 about 9° each, the neck tipping the
 * head back up), which in the woman's dress reads as a stoop, so she walks more upright.
 */
const CALM_WALK: Record<CharacterGender, CalmWalkOptions> = {
  man: { sway: 0.4, turn: 0.5 },
  woman: { sway: 0.4, turn: 0.5, upright: 9 },
};
const CALM_BONES = ['Hips', 'Spine1', 'Spine2'];

/**
 * A copy of a walk clip with less hip sway and less tilt and twist in the hips and chest (arms and
 * legs untouched). The hips' sideways position (x, the body faces +Z) is pulled towards its average
 * by `sway`; each rotation key of the hips and chest is turned back towards the track's average
 * rotation so only `turn` of its swing is left.
 */
export function calmWalkClip(clip: THREE.AnimationClip, opts: CalmWalkOptions): THREE.AnimationClip {
  const out = clip.clone();
  // Straighten the chest about each bone's own sideways (X) axis; the neck gives it back.
  const lean: Record<string, number> = { Spine1: -0.5, Spine2: -0.5, Neck: 1 };
  for (const track of out.tracks) {
    const [bone, prop] = track.name.split('.');
    if (opts.upright && prop === 'quaternion' && bone in lean) {
      const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), THREE.MathUtils.degToRad(opts.upright * lean[bone]));
      const q = new THREE.Quaternion();
      const v = track.values;
      for (let i = 0; i < v.length; i += 4) {
        q.set(v[i], v[i + 1], v[i + 2], v[i + 3]).multiply(turn);
        v[i] = q.x;
        v[i + 1] = q.y;
        v[i + 2] = q.z;
        v[i + 3] = q.w;
      }
    }
    if (!CALM_BONES.includes(bone)) continue;
    const v = track.values;
    if (prop === 'position' && bone === 'Hips') {
      let mean = 0;
      for (let i = 0; i < v.length; i += 3) mean += v[i];
      mean /= v.length / 3;
      for (let i = 0; i < v.length; i += 3) v[i] = mean + (v[i] - mean) * opts.sway;
    } else if (prop === 'quaternion') {
      const first = new THREE.Quaternion(v[0], v[1], v[2], v[3]);
      const sum = new THREE.Vector4();
      for (let i = 0; i < v.length; i += 4) {
        const sign = first.x * v[i] + first.y * v[i + 1] + first.z * v[i + 2] + first.w * v[i + 3] < 0 ? -1 : 1;
        sum.add(new THREE.Vector4(v[i], v[i + 1], v[i + 2], v[i + 3]).multiplyScalar(sign));
      }
      sum.normalize();
      const mean = new THREE.Quaternion(sum.x, sum.y, sum.z, sum.w);
      const q = new THREE.Quaternion();
      for (let i = 0; i < v.length; i += 4) {
        q.set(v[i], v[i + 1], v[i + 2], v[i + 3]);
        q.copy(mean.clone().slerp(q, opts.turn));
        v[i] = q.x;
        v[i + 1] = q.y;
        v[i + 2] = q.z;
        v[i + 3] = q.w;
      }
    }
  }
  return out;
}

const calmClips = new WeakMap<THREE.AnimationClip[], THREE.AnimationClip[]>();
/** The base model's clips with a calmer Walk (made once per loaded model). */
function calmClipsOf(model: LoadedModel, gender: CharacterGender): THREE.AnimationClip[] {
  let clips = calmClips.get(model.clips);
  if (!clips) {
    clips = model.clips.map((c) => (/walk/i.test(c.name) ? calmWalkClip(c, CALM_WALK[gender]) : c));
    calmClips.set(model.clips, clips);
  }
  return clips;
}

function clothMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: false, roughness: 0.85, metalness: 0 });
}

/** Index list without the triangles that reach above `height`. */
export function trimAbove(geom: THREE.BufferGeometry, height: number): number[] {
  const pos = geom.attributes.position;
  const src = geom.index ? Array.from(geom.index.array) : Array.from({ length: pos.count }, (_, i) => i);
  const out: number[] = [];
  for (let t = 0; t < src.length; t += 3) {
    if (pos.getY(src[t]) > height || pos.getY(src[t + 1]) > height || pos.getY(src[t + 2]) > height) continue;
    out.push(src[t], src[t + 1], src[t + 2]);
  }
  return out;
}

// --- Public character -----------------------------------------------------------------------------

export interface ModularCharacter {
  root: THREE.Group;
  body: THREE.SkinnedMesh;
  /** On `base.man`, `garment-beard` is the chin; tinted to skin when clean-shaven. */
  jawBeard: THREE.SkinnedMesh | null;
  faceMeta: BodyFaceMeta;
  clips: THREE.AnimationClip[];
  outfitLabel: string;
  dispose: () => void;
}

const BASE_URL: Record<CharacterGender, string> = {
  man: 'models/showcase/base.man.glb',
  woman: 'models/showcase/base.woman.glb',
};
const TARGET_HEIGHT: Record<CharacterGender, number> = { man: 1.1, woman: 1.06 };
/** Clearance from the body and between layers (metres, before the character is scaled down). */
const BODY_GAP = 0.004;
const LAYER_GAP = 0.003;
/** How far legwear reaches up inside a skirt (metres, before scaling). */
const SKIRT_OVERLAP = 0.04;
/** Re-tinted garments brighten their light details at most this much (coat linings turned white). */
const GARMENT_LIFT = 1.25;
/** How far hair stays under a hat (or under another hairstyle). */
const TUCK_GAP = 0.005;

/** Builds an animated character on the base man/woman skeleton with face, hair and wardrobe. */
export async function buildModularCharacter(config: CharacterConfig): Promise<ModularCharacter> {
  const basePath = BASE_URL[config.gender];
  const hairList = HAIRSTYLES[config.gender];
  const hairSpec = hairList.find((h) => h.id === config.hairstyle) ?? hairList[0];
  const outfit = resolveOutfit(config.gender, config.era, config.season, config.role);
  const showHair = hairVisible(outfit, hairSpec);

  const paths = new Set<string>([basePath, ...outfit.layers.map((l) => wardrobeUrl(l.donor))]);
  if (showHair && hairSpec.donor) paths.add(wardrobeUrl(hairSpec.donor));
  const models = new Map<string, LoadedModel>();
  await Promise.all([...paths].map(async (p) => models.set(p, await loadModel(p))));
  const base = models.get(basePath)!;

  // Own copy of the base so each character has its own skeleton, body colours and morphs.
  const cloned = cloneSkinned(base.scene) as THREE.Group;
  cloned.updateMatrixWorld(true);
  const body = cloned.getObjectByName('body') as THREE.SkinnedMesh;
  body.geometry = body.geometry.clone();
  body.castShadow = true;
  body.frustumCulled = false;
  const bodyMat = clothMaterial();
  bodyMat.roughness = 0.82;
  body.material = bodyMat;

  const faceMeta = buildBodyFaceMeta(body, base.rig.world.get('Head') ?? new THREE.Matrix4());
  applyBodyPalette(body, faceMeta, config.ethnicity, config.hairColor);
  applyFacialExpression(body, config.expression, 0);

  const created: { geometry: THREE.BufferGeometry; material: THREE.Material }[] = [{ geometry: body.geometry, material: bodyMat }];
  // Everything later layers must stay outside of, in rest pose.
  const collision: RestCloud[] = [base.bodyCloud];

  // Native parts: hide all, then show the recipe's.
  const native = new Map<string, THREE.SkinnedMesh>();
  cloned.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh || m === body) return;
    native.set(m.name, m);
    m.visible = false;
  });
  const showNative = (name: string, hex?: string, maxLift?: number) => {
    const m = native.get(name);
    if (!m) return null;
    m.visible = true;
    m.castShadow = true;
    m.frustumCulled = false;
    m.geometry = m.geometry.clone();
    const cols = colorsOf(m);
    m.geometry.setAttribute('color', new THREE.BufferAttribute(hex ? retint(cols, hex, maxLift) : cols, 3));
    const mat = clothMaterial();
    m.material = mat;
    created.push({ geometry: m.geometry, material: mat });
    const src = base.scene.getObjectByName(name) as THREE.SkinnedMesh | undefined;
    if (src) collision.push(restCloudOf(src, base.boneNames));
    return m;
  };
  for (const p of outfit.nativeParts) showNative(p.part, p.color);
  // The farm worker's open collar is filled by a tiny `garment-tee` patch; without it the neck shows a hole.
  if (outfit.nativeParts.some((p) => p.part === 'garment-shirt')) showNative('garment-tee');

  let jawBeard: THREE.SkinnedMesh | null = null;
  if (config.gender === 'man') {
    // `farm-worker-with-spade-base` has no chin behind its beard, so the beard stays and turns
    // skin-coloured when clean-shaven.
    jawBeard = showNative('garment-beard', config.beard ? HAIR_COLORS[config.hairColor].hex : ETHNICITY_PRESETS[config.ethnicity].skin);
  }

  const attachTo = body.parent ?? cloned;
  const inverses = base.boneNames.map((name) => (base.rig.world.get(name) ?? new THREE.Matrix4()).clone().invert());
  /**
   * Fits a donor part onto this body and adds it. `collide` = later layers must clear it;
   * `tuck` = headwear it must stay under (for hair).
   */
  const addFitted = (
    donorPath: string,
    part: string,
    hex: string | undefined,
    opts: { collide: boolean; tuck?: RestCloud[]; maxLift?: number; slim?: SlimOptions; dropSkin?: boolean },
  ) => {
    const donor = models.get(donorPath);
    const src = donor?.scene.getObjectByName(part) as THREE.SkinnedMesh | undefined;
    if (!donor || !src?.isSkinnedMesh) return null;
    const ctx = fitContextFor(donorPath, donor, basePath, base);
    const fitted = fitGarment(ctx, restCloudOf(src, donor.boneNames), { gap: collision.length === 1 ? BODY_GAP : LAYER_GAP, collision });
    if (opts.slim) {
      const weightOf = (bones: string[]) => {
        const set = new Set(bones.map((b) => base.boneNames.indexOf(b)).filter((k) => k >= 0));
        const out = new Float32Array(fitted.pos.length / 3);
        for (let v = 0; v < out.length; v++) for (let k = 0; k < 4; k++) if (set.has(fitted.idx[v * 4 + k])) out[v] += fitted.wts[v * 4 + k];
        return out;
      };
      const torsoBones = ['Spine', 'Spine1', 'Spine2', 'LeftShoulder', 'RightShoulder'];
      const y = (bone: string) => new THREE.Vector3().setFromMatrixPosition(base.rig.world.get(bone) ?? new THREE.Matrix4()).y;
      slimTorso(
        fitted.pos,
        weightOf(torsoBones),
        weightOf([...torsoBones, 'Neck']),
        { waistY: y('Spine'), chestY: y('Spine2'), shoulderY: y('LeftArm') },
        opts.slim,
      );
    }
    if (opts.tuck?.length) tuckUnder(fitted, opts.tuck, headCenter, TUCK_GAP);
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(fitted.pos, 3));
    geom.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(fitted.idx, 4));
    geom.setAttribute('skinWeight', new THREE.BufferAttribute(fitted.wts, 4));
    const cols = colorsOf(src);
    const skinHex = ETHNICITY_PRESETS[config.ethnicity].skin;
    const tinted = hex === SKIN ? retint(cols, skinHex) : hex ? retint(cols, hex, opts.maxLift ?? GARMENT_LIFT) : cols;
    geom.setAttribute('color', new THREE.BufferAttribute(hex === SKIN ? tinted : reskin(cols, tinted, donor.skinRef, skinHex), 3));
    if (src.geometry.index) geom.setIndex(src.geometry.index.clone());
    // The donor's own neck in this garment is dropped (above the base of the character's neck):
    // the character's own neck shows instead. Lower down it stays, as skin, over the shoulders.
    if (opts.dropSkin) {
      const neckY = new THREE.Vector3().setFromMatrixPosition(base.rig.world.get('Neck') ?? new THREE.Matrix4()).y;
      geom.setIndex(dropSkinTriangles(geom, cols, donor.skinRef, neckY));
    }
    geom.computeVertexNormals();
    const mat = clothMaterial();
    const mesh = new THREE.SkinnedMesh(geom, mat);
    mesh.name = `fitted-${part}`;
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    mesh.bind(new THREE.Skeleton(body.skeleton.bones, inverses), new THREE.Matrix4());
    attachTo.add(mesh);
    created.push({ geometry: geom, material: mat });
    const cloud: RestCloud = { pos: fitted.pos, nrm: new Float32Array(geom.attributes.normal.array), idx: fitted.idx, wts: fitted.wts };
    if (opts.collide) {
      // Anything already worn that would show through this layer goes in under it.
      for (const prev of worn) {
        if (tuckInner({ pos: prev.cloud.pos, nrm: prev.cloud.nrm }, cloud, LAYER_GAP) === 0) continue;
        prev.geom.attributes.position.needsUpdate = true;
        prev.geom.computeVertexNormals();
        prev.cloud.nrm.set(prev.geom.attributes.normal.array);
      }
      worn.push({ geom, cloud });
      collision.push(cloud);
    }
    return { cloud, mesh };
  };
  const worn: { geom: THREE.BufferGeometry; cloud: RestCloud }[] = [];
  // A point inside the skull, for telling a hat's outer faces from its lining.
  const headCenter = new THREE.Vector3().setFromMatrixPosition(base.rig.world.get('Head') ?? new THREE.Matrix4()).add(new THREE.Vector3(0, 0.1, 0));

  // Dress inside-out: clothes, then headwear (fitted to the head, not to the hair), then the hair,
  // which goes over collars but under any hat.
  const fittedByPart = new Map<string, { mesh: THREE.SkinnedMesh; cloud: RestCloud }>();
  for (const layer of outfit.layers.filter((l) => !l.headwear)) {
    const fitted = addFitted(wardrobeUrl(layer.donor), layer.part, layer.color, { collide: true, slim: layer.slim, dropSkin: layer.dropSkin });
    if (fitted) fittedByPart.set(layer.part, fitted);
  }
  for (const layer of outfit.layers) {
    const inner = layer.underSkirt && fittedByPart.get(layer.part);
    const skirt = layer.underSkirt && fittedByPart.get(layer.underSkirt);
    if (!inner || !skirt) continue;
    inner.mesh.geometry.setIndex(trimAbove(inner.mesh.geometry, hemHeight(skirt.cloud.pos) + SKIRT_OVERLAP));
  }
  const hats: RestCloud[] = [];
  for (const layer of outfit.layers.filter((l) => l.headwear)) {
    const hat = addFitted(wardrobeUrl(layer.donor), layer.part, layer.color, { collide: false });
    if (hat) hats.push(hat.cloud);
  }
  // Hair is tinted without lightening: light bits inside some hair meshes would turn white.
  const hairHex = HAIR_COLORS[config.hairColor].hex;
  const covers = [...hats];
  if (showHair && hairSpec.donor) {
    const hair = addFitted(wardrobeUrl(hairSpec.donor), hairSpec.part, hairHex, { collide: false, tuck: hats, maxLift: 1 });
    if (hair) covers.push(hair.cloud);
  }
  // The base hair always stays on, tucked under any other hairstyle or hat: the man has no scalp
  // under it, and without it the woman looks bald under a hat (only a thin painted scalp).
  {
    if (covers.length === 0) showNative('garment-hair', hairHex, 1);
    else addFitted(basePath, 'garment-hair', hairHex, { collide: false, tuck: covers, maxLift: 1 });
  }

  // Stand on the ground at the target height.
  const size = base.restBox.getSize(new THREE.Vector3());
  const center = base.restBox.getCenter(new THREE.Vector3());
  const root = new THREE.Group();
  const scaled = new THREE.Group();
  scaled.scale.setScalar(TARGET_HEIGHT[config.gender] / Math.max(size.y, 1e-4));
  cloned.position.set(-center.x, -base.restBox.min.y, -center.z);
  scaled.add(cloned);
  root.add(scaled);

  return {
    root,
    body,
    jawBeard,
    faceMeta,
    clips: calmClipsOf(base, config.gender),
    outfitLabel: outfit.label,
    dispose: () => {
      for (const c of created) {
        c.geometry.dispose();
        c.material.dispose();
      }
    },
  };
}
