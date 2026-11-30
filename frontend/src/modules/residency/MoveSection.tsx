import { useState } from 'react';
import { useResidency } from './liveStore';
import { MessageLine } from './MessageLine';
import { MOVE_EXPLAINER, formatDay, moveAvailability, progressText } from './text';

/**
 * "My community" part of the profile sheet (requirement.md v1.54 §6.3–§6.4): my community and my
 * role there, and "Change my community" (instant before verification; a move after). The app
 * opens the community picker through `onChange`.
 */
export function MoveSection({ onChange }: { onChange: () => void }) {
  const status = useResidency((s) => s.status);
  const message = useResidency((s) => s.message);
  const cancelMove = useResidency((s) => s.cancelMove);
  const [confirming, setConfirming] = useState(false);
  if (!status?.my_community) return null;
  const mine = status.my_community;
  const can = status.can_move;
  const verified = status.status === 'verified';

  return (
    <div className="mt-4 border-t border-slate-100 pt-4">
      <h3 className="text-sm font-semibold text-slate-700">My community</h3>
      {verified && status.community ? (
        <p className="mt-1 text-sm text-slate-600">
          {status.community.name} <span className="text-emerald-600">✓ Verified Resident</span>
          <span className="block text-[11px] text-slate-400">since {formatDay(status.community.verified_on)}</span>
        </p>
      ) : (
        <p className="mt-1 text-sm text-slate-600">
          {mine.name} <span className="text-amber-700">· Visitor</span>
          <span className="block text-[11px] text-slate-400">{progressText(status)}</span>
        </p>
      )}

      {status.status === 'moving' ? (
        <>
          {status.community && <p className="mt-2 text-xs text-slate-500">Still a resident of {status.community.name} until the move is done.</p>}
          <button type="button" onClick={() => void cancelMove()} className="mt-2 w-full rounded-2xl bg-slate-100 py-2 text-sm text-slate-600">
            Cancel the move
          </button>
        </>
      ) : verified && confirming ? (
        <div className="mt-2 rounded-2xl bg-slate-50 p-3">
          <p className="text-xs text-slate-600">{MOVE_EXPLAINER}</p>
          <p className="mt-1 text-xs text-slate-500">{moveAvailability(can)}</p>
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={() => setConfirming(false)} className="flex-1 rounded-2xl bg-white py-2 text-sm text-slate-600 shadow-sm">
              Not now
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirming(false);
                onChange();
              }}
              className="flex-1 rounded-2xl bg-indigo-500 py-2 text-sm font-semibold text-white"
            >
              Pick my new community
            </button>
          </div>
        </div>
      ) : (
        <>
          <button
            type="button"
            onClick={() => (verified ? setConfirming(true) : onChange())}
            disabled={verified && !can.allowed}
            className="mt-2 w-full rounded-2xl bg-slate-100 py-2 text-sm text-slate-600 disabled:opacity-50"
          >
            Change my community
          </button>
          {verified && !can.allowed && <p className="mt-1 text-[11px] text-slate-400">{moveAvailability(can)}</p>}
        </>
      )}
      <MessageLine message={message} />
    </div>
  );
}
