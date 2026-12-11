/** Vitest setup: the map's terrain heights are a static file the app fetches; tests read it from disk. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTerrain } from './terrain';

const bytes = readFileSync(resolve(__dirname, 'terrain/terrain.bin'));
setTerrain(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
