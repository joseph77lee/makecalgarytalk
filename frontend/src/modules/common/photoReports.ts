/** What the screen says about reported photos, the same on posts and listings (requirement v2.38 §12.1). */

/** Said before sending: an urgent report can take the photos away at once. */
export const reportWarning = (reason: string, hasPhotos: boolean): string | null =>
  hasPhotos && (reason === 'graphic' || reason === 'personal_info') ? 'The photos may be hidden from everyone until we have checked them.' : null;

export const PHOTOS_HIDDEN_SENT = 'Report sent. The photos are hidden until we have checked them.';

/** Others get a neutral line: nothing is proven yet. */
export const photosHiddenText = (mine: boolean) => (mine ? 'Your photos were reported. Only you see them until we have checked them.' : 'Photos are being checked.');
