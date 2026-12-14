import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AdminSheet } from './AdminSheet';
import { fetchIsOperator } from './ops';

/** On Home, for operators only: the way into the admin screen. */
export function OperatorCard({ client, userKey }: { client: SupabaseClient; userKey: string }) {
  const [operator, setOperator] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let alive = true;
    fetchIsOperator(client)
      .then((o) => alive && setOperator(o))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [client, userKey]);
  if (!operator) return null;
  return (
    <>
      <section className="panel flex items-center justify-between gap-2 px-3 py-2.5" aria-label="Operator">
        <div>
          <h2 className="text-[15px] font-bold">Operator tools</h2>
          <p className="text-[12.5px] text-muted">Reports, Calgary Today, questions, market switch, metrics</p>
        </div>
        <button type="button" onClick={() => setOpen(true)} className="min-h-10 rounded-xl bg-accent px-3 text-[13px] font-semibold text-on-accent">
          Open
        </button>
      </section>
      {open && <AdminSheet client={client} onClose={() => setOpen(false)} />}
    </>
  );
}
