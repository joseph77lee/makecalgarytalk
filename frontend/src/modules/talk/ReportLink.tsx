import { useState } from 'react';
import { REPORT_REASONS, type ReportReason } from './talk';

/** A small "Report" link that opens the reasons (comments, guestbook entries; requirement v2.7 §12.1). */
export function ReportLink({ onReport, label = 'Report' }: { onReport: (reason: ReportReason) => Promise<void>; label?: string }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-xs text-muted underline-offset-2 hover:underline">
        {label}
      </button>
    );
  }
  return (
    <div className="mt-1 flex flex-wrap gap-1.5" role="group" aria-label="Why report this?">
      {REPORT_REASONS.map((r) => (
        <button
          key={r.value}
          type="button"
          onClick={() => void onReport(r.value).then(() => setOpen(false))}
          className="min-h-8 rounded-full border border-line bg-panel px-2.5 text-[12.5px]"
        >
          {r.label}
        </button>
      ))}
      <button type="button" onClick={() => setOpen(false)} className="min-h-8 px-2 text-[12.5px] text-muted">
        Cancel
      </button>
    </div>
  );
}
