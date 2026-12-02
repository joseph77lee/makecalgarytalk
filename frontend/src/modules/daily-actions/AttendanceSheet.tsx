import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { getSupabaseClient, readSupabaseConfig } from '../common';
import { api, type AttendanceBoard, type AttendanceRow } from './api';
import { checkInText, monthName } from './attendanceText';

/**
 * The Welcome sign's sheet (requirement.md v1.55 §7.6d): tapping my community's sign checks in for
 * the day (once, no energy) and shows the month's attendance board; another community's sign shows
 * its board only. Ties share a rank, listed by nickname; days only, never times.
 */
export function AttendanceSheet({ communityId, communityName, mine, onClose, onCheckedIn }: { communityId: string; communityName: string; mine: boolean; onClose: () => void; onCheckedIn?: () => void }) {
  const [board, setBoard] = useState<AttendanceBoard | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const cfg = readSupabaseConfig();
    if (!cfg.ok) return;
    const c = getSupabaseClient(cfg.config);
    (mine ? api.checkInAttendance(c) : api.attendanceBoard(c, communityId))
      .then((b) => {
        if (!live) return;
        setBoard(b);
        if (b.result === 'checked_in') onCheckedIn?.();
      })
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
    // checks in once per opening
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [communityId, mine]);

  const note = board && checkInText(board);
  const row = (r: AttendanceRow, i: number) => (
    <li key={`${r.rank}-${r.nickname}-${i}`} className={`flex items-center justify-between rounded-xl px-3 py-1.5 text-sm ${r.me ? 'bg-amber-100 font-semibold' : i % 2 ? 'bg-white' : 'bg-slate-50'}`}>
      <span className="flex items-center gap-2">
        <span className="w-6 text-right text-slate-500">{r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : r.rank}</span>
        <span className="text-slate-800">{r.nickname}</span>
      </span>
      <span className="text-slate-600">{r.days} {r.days === 1 ? 'day' : 'days'}</span>
    </li>
  );

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/25 p-4 sm:items-center" onClick={onClose}>
      <div role="dialog" aria-label={`${communityName} attendance`} className="max-h-[calc(100dvh-2rem)] w-full max-w-sm overflow-y-auto rounded-3xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-800">🪧 {communityName}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-600">
            ✕
          </button>
        </div>
        {note && (
          <p role="status" className="mb-3 rounded-2xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
            {note}
          </p>
        )}
        {error && <p className="mb-3 rounded-2xl bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}
        {!board && !error && <p className="text-sm text-slate-500">Loading…</p>}
        {board && (
          <>
            <h3 className="mb-1 text-sm font-semibold text-slate-700">{monthName(board.month)} check-ins</h3>
            {board.top.length === 0 ? (
              <p className="rounded-2xl bg-slate-50 px-3 py-2 text-xs text-slate-500">Nobody yet this month. Tap the Welcome sign every day to lead the board!</p>
            ) : (
              <ol className="space-y-0.5">{board.top.map(row)}</ol>
            )}
            {board.me && !board.top.some((r) => r.me) && (
              <p className="mt-2 text-xs text-slate-600">
                You: {board.me.days} {board.me.days === 1 ? 'day' : 'days'}
                {board.me.rank ? ` · #${board.me.rank}` : ''}
              </p>
            )}
            {board.last_month_top && board.last_month_top.length > 0 && (
              <>
                <h3 className="mb-1 mt-3 text-sm font-semibold text-slate-700">Last month</h3>
                <ol className="space-y-0.5">{board.last_month_top.map(row)}</ol>
              </>
            )}
            {board.verified_only && <p className="mt-2 text-[11px] text-slate-400">Verified Residents only.</p>}
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
