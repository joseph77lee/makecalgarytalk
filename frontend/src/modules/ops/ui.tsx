import { reveal } from '../common';

export const btn = 'min-h-9 rounded-full px-3 text-[13px] font-semibold disabled:opacity-50';
export const input = 'mt-1 min-h-10 w-full rounded-lg border border-line bg-panel px-2';

/** What a section shows until its data is there, or when it could not be read. */
export function Waiting({ error, onRetry }: { error: string | null; onRetry: () => void }) {
  if (!error) return <p className="text-muted">Loading…</p>;
  return (
    <div className="space-y-2" role="alert">
      <p>{error}</p>
      <button type="button" onClick={onRetry} className={`${btn} bg-chip`}>
        Try again
      </button>
    </div>
  );
}

interface AskProps {
  question: string;
  /** What happens after yes. */
  text: string;
  yes: string;
  busy: boolean;
  onYes: () => void;
  onNo: () => void;
}

/** Asked before an operator action that others see or that ends something (requirement v2.42 §20.1). */
export function Ask({ question, text, yes, busy, onYes, onNo }: AskProps) {
  return (
    <div ref={reveal} className="space-y-2 rounded-xl border border-accent/50 bg-chip p-3 text-[13px]" role="group" aria-label={question}>
      <p className="font-semibold">{question}</p>
      <p>{text}</p>
      <div className="flex flex-wrap justify-end gap-1.5">
        <button type="button" disabled={busy} onClick={onNo} className={`${btn} bg-panel`}>
          Go back
        </button>
        <button type="button" disabled={busy} onClick={onYes} className={`${btn} bg-accent text-on-accent`}>
          {yes}
        </button>
      </div>
    </div>
  );
}
