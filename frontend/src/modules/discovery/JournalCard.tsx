import { useEffect } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { FORT_JOBS, RAILWAY_JOBS } from './jobs';
import { HIDDEN_PLACES } from './places';
import { useDiscovery } from './store';

/**
 * On Home: the NPC journal (requirement.md v2.5 §4a). Tap people at the fort to meet each job;
 * meeting everyone earns a badge. The hidden cat is listed once found. Once the Railway Era has
 * arrived (the server lists its jobs), the station's people get their own section and badge. The hidden places of the city map (§16) are
 * counted, and named only once found.
 */
export function JournalCard({ client }: { client: SupabaseClient }) {
  const journal = useDiscovery((s) => s.journal);
  const load = useDiscovery((s) => s.load);
  useEffect(() => {
    void load(client);
  }, [client, load]);
  if (!journal) return null;
  const met = new Set(journal.met);
  const listed = new Set(journal.jobs);
  const railway = RAILWAY_JOBS.filter((j) => listed.has(j.key));
  const places = HIDDEN_PLACES.filter((p) => journal.places.includes(p.key));
  const fortMet = FORT_JOBS.filter((j) => met.has(j.key)).length;
  return (
    <section className="panel space-y-2 px-3 py-2.5" aria-label="Fort journal">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[15px] font-bold">Fort journal</h2>
        <span className="text-[12.5px] text-muted">
          {fortMet} / {FORT_JOBS.length} met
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
      {railway.length > 0 && (
        <>
          <div className="flex items-baseline justify-between gap-2 pt-1">
            <h3 className="text-[14px] font-bold">At the station</h3>
            <span className="text-[12.5px] text-muted">
              {railway.filter((j) => met.has(j.key)).length} / {railway.length} met
            </span>
          </div>
          <p className="text-[12.5px] text-muted">
            {journal.metAllRailway ? 'You met everyone at the station.' : 'The railway brought new people. Tap them by the station and the stores.'}
          </p>
          <ul className="grid grid-cols-2 gap-1.5">
            {railway.map((j) => (
              <li key={j.key} className={`rounded-lg px-2 py-1.5 text-[12.5px] ${met.has(j.key) ? 'bg-chip' : 'border border-dashed border-line text-muted'}`}>
                <span className="font-semibold">{met.has(j.key) ? j.title : '???'}</span>
                {met.has(j.key) && <span className="block text-[11.5px] text-muted">{j.blurb}</span>}
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="flex items-baseline justify-between gap-2 pt-1">
        <h3 className="text-[14px] font-bold">Discoveries</h3>
        <span className="text-[12.5px] text-muted">
          {places.length} / {HIDDEN_PLACES.length} found
        </span>
      </div>
      <p className="text-[12.5px] text-muted">
        {places.length === HIDDEN_PLACES.length ? 'You found every hidden place.' : 'Something odd is hidden here and there across the city map. People at the fort may drop a hint.'}
      </p>
      {places.length > 0 && (
        <ul className="grid grid-cols-2 gap-1.5">
          {places.map((p) => (
            <li key={p.key} className="rounded-lg bg-chip px-2 py-1.5 text-[12.5px] font-semibold">
              {p.title}
            </li>
          ))}
        </ul>
      )}
      {journal.foundCat && <p className="text-[12.5px]">🐈 You found the fort cat.</p>}
    </section>
  );
}
