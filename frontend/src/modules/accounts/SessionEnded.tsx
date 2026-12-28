import { useEffect, useRef } from 'react';
import { useAccount } from './store';

/** The sign-in ended without the user asking (requirement v2.33 §6.1). `onSignIn` is left out where the sign-in form is already on screen. */
export function SessionEnded({ onSignIn }: { onSignIn?: () => void }) {
  const ended = useAccount((s) => s.ended);
  const dismiss = useAccount((s) => s.dismissEnded);
  const box = useRef<HTMLElement>(null);
  // It sits at the top of the page; someone far down a list would otherwise never see it.
  useEffect(() => {
    if (ended) box.current?.scrollIntoView({ block: 'nearest' });
  }, [ended]);
  if (!ended) return null;
  return (
    <section ref={box} className="panel pointer-events-auto scroll-mt-2 space-y-2 border-accent px-3 py-2.5" role="alert" aria-label="You’re signed out">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-bold">You’re signed out</h2>
          <p className="text-[13px] text-muted">Your sign-in ended. Sign in again to post, message and trade.</p>
        </div>
        <button type="button" aria-label="Close" onClick={dismiss} className="grid size-8 flex-none place-items-center rounded-full bg-chip text-muted">
          ✕
        </button>
      </div>
      {onSignIn && (
        <button type="button" onClick={onSignIn} className="min-h-11 w-full rounded-xl bg-accent px-4 font-semibold text-on-accent">
          Sign in again
        </button>
      )}
    </section>
  );
}
