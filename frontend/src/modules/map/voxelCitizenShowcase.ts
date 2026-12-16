/** Controls of the showcase's Voxel Citizens tab (actions, expressions, viewing distances). */
import type { VoxelAction, VoxelExpression } from './voxelCitizen';

export type VoxelCitizenView = 'near' | 'mid' | 'far';

export const VOXEL_CITIZEN_ACTIONS: { id: VoxelAction; label: string }[] = [
  { id: 'idle', label: 'Idle' },
  { id: 'walk', label: 'Walk' },
  { id: 'run', label: 'Run' },
  { id: 'sit', label: 'Sit' },
  { id: 'wave', label: 'Wave' },
  { id: 'lookUp', label: 'Look up' },
];

export const VOXEL_CITIZEN_EXPRESSIONS: { id: VoxelExpression; label: string }[] = [
  { id: 'neutral', label: 'Neutral' },
  { id: 'happy', label: 'Happy' },
  { id: 'sad', label: 'Sad' },
  { id: 'surprised', label: 'Surprised' },
  { id: 'angry', label: 'Angry' },
];

/** Camera for each distance: near (the adults' faces), mid (the whole row), far (map size). */
export const VOXEL_CITIZEN_VIEWS: Record<VoxelCitizenView, { cam: [number, number, number]; target: [number, number, number] }> = {
  near: { cam: [-2.0, 1.05, 1.9], target: [-2.0, 0.82, 0] },
  mid: { cam: [0, 1.4, 6.2], target: [0, 0.5, 0] },
  far: { cam: [0, 9, 26], target: [0, 0.4, 0] },
};
