export { useMapData, type MapHouse } from './mapStore';
export type { MapSeason } from './scene';
export type { MapViewProps } from './MapView';
/** The 3D map is loaded on its own (three.js is large) so the panels appear first. */
export const loadMapView = () => import('./MapView').then((m) => ({ default: m.MapView }));
/** Development only: the house look comparison (`?lookbook=1`). */
export const loadLookbook = () => import('./Lookbook').then((m) => ({ default: m.Lookbook }));
