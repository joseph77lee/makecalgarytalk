import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { errorMessage, showToast } from '../common';
import { fetchPrefs, NOTIFY_LABEL, setPref, type NotifyKind, type NotifyPrefs } from './notify';

/** Email notification toggles on Home (requirement §6.1, §14): each kind can be turned off. */
export function NotifySettings({ client }: { client: SupabaseClient }) {
  const [prefs, setPrefs] = useState<NotifyPrefs | null>(null);
  useEffect(() => {
    let alive = true;
    fetchPrefs(client)
      .then((p) => alive && setPrefs(p))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [client]);
  if (!prefs) return null;
  const toggle = (kind: NotifyKind, on: boolean) => {
    setPref(client, kind, on)
      .then(setPrefs)
      .catch((e) => showToast(errorMessage(e), 'error'));
  };
  const rows: [NotifyKind, boolean][] = [
    ['guestbook', prefs.guestbook],
    ['trade_reminder', prefs.tradeReminder],
  ];
  return (
    <section className="panel space-y-1.5 px-3 py-2.5" aria-label="Email notifications">
      <h2 className="text-[15px] font-bold">Email notifications</h2>
      {rows.map(([kind, on]) => (
        <label key={kind} className="flex min-h-10 items-center justify-between gap-3 text-[13.5px]">
          <span>{NOTIFY_LABEL[kind]}</span>
          <input type="checkbox" role="switch" checked={on} onChange={(e) => toggle(kind, e.target.checked)} className="size-5 accent-[var(--accent)]" />
        </label>
      ))}
      <p className="text-[12px] text-muted">At most {prefs.dailyCap} emails a day, sent to your sign-in email. No newsletters.</p>
    </section>
  );
}
