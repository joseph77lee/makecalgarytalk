export { useMapData, type MapHouse } from './mapStore';
export type { MapSeason } from './scene';
export type { MapViewProps } from './MapView';
export type { MapStall } from './marketLayout';
export type { MapWeather, MapWeatherState } from './weatherLook';
export { isFestival } from './festival';
/**
 * The 3D map is loaded on its own (three.js is large) so the panels appear first. Its terrain
 * heights load first: the scene's fixed layout (lots, trees) is computed from them on import.
 */
export const loadMapView = () =>
  import('./terrainData')
    .then((t) => t.loadTerrainData())
    .then(() => import('./MapView'))
    .then((m) => ({ default: m.MapView }));
/** Development only: animals and people walking side by side (`?bench=1`). */
export const loadModelBench = () => import('./ModelBench').then((m) => ({ default: m.ModelBench }));
/** Development only: the house look comparison (`?lookbook=1`). */
export const loadLookbook = () => import('./Lookbook').then((m) => ({ default: m.Lookbook }));
/** Development only: Before/After visual showcase & optimization bench (`?showcase=1`). */
export const loadVisualShowcase = () =>
  import('./terrainData')
    .then((t) => t.loadTerrainData())
    .then(() => import('./VisualShowcase'))
    .then((m) => ({ default: m.VisualShowcase }));
