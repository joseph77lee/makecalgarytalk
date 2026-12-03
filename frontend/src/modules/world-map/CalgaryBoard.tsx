import { createPortal } from 'react-dom';
import type { BoardPost } from './api';
import { BOARD_ICON, boardDates } from './boardText';

/** The Calgary Board (requirement.md v1.59 §9): the operator's notices, events and maintenance for everyone. */
export function CalgaryBoard({ posts, onClose }: { posts: BoardPost[] | null; onClose: () => void }) {
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/25 p-4 sm:items-center" onClick={onClose}>
      <div role="dialog" aria-label="Calgary Board" className="max-h-[calc(100dvh-2rem)] w-full max-w-sm overflow-y-auto rounded-3xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-800">📌 Calgary Board</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-600">
            ✕
          </button>
        </div>
        {posts === null && <p className="text-sm text-slate-500">Loading…</p>}
        {posts && posts.length === 0 && <p className="rounded-2xl bg-slate-50 px-3 py-2 text-sm text-slate-500">No news for Calgary right now.</p>}
        <ul className="space-y-2">
          {posts?.map((p) => (
            <li key={p.id} className="rounded-2xl bg-sky-50 p-3">
              <p className="text-sm font-semibold text-slate-800">
                <span aria-hidden>{BOARD_ICON[p.kind]}</span> {p.title}
              </p>
              {boardDates(p) && <p className="text-[11px] font-semibold text-sky-700">{boardDates(p)}</p>}
              {p.body && <p className="mt-1 whitespace-pre-line text-xs text-slate-600">{p.body}</p>}
            </li>
          ))}
        </ul>
      </div>
    </div>,
    document.body,
  );
}
