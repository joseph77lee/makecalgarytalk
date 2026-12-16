/** Controls of the showcase's Simple Citizens tab (actions, expressions, viewing distances). */
import type { CitizenAction, CitizenExpression } from './simpleCitizen';

export type SimpleCitizenView = 'near' | 'mid' | 'far';

export const SIMPLE_CITIZEN_ACTIONS: { id: CitizenAction; label: string }[] = [
  { id: 'idle', label: 'Idle' },
  { id: 'walk', label: 'Walk' },
  { id: 'run', label: 'Run' },
  { id: 'sit', label: 'Sit' },
  { id: 'wave', label: 'Wave' },
  { id: 'lookUp', label: 'Look up' },
];

export const SIMPLE_CITIZEN_EXPRESSIONS: { id: CitizenExpression; label: string }[] = [
  { id: 'neutral', label: 'Neutral' },
  { id: 'happy', label: 'Happy' },
  { id: 'sad', label: 'Sad' },
  { id: 'surprised', label: 'Surprised' },
  { id: 'angry', label: 'Angry' },
];

/** Camera for each distance: near (faces), mid (the whole row), far (as small as on the map). */
export const SIMPLE_CITIZEN_VIEWS: Record<SimpleCitizenView, { cam: [number, number, number]; target: [number, number, number] }> = {
  near: { cam: [-2.73, 1.0, 1.45], target: [-2.73, 0.94, 0] },
  mid: { cam: [0, 1.6, 6.8], target: [0, 0.55, 0] },
  far: { cam: [0, 9, 26], target: [0, 0.4, 0] },
};

