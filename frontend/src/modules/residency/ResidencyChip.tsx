import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useResidency } from './liveStore';
import { MessageLine } from './MessageLine';
import { VERIFY_EXPLAINER, chipLabel, formatDay, progressText } from './text';

/**
 * "🏠 Verify I live here (N/3)" chip while a Visitor of my community or moving (requirement.md
 * v1.54 §5.1, §6.3). It never pops up by itself; it opens the verify sheet. The switch question
 * ("You are in X. Make it your community?") shows after a check from another community.
 */
export function ResidencyChip() {
  const status = useResidency((s) => s.status);
  const switchOffer = useResidency((s) => s.switchOffer);
  const [open, setOpen] = useState(false);
  // A check that counted a day or verified shows under the chip for a few seconds: an automatic
  // check on open (§6.3) or a successful check from the sheet (which then closes).
  const note = useResidency((s) => s.notice);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => useResidency.getState().clearNotice(), 4000);
    return () => clearTimeout(t);
  }, [note]);
  const label = status && chipLabel(status);
  return (
    <span className="relative">
      {note && !open && (
        <p role="status" className="pointer-events-none absolute left-1/2 top-full z-10 mt-1 w-max max-w-[18rem] -translate-x-1/2 rounded-2xl bg-emerald-50/95 px-3 py-1.5 text-center text-xs text-emerald-800 shadow-sm">
          {note}
        </p>
      )}
      {label && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="pointer-events-auto flex h-10 shrink-0 items-center gap-1 rounded-full bg-amber-100/95 px-3 text-xs font-semibold text-amber-800 shadow-sm backdrop-blur"
        >
          <span aria-hidden>🏠</span>
          {label}
        </button>
      )}
      {open && label && createPortal(
        <VerifySheet
          onClose={() => setOpen(false)}
          onDone={() => {
            useResidency.setState({ notice: useResidency.getState().message?.text ?? null });
            setOpen(false);
          }}
        />,
        document.body,
      )}
      {switchOffer && createPortal(<SwitchQuestion />, document.body)}
    </span>
  );
}

function VerifySheet({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const status = useResidency((s) => s.status);
  const checking = useResidency((s) => s.checking);
  const message = useResidency((s) => s.message);
  const checkIn = useResidency((s) => s.checkIn);
  const cancelMove = useResidency((s) => s.cancelMove);
  if (!status) return null;
  const c = status.my_community;
  const moving = status.status === 'moving';
  const title = moving ? 'Moving' : 'Verify I live here';

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/25 p-4 sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-label={title}
        className="max-h-[calc(100dvh-2rem)] w-full max-w-sm overflow-y-auto rounded-3xl bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-800">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-600">
            ✕
          </button>
        </div>
        {c?.visitor && (
          <div className="mb-3">
            <div className="mb-1 flex gap-1.5" aria-label={`${c.days ?? 0} of ${c.needed} days`}>
              {Array.from({ length: c.needed }, (_, i) => (
                <span key={i} className={`h-2 flex-1 rounded-full ${i < (c.days ?? 0) ? 'bg-emerald-400' : 'bg-slate-200'}`} />
              ))}
            </div>
            <p className="text-sm text-slate-700">{progressText(status)}</p>
          </div>
        )}
        {moving && status.community && (
          <p className="mb-2 text-xs text-slate-500">
            Until then you stay a resident of {status.community.name}
            {status.move && <> (move started {formatDay(status.move.started_on)})</>}.
          </p>
        )}
        {!moving && <p className="mb-3 text-xs text-slate-600">{VERIFY_EXPLAINER}</p>}
        {c?.checked_today && <p className="mb-2 text-xs text-slate-500">Today is counted. Come back on another day.</p>}
        <button
          type="button"
          onClick={() =>
            void checkIn().then(() => {
              // Counted or verified: close; problems and the switch question stay readable.
              const s = useResidency.getState();
              if (s.message?.tone === 'ok' && !s.switchOffer) onDone();
            })
          }
          disabled={checking || !!c?.checked_today}
          className="w-full rounded-2xl bg-emerald-500 py-2.5 text-sm font-semibold text-white active:scale-[0.98] disabled:bg-slate-200 disabled:text-slate-500"
        >
          {checking ? 'Checking your location…' : c?.checked_today ? '✓ Today is counted' : `🏠 I'm at home in ${c?.name ?? 'my community'}`}
        </button>
        <MessageLine message={message} />
        {moving && (
          <button type="button" onClick={() => void cancelMove()} className="mt-3 w-full rounded-2xl bg-slate-100 py-2 text-sm text-slate-600">
            Cancel the move
          </button>
        )}
        <p className="mt-3 text-[11px] text-slate-400">🔒 Used only to check you are in your community. Your exact location is never stored.</p>
      </div>
    </div>
  );
}

function SwitchQuestion() {
  const offer = useResidency((s) => s.switchOffer);
  const mine = useResidency((s) => s.status?.my_community?.name);
  const acceptSwitch = useResidency((s) => s.acceptSwitch);
  const declineSwitch = useResidency((s) => s.declineSwitch);
  if (!offer) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/25 p-4 sm:items-center">
      <div role="dialog" aria-label="Change my community?" className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-xl">
        <p className="text-3xl" aria-hidden>
          📍
        </p>
        <h2 className="mt-1 text-lg font-bold text-slate-800">You are in {offer.name}</h2>
        <p className="mt-1 text-sm text-slate-600">
          Make it your community? {mine ? `Your help already given to ${mine} stays there.` : ''} Today counts as your first day here.
        </p>
        <div className="mt-4 flex gap-2">
          <button type="button" onClick={declineSwitch} className="flex-1 rounded-2xl bg-slate-100 py-2.5 text-sm text-slate-600">
            No, keep {mine ?? 'mine'}
          </button>
          <button type="button" onClick={() => void acceptSwitch()} className="flex-1 rounded-2xl bg-emerald-500 py-2.5 text-sm font-semibold text-white">
            Yes, I live here
          </button>
        </div>
      </div>
    </div>
  );
}
