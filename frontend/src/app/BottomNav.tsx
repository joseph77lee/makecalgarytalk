export type Tab = 'square' | 'map' | 'write' | 'market' | 'home';

const ICONS: Record<Exclude<Tab, 'write'>, string> = {
  square: 'M4 5h16v11H9l-5 4z',
  map: 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14',
  market: 'M4 9l2-5h12l2 5M4 9h16v11H4zM9 20v-6h6v6',
  home: 'M3 11l9-7 9 7M5 10v10h14V10M10 20v-5h4v5',
};

const LABELS: Record<Tab, string> = {
  square: 'Square',
  map: 'Map',
  write: 'Write',
  market: 'Market',
  home: 'Home',
};

const ORDER: Tab[] = ['square', 'map', 'write', 'market', 'home'];

interface Props {
  active: Tab;
  onChange: (tab: Tab) => void;
}

/** Bottom navigation (requirement.md v2.0 §7.1): Square, Map, Write (+), Market, Home. */
export function BottomNav({ active, onChange }: Props) {
  return (
    <nav
      aria-label="Main"
      className="panel grid w-full max-w-[560px] grid-cols-5 px-1 py-1.5"
    >
      {ORDER.map((tab) =>
        tab === 'write' ? (
          <button
            key={tab}
            type="button"
            aria-label={LABELS.write}
            aria-current={active === tab ? 'page' : undefined}
            onClick={() => onChange(tab)}
            className="flex min-h-11 items-center justify-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <span className="-mt-0.5 grid size-[38px] place-items-center rounded-full bg-accent">
              <svg width="20" height="20" viewBox="0 0 24 24" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
            </span>
          </button>
        ) : (
          <button
            key={tab}
            type="button"
            aria-current={active === tab ? 'page' : undefined}
            onClick={() => onChange(tab)}
            className={`flex min-h-11 flex-col items-center gap-0.5 text-[11.5px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
              active === tab ? 'text-accent' : 'text-muted'
            }`}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={ICONS[tab]} />
            </svg>
            {LABELS[tab]}
          </button>
        ),
      )}
    </nav>
  );
}
