/** Who is looking: not known yet, signed out, signed in without name/community yet, or ready to write. */
export type Viewer = 'loading' | 'signedOut' | 'needsSetup' | 'ready';

/** Why this viewer cannot write or react yet, or null when they can. */
export function viewerBlockedText(viewer: Viewer): string | null {
  if (viewer === 'loading') return 'Still loading. Try again in a moment.';
  if (viewer === 'signedOut') return 'Sign in on Home to join in.';
  if (viewer === 'needsSetup') return 'Choose your name and community on Home first.';
  return null;
}
