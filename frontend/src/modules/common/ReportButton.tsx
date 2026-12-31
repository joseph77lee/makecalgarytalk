import { useState } from 'react';
import { reveal } from './reveal';

export interface ReportReasonOption<R extends string> {
  value: R;
  label: string;
}

/** The reasons to choose from; nothing is sent before one is tapped (requirement v2.36). */
export function ReportReasons<R extends string>({ reasons, onReport, onCancel }: { reasons: readonly ReportReasonOption<R>[]; onReport: (reason: R) => Promise<unknown>; onCancel: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <div ref={reveal} className="w-full space-y-1.5 rounded-xl border border-line bg-panel p-2.5" role="group" aria-label="What is wrong with it?">
      <p className="text-[13px] font-semibold text-ink">What is wrong with it?</p>
      <div className="flex flex-wrap gap-1.5">
        {reasons.map((r) => (
          <button
            key={r.value}
            type="button"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void onReport(r.value).finally(() => setBusy(false));
            }}
            className="min-h-9 rounded-full border border-line bg-chip px-3 text-[13px] text-ink disabled:opacity-60"
          >
            {r.label}
          </button>
        ))}
        <button type="button" disabled={busy} onClick={onCancel} className="min-h-9 px-2 text-[13px] text-muted">
          Cancel
        </button>
      </div>
    </div>
  );
}

/** One "Report" button for everything neighbours write; it opens the reasons in its place. */
export function ReportButton<R extends string>({ reasons, onReport, small = false }: { reasons: readonly ReportReasonOption<R>[]; onReport: (reason: R) => Promise<unknown>; small?: boolean }) {
  const [open, setOpen] = useState(false);
  if (open) return <ReportReasons reasons={reasons} onReport={(r) => onReport(r).then(() => setOpen(false))} onCancel={() => setOpen(false)} />;
  return (
    <button
      type="button"
      onClick={() => setOpen(true)}
      className={small ? SMALL_BUTTON : 'min-h-9 rounded-full bg-chip px-3 text-[13px] font-semibold'}
    >
      Report
    </button>
  );
}

/** Small actions under a comment, note or guestbook entry. */
export const SMALL_BUTTON = 'min-h-8 shrink-0 rounded-full border border-line bg-panel px-2.5 text-[12.5px] font-semibold text-ink';
