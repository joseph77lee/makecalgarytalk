/** The app's residency store, wired to Supabase and the browser's location. */
import { getSupabaseClient, readSupabaseConfig } from '../common';
import { devLocationFromSearch, devPosition } from './devLocation';
import { getPosition, locationGranted } from './geolocation';
import { createResidencyStore } from './store';

const DECLINED_KEY = 'mct.switchDeclined';
const devLocation = import.meta.env.DEV ? devLocationFromSearch(window.location.search) : null;

export const useResidency = createResidencyStore({
  getClient: () => {
    const cfg = readSupabaseConfig();
    return cfg.ok ? getSupabaseClient(cfg.config) : null;
  },
  getPosition: () =>
    // `import.meta.env.DEV &&` lets production builds drop the dev boundaries file entirely.
    import.meta.env.DEV && devLocation ? devPosition(devLocation) : getPosition({ isSecureContext: window.isSecureContext, geolocation: navigator.geolocation }),
  locationGranted: async () => devLocation !== null || (await locationGranted()),
  // Per-device convenience only (§6.3: automatic checks stay quiet 7 days after "no").
  readDeclined: () => {
    try {
      const v: unknown = JSON.parse(localStorage.getItem(DECLINED_KEY) ?? 'null');
      const o = v as { communityId?: unknown; day?: unknown } | null;
      return typeof o?.communityId === 'string' && typeof o?.day === 'string' ? { communityId: o.communityId, day: o.day } : null;
    } catch {
      return null;
    }
  },
  writeDeclined: (v) => {
    try {
      localStorage.setItem(DECLINED_KEY, JSON.stringify(v));
    } catch {
      // storage blocked: the question may come back next time
    }
  },
});
