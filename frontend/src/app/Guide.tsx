import { useState } from 'react';
import { createPortal } from 'react-dom';

/** The guide's picture cards (requirement.md v1.55 §5.3): the simplest words, in play order. */
const GUIDE_CARDS: { icon: string; title: string; text: string }[] = [
  {
    icon: '🏘️',
    title: 'Pick your neighbourhood',
    text: 'The game opens on the community you live in.',
  },
  {
    icon: '⚡',
    title: 'Help 3 times a day',
    text: 'Tap a place on the bar. It is built the next morning.',
  },
  {
    icon: '🪧',
    title: 'Check in at the Welcome sign',
    text: 'Tap it once a day to climb the monthly board.',
  },
  {
    icon: '🏠',
    title: 'Check in from your community on 3 days',
    text: 'Then you are a resident: your own house and more places to build.',
  },
  {
    icon: '🏛️',
    title: 'Build the Community Hall together',
    text: 'Residents with a linked account build it. Its builders become Founding Residents.',
  },
  {
    icon: '📰',
    title: 'Post neighbourhood news',
    text: 'The Hall opens local news for everyone to read.',
  },
];

/** "?" button on the island: opens the guide; it never opens by itself (§5.3). */
export function GuideButton() {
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
                  <li key={c.title} className="flex items-start gap-3 rounded-2xl bg-sky-50 p-3">
                    <span className="text-3xl" aria-hidden>
                      {c.icon}
                    </span>
                    <span>
                      <span className="block text-sm font-semibold text-slate-800">
                        {i + 1}. {c.title}
                      </span>
                      <span className="block text-xs text-slate-600">{c.text}</span>
                    </span>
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
