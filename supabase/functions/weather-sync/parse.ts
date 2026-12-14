/**
 * Calgary's current conditions from ECCC's MSC GeoMet OGC API (requirement.md v2.3 §15.2):
 * collection `citypageweather-realtime`, Calgary = `ab-52`. Free and anonymous; attribution
 * "Environment and Climate Change Canada". No Deno or Node APIs here (unit-tested with Vitest).
 */
export const ECCC_URL = 'https://api.weather.gc.ca/collections/citypageweather-realtime/items?f=json&limit=1&identifier=ab-52';

export interface Observation {
  observedAt: string;
  condition: string;
  tempC: number | null;
  windBearing: number | null;
  windKmh: number | null;
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | null => (typeof v === 'object' && v !== null ? (v as Json) : null);
/** `{ en: x, fr: y }` → x */
const en = (v: unknown): unknown => obj(v)?.en;
function num(v: unknown): number | null {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : typeof v === 'number' ? v : Number.NaN;
  return Number.isFinite(n) ? n : null;
}

/** Throws when the answer has no observation time or condition (the server then keeps the last weather). */
export function parseCityPage(raw: unknown): Observation {
  const feature = obj((obj(raw)?.features as unknown[] | undefined)?.[0]);
  const cc = obj(obj(feature?.properties)?.currentConditions);
  if (!cc) throw new Error('eccc: no current conditions');
  const observedAt = en(cc.timestamp);
  if (typeof observedAt !== 'string' || Number.isNaN(Date.parse(observedAt))) throw new Error('eccc: no observation time');
  const condition = en(cc.condition);
  if (typeof condition !== 'string' || condition.trim() === '') throw new Error('eccc: no condition');
  const wind = obj(cc.wind);
  return {
    observedAt: new Date(observedAt).toISOString(),
    condition: condition.trim().slice(0, 80),
    tempC: num(en(obj(cc.temperature)?.value)),
    windBearing: num(en(obj(wind?.bearing)?.value)),
    windKmh: num(en(obj(wind?.speed)?.value)),
  };
}
