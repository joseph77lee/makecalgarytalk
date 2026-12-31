import { useEffect, useRef, useState } from 'react';
import { reveal } from './reveal';
import { errorMessage, showToast } from './toast';

export interface ReportReasonOption<R extends string> {
  value: R;
  label: string;
}

/** Longest explanation; the server refuses more. */
export const REPORT_DETAILS_MAX = 300;

/** Sends the report; may resolve to the line to show instead of the usual thanks. Rejects when it was not sent. */
export type SendReport<R extends string> = (reason: R, details: string) => Promise<string | void>;

interface ReasonsProps<R extends string> {
  reasons: readonly ReportReasonOption<R>[];
  /** What sending this reason does, when it is more than a report. */
  warning?: (reason: R) => string | null;
  onReport: SendReport<R>;
  onClose: () => void;
}

/** Choose a reason, add details if you like, then send: nothing happens before "Send report" (requirement v2.37). */
export function ReportReasons<R extends string>({ reasons, warning, onReport, onClose }: ReasonsProps<R>) {
  const [reason, setReason] = useState<R | null>(null);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    reveal(panel.current);
  }, [reason]);

  const send = async () => {
    if (!reason) return;
    setBusy(true);
    try {
      showToast((await onReport(reason, details.trim())) || 'Report sent. Thank you.');
      onClose();
    } catch (e) {
      // Stay open, so nothing typed is lost.
      showToast(errorMessage(e), 'error');
      setBusy(false);
    }
  };

  return (
    <div ref={panel} className="w-full space-y-2 rounded-xl border border-line bg-panel p-2.5" role="group" aria-label="What is wrong with it?">
      <p className="text-[13px] font-semibold text-ink">What is wrong with it?</p>
      <div className="flex flex-wrap gap-1.5">
        {reasons.map((r) => (
          <button
            key={r.value}
            type="button"
            disabled={busy}
            aria-pressed={reason === r.value}
            onClick={() => setReason(r.value)}
            className={`min-h-9 rounded-full border px-3 text-[13px] ${reason === r.value ? 'border-ink bg-ink text-on-ink' : 'border-line bg-chip text-ink'}`}
          >
            {r.label}
          </button>
        ))}
      </div>
      {reason && (
        <>
          <textarea
            rows={2}
            className="block w-full resize-none rounded-xl border border-line bg-chip px-3 py-2 text-base text-ink placeholder:text-muted focus:outline-2 focus:outline-accent"
            placeholder="Add details (optional)"
            aria-label="Details (optional)"
            maxLength={REPORT_DETAILS_MAX}
            disabled={busy}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
          />
          <p className="text-[12px] text-muted">{warning?.(reason)} Only our team sees who reported it.</p>
        </>
      )}
      <div className="flex justify-end gap-1.5">
        <button type="button" disabled={busy} onClick={onClose} className="min-h-9 rounded-full bg-chip px-3 text-[13px] font-semibold text-ink">
          Cancel
        </button>
        <button type="button" disabled={busy || !reason} onClick={() => void send()} className="min-h-9 rounded-full bg-accent px-3 text-[13px] font-semibold text-on-accent disabled:opacity-60">
          {busy ? 'Sending…' : 'Send report'}
        </button>
      </div>
    </div>
  );
}

interface ButtonProps<R extends string> {
  reasons: readonly ReportReasonOption<R>[];
  warning?: (reason: R) => string | null;
  onReport: SendReport<R>;
  /** I reported it before: the button says so and does nothing. */
  reported: boolean;
  small?: boolean;
}

/** One "Report" button for everything neighbours write; it opens the form in its place. */
export function ReportButton<R extends string>({ reasons, warning, onReport, reported, small = false }: ButtonProps<R>) {
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const done = sent || reported;
  const send: SendReport<R> = async (reason, details) => {
    const line = await onReport(reason, details);
    setSent(true);
    return line;
  };
  if (open) return <ReportReasons reasons={reasons} warning={warning} onReport={send} onClose={() => setOpen(false)} />;
  return (
    <button type="button" disabled={done} onClick={() => setOpen(true)} className={`${small ? SMALL_BUTTON : 'min-h-9 rounded-full bg-chip px-3 text-[13px] font-semibold'} disabled:opacity-60`}>
      {done ? 'Reported' : 'Report'}
    </button>
  );
}

/** Small actions under a comment, note or guestbook entry. */
export const SMALL_BUTTON = 'min-h-8 shrink-0 rounded-full border border-line bg-panel px-2.5 text-[12.5px] font-semibold text-ink';
