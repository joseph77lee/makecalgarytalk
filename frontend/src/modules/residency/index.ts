// Public API of the `residency` module (M7, M28). Other modules import ONLY from here.
export { MoveSection } from './MoveSection';
export { ResidencyChip } from './ResidencyChip';
export { useResidency } from './liveStore';
export type { CommunityRef, ServerResidency } from './api';
export type { Locate } from './store';
