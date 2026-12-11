import terrainUrl from './terrain/terrain.bin?url';
import { loadTerrain } from './terrain';

/** Fetches the terrain heights (terrain.bin, served as a static file) before the map draws. */
export const loadTerrainData = (): Promise<void> => loadTerrain(terrainUrl);
