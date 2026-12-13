import { useEffect } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { FORT_JOBS } from './jobs';
import { useDiscovery } from './store';

/**
 * On Home: the NPC journal (requirement.md v2.5 §4a). Tap people at the fort to meet each job;
 * meeting everyone earns a badge. The hidden cat is listed once found.
 */
export function JournalCard({ client }: { client: SupabaseClient }) {
  const journal = useDiscovery((s) => s.journal);
  const load = useDiscovery((s) => s.load);
  useEffect(() => {
    void load(client);
  }, [client, load]);
  if (!journal) return null;
  const met = new Set(journal.met);
  return (
    <section className="panel space-y-2 px-3 py-2.5" aria-label="Fort journal">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[15px] font-bold">Fort journal</h2>
        <span className="text-[12.5px] text-muted">
          {met.size} / {FORT_JOBS.length} met
        </span>
      </div>
      <p className="text-[12.5px] text-muted">
        {journal.metAll ? 'You met everyone in the fort.' : 'Zoom in and tap the people at the fort to meet them.'}
      </p>
      <ul className="grid grid-cols-2 gap-1.5">
        {FORT_JOBS.map((j) => (
          <li key={j.key} className={`rounded-lg px-2 py-1.5 text-[12.5px] ${met.has(j.key) ? 'bg-chip' : 'border border-dashed border-line text-muted'}`}>
            <span className="font-semibold">{met.has(j.key) ? j.title : '???'}</span>
            {met.has(j.key) && <span className="block text-[11.5px] text-muted">{j.blurb}</span>}
          </li>
        ))}
      </ul>
      {journal.foundCat && <p className="text-[12.5px]">🐈 You found the fort cat.</p>}
    </section>
  );
}
