import { useMemo, useState } from 'react';
import { matchesPlaceQuery, normalizePlaceQuery, shouldShowHallsExpanded } from './placesFilter';

export type Place = 'fort' | 'notices';

/** A hall on the map (a small hall or a village hall). */
export interface HallPlace {
  id: string;
  codes: string[];
  name: string;
  line: string;
}

interface Props {
  onOpen: (place: Place) => void;
  halls?: HallPlace[];
  onOpenHall?: (codes: string[], name: string) => void;
  /** The signed-in resident's community code, pinned above other halls if it has a hall. */
  myCommunityCode?: string | null;
  /** Shown as a main place when the marketplace switch is open. */
  marketOpen?: boolean;
  onOpenMarket?: () => void;
  /** Shown as a quick jump when the resident has a house. */
  hasMyHouse?: boolean;
  onOpenMyHouse?: () => void;
}

const HALL_ICON = 'M3 21V10l9-6 9 6v11M8 21v-6h8v6M2 21h20';
const MARKET_ICON = 'M4 9l2-5h12l2 5M4 9h16v11H4zM9 20v-6h6v6';
const HOME_ICON = 'M3 11l9-7 9 7M5 10v10h14V10M10 20v-5h4v5';

const PLACES: { id: Place; name: string; line: string; icon: string }[] = [
  { id: 'fort', name: 'Fort Calgary', line: 'Everything Calgary residents post', icon: 'M3 21V9l3-2 3 2v12M9 21V11h6v10M15 21V9l3-2 3 2v12M2 21h20' },
  { id: 'notices', name: 'Notice board', line: 'Notices from the MakeCalgaryTalk team', icon: 'M5 4h14v12H5zM12 16v5M8 21h8' },
];

function PlaceRow({ name, line, icon, badge, onClick }: { name: string; line: string; icon: string; badge?: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-line bg-chip px-3 py-2 text-left hover:border-accent/40"
    >
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true" className="flex-none text-accent">
        <path d={icon} />
      </svg>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <b className="truncate">{name}</b>
          {badge && <span className="shrink-0 rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-accent">{badge}</span>}
        </span>
        <span className="block truncate text-sm text-muted">{line}</span>
      </span>
    </button>
  );
}

/**
 * The places with boards as a searchable plain list with collapsible community halls
 * (requirement.md v2.8 §7.1): accessible entry and fallback when 3D is slow or fails.
 */
export function PlacesList({ onOpen, halls = [], onOpenHall, myCommunityCode, marketOpen, onOpenMarket, hasMyHouse, onOpenMyHouse }: Props) {
  const [query, setQuery] = useState('');
  const [hallsExpanded, setHallsExpanded] = useState<boolean | null>(null);
  const q = normalizePlaceQuery(query);

  const mainItems = useMemo(() => {
    const items: { key: string; name: string; line: string; icon: string; onClick: () => void }[] = PLACES.map((p) => ({
      key: p.id,
      name: p.name,
      line: p.line,
      icon: p.icon,
      onClick: () => onOpen(p.id),
    }));
    if (marketOpen && onOpenMarket) {
      items.push({ key: 'market', name: 'Neighbour market', line: 'Buy, sell, swap and free items nearby', icon: MARKET_ICON, onClick: onOpenMarket });
    }
    if (hasMyHouse && onOpenMyHouse) {
      items.push({ key: 'home', name: 'My house', line: 'Fly to your house, Talk and guestbook', icon: HOME_ICON, onClick: onOpenMyHouse });
    }
    return items.filter((item) => matchesPlaceQuery(item, q));
  }, [marketOpen, onOpenMarket, hasMyHouse, onOpenMyHouse, onOpen, q]);

  const myHall = useMemo(
    () => (myCommunityCode ? halls.find((h) => h.codes.includes(myCommunityCode) && matchesPlaceQuery(h, q)) ?? null : null),
    [halls, myCommunityCode, q],
  );
  const otherHalls = useMemo(
    () => halls.filter((h) => h.id !== myHall?.id && matchesPlaceQuery(h, q)),
    [halls, myHall, q],
  );

  const expanded = shouldShowHallsExpanded(otherHalls.length, hallsExpanded, q);
  const totalMatches = mainItems.length + (myHall ? 1 : 0) + otherHalls.length;

  return (
    <section className="space-y-3" aria-label="Places">
      <div className="relative">
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
        >
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-3.5-3.5" />
        </svg>
        <input
          id="places-find"
          name="places-find"
          type="search"
          aria-label="Find a place"
          placeholder="Find a place or community hall…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="min-h-10 w-full rounded-xl border border-line bg-chip py-2 pl-9 pr-9 text-base text-ink placeholder:text-muted focus:outline-2 focus:outline-accent"
        />
        {query && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => setQuery('')}
            className="absolute right-1.5 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-full text-muted hover:bg-panel hover:text-ink"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        )}
      </div>

      {mainItems.length > 0 && (
        <ul className="space-y-1.5">
          {mainItems.map((item) => (
            <li key={item.key}>
              <PlaceRow name={item.name} line={item.line} icon={item.icon} onClick={item.onClick} />
            </li>
          ))}
        </ul>
      )}

      {myHall && (
        <div className="space-y-1.5">
          <h3 className="text-[12px] font-semibold uppercase tracking-wide text-muted">Your community</h3>
          <PlaceRow name={myHall.name} line={myHall.line} icon={HALL_ICON} badge="Your hall" onClick={() => onOpenHall?.(myHall.codes, myHall.name)} />
        </div>
      )}

      {otherHalls.length > 0 && (
        <div className="space-y-1.5">
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setHallsExpanded(!expanded)}
            className="flex min-h-9 w-full items-center justify-between rounded-xl border border-line bg-chip/70 px-3 py-1.5 text-left text-[13px] font-semibold"
          >
            <span>Community halls ({otherHalls.length})</span>
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              className={`transition-transform ${expanded ? 'rotate-180' : ''}`}
            >
              <path d="M6 9l6 6 6-6" />
            </svg>
          </button>
          {expanded && (
            <ul className="space-y-1.5">
              {otherHalls.map((h) => (
                <li key={h.id}>
                  <PlaceRow name={h.name} line={h.line} icon={HALL_ICON} onClick={() => onOpenHall?.(h.codes, h.name)} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {totalMatches === 0 && <p className="py-4 text-center text-sm text-muted">No matching places.</p>}
    </section>
  );
}
