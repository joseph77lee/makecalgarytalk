/**
 * Island view preferences for this viewer (not game state): showBuildingLabels switches the
 * construction progress, lock hints, place and station names and "what's next" (requirement
 * v1.63 §10). Speech bubbles cannot be switched off (they take turns, §7.3). My house marker, a tapped house's info and the
 * "📰 News" chip always show. Remembered in localStorage as a convenience; the app works without it.
 */
import { create } from 'zustand';

const LABELS_KEY = 'mct.island.buildingLabels';
/** The single labels switch before the split: "off" turns the labels off. */
const OLD_KEY = 'mct.island.showLabels';

function read(key: string): boolean {
  try {
    const ls = globalThis.localStorage;
    const v = ls?.getItem(key);
    if (v === 'true' || v === 'false') return v === 'true';
    return ls?.getItem(OLD_KEY) !== 'false';
  } catch {
    return true;
  }
}

function write(key: string, value: boolean) {
  try {
    globalThis.localStorage?.setItem(key, String(value));
  } catch {
    // Private mode or blocked storage: keep the choice for this session only.
  }
}

interface IslandUi {
  showBuildingLabels: boolean;
  setShowBuildingLabels: (show: boolean) => void;
}

export const useIslandUi = create<IslandUi>((set) => ({
  showBuildingLabels: read(LABELS_KEY),
  setShowBuildingLabels: (show) => {
    write(LABELS_KEY, show);
    set({ showBuildingLabels: show });
  },
}));
