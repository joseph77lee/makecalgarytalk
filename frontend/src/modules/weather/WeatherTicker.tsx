import { useWeather } from './store';
import { visitorsLine, weatherLine, type Weather } from './weather';

/**
 * The ticker in the map's top card (requirement.md v2.3 §14): Calgary's weather now and how many
 * neighbours visited today, with the ECCC attribution (§15.2).
 */
export function WeatherTicker({ weather }: { weather: Weather | null }) {
  const visitors = useWeather((s) => s.visitorsToday);
  if (!weather && visitors === null) return null;
  const parts = [weather && !weather.stale ? weatherLine(weather) : null, visitors !== null ? visitorsLine(visitors) : null].filter(Boolean);
  return (
    <p className="mt-1 flex flex-wrap items-baseline gap-x-1.5 text-[12px] text-muted" aria-live="polite">
      <span className="text-ink">{parts.join(' · ')}</span>
      {weather && !weather.stale && <span className="text-[10.5px]">Weather: Environment and Climate Change Canada</span>}
    </p>
  );
}
