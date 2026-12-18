export type Tab = 'map' | 'market' | 'home';

const ICONS: Record<Tab, string> = {
  map: 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14',
  market: 'M4 9l2-5h12l2 5M4 9h16v11H4zM9 20v-6h6v6',
  home: 'M3 11l9-7 9 7M5 10v10h14V10M10 20v-5h4v5',
};

const LABELS: Record<Tab, string> = { map: 'Map', market: 'Market', home: 'Home' };

interface Props {
  active: Tab;
  onChange: (tab: Tab) => void;
  onWrite: () => void;
  /** The Market tab appears only once the marketplace exists (requirement.md v2.1 §7.1, §13). */
  showMarket: boolean;
  /** Unread incoming trade messages / requests badge count on the Market tab. */
  marketUnread?: number;
}

function TabButton({ tab, active, badge = 0, onChange }: { tab: Tab; active: Tab; badge?: number; onChange: (t: Tab) => void }) {
  return (
    <button
      type="button"
      aria-current={active === tab ? 'page' : undefined}
      aria-label={badge > 0 ? `${LABELS[tab]} (${badge} unread)` : undefined}
      onClick={() => onChange(tab)}
      className={`relative flex min-h-11 flex-col items-center gap-0.5 text-[11.5px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
        active === tab ? 'text-accent' : 'text-muted'
      }`}
    >
      <span className="relative inline-flex">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={ICONS[tab]} />
        </svg>
        {badge > 0 && (
          <span
            aria-hidden="true"
            className="absolute -top-1 -right-2.5 grid min-w-4 place-items-center rounded-full bg-accent px-1 text-[10px] leading-4 font-bold text-on-accent"
          >
            {badge > 9 ? '9+' : badge}
          </span>
        )}
      </span>
      {LABELS[tab]}
    </button>
  );
}

/** Bottom navigation: Map, Write (+), Market (once it exists), Home. */
export function BottomNav({ active, onChange, onWrite, showMarket, marketUnread = 0 }: Props) {
  return (
    <nav aria-label="Main" className={`panel grid w-full max-w-[560px] px-1 py-1.5 ${showMarket ? 'grid-cols-4' : 'grid-cols-3'}`}>
      <TabButton tab="map" active={active} onChange={onChange} />
      <button
        type="button"
        aria-label="Write"
        onClick={onWrite}
        className="flex min-h-11 items-center justify-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <span className="-mt-0.5 grid size-[38px] place-items-center rounded-full bg-accent">
          <svg width="20" height="20" viewBox="0 0 24 24" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
        </span>
      </button>
      {showMarket && <TabButton tab="market" active={active} badge={marketUnread} onChange={onChange} />}
      <TabButton tab="home" active={active} onChange={onChange} />
    </nav>
  );
}
