import { useEffect } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SQUARE_MATERIALS, sumToday } from './materials';
import { useMyMaterials } from './store';

/** My Materials: total, today, and the way to house level 3. */
export function MaterialsCard({ client }: { client: SupabaseClient }) {
  const { mine, refresh } = useMyMaterials();
  useEffect(() => void refresh(client), [client, refresh]);
  if (!mine) return null;
  const toSquare = Math.max(0, SQUARE_MATERIALS - mine.total);
  const pct = Math.min(100, Math.round((mine.total / SQUARE_MATERIALS) * 100));
  return (
    <section className="panel px-3 py-2.5" aria-label="My Materials">
      <p className="mb-1.5 text-sm">
        <b className="text-gold">◆</b> <b>{mine.total} Materials</b>
        <span className="text-muted"> · +{sumToday(mine.today)} today</span>
      </p>
      {toSquare > 0 && (
        <>
          <div className="h-2 overflow-hidden rounded-full bg-chip">
            <i className="block h-full rounded-full bg-gradient-to-r from-gold to-accent" style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-1 text-xs text-muted">{toSquare} more to a small house and posting in Calgary Square.</p>
        </>
      )}
    </section>
  );
}
