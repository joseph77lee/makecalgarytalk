import { useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { filterCommunities } from './communities';
import { useCommunities } from './store';

interface Props {
  client: SupabaseClient;
  current?: string | null;
  busy?: boolean;
  onPick: (code: string) => void;
}

/** Search and pick a Calgary community. */
export function CommunityPicker({ client, current, busy, onPick }: Props) {
  const { list, error, load } = useCommunities();
  const [query, setQuery] = useState('');
  useEffect(() => void load(client), [client, load]);
  const shown = useMemo(() => (list ? filterCommunities(list, query) : []), [list, query]);

  if (error) {
    return (
      <p className="text-sm text-accent" role="alert">
        Could not load communities: {error}
      </p>
    );
  }
  if (!list) return <p className="text-muted">Loading communities…</p>;

  return (
    <div className="space-y-2">
      <input
        className="w-full rounded-xl border border-line bg-chip px-3 py-2.5 text-base text-ink placeholder:text-muted focus:outline-2 focus:outline-accent"
        type="search"
        placeholder="Search, e.g. Mahogany"
        aria-label="Search communities"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <ul className="max-h-[40vh] overflow-y-auto rounded-xl border border-line" aria-label="Communities">
        {shown.length === 0 && <li className="px-3 py-2.5 text-muted">No community matches “{query}”.</li>}
        {shown.map((c) => (
          <li key={c.code} className="border-b border-line last:border-b-0">
            <button
              type="button"
              disabled={busy}
              onClick={() => onPick(c.code)}
              className={`flex min-h-11 w-full items-center justify-between gap-2 px-3 py-2 text-left disabled:opacity-60 ${
                c.code === current ? 'bg-chip font-semibold' : ''
              }`}
            >
              <span>{c.name}</span>
              <span className="text-xs text-muted">{c.code === current ? 'Your community' : c.sector}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
