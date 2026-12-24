/**
 * Persisted toggle for floating building/place labels on the 3D map (requirement.md v2.8 §7.1).
 * Defaults to true; temporary tapped-NPC dialogue bubbles stay visible regardless of this toggle.
 */
const LABELS_KEY = 'mct.mapLabels';

export function readShowLabels(): boolean {
  try {
    return localStorage.getItem(LABELS_KEY) !== '0';
  } catch {
    return true;
  }
}

export function writeShowLabels(on: boolean): void {
  try {
    localStorage.setItem(LABELS_KEY, on ? '1' : '0');
  } catch {
    // Private mode: keep in-memory state only.
  }
}
