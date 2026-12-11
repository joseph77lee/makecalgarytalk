/**
 * Real Calgary weather (requirement.md v2.3 §4.3, §14, §15.2): parsed from public.weather_now().
 * The server maps ECCC conditions, decides chinooks and snow cover and falls back to the season
 * default; the client only shows what it is sent.
 */
export type WeatherState = 'clear' | 'cloudy' | 'rain' | 'snow' | 'fog' | 'storm' | 'chinook';
export const WEATHER_STATES: readonly WeatherState[] = ['clear', 'cloudy', 'rain', 'snow', 'fog', 'storm', 'chinook'];

export interface Weather {
  state: WeatherState;
  /** No observation in the last 3 hours: the season default is shown. */
  stale: boolean;
  condition: string | null;
  tempC: number | null;
  severe: boolean;
  chinook: boolean;
  /** 0 (bare ground) to 1 (deep snow). */
  snowCover: number;
  wall: { open: boolean; defenders: number; mine: boolean };
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);

/** Parses public.weather_now(); throws on a malformed answer. */
export function parseWeather(raw: unknown): Weather {
  if (typeof raw !== 'object' || raw === null) throw new Error('weather: not an object');
  const r = raw as Record<string, unknown>;
  if (!WEATHER_STATES.includes(r.state as WeatherState)) throw new Error('weather: bad state');
  const cover = num(r.snow_cover);
  if (cover === null || cover < 0 || cover > 1) throw new Error('weather: bad snow cover');
  const w = (typeof r.wall === 'object' && r.wall !== null ? r.wall : {}) as Record<string, unknown>;
  return {
    state: r.state as WeatherState,
    stale: r.stale === true,
    condition: typeof r.condition === 'string' ? r.condition : null,
    tempC: num(r.temp_c),
    severe: r.severe === true,
    chinook: r.chinook === true,
    snowCover: cover,
    wall: { open: w.open === true, defenders: num(w.defenders) ?? 0, mine: w.mine === true },
  };
}

/** "Calgary now · -8°C · Light snow" (the chinook gets its own word). */
export function weatherLine(w: Weather): string {
  const parts = ['Calgary now'];
  if (w.tempC !== null) parts.push(`${Math.round(w.tempC)}°C`);
  if (w.chinook) parts.push('Chinook');
  else if (w.condition) parts.push(w.condition.charAt(0).toUpperCase() + w.condition.slice(1).toLowerCase());
  return parts.join(' · ');
}

/** "12 neighbours visited today". */
export function visitorsLine(n: number): string {
  return `${n} ${n === 1 ? 'neighbour' : 'neighbours'} visited today`;
}

/**
 * Development only: `?weather=<state>` and `?snow=0..1` force the map's weather to check its
 * looks (requirement.md §19.7: test controls are dev-only).
 */
export function devWeatherOverride(w: Weather | null, search: string, dev: boolean): Weather | null {
  if (!dev) return w;
  const q = new URLSearchParams(search);
  const state = q.get('weather') as WeatherState | null;
  const snow = q.get('snow');
  if (!state && snow === null) return w;
  const base: Weather = w ?? { state: 'clear', stale: false, condition: null, tempC: null, severe: false, chinook: false, snowCover: 0, wall: { open: false, defenders: 0, mine: false } };
  const forced = state && WEATHER_STATES.includes(state) ? state : base.state;
  const cover = snow !== null && Number.isFinite(Number(snow)) ? Math.min(1, Math.max(0, Number(snow))) : base.snowCover;
  return { ...base, state: forced, chinook: forced === 'chinook', snowCover: cover, condition: state ? forced : base.condition };
}

/** How long the button is held (requirement.md v2.3 §14: a 10-second Hold the Wall). */
export const HOLD_MS = 10_000;

/** Progress of a hold from its start instant (0..1). Pure, for the button and its test. */
export function holdProgress(startedAt: number | null, now: number): number {
  if (startedAt === null) return 0;
  return Math.min(1, Math.max(0, (now - startedAt) / HOLD_MS));
}

