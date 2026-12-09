/** Who is looking: signed out, signed in without name/community yet, or ready to write. */
export type Viewer = 'signedOut' | 'needsSetup' | 'ready';

/** Why this viewer cannot write or react yet, or null when they can. */
export function viewerBlockedText(viewer: Viewer): string | null {
  if (viewer === 'signedOut') return 'Sign in on Home to join in.';
  if (viewer === 'needsSetup') return 'Choose your name and community on Home first.';
  return null;
}
