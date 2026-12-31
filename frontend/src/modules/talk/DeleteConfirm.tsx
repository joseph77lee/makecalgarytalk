import type { ReactNode } from 'react';
import { reveal } from '../common';

interface Props {
  question: string;
  busy: boolean;
  onKeep: () => void;
  onDelete: () => void;
  /** What deleting does. */
  children: ReactNode;
}

/** Asked before deleting my own post or comment. */
export function DeleteConfirm({ question, busy, onKeep, onDelete, children }: Props) {
  return (
    <div ref={reveal} className="space-y-2 rounded-xl border border-line bg-chip p-3 text-[13px]" role="group" aria-label={question}>
      <p className="font-semibold">{question}</p>
      <p>{children}</p>
      <div className="flex flex-wrap justify-end gap-1.5">
        <button type="button" disabled={busy} onClick={onKeep} className="min-h-9 rounded-full bg-panel px-3 font-semibold">
          Keep it
        </button>
        <button type="button" disabled={busy} onClick={onDelete} className="min-h-9 rounded-full bg-accent px-3 font-semibold text-on-accent disabled:opacity-60">
          {busy ? 'Deleting…' : 'Yes, delete'}
        </button>
      </div>
    </div>
  );
}
