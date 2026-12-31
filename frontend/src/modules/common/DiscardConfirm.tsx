import { reveal } from './reveal';

interface Props {
  question: string;
  /** What is lost, or what stays. */
  text: string;
  onKeep: () => void;
  onDiscard: () => void;
}

/** Asked when a sheet with something unsaved in it is closed (requirement v2.40 §7.4, v2.41 §13.3). */
export function DiscardConfirm({ question, text, onKeep, onDiscard }: Props) {
  return (
    <div ref={reveal} className="space-y-2 rounded-xl border border-line bg-chip p-3 text-[13px]" role="group" aria-label={question}>
      <p className="font-semibold">{question}</p>
      <p>{text}</p>
      <div className="flex flex-wrap justify-end gap-1.5">
        <button type="button" onClick={onKeep} className="min-h-9 rounded-full bg-panel px-3 font-semibold">
          Keep writing
        </button>
        <button type="button" onClick={onDiscard} className="min-h-9 rounded-full bg-accent px-3 font-semibold text-on-accent">
          Discard
        </button>
      </div>
    </div>
  );
}
