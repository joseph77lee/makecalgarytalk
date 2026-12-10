export type Place = 'fort' | 'notices';

interface Props {
  onOpen: (place: Place) => void;
}

const PLACES: { id: Place; name: string; line: string; icon: string }[] = [
  { id: 'fort', name: 'Fort Calgary', line: 'Everything Calgary residents post', icon: 'M3 21V9l3-2 3 2v12M9 21V11h6v10M15 21V9l3-2 3 2v12M2 21h20' },
  { id: 'notices', name: 'Notice board', line: 'Notices from the MakeCalgaryTalk team', icon: 'M5 4h14v12H5zM12 16v5M8 21h8' },
];

/**
 * The places with boards as a plain list (requirement.md v2.1 §7.1): the accessible way in, and
 * the way in until the map is built (M4).
 */
export function PlacesList({ onOpen }: Props) {
  return (
    <section className="panel px-3 py-2.5" aria-label="Places">
      <h1 className="mb-1.5 text-[17px] font-bold">Places</h1>
      <ul className="space-y-1.5">
        {PLACES.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              onClick={() => onOpen(p.id)}
              className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-line bg-chip px-3 py-2 text-left"
            >
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true" className="flex-none text-accent">
                <path d={p.icon} />
              </svg>
              <span>
                <b className="block">{p.name}</b>
                <span className="text-sm text-muted">{p.line}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
