import { decodePlan, type IslandPlan } from './islandPlan';

const cache = new Map<string, Promise<IslandPlan>>();

/**
 * `?proto` on the dev server (M33): load the prototype plans laid out from the community's real
 * anchors (`public/islands-proto/`, frontend/scripts/island_plans.py --proto) when one exists.
 */
const PROTO = import.meta.env.DEV && typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('proto');

/** Loads a community's stored island plan (static file, cacheable by the CDN). */
export function loadIslandPlan(code: string): Promise<IslandPlan> {
  let p = cache.get(code);
  if (!p) {
    const url = (dir: string) => `${import.meta.env.BASE_URL}${dir}/${encodeURIComponent(code)}.json`;
    p = (PROTO ? fetch(url('islands-proto')).then((r) => (r.ok ? r : fetch(url('islands')))) : fetch(url('islands')))
      .then((r) => {
        if (!r.ok) throw new Error(`No island plan for community ${code} (${r.status})`);
        return r.json();
      })
      .then(decodePlan);
    p.catch(() => cache.delete(code));
    cache.set(code, p);
  }
  return p;
}
