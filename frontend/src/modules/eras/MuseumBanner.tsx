/**
 * The Era Museum (requirement v2.5 §5.3): the whole city as it stood when an era ended, saved at
 * the next era's arrival, shown on the map itself in that era's look, with a banner to go back.
 */
import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useMapData } from '../map';
import { useEras } from './store';
import type { EraKey } from './status';

interface Exhibit {
  name: string;
  years: string;
  calgaryDay: string;
  residents: number;
}

export function MuseumBanner({ client }: { client: SupabaseClient }) {
  const key = useEras((s) => s.museum);
  const [exhibit, setExhibit] = useState<Exhibit | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!key) return;
    let alive = true;
    void (async () => {
      const { data, error } = await client.rpc('eras_museum', { era_key: key });
      if (!alive) return;
      const o = (data ?? null) as Record<string, unknown> | null;
      if (error || !o || typeof o.name !== 'string') {
        setFailed(true);
        return;
      }
      try {
        useMapData.getState().showMuseum(o.snapshot);
      } catch {
        setFailed(true);
        return;
      }
      useEras.setState({ shown: key as EraKey });
      const snap = (o.snapshot ?? {}) as Record<string, unknown>;
      setExhibit({ name: o.name, years: String(o.years ?? ''), calgaryDay: String(o.calgary_day ?? ''), residents: typeof snap.residents === 'number' ? snap.residents : 0 });
    })();
    return () => {
      alive = false;
    };
  }, [client, key]);
  if (!key) return null;
  const leave = () => {
    const status = useEras.getState().status;
    useEras.setState({ museum: null, shown: status?.era.key ?? 'fort' });
    setExhibit(null);
    setFailed(false);
    void useMapData.getState().leaveMuseum(client);
  };
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-40 flex justify-center px-3 pt-[max(12px,env(safe-area-inset-top))]">
      <div className="panel pointer-events-auto flex w-full max-w-[440px] items-center gap-3 px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-semibold uppercase tracking-wide text-muted">Era Museum</p>
          {exhibit ? (
            <p className="text-sm">
              <b>{exhibit.name}</b> ({exhibit.years}) as it stood on {exhibit.calgaryDay}, with {exhibit.residents} residents.
            </p>
          ) : (
            <p className="text-sm">{failed ? 'This era is not in the museum yet.' : 'Opening the museum…'}</p>
          )}
        </div>
        <button type="button" onClick={leave} className="min-h-11 shrink-0 rounded-xl bg-accent px-3 text-sm font-semibold text-on-accent">
          Back to today
        </button>
      </div>
    </div>
  );
}
