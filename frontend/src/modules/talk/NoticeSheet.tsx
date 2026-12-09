import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { BottomSheet, errorMessage, useServerTime } from '../common';
import { dayLabel, fetchNotices, type Notice } from './talk';

/** The notice board in the square: operator notices only (requirement.md v2.1 §7.3). */
export function NoticeSheet({ client, onClose }: { client: SupabaseClient; onClose: () => void }) {
  const today = useServerTime((s) => s.value?.calgaryDay);
  const [notices, setNotices] = useState<Notice[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetchNotices(client)
      .then((n) => alive && setNotices(n))
      .catch((e: unknown) => alive && setError(errorMessage(e)));
    return () => {
      alive = false;
    };
  }, [client]);

  return (
    <BottomSheet title="Notice board" onClose={onClose}>
      <p className="mb-2 text-sm text-muted">Notices from the MakeCalgaryTalk team.</p>
      {error && (
        <p className="text-accent" role="alert">
          {error}
        </p>
      )}
      {!notices && !error && <p className="text-muted">Loading…</p>}
      {notices?.length === 0 && <p className="text-muted">No notices right now.</p>}
      <div className="space-y-2">
        {notices?.map((n) => (
          <article key={n.id} className="rounded-xl bg-chip px-3 py-2">
            <p className="text-[12.5px] text-muted">{dayLabel(n.day, n.daysAgo, today)}</p>
            <p className="whitespace-pre-wrap break-words">{n.body}</p>
          </article>
        ))}
      </div>
    </BottomSheet>
  );
}
