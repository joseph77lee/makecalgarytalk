// Public API of the `island-view` module (M1). Other modules import ONLY from here.
import { lazyComponent } from '../common';
export { IslandView } from './scene/IslandView';
export type { CityCamera, CityStatus } from './scene/city/CityDiorama';
// heavy screens load when first shown (M32): the city diorama, the dev tools
export const CityDiorama = lazyComponent(() => import('./scene/city/CityDiorama').then((m) => m.CityDiorama));
export const AssetGallery = lazyComponent(() => import('./dev/AssetGallery').then((m) => m.AssetGallery));
// dev-server tools: left out of the production build (M16)
const DevOnly = () => null;
export const AnchorReview = import.meta.env.DEV ? lazyComponent(() => import('./dev/AnchorReview').then((m) => m.AnchorReview)) : DevOnly;
export const PicturePrinter = import.meta.env.DEV ? lazyComponent(() => import('./dev/PicturePrinter').then((m) => m.PicturePrinter)) : DevOnly;
export const IslandDevPanel = lazyComponent(() => import('./dev/IslandDevPanel').then((m) => m.IslandDevPanel));
export { celebrateIsland, celebrateNewBuilding, useIslandCrowd, useIslandSnow, useIslandWalkable } from './scene/islandContext';
export type { Crowd } from './scene/crowd';
export { useHtmlPortal } from './scene/htmlPortal';
export { setCameraFocus, clearCameraFocus, requestLookAt } from './scene/cameraFocus';
export { captureIsland } from './scene/capture';
export { IslandHud } from './scene/IslandHud';
export { VoxelPerson, PERSON_SCALE, type PersonMotion } from './assets/VoxelPerson';
export { LOOK_AGES, LOOK_HAIR_COLOURS, LOOK_HAIR_STYLES, SCARF_COLOURS, SKIN_TONES, avatarLookFromSeed, personLookFrom, type PersonLook } from './assets/voxel/samples';
export { useMockCommunityStore } from './mockStore';
export { parseCommunityViewState, type ParseResult } from './parseState';
export { MOOD_PALETTES } from './mood';
export { developmentLevel } from './development';
export { iceSeason } from './season';
export { migrationSeason } from './scene/lifePlan';
export { buildIslandLayout, buildingSiteTile, tileKey, type IslandLayout, type Tile } from './layout';
export { loadIslandPlan } from './plan/loadPlan';
export { decodePlan, walkableTiles, type IslandPlan } from './plan/islandPlan';
export { BUILDING_TREE, buildingSpec, communitySteps, landStageForResidents, modelKey, type BuildingSpec } from './plan/buildingTree';
export { MAX_MINI_VILLAGERS, NOON_CLEAR } from './types';
export { finishedExampleState } from './example';
export { upcomingIdentity, type UpcomingIdentity } from './plan/upcoming';
export { remainingText } from './scene/labelText';
export type { BuildingStatus, BuildingView, CommunityViewState, IslandEnvironment, Remaining, ResidentHouse, SpeechBubble } from './types';
