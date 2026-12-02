import { useState } from 'react';
import { createPortal } from 'react-dom';
import { GUIDE_CARDS, type GuideKey } from './guideCards';

/**
 * "?" button on the island: opens the guide; it never opens by itself (§5.3). The guide is also the
 * starter checklist: cards in `done` show ✓ (v1.57), with no reward and no pop-up.
 */
export function GuideButton({ done = {} }: { done?: Partial<Record<GuideKey, boolean>> }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="How to play"
        title="How to play"
        className="flex h-10 w-10 items-center justify-center rounded-full bg-white/85 text-lg font-bold text-slate-700 shadow-sm backdrop-blur"
      >
        ?
      </button>
      {open &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/25 p-4 sm:items-center" onClick={() => setOpen(false)}>
            <div
              role="dialog"
              aria-label="How to play"
              className="max-h-[calc(100dvh-2rem)] w-full max-w-sm overflow-y-auto rounded-3xl bg-white p-5 shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-lg font-bold text-slate-800">How to play</h2>
                <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-600">
                  ✕
                </button>
              </div>
              <ol className="space-y-2">
                {GUIDE_CARDS.map((c, i) => (
                  <li key={c.key} className={`flex items-start gap-3 rounded-2xl p-3 ${done[c.key] ? 'bg-emerald-50' : 'bg-sky-50'}`}>
                    <span className="text-3xl" aria-hidden>
                      {c.icon}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-slate-800">
                        {i + 1}. {c.title}
                      </span>
                      <span className="block text-xs text-slate-600">{c.text}</span>
                    </span>
                    {done[c.key] && (
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-400 text-sm font-bold text-white" aria-label="Done">
                        ✓
                      </span>
                    )}
                  </li>
                ))}
              </ol>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
