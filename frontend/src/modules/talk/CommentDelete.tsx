import { useState } from 'react';
import { errorMessage, showToast, SMALL_BUTTON } from '../common';
import { DeleteConfirm } from './DeleteConfirm';

/** "Delete" under my own comment, asked first (requirement v2.40 §7.2). */
export function CommentDelete({ onDelete }: { onDelete: () => Promise<void> }) {
  const [step, setStep] = useState<'ask' | 'busy' | null>(null);
  const remove = async () => {
    setStep('busy');
    try {
      await onDelete();
      showToast('Your comment is deleted.');
    } catch (e) {
      setStep('ask');
      showToast(errorMessage(e), 'error');
    }
  };
  return (
    <div className="mt-1.5">
      {step ? (
        <DeleteConfirm question="Delete this comment?" busy={step === 'busy'} onKeep={() => setStep(null)} onDelete={() => void remove()}>
          It goes away for everyone. Materials it earned are taken back. This cannot be undone.
        </DeleteConfirm>
      ) : (
        <button type="button" onClick={() => setStep('ask')} className={SMALL_BUTTON}>
          Delete
        </button>
      )}
    </div>
  );
}
