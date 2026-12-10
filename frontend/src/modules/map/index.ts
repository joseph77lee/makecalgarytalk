export { useMapData, type MapHouse } from './mapStore';
export { layoutSettlement, type MapSeason } from './scene';
export type { MapViewProps } from './MapView';
/** The 3D map is loaded on its own (three.js is large) so the panels appear first. */
export const loadMapView = () => import('./MapView').then((m) => ({ default: m.MapView }));
