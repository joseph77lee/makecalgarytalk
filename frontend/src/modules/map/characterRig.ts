/**
 * Modular Polyfork `-base` character rig built on top of `base.man` (`farm-worker-with-spade-base`)
 * and `base.woman` (`woman-with-shopping-bag-base`).
 *
 * Keeps the exact official Polyfork 22-bone skeleton, smooth facial shading (`flatShading: false`),
 * and `Idle` / `Walk` / `Run` skeletal clips, while adding 5 live customization axes:
 *  1. Gender / Base Body (`man` | `woman`)
 *  2. Ethnicity / Skin Tone (respectful natural skin, shadow, and lip harmony on `body`)
 *  3. Hairstyle + Hair Color + optional facial hair (head-cranium fitted, auto-hidden under hats/toques)
 *  4. Facial Expression (`neutral`, `happy`, `laugh`, `surprised`, `sad`, `angry` + `blink`) via GPU morph targets
 *  5. Era × Season × Role Outfits (22-bone skinned garment retargeting from Polyfork `-base` donors)
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

export type CharacterGender = 'man' | 'woman';
export type CharacterEra = 'fort' | 'railway';
export type CharacterSeason = 'spring' | 'summer' | 'fall' | 'winter';
export type CharacterRole = 'citizen' | 'rcmp' | 'railway_official';
export type FacialExpression = 'neutral' | 'happy' | 'laugh' | 'surprised' | 'sad' | 'angry';
export type EthnicityId = 'east_asian' | 'european' | 'indigenous' | 'south_asian' | 'hispanic' | 'african';
export type HairColorId = 'black' | 'dark_brown' | 'chestnut' | 'auburn' | 'blonde' | 'silver';

export type ManHairId = 'side_part' | 'short_crop' | 'tousled' | 'frontier_back' | 'elder_classic';
export type WomanHairId = 'modern_bob' | 'long_waves' | 'classic_bun' | 'frontier_tuck' | 'short_pixie';
export type HairstyleId = ManHairId | WomanHairId;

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
  skin: string;
  skinShadow: string;
  lipUpper: string;
  lipLine: string;
  lipLower: string;
  defaultHairColor: HairColorId;
}

export const ETHNICITY_PRESETS: Record<EthnicityId, EthnicityPreset> = {
  east_asian: {
    id: 'east_asian',
    label: 'East Asian',
    skin: '#e8c4a2',
    skinShadow: '#c79b79',
    lipUpper: '#b56e5c',
    lipLine: '#6a332a',
    lipLower: '#c9806e',
    defaultHairColor: 'black',
  },
  european: {
    id: 'european',
    label: 'European',
    skin: '#f0c5aa',
    skinShadow: '#cfa086',
    lipUpper: '#be7263',
    lipLine: '#72372d',
    lipLower: '#d48778',
    defaultHairColor: 'chestnut',
  },
  indigenous: {
    id: 'indigenous',
    label: 'Indigenous',
    skin: '#c4895e',
    skinShadow: '#9e6742',
    lipUpper: '#995842',
    lipLine: '#57281d',
    lipLower: '#ad6850',
    defaultHairColor: 'black',
  },
  south_asian: {
    id: 'south_asian',
    label: 'South Asian',
    skin: '#a56b46',
    skinShadow: '#824e30',
    lipUpper: '#844836',
    lipLine: '#4a2017',
    lipLower: '#975642',
    defaultHairColor: 'black',
  },
  hispanic: {
    id: 'hispanic',
    label: 'Hispanic / Latin',
    skin: '#d39f79',
    skinShadow: '#af7c59',
    lipUpper: '#a65e4c',
    lipLine: '#612d22',
    lipLower: '#bc705c',
    defaultHairColor: 'dark_brown',
  },
  african: {
    id: 'african',
    label: 'African / Black',
    skin: '#6e452e',
    skinShadow: '#52301d',
    lipUpper: '#5c3326',
    lipLine: '#331710',
    lipLower: '#6e3f30',
    defaultHairColor: 'black',
  },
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

export interface HairstyleSpec {
  id: HairstyleId;
  label: string;
  gender: CharacterGender;
  donorPath: string;
  partName: string;
  /** True when the hair spans neck/spine bones (e.g. long hair flowing past shoulders). */
  multiBone?: boolean;
  /** Slight scale tweak on top of cranium fit so hair hugs cleanly without clipping. */
  fitPad?: [number, number, number];
  fitOffset?: [number, number, number];
}

const BASE_MAN_URL = 'models/showcase/base.man.glb';
const BASE_WOMAN_URL = 'models/showcase/base.woman.glb';

export const HAIRSTYLES: Record<CharacterGender, HairstyleSpec[]> = {
  man: [
    { id: 'side_part', label: 'Side Part (Base)', gender: 'man', donorPath: BASE_MAN_URL, partName: 'garment-hair' },
    { id: 'short_crop', label: 'Short Tidy', gender: 'man', donorPath: 'models/person.man.glb', partName: 'garment-hair', fitPad: [1.03, 1.02, 1.03] },
    { id: 'tousled', label: 'Wavy Volume', gender: 'man', donorPath: 'models/donor.beanie.glb', partName: 'garment-hair', fitPad: [1.03, 1.02, 1.03], fitOffset: [0, 0.015, -0.005] },
    { id: 'frontier_back', label: 'Swept Back', gender: 'man', donorPath: 'models/person.settler.glb', partName: 'garment-hair', fitPad: [1.04, 1.04, 1.05] },
    { id: 'elder_classic', label: 'Classic Elder', gender: 'man', donorPath: 'models/person.elder.glb', partName: 'garment-hair', fitPad: [1.03, 1.02, 1.03] },
  ],
  woman: [
    { id: 'modern_bob', label: 'Layered Bob (Base)', gender: 'woman', donorPath: BASE_WOMAN_URL, partName: 'garment-hair' },
    { id: 'long_waves', label: 'Long Waves', gender: 'woman', donorPath: 'models/person.farmer.f.glb', partName: 'garment-hair', multiBone: true },
    { id: 'classic_bun', label: 'Classic Updo', gender: 'woman', donorPath: 'models/person.elder.f.glb', partName: 'garment-hair', fitPad: [1.03, 1.03, 1.03] },
    { id: 'frontier_tuck', label: 'Frontier Low Bun', gender: 'woman', donorPath: 'models/person.woman.glb', partName: 'garment-hair', fitPad: [1.04, 1.03, 1.04] },
    { id: 'short_pixie', label: 'Short Crop', gender: 'woman', donorPath: 'models/person.man.glb', partName: 'garment-hair', fitPad: [1.03, 1.02, 1.03] },
  ],
};

export function defaultHairstyleFor(gender: CharacterGender): HairstyleId {
  return gender === 'man' ? 'side_part' : 'modern_bob';
}

export function isValidHairstyleFor(gender: CharacterGender, id: HairstyleId): boolean {
  return HAIRSTYLES[gender].some((h) => h.id === id);
}

export interface GarmentLayer {
  donorPath: string;
  partName: string;
  color?: string;
  /** Outward normal inflation in meters to guarantee zero skin/inner-layer poke-through. */
  inflate?: number;
  /** Head-only fit mode (aligned to cranium bounding box instead of full-body skeleton). */
  headFit?: { pad?: [number, number, number]; offset?: [number, number, number] };
}

export interface OutfitRecipe {
  label: string;
  /** True when wearing a hat/toque/cap that covers the crown -> hides `garment-hair` (CLAUDE.md Mistake Log). */
  hidesHair: boolean;
  /** Optional native garment layers kept from the base model itself (`garment-shirt`, `garment-trousers`, etc.). */
  nativeParts: { partName: string; color?: string }[];
  /** Donor Polyfork `-base` skinned garments retargeted onto the base skeleton. */
  donorParts: GarmentLayer[];
}

/**
 * Resolves the era × season × role × gender wardrobe recipe.
 * Every winter recipe hides `garment-hair` whenever a winter toque/hat is worn to eliminate
 * the hair-poking-through-beanie ("headband") defect.
 */
export function resolveOutfit(
  gender: CharacterGender,
  era: CharacterEra,
  season: CharacterSeason,
  role: CharacterRole,
): OutfitRecipe {
  const winter = season === 'winter';
  const fall = season === 'fall';
  const spring = season === 'spring';

  // --- Special Role: NWMP / RCMP ---
  if (role === 'rcmp') {
    if (winter) {
      return {
        label: 'NWMP Winter Patrol',
        hidesHair: true,
        nativeParts:
          gender === 'man'
            ? [
                { partName: 'garment-trousers', color: '#1c2438' },
                { partName: 'garment-boots', color: '#2e1d12' },
              ]
            : [
                { partName: 'garment-coat', color: '#2b2420' },
                { partName: 'garment-shirt', color: '#a3271f' },
                { partName: 'garment-trousers', color: '#1c2438' },
              ],
        donorParts: [
          ...(gender === 'man'
            ? [
                { donorPath: 'models/person.man.glb', partName: 'garment-tee', color: '#a3271f', inflate: 0.002 },
                { donorPath: BASE_WOMAN_URL, partName: 'garment-coat', color: '#2b2420', inflate: 0.01 },
              ]
            : [{ donorPath: BASE_MAN_URL, partName: 'garment-boots', color: '#2e1d12', inflate: 0.004 }]),
          { donorPath: 'models/person.settler.glb', partName: 'garment-neckerchief', color: '#a3271f', inflate: 0.009 },
          {
            donorPath: 'models/donor.beanie.glb',
            partName: 'garment-beanie',
            color: '#34261c',
            headFit: { pad: [1.08, 1.08, 1.08], offset: [0, 0.006, 0] },
          },
        ],
      };
    }
    return {
      label: 'NWMP Red Serge',
      hidesHair: true,
      nativeParts:
        gender === 'man'
          ? [
              { partName: 'garment-trousers', color: '#1c2438' },
              { partName: 'garment-boots', color: '#332014' },
            ]
          : [
              { partName: 'garment-shirt', color: '#a3271f' },
              { partName: 'garment-trousers', color: '#1c2438' },
            ],
      donorParts: [
        ...(gender === 'man'
          ? [{ donorPath: 'models/person.man.glb', partName: 'garment-tee', color: '#a3271f', inflate: 0.002 }]
          : [{ donorPath: BASE_MAN_URL, partName: 'garment-boots', color: '#332014', inflate: 0.004 }]),
        { donorPath: 'models/person.man.glb', partName: 'garment-jacket', color: '#a3271f', inflate: 0.008 },
        { donorPath: 'models/person.settler.glb', partName: 'garment-neckerchief', color: '#1c2438', inflate: 0.008 },
        {
          donorPath: 'models/person.settler.glb',
          partName: 'garment-hat',
          color: '#8a6842',
          headFit: { pad: [1.06, 1.04, 1.06], offset: [0, 0.012, 0] },
        },
      ],
    };
  }

  // --- Special Role: Railway Official (CPR 1883) ---
  if (role === 'railway_official') {
    const capLayer: GarmentLayer = {
      donorPath: 'models/person.elder.glb',
      partName: 'garment-cap',
      color: '#1b2640',
      headFit: { pad: [1.06, 1.05, 1.06], offset: [0, 0.008, 0.004] },
    };
    if (winter) {
      return {
        label: 'CPR Winter Official',
        hidesHair: true,
        nativeParts:
          gender === 'man'
            ? [
                { partName: 'garment-trousers', color: '#1d273f' },
                { partName: 'garment-boots', color: '#1c1816' },
              ]
            : [
                { partName: 'garment-coat', color: '#1c2640' },
                { partName: 'garment-shirt', color: '#ece5d6' },
                { partName: 'garment-trousers', color: '#1d273f' },
              ],
        donorParts: [
          ...(gender === 'man'
            ? [
                { donorPath: 'models/person.man.glb', partName: 'garment-tee', color: '#ece5d6', inflate: 0.002 },
                { donorPath: BASE_WOMAN_URL, partName: 'garment-coat', color: '#1c2640', inflate: 0.01 },
              ]
            : [{ donorPath: BASE_MAN_URL, partName: 'garment-boots', color: '#1c1816', inflate: 0.004 }]),
          { donorPath: 'models/person.settler.glb', partName: 'garment-neckerchief', color: '#8f2c26', inflate: 0.009 },
          capLayer,
        ],
      };
    }
    return {
      label: 'CPR Station Official',
      hidesHair: true,
      nativeParts:
        gender === 'man'
          ? []
          : [
              { partName: 'garment-shirt', color: '#ece5d6' },
              { partName: 'garment-trousers', color: '#1d273f' },
              { partName: 'garment-shoes', color: '#1c1816' },
            ],
      donorParts: [
        ...(gender === 'man'
          ? [
              { donorPath: 'models/person.man.glb', partName: 'garment-tee', color: '#ece5d6', inflate: 0.002 },
              { donorPath: 'models/person.man.glb', partName: 'garment-jeans', color: '#1d273f', inflate: 0.004 },
              { donorPath: 'models/person.man.glb', partName: 'garment-shoes', color: '#1c1816', inflate: 0.004 },
            ]
          : []),
        { donorPath: 'models/person.man.glb', partName: 'garment-jacket', color: '#1f2c48', inflate: 0.008 },
        capLayer,
      ],
    };
  }

  // --- Fort Era (1875–1882) Citizen ---
  if (era === 'fort') {
    if (gender === 'man') {
      if (winter) {
        return {
          label: '1875 Fort Winter',
          hidesHair: true,
          nativeParts: [
            { partName: 'garment-trousers', color: '#3b3732' },
            { partName: 'garment-boots', color: '#3b2618' },
          ],
          donorParts: [
            { donorPath: 'models/person.man.glb', partName: 'garment-tee', color: '#c8b89a', inflate: 0.002 },
            { donorPath: BASE_WOMAN_URL, partName: 'garment-coat', color: '#4c3829', inflate: 0.01 },
            { donorPath: 'models/person.settler.glb', partName: 'garment-neckerchief', color: '#8c2f27', inflate: 0.009 },
            {
              donorPath: 'models/donor.beanie.glb',
              partName: 'garment-beanie',
              color: '#9c3226',
              headFit: { pad: [1.08, 1.08, 1.08], offset: [0, 0.006, 0] },
            },
          ],
        };
      }
      const shirtColor = spring ? '#ddd2bc' : fall ? '#c9a67a' : '#e4dac4';
      const vestColor = spring ? '#525f4d' : fall ? '#6f4228' : '#6b4c34';
      const trouserColor = fall ? '#42382f' : '#4d5863';
      return {
        label: fall ? '1875 Fort Autumn' : spring ? '1875 Fort Spring' : '1875 Fort Summer',
        hidesHair: false,
        nativeParts: [
          { partName: 'garment-shirt', color: shirtColor },
          { partName: 'garment-gilet', color: vestColor },
          { partName: 'garment-trousers', color: trouserColor },
          { partName: 'garment-boots', color: '#4a311f' },
        ],
        donorParts: fall
          ? [{ donorPath: 'models/person.settler.glb', partName: 'garment-neckerchief', color: '#8a3e2b', inflate: 0.009 }]
          : [],
      };
    }

    // Fort Era Woman
    if (winter) {
      return {
        label: '1875 Fort Winter',
        hidesHair: true,
        nativeParts: [
          { partName: 'garment-coat', color: '#3e5344' },
          { partName: 'garment-shirt', color: '#e6dcc8' },
          { partName: 'garment-trousers', color: '#38322e' },
        ],
        donorParts: [
          { donorPath: BASE_MAN_URL, partName: 'garment-boots', color: '#3c2618', inflate: 0.005 },
          { donorPath: 'models/person.settler.glb', partName: 'garment-neckerchief', color: '#9c342b', inflate: 0.01 },
          {
            donorPath: 'models/donor.beanie.glb',
            partName: 'garment-beanie',
            color: '#9e362c',
            headFit: { pad: [1.08, 1.08, 1.08], offset: [0, 0.006, 0] },
          },
        ],
      };
    }
    const dressColor = spring ? '#5c7288' : fall ? '#7c4835' : '#4f6e5c';
    return {
      label: fall ? '1875 Fort Autumn' : spring ? '1875 Fort Spring' : '1875 Fort Summer',
      hidesHair: false,
      nativeParts: [{ partName: 'garment-shoes', color: '#3b261a' }],
      donorParts: [
        { donorPath: 'models/person.woman.glb', partName: 'garment-dress', color: dressColor, inflate: 0.006 },
        { donorPath: 'models/person.woman.glb', partName: 'garment-apron', color: '#ede5d5', inflate: 0.011 },
        { donorPath: 'models/person.woman.glb', partName: 'garment-stockings', color: '#3b3430', inflate: 0.003 },
        ...(fall ? [{ donorPath: 'models/person.settler.glb', partName: 'garment-neckerchief', color: '#945338', inflate: 0.008 }] : []),
      ],
    };
  }

  // --- Railway & Town Era (1883–1893) Citizen ---
  if (gender === 'man') {
    if (winter) {
      return {
        label: '1883 Railway Winter',
        hidesHair: true,
        nativeParts: [
          { partName: 'garment-trousers', color: '#2b2d34' },
          { partName: 'garment-boots', color: '#221b17' },
        ],
        donorParts: [
          { donorPath: 'models/person.man.glb', partName: 'garment-tee', color: '#ece5d6', inflate: 0.002 },
          { donorPath: BASE_WOMAN_URL, partName: 'garment-coat', color: '#283142', inflate: 0.01 },
          { donorPath: 'models/person.settler.glb', partName: 'garment-neckerchief', color: '#7a2b2b', inflate: 0.009 },
          {
            donorPath: 'models/person.elder.glb',
            partName: 'garment-cap',
            color: '#34302c',
            headFit: { pad: [1.06, 1.05, 1.06], offset: [0, 0.008, 0.004] },
          },
        ],
      };
    }
    const jacketColor = spring ? '#465266' : fall ? '#544134' : '#3d3936';
    return {
      label: fall ? '1883 Town Autumn' : spring ? '1883 Town Spring' : '1883 Town Summer',
      hidesHair: false,
      nativeParts: [],
      donorParts: [
        { donorPath: 'models/person.man.glb', partName: 'garment-tee', color: '#eee8da', inflate: 0.002 },
        { donorPath: 'models/person.man.glb', partName: 'garment-jacket', color: jacketColor, inflate: 0.008 },
        { donorPath: 'models/person.man.glb', partName: 'garment-jeans', color: '#2f2d2b', inflate: 0.004 },
        { donorPath: 'models/person.man.glb', partName: 'garment-shoes', color: '#241c18', inflate: 0.004 },
      ],
    };
  }

  // Railway Era Woman
  if (winter) {
    return {
      label: '1883 Railway Winter',
      hidesHair: true,
      nativeParts: [
        { partName: 'garment-coat', color: '#612d38' },
        { partName: 'garment-shirt', color: '#efe8da' },
        { partName: 'garment-trousers', color: '#2c292c' },
      ],
      donorParts: [
        { donorPath: BASE_MAN_URL, partName: 'garment-boots', color: '#261b16', inflate: 0.005 },
        { donorPath: 'models/person.settler.glb', partName: 'garment-neckerchief', color: '#d8ccb4', inflate: 0.01 },
        {
          donorPath: 'models/person.elder.f.glb',
          partName: 'garment-hat',
          color: '#3c252b',
          headFit: { pad: [1.05, 1.04, 1.05], offset: [0, 0.008, 0] },
        },
      ],
    };
  }
  const cardiganColor = spring ? '#586c7a' : fall ? '#6a3c44' : '#4a5a4e';
  return {
    label: fall ? '1883 Town Autumn' : spring ? '1883 Town Spring' : '1883 Town Summer',
    hidesHair: false,
    nativeParts: [
      { partName: 'garment-shirt', color: '#f2ebdc' },
      { partName: 'garment-trousers', color: '#3b373a' },
      { partName: 'garment-shoes', color: '#2c201b' },
    ],
    donorParts: [{ donorPath: 'models/person.elder.f.glb', partName: 'garment-cardigan', color: cardiganColor, inflate: 0.009 }],
  };
}

// --- GLB Loading & Geometry Analysis Cache -------------------------------------------------------

const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

interface LoadedDonor {
  scene: THREE.Group;
  clips: THREE.AnimationClip[];
  /** World-space rest-pose matrices of every bone by bone name. */
  boneWorld: Map<string, THREE.Matrix4>;
  /** Bounding box of the `body` head cranium vertices in `Head`-bone local space (meters). */
  headBox: THREE.Box3;
  /** Accurate standing rest-pose bounding box of the full character (dequantized, meters, excluding hand props). */
  restBox: THREE.Box3;
  /** Average radial distance of `body` vertices around each bone (meters) for proportion scaling. */
  boneRadius: Map<string, number>;
}

const donorCache = new Map<string, Promise<LoadedDonor>>();

function assetUrl(relPath: string): string {
  const base = import.meta.env?.BASE_URL ?? '/';
  return `${base}${relPath.replace(/^\/+/, '')}`;
}

function skinVertexAtRest(
  mesh: THREE.SkinnedMesh,
  index: number,
  posAttr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  siAttr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  swAttr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  skinMats: THREE.Matrix4[],
  out: THREE.Vector3,
): THREE.Vector3 {
  const rest = _tmpV1.set(posAttr.getX(index), posAttr.getY(index), posAttr.getZ(index)).applyMatrix4(mesh.bindMatrix);
  out.set(0, 0, 0);
  let total = 0;
  for (let k = 0; k < 4; k++) {
    const w = swAttr.getComponent(index, k);
    const bi = Math.round(siAttr.getComponent(index, k));
    if (w > 0 && skinMats[bi]) {
      out.addScaledVector(_tmpV2.copy(rest).applyMatrix4(skinMats[bi]), w);
      total += w;
    }
  }
  if (total > 0) out.multiplyScalar(1 / total);
  else out.copy(rest).applyMatrix4(mesh.matrixWorld);
  return out;
}

const _tmpV1 = new THREE.Vector3();
const _tmpV2 = new THREE.Vector3();
const _tmpV3 = new THREE.Vector3();

function computeSkinMats(mesh: THREE.SkinnedMesh): THREE.Matrix4[] {
  const { bones, boneInverses } = mesh.skeleton;
  return bones.map((b, i) => (boneInverses[i] ? b.matrixWorld.clone().multiply(boneInverses[i]) : b.matrixWorld.clone()));
}

function measureDonorAnatomy(root: THREE.Group): {
  boneWorld: Map<string, THREE.Matrix4>;
  headBox: THREE.Box3;
  restBox: THREE.Box3;
  boneRadius: Map<string, number>;
} {
  root.updateMatrixWorld(true);
  const boneWorld = new Map<string, THREE.Matrix4>();
  root.traverse((o) => {
    if ((o as THREE.Bone).isBone) boneWorld.set(o.name, o.matrixWorld.clone());
  });

  const headBox = new THREE.Box3();
  const restBox = new THREE.Box3();
  const radiusSum = new Map<string, number>();
  const radiusCount = new Map<string, number>();

  // Measure full dequantized rest-pose standing bounds across body + garments (excluding handheld tools)
  const worldPos = new THREE.Vector3();
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh || m.name.startsWith('attach-')) return;
    const skinMats = computeSkinMats(m);
    const pos = m.geometry.attributes.position;
    const si = m.geometry.attributes.skinIndex;
    const sw = m.geometry.attributes.skinWeight;
    for (let i = 0; i < pos.count; i++) {
      skinVertexAtRest(m, i, pos, si, sw, skinMats, worldPos);
      restBox.expandByPoint(worldPos);
    }
  });

  const body = root.getObjectByName('body') as THREE.SkinnedMesh | undefined;
  const headWorld = boneWorld.get('Head');
  if (body?.isSkinnedMesh && headWorld) {
    const headInv = headWorld.clone().invert();
    const skinMats = computeSkinMats(body);
    const pos = body.geometry.attributes.position;
    const si = body.geometry.attributes.skinIndex;
    const sw = body.geometry.attributes.skinWeight;
    const bones = body.skeleton.bones;
    const headIdx = bones.findIndex((b) => b.name === 'Head');
    const boneOrigins = bones.map((b) => new THREE.Vector3().setFromMatrixPosition(b.matrixWorld));

    for (let i = 0; i < pos.count; i++) {
      skinVertexAtRest(body, i, pos, si, sw, skinMats, worldPos);
      let bestK = 0;
      let bestW = 0;
      let headW = 0;
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k);
        const bi = Math.round(si.getComponent(i, k));
        if (bi === headIdx) headW += w;
        if (w > bestW) {
          bestW = w;
          bestK = bi;
        }
      }
      if (headW > 0.5) {
        headBox.expandByPoint(_tmpV3.copy(worldPos).applyMatrix4(headInv));
      }
      if (bestW > 0.4 && bones[bestK]) {
        const bName = bones[bestK].name;
        const d = Math.hypot(worldPos.x - boneOrigins[bestK].x, worldPos.z - boneOrigins[bestK].z);
        radiusSum.set(bName, (radiusSum.get(bName) ?? 0) + d);
        radiusCount.set(bName, (radiusCount.get(bName) ?? 0) + 1);
      }
    }
  }
  if (headBox.isEmpty()) {
    headBox.set(new THREE.Vector3(-0.095, -0.02, -0.09), new THREE.Vector3(0.095, 0.21, 0.12));
  }
  if (restBox.isEmpty()) {
    restBox.set(new THREE.Vector3(-0.3, 0, -0.2), new THREE.Vector3(0.3, 1.75, 0.2));
  }
  const boneRadius = new Map<string, number>();
  for (const [k, sum] of radiusSum) {
    boneRadius.set(k, sum / Math.max(1, radiusCount.get(k) ?? 1));
  }
  return { boneWorld, headBox, restBox, boneRadius };
}

function loadDonor(relPath: string): Promise<LoadedDonor> {
  let p = donorCache.get(relPath);
  if (!p) {
    p = gltfLoader.loadAsync(assetUrl(relPath)).then((gltf) => {
      const { boneWorld, headBox, restBox, boneRadius } = measureDonorAnatomy(gltf.scene);
      return { scene: gltf.scene, clips: gltf.animations, boneWorld, headBox, restBox, boneRadius };
    });
    donorCache.set(relPath, p);
  }
  return p;
}

// --- Facial Vertex Classification, Ethnicity Recoloring & GPU Morph Targets ----------------------

type FaceRegion = 'skin' | 'skinShadow' | 'lipUpper' | 'lipLine' | 'lipLower' | 'brow' | 'scalp' | 'eyeDark' | 'sclera';

interface BodyFaceMeta {
  regions: FaceRegion[];
  /** Base linear RGB colors per vertex (preserved for neutral regions like eyes). */
  baseColors: Float32Array;
  /** Expression morph target names in morphAttributes.position order. */
  morphNames: (Exclude<FacialExpression, 'neutral'> | 'blink')[];
}

const MORPH_ORDER: (Exclude<FacialExpression, 'neutral'> | 'blink')[] = [
  'happy',
  'laugh',
  'surprised',
  'sad',
  'angry',
  'blink',
];

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Classifies every vertex of `base.man` / `base.woman` `body` into semantic face/skin regions
 * and builds GPU morph targets for 6 facial expressions + blink directly in `body`'s bind space.
 */
function buildBodyFaceMeta(body: THREE.SkinnedMesh, headWorld: THREE.Matrix4): BodyFaceMeta {
  const geom = body.geometry;
  const pos = geom.attributes.position as THREE.BufferAttribute;
  const col = geom.attributes.color as THREE.BufferAttribute;
  const si = geom.attributes.skinIndex as THREE.BufferAttribute;
  const sw = geom.attributes.skinWeight as THREE.BufferAttribute;
  const n = pos.count;

  const skinMats = computeSkinMats(body);
  const headInv = headWorld.clone().invert();
  const headIdx = body.skeleton.bones.findIndex((b) => b.name === 'Head');

  // 1. Dequantize every vertex into rest-pose world space & Head-local meters
  const headLocal = new Float32Array(n * 3);
  const headWeights = new Float32Array(n);
  const baseColors = new Float32Array(n * 3);
  const skinRestMats: THREE.Matrix4[] = new Array(n);

  // Measure dominant skin color (most frequent color in head)
  const colorHist = new Map<string, { count: number; r: number; g: number; b: number }>();
  const worldPos = new THREE.Vector3();

  for (let i = 0; i < n; i++) {
    const r = col ? col.getX(i) : 0.8;
    const g = col ? col.getY(i) : 0.6;
    const b = col ? col.getZ(i) : 0.45;
    baseColors[i * 3] = r;
    baseColors[i * 3 + 1] = g;
    baseColors[i * 3 + 2] = b;

    // Build blended rest-pose skin matrix for this vertex (to invert world deltas back to raw bind space)
    const m = new THREE.Matrix4();
    const me = m.elements;
    me.fill(0);
    let totalW = 0;
    let hw = 0;
    for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(i, k);
      const bi = Math.round(si.getComponent(i, k));
      if (bi === headIdx) hw += w;
      if (w > 0 && skinMats[bi]) {
        const sm = skinMats[bi].elements;
        for (let e = 0; e < 16; e++) me[e] += sm[e] * w;
        totalW += w;
      }
    }
    if (totalW > 0 && Math.abs(totalW - 1) > 1e-4) {
      for (let e = 0; e < 16; e++) me[e] /= totalW;
    } else if (totalW === 0) {
      m.copy(body.matrixWorld);
    }
    m.multiply(body.bindMatrix);
    skinRestMats[i] = m;
    headWeights[i] = hw;

    worldPos.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(m);
    const hl = _tmpV3.copy(worldPos).applyMatrix4(headInv);
    headLocal[i * 3] = hl.x;
    headLocal[i * 3 + 1] = hl.y;
    headLocal[i * 3 + 2] = hl.z;

    if (hw > 0.5) {
      const key = `${Math.round(r * 25)},${Math.round(g * 25)},${Math.round(b * 25)}`;
      const entry = colorHist.get(key) ?? { count: 0, r, g, b };
      entry.count++;
      colorHist.set(key, entry);
    }
  }

  let skinRef = { r: 0.8, g: 0.55, b: 0.4 };
  let maxCount = 0;
  for (const e of colorHist.values()) {
    if (e.count > maxCount) {
      maxCount = e.count;
      skinRef = { r: e.r, g: e.g, b: e.b };
    }
  }
  const skinLum = 0.299 * skinRef.r + 0.587 * skinRef.g + 0.114 * skinRef.b;

  // 2. Measure Head vertical span to separate upper face (brows/eyes) from lower face (mouth/lips)
  let hMinY = Infinity;
  let hMaxY = -Infinity;
  for (let i = 0; i < n; i++) {
    if (headWeights[i] > 0.5) {
      const y = headLocal[i * 3 + 1];
      if (y < hMinY) hMinY = y;
      if (y > hMaxY) hMaxY = y;
    }
  }
  const hSpan = Math.max(0.18, hMaxY - hMinY);

  // 3. Classify every vertex semantically (calibrated against both base.man and base.woman)
  const regions: FaceRegion[] = new Array(n);
  let eyeYSum = 0;
  let eyeCount = 0;
  let eyeXMax = 0;
  let browYSum = 0;
  let browCount = 0;
  let browXMax = 0;
  let mouthYSum = 0;
  let mouthCount = 0;
  let mouthXMax = 0;

  for (let i = 0; i < n; i++) {
    const r = baseColors[i * 3];
    const g = baseColors[i * 3 + 1];
    const b = baseColors[i * 3 + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const dr = Math.abs(r - skinRef.r) + Math.abs(g - skinRef.g) + Math.abs(b - skinRef.b);

    if (headWeights[i] <= 0.5) {
      regions[i] = dr < 0.25 ? 'skin' : 'skinShadow';
      continue;
    }

    const x = headLocal[i * 3];
    const y = headLocal[i * 3 + 1];
    const z = headLocal[i * 3 + 2];
    const yNorm = (y - hMinY) / hSpan; // 0 = chin/neck, ~0.34 = mouth, ~0.62 = eyes, ~0.70 = brows, 1 = crown

    if (dr < 0.14) {
      regions[i] = 'skin';
    } else if (z < 0.02 && yNorm > 0.12 && lum < skinLum * 0.55) {
      // Back-of-head hair scalp shadow (woman) or dark hair root
      regions[i] = 'scalp';
    } else if (z < 0.0 && Math.abs(x) > 0.065) {
      // Inner ear shadow
      regions[i] = 'skinShadow';
    } else if (z > 0.04 && yNorm >= 0.2 && yNorm <= 0.48 && Math.abs(x) < 0.055) {
      // Mouth / lips region
      if (lum < 0.18) regions[i] = 'lipLine';
      else if (yNorm > 0.34) regions[i] = 'lipUpper';
      else regions[i] = 'lipLower';
      mouthYSum += y;
      mouthCount++;
      mouthXMax = Math.max(mouthXMax, Math.abs(x));
    } else if (z > 0.03 && yNorm >= 0.48 && yNorm <= 0.85 && Math.abs(x) < 0.082) {
      // Eye & eyebrow region
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      if (lum < 0.09 && yNorm < 0.72) {
        regions[i] = 'eyeDark';
        eyeYSum += y;
        eyeCount++;
        eyeXMax = Math.max(eyeXMax, Math.abs(x));
      } else if (lum > skinLum * 0.68 && chroma < 0.22 && yNorm < 0.7) {
        regions[i] = 'sclera';
        eyeYSum += y;
        eyeCount++;
        eyeXMax = Math.max(eyeXMax, Math.abs(x));
      } else if (lum < skinLum * 0.55 && yNorm >= 0.6) {
        regions[i] = 'brow';
        browYSum += y;
        browCount++;
        browXMax = Math.max(browXMax, Math.abs(x));
      } else if (lum < skinLum * 0.92 && yNorm < 0.7) {
        regions[i] = 'skinShadow';
        eyeYSum += y;
        eyeCount++;
        eyeXMax = Math.max(eyeXMax, Math.abs(x));
      } else {
        regions[i] = 'skin';
      }
    } else {
      regions[i] = lum < skinLum * 0.72 ? 'skinShadow' : 'skin';
    }
  }

  // Fallback anchors if any cluster had few verts
  const eyeY = eyeCount > 0 ? eyeYSum / eyeCount : hMinY + hSpan * 0.6;
  const browY = browCount > 0 ? browYSum / browCount : eyeY + 0.022;
  const mouthY = mouthCount > 0 ? mouthYSum / mouthCount : hMinY + hSpan * 0.33;
  const mouthW = Math.max(0.03, mouthXMax || 0.036);
  const browW = Math.max(0.055, browXMax || 0.065);
  const eyeW = Math.max(0.045, eyeXMax || 0.052);

  // 4. Build GPU Morph Targets (relative deltas transformed back into `body`'s bind space!)
  const headLinear3 = new THREE.Matrix3().setFromMatrix4(headWorld);
  const invSkinLin = new THREE.Matrix3();
  const deltaLocal = new THREE.Vector3();
  const deltaWorld = new THREE.Vector3();
  const deltaRaw = new THREE.Vector3();

  const morphBuffers = MORPH_ORDER.map(() => new Float32Array(n * 3));

  for (let i = 0; i < n; i++) {
    if (headWeights[i] <= 0.25) continue;
    const x = headLocal[i * 3];
    const y = headLocal[i * 3 + 1];
    const z = headLocal[i * 3 + 2];
    if (z < 0.025) continue; // Only deform the front face

    const ax = Math.abs(x);
    const sx = x >= 0 ? 1 : -1;
    const hw = headWeights[i];

    // Smooth spatial weights around each facial feature (in meters)
    const mouthCore =
      smoothstep(mouthW + 0.022, mouthW * 0.45, ax) *
      smoothstep(0.026, 0.004, Math.abs(y - mouthY)) *
      smoothstep(0.04, 0.085, z);
    const mouthCorner =
      smoothstep(mouthW * 0.25, mouthW * 0.92, ax) *
      smoothstep(mouthW + 0.022, mouthW * 0.85, ax) *
      smoothstep(0.022, 0.003, Math.abs(y - mouthY)) *
      smoothstep(0.04, 0.08, z);
    const lowerLip =
      mouthCore * smoothstep(mouthY + 0.002, mouthY - 0.007, y);
    const upperLip =
      mouthCore * smoothstep(mouthY - 0.002, mouthY + 0.006, y);

    const browMask =
      smoothstep(browW + 0.018, browW * 0.4, ax) *
      smoothstep(0.022, 0.005, Math.abs(y - browY)) *
      smoothstep(0.03, 0.06, z);
    const innerBrow = browMask * smoothstep(browW * 0.72, browW * 0.16, ax);
    const midBrow = browMask * smoothstep(0.005, browW * 0.45, ax) * smoothstep(browW + 0.012, browW * 0.55, ax);
    const outerBrow = browMask * smoothstep(browW * 0.45, browW * 0.95, ax);

    const eyeMask =
      smoothstep(eyeW + 0.014, eyeW * 0.35, ax) *
      smoothstep(0.015, 0.002, Math.abs(y - eyeY)) *
      smoothstep(0.035, 0.06, z);
    const upperEye = eyeMask * smoothstep(eyeY - 0.003, eyeY + 0.005, y);
    const lowerEye = eyeMask * smoothstep(eyeY + 0.003, eyeY - 0.006, y);
    const cheekSmile =
      smoothstep(0.015, 0.045, ax) *
      smoothstep(0.085, 0.055, ax) *
      smoothstep(0.022, 0.004, Math.abs(y - (eyeY - 0.015))) *
      smoothstep(0.04, 0.08, z);

    // Inverse of this vertex's linear skin matrix (world delta -> raw bind-space delta)
    invSkinLin.setFromMatrix4(skinRestMats[i]).invert();

    for (let mIdx = 0; mIdx < MORPH_ORDER.length; mIdx++) {
      const expr = MORPH_ORDER[mIdx];
      deltaLocal.set(0, 0, 0);

      switch (expr) {
        case 'happy':
          deltaLocal.x += sx * 0.0045 * mouthCorner;
          deltaLocal.y += 0.011 * mouthCorner + 0.0018 * upperLip + 0.0035 * cheekSmile + 0.0025 * lowerEye + 0.0035 * browMask;
          deltaLocal.z += -0.003 * mouthCorner + 0.002 * cheekSmile;
          break;
        case 'laugh':
          deltaLocal.x += sx * 0.0075 * mouthCorner;
          deltaLocal.y +=
            0.015 * mouthCorner +
            0.004 * upperLip -
            0.011 * lowerLip +
            0.005 * lowerEye -
            0.0035 * upperEye +
            0.005 * cheekSmile +
            0.006 * browMask;
          deltaLocal.z += -0.004 * mouthCorner - 0.002 * lowerLip;
          break;
        case 'surprised':
          deltaLocal.x += -sx * 0.0065 * mouthCorner;
          deltaLocal.y +=
            0.012 * midBrow +
            0.009 * innerBrow +
            0.006 * outerBrow +
            0.0045 * upperEye -
            0.003 * lowerEye +
            0.003 * upperLip -
            0.013 * lowerLip;
          deltaLocal.z += 0.002 * lowerLip;
          break;
        case 'sad':
          deltaLocal.y +=
            -0.01 * mouthCorner +
            0.0015 * upperLip +
            0.009 * innerBrow -
            0.007 * outerBrow -
            0.002 * upperEye;
          deltaLocal.x += -sx * 0.0025 * innerBrow;
          break;
        case 'angry':
          deltaLocal.y +=
            -0.012 * innerBrow +
            0.004 * outerBrow -
            0.005 * upperEye +
            0.002 * lowerEye -
            0.0065 * mouthCorner;
          deltaLocal.x += -sx * 0.0045 * innerBrow - sx * 0.002 * mouthCorner;
          deltaLocal.z += -0.003 * mouthCore;
          break;
        case 'blink': {
          const targetY = eyeY - 0.003;
          const pull = (targetY - y) * 0.88;
          deltaLocal.y += pull * upperEye + (targetY - y) * 0.35 * lowerEye;
          break;
        }
      }

      if (deltaLocal.lengthSq() > 1e-10) {
        deltaLocal.multiplyScalar(hw);
        deltaWorld.copy(deltaLocal).applyMatrix3(headLinear3);
        deltaRaw.copy(deltaWorld).applyMatrix3(invSkinLin);
        morphBuffers[mIdx][i * 3] = deltaRaw.x;
        morphBuffers[mIdx][i * 3 + 1] = deltaRaw.y;
        morphBuffers[mIdx][i * 3 + 2] = deltaRaw.z;
      }
    }
  }

  geom.morphTargetsRelative = true;
  geom.morphAttributes.position = morphBuffers.map((arr) => new THREE.BufferAttribute(arr, 3));
  body.updateMorphTargets();

  return { regions, baseColors, morphNames: MORPH_ORDER };
}

const _c = new THREE.Color();

/** Applies Ethnicity skin/lip harmony and Hair Color brow/scalp tint to `body`'s vertex color attribute. */
export function applyBodyPalette(
  body: THREE.SkinnedMesh,
  meta: BodyFaceMeta,
  ethnicity: EthnicityId,
  hairColor: HairColorId,
): void {
  const preset = ETHNICITY_PRESETS[ethnicity];
  const hairHex = HAIR_COLORS[hairColor].hex;
  const n = meta.regions.length;
  // Always use a Float32 color attribute so glTF Uint8/Uint16 normalized color attributes never truncate writes
  let colAttr = body.geometry.attributes.color as THREE.BufferAttribute | undefined;
  if (!colAttr || !(colAttr.array instanceof Float32Array) || colAttr.itemSize !== 3) {
    colAttr = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    body.geometry.setAttribute('color', colAttr);
  }

  const skin = new THREE.Color(preset.skin);
  const shadow = new THREE.Color(preset.skinShadow);
  const lipUp = new THREE.Color(preset.lipUpper);
  const lipLn = new THREE.Color(preset.lipLine);
  const lipLo = new THREE.Color(preset.lipLower);
  const brow = new THREE.Color(hairHex).multiplyScalar(0.88);
  const scalp = new THREE.Color(hairHex);

  for (let i = 0; i < n; i++) {
    switch (meta.regions[i]) {
      case 'skin':
        colAttr.setXYZ(i, skin.r, skin.g, skin.b);
        break;
      case 'skinShadow':
        colAttr.setXYZ(i, shadow.r, shadow.g, shadow.b);
        break;
      case 'lipUpper':
        colAttr.setXYZ(i, lipUp.r, lipUp.g, lipUp.b);
        break;
      case 'lipLine':
        colAttr.setXYZ(i, lipLn.r, lipLn.g, lipLn.b);
        break;
      case 'lipLower':
        colAttr.setXYZ(i, lipLo.r, lipLo.g, lipLo.b);
        break;
      case 'brow':
        colAttr.setXYZ(i, brow.r, brow.g, brow.b);
        break;
      case 'scalp':
        colAttr.setXYZ(i, scalp.r, scalp.g, scalp.b);
        break;
      case 'eyeDark':
      case 'sclera':
        colAttr.setXYZ(i, meta.baseColors[i * 3], meta.baseColors[i * 3 + 1], meta.baseColors[i * 3 + 2]);
        break;
    }
  }
  colAttr.needsUpdate = true;
}

export function applyFacialExpression(
  body: THREE.SkinnedMesh,
  expression: FacialExpression,
  blinkWeight = 0,
): void {
  const infl = body.morphTargetInfluences;
  if (!infl) return;
  for (let i = 0; i < MORPH_ORDER.length; i++) {
    const name = MORPH_ORDER[i];
    if (name === 'blink') infl[i] = Math.max(0, Math.min(1, blinkWeight));
    else infl[i] = name === expression ? 1 : 0;
  }
}

// --- 22-Bone Garment Retargeting & Head-Cranium Fitting ------------------------------------------

const _m4 = new THREE.Matrix4();

/**
 * Transfers any Polyfork `-base` SkinnedMesh garment from `donor` onto `target` (`base.man` / `base.woman`),
 * mapping every vertex through matching bone frames (with body proportion scaling or head-cranium fitting)
 * and binding directly to `target`'s live 22-bone skeleton so `Idle` / `Walk` / `Run` clips animate cleanly.
 */
function retargetSkinnedGarment(
  donor: LoadedDonor,
  partName: string,
  targetSkeleton: THREE.Skeleton,
  targetBoneWorld: Map<string, THREE.Matrix4>,
  targetHeadBox: THREE.Box3,
  targetBoneRadius: Map<string, number>,
  options: {
    color?: string;
    inflate?: number;
    headFit?: { pad?: [number, number, number]; offset?: [number, number, number] };
  } = {},
): THREE.SkinnedMesh | null {
  const srcMesh = donor.scene.getObjectByName(partName) as THREE.SkinnedMesh | undefined;
  if (!srcMesh?.isSkinnedMesh) return null;

  const srcGeom = srcMesh.geometry;
  const posAttr = srcGeom.attributes.position as THREE.BufferAttribute;
  const siAttr = srcGeom.attributes.skinIndex as THREE.BufferAttribute;
  const swAttr = srcGeom.attributes.skinWeight as THREE.BufferAttribute;
  const colAttr = srcGeom.attributes.color as THREE.BufferAttribute | undefined;
  const n = posAttr.count;

  const donorBones = srcMesh.skeleton.bones;
  const donorSkinMats = computeSkinMats(srcMesh);

  // Map donor bone index -> target bone index by name
  const targetBoneIndexByName = new Map<string, number>();
  targetSkeleton.bones.forEach((b, idx) => targetBoneIndexByName.set(b.name, idx));
  const headTargetIdx = targetBoneIndexByName.get('Head') ?? 5;

  // Compute clean inverse bind matrices for target rest pose
  const cleanInverses = targetSkeleton.bones.map((b) => {
    const bw = targetBoneWorld.get(b.name);
    return bw ? bw.clone().invert() : b.matrixWorld.clone().invert();
  });

  // Precompute per-bone transfer matrices: donorWorld -> targetWorld
  const donorHeadWorld = donor.boneWorld.get('Head');
  const targetHeadWorld = targetBoneWorld.get('Head');
  const donorHeadInv = donorHeadWorld?.clone().invert();

  const dCenter = donor.headBox.getCenter(new THREE.Vector3());
  const dSize = donor.headBox.getSize(new THREE.Vector3());
  const tCenter = targetHeadBox.getCenter(new THREE.Vector3());
  const tSize = targetHeadBox.getSize(new THREE.Vector3());
  const pad = options.headFit?.pad ?? [1.02, 1.02, 1.02];
  const off = options.headFit?.offset ?? [0, 0, 0];

  const boneTransfers: THREE.Matrix4[] = donorBones.map((db) => {
    const dw = donor.boneWorld.get(db.name);
    const tw = targetBoneWorld.get(db.name);
    if (!dw || !tw) return new THREE.Matrix4();
    const dRad = donor.boneRadius.get(db.name) ?? 0;
    const tRad = targetBoneRadius.get(db.name) ?? 0;
    const radRatio = dRad > 0.015 && tRad > 0.015 ? Math.max(0.86, Math.min(1.22, tRad / dRad)) : 1;
    // Scale radially in bone-local X/Z (width/depth) while preserving bone-to-bone Y alignment
    const scaleM = new THREE.Matrix4().makeScale(radRatio, 1, radRatio);
    return tw.clone().multiply(scaleM).multiply(dw.clone().invert());
  });

  const outPos = new Float32Array(n * 3);
  const outIdx = new Uint16Array(n * 4);
  const outWts = new Float32Array(n * 4);
  const outCol = new Float32Array(n * 3);

  const worldDonor = new THREE.Vector3();
  const worldTarget = new THREE.Vector3();
  const vTmp = new THREE.Vector3();

  const overrideColor = options.color ? _c.set(options.color).clone() : null;
  const baseMat = (Array.isArray(srcMesh.material) ? srcMesh.material[0] : srcMesh.material) as THREE.MeshStandardMaterial;
  const matColor = baseMat?.color ?? new THREE.Color(1, 1, 1);

  for (let i = 0; i < n; i++) {
    skinVertexAtRest(srcMesh, i, posAttr, siAttr, swAttr, donorSkinMats, worldDonor);

    if (options.headFit && donorHeadInv && targetHeadWorld) {
      // Exact cranium bounding-box fit in Head bone local space
      vTmp.copy(worldDonor).applyMatrix4(donorHeadInv);
      vTmp.set(
        tCenter.x + ((vTmp.x - dCenter.x) * (tSize.x / Math.max(1e-4, dSize.x))) * pad[0] + off[0],
        tCenter.y + ((vTmp.y - dCenter.y) * (tSize.y / Math.max(1e-4, dSize.y))) * pad[1] + off[1],
        tCenter.z + ((vTmp.z - dCenter.z) * (tSize.z / Math.max(1e-4, dSize.z))) * pad[2] + off[2],
      );
      worldTarget.copy(vTmp).applyMatrix4(targetHeadWorld);
      outIdx.set([headTargetIdx, 0, 0, 0], i * 4);
      outWts.set([1, 0, 0, 0], i * 4);
    } else {
      worldTarget.set(0, 0, 0);
      let totalW = 0;
      const tIndices = [0, 0, 0, 0];
      const tWeights = [0, 0, 0, 0];
      for (let k = 0; k < 4; k++) {
        const w = swAttr.getComponent(i, k);
        const dBi = Math.round(siAttr.getComponent(i, k));
        if (w <= 0 || !donorBones[dBi]) continue;
        const tBi = targetBoneIndexByName.get(donorBones[dBi].name) ?? 0;
        tIndices[k] = tBi;
        tWeights[k] = w;
        worldTarget.addScaledVector(vTmp.copy(worldDonor).applyMatrix4(boneTransfers[dBi]), w);
        totalW += w;
      }
      if (totalW > 0) {
        worldTarget.multiplyScalar(1 / totalW);
        for (let k = 0; k < 4; k++) tWeights[k] /= totalW;
      } else {
        worldTarget.copy(worldDonor);
        tWeights[0] = 1;
      }
      outIdx.set(tIndices, i * 4);
      outWts.set(tWeights, i * 4);
    }

    outPos.set([worldTarget.x, worldTarget.y, worldTarget.z], i * 3);

    if (overrideColor) {
      // Preserve subtle Polyfork shading contrast (luminance variation in vertex color) when recoloring
      const vr = colAttr ? colAttr.getX(i) : 1;
      const vg = colAttr ? colAttr.getY(i) : 1;
      const vb = colAttr ? colAttr.getZ(i) : 1;
      const shade = colAttr ? Math.max(0.76, Math.min(1.14, 0.85 + 0.28 * (0.299 * vr + 0.587 * vg + 0.114 * vb))) : 1;
      outCol.set([overrideColor.r * shade, overrideColor.g * shade, overrideColor.b * shade], i * 3);
    } else {
      const vr = colAttr ? colAttr.getX(i) : 1;
      const vg = colAttr ? colAttr.getY(i) : 1;
      const vb = colAttr ? colAttr.getZ(i) : 1;
      outCol.set([vr * matColor.r, vg * matColor.g, vb * matColor.b], i * 3);
    }
  }

  const outGeom = new THREE.BufferGeometry();
  outGeom.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  outGeom.setAttribute('skinIndex', new THREE.BufferAttribute(outIdx, 4));
  outGeom.setAttribute('skinWeight', new THREE.BufferAttribute(outWts, 4));
  outGeom.setAttribute('color', new THREE.BufferAttribute(outCol, 3));
  if (srcGeom.index) outGeom.setIndex(srcGeom.index.clone());
  outGeom.computeVertexNormals();

  // Optional subtle outward inflate along smooth averaged normals (welded by position key so adjacent
  // seams never split apart into visible cracks, even on split-UV / split-color edges)
  if (options.inflate && options.inflate !== 0) {
    const normAttr = outGeom.attributes.normal as THREE.BufferAttribute;
    const pAttr = outGeom.attributes.position as THREE.BufferAttribute;
    const avgNorms = new Map<string, [number, number, number]>();
    for (let i = 0; i < n; i++) {
      const key = `${Math.round(pAttr.getX(i) * 2000)},${Math.round(pAttr.getY(i) * 2000)},${Math.round(pAttr.getZ(i) * 2000)}`;
      const acc = avgNorms.get(key) ?? [0, 0, 0];
      acc[0] += normAttr.getX(i);
      acc[1] += normAttr.getY(i);
      acc[2] += normAttr.getZ(i);
      avgNorms.set(key, acc);
    }
    const eps = options.inflate;
    for (let i = 0; i < n; i++) {
      const key = `${Math.round(pAttr.getX(i) * 2000)},${Math.round(pAttr.getY(i) * 2000)},${Math.round(pAttr.getZ(i) * 2000)}`;
      const acc = avgNorms.get(key)!;
      const len = Math.hypot(acc[0], acc[1], acc[2]) || 1;
      pAttr.setXYZ(
        i,
        pAttr.getX(i) + (acc[0] / len) * eps,
        pAttr.getY(i) + (acc[1] / len) * eps,
        pAttr.getZ(i) + (acc[2] / len) * eps,
      );
    }
    pAttr.needsUpdate = true;
    outGeom.computeVertexNormals();
  }

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: false,
    roughness: 0.85,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });

  const skinned = new THREE.SkinnedMesh(outGeom, mat);
  skinned.name = `retargeted-${partName}`;
  skinned.castShadow = true;
  skinned.receiveShadow = false;
  skinned.frustumCulled = false;

  const skel = new THREE.Skeleton(targetSkeleton.bones, cleanInverses);
  skinned.bind(skel, _m4.identity().clone());
  return skinned;
}

/** Recolors a native base garment mesh cleanly (preserving smooth shading and vertex contrast). */
function styleNativeMesh(mesh: THREE.SkinnedMesh, hex?: string): void {
  mesh.visible = true;
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  const geom = mesh.geometry;
  const origAttr = geom.attributes.color as THREE.BufferAttribute | undefined;

  if (hex) {
    const tint = new THREE.Color(hex);
    if (origAttr) {
      const count = origAttr.count;
      const out = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        const lum = 0.299 * origAttr.getX(i) + 0.587 * origAttr.getY(i) + 0.114 * origAttr.getZ(i);
        const shade = Math.max(0.75, Math.min(1.15, 0.82 + 0.32 * lum));
        out[i * 3] = tint.r * shade;
        out[i * 3 + 1] = tint.g * shade;
        out[i * 3 + 2] = tint.b * shade;
      }
      geom.setAttribute('color', new THREE.BufferAttribute(out, 3));
    }
    const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
    const cloned = mat.clone();
    cloned.flatShading = false;
    cloned.roughness = 0.85;
    cloned.vertexColors = Boolean(origAttr);
    cloned.color.set(origAttr ? '#ffffff' : hex);
    mesh.material = cloned;
  } else {
    const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
    const cloned = mat.clone();
    cloned.flatShading = false;
    cloned.roughness = 0.85;
    mesh.material = cloned;
  }
}

// --- Public Modular Character Instance -----------------------------------------------------------

export interface ModularCharacter {
  root: THREE.Group;
  body: THREE.SkinnedMesh;
  /** On `base.man`, `garment-beard` forms the solid chin geometry; tinted to skin when clean-shaven (`beard=false`). */
  jawBeard: THREE.SkinnedMesh | null;
  faceMeta: BodyFaceMeta;
  clips: THREE.AnimationClip[];
  outfitLabel: string;
  dispose: () => void;
}

/**
 * Builds a complete, animated modular character instance on the exact `base.man` / `base.woman`
 * 22-bone skeleton with ethnicity skin/lip harmony, GPU facial morph expressions, hairstyle,
 * and era × season × role wardrobe.
 */
export async function buildModularCharacter(config: CharacterConfig): Promise<ModularCharacter> {
  const basePath = config.gender === 'man' ? BASE_MAN_URL : BASE_WOMAN_URL;
  const targetHeight = config.gender === 'man' ? 1.1 : 1.06;
  const baseDonor = await loadDonor(basePath);

  // Resolve hairstyle & outfit recipes
  const hairList = HAIRSTYLES[config.gender];
  const hairSpec = hairList.find((h) => h.id === config.hairstyle) ?? hairList[0];
  const outfit = resolveOutfit(config.gender, config.era, config.season, config.role);

  // Preload all needed donor GLBs in parallel
  const neededPaths = new Set<string>();
  if (!outfit.hidesHair && hairSpec.donorPath !== basePath) neededPaths.add(hairSpec.donorPath);
  for (const layer of outfit.donorParts) {
    if (layer.donorPath !== basePath) neededPaths.add(layer.donorPath);
  }
  const loadedDonors = new Map<string, LoadedDonor>([[basePath, baseDonor]]);
  await Promise.all(
    [...neededPaths].map(async (p) => {
      loadedDonors.set(p, await loadDonor(p));
    }),
  );

  // Clone base skinned scene so each instance has its own live skeleton + body geometry (for morphs/palette)
  const cloned = cloneSkinned(baseDonor.scene) as THREE.Group;
  cloned.updateMatrixWorld(true);

  const body = cloned.getObjectByName('body') as THREE.SkinnedMesh;
  body.geometry = body.geometry.clone();
  body.castShadow = true;
  body.receiveShadow = false;
  body.frustumCulled = false;
  const baseBodyMat = (Array.isArray(body.material) ? body.material[0] : body.material) as THREE.MeshStandardMaterial;
  const bodyMat = baseBodyMat.clone();
  bodyMat.flatShading = false;
  bodyMat.roughness = 0.82;
  bodyMat.vertexColors = true;
  bodyMat.color.set('#ffffff');
  body.material = bodyMat;

  const targetHeadWorld = baseDonor.boneWorld.get('Head') ?? new THREE.Matrix4();
  const faceMeta = buildBodyFaceMeta(body, targetHeadWorld);
  applyBodyPalette(body, faceMeta, config.ethnicity, config.hairColor);
  applyFacialExpression(body, config.expression, 0);

  // Hide all native garments & hand attachments first; selectively enable recipe parts
  const nativeMeshes = new Map<string, THREE.SkinnedMesh>();
  cloned.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh || m === body) return;
    nativeMeshes.set(m.name, m);
    m.visible = false;
  });

  // Enable native outfit parts
  for (const np of outfit.nativeParts) {
    const m = nativeMeshes.get(np.partName);
    if (m) {
      m.geometry = m.geometry.clone();
      styleNativeMesh(m, np.color);
    }
  }

  // Male beard / solid clean-shaven jaw (`farm-worker-with-spade-base` omits the chin behind `garment-beard`,
  // so keeping it visible and matching skin tone when `beard === false` yields a seamless clean-shaven jaw!)
  let jawBeard: THREE.SkinnedMesh | null = null;
  if (config.gender === 'man') {
    const beard = nativeMeshes.get('garment-beard');
    if (beard) {
      beard.geometry = beard.geometry.clone();
      const tint = config.beard ? HAIR_COLORS[config.hairColor].hex : ETHNICITY_PRESETS[config.ethnicity].skin;
      styleNativeMesh(beard, tint);
      jawBeard = beard;
    }
  }

  const createdObjects: THREE.SkinnedMesh[] = [];
  const attachParent = body.parent ?? cloned;

  // Hairstyle (hidden automatically when outfit wears a toque/hat/cap!)
  if (!outfit.hidesHair) {
    const hairHex = HAIR_COLORS[config.hairColor].hex;
    if (hairSpec.donorPath === basePath) {
      const nativeHair = nativeMeshes.get(hairSpec.partName);
      if (nativeHair) {
        nativeHair.geometry = nativeHair.geometry.clone();
        styleNativeMesh(nativeHair, hairHex);
      }
    } else {
      const donor = loadedDonors.get(hairSpec.donorPath);
      if (donor) {
        const hairMesh = retargetSkinnedGarment(
          donor,
          hairSpec.partName,
          body.skeleton,
          baseDonor.boneWorld,
          baseDonor.headBox,
          baseDonor.boneRadius,
          {
            color: hairHex,
            inflate: 0.003,
            headFit: hairSpec.multiBone ? undefined : { pad: hairSpec.fitPad, offset: hairSpec.fitOffset },
          },
        );
        if (hairMesh) {
          attachParent.add(hairMesh);
          createdObjects.push(hairMesh);
        }
      }
    }
  }

  // Retargeted donor outfit garments
  for (const layer of outfit.donorParts) {
    const donor = loadedDonors.get(layer.donorPath);
    if (!donor) continue;
    const garmentMesh = retargetSkinnedGarment(
      donor,
      layer.partName,
      body.skeleton,
      baseDonor.boneWorld,
      baseDonor.headBox,
      baseDonor.boneRadius,
      {
        color: layer.color,
        inflate: layer.inflate,
        headFit: layer.headFit,
      },
    );
    if (garmentMesh) {
      attachParent.add(garmentMesh);
      createdObjects.push(garmentMesh);
    }
  }

  // Normalize final character height using full dequantized rest-pose standing bounds (meters)
  const size = baseDonor.restBox.getSize(new THREE.Vector3());
  const center = baseDonor.restBox.getCenter(new THREE.Vector3());
  const scale = targetHeight / Math.max(size.y, 1e-4);

  const root = new THREE.Group();
  const scaled = new THREE.Group();
  scaled.scale.setScalar(scale);
  cloned.position.set(-center.x, -baseDonor.restBox.min.y, -center.z);
  scaled.add(cloned);
  root.add(scaled);

  const dispose = () => {
    body.geometry.dispose();
    bodyMat.dispose();
    for (const m of createdObjects) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
  };

  return {
    root,
    body,
    jawBeard,
    faceMeta,
    clips: baseDonor.clips,
    outfitLabel: outfit.label,
    dispose,
  };
}
