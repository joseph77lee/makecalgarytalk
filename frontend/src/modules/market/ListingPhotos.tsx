import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { SupabaseClient } from '@supabase/supabase-js';
import { photoUrl } from './photos';

/** The small cover in a list row; nothing when the listing has no photo. */
export function Cover({ client, photos }: { client: SupabaseClient; photos: string[] }) {
  if (!photos[0]) return null;
  return <img src={photoUrl(client, photos[0], true)} alt="" loading="lazy" className="size-14 shrink-0 rounded-lg bg-line object-cover" />;
}

/** Photos of an open listing: swipe sideways, tap one to see it whole. */
export function ListingPhotos({ client, photos, title }: { client: SupabaseClient; photos: string[]; title: string }) {
  const [viewing, setViewing] = useState<number | null>(null);
  if (photos.length === 0) return null;
  return (
    <>
      <ul aria-label="Photos" className="flex snap-x snap-mandatory gap-2 overflow-x-auto overscroll-x-contain [touch-action:pan-x_pan-y]">
        {photos.map((id, i) => (
          <li key={id} className={`shrink-0 snap-start ${photos.length === 1 ? 'w-full' : 'w-[86%]'}`}>
            <button type="button" onClick={() => setViewing(i)} aria-label={`Open photo ${i + 1} of ${photos.length}`} className="block w-full">
              <img src={photoUrl(client, id)} alt={`${title}, photo ${i + 1} of ${photos.length}`} className="aspect-[4/3] w-full rounded-xl bg-chip object-cover" />
            </button>
          </li>
        ))}
      </ul>
      {viewing !== null && <PhotoViewer client={client} photos={photos} title={title} start={viewing} onClose={() => setViewing(null)} />}
    </>
  );
}

function PhotoViewer({ client, photos, title, start, onClose }: { client: SupabaseClient; photos: string[]; title: string; start: number; onClose: () => void }) {
  const strip = useRef<HTMLUListElement>(null);
  const [at, setAt] = useState(start);
  const go = (i: number, behavior: ScrollBehavior = 'smooth') => strip.current?.scrollTo({ left: i * strip.current.clientWidth, behavior });
  useEffect(() => {
    strip.current?.scrollTo({ left: start * strip.current.clientWidth, behavior: 'instant' });
  }, [start]);
  useEffect(() => {
    // Before the sheet's own Escape handler, so only the photo closes.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  const round = 'grid size-11 place-items-center rounded-full border border-white/40 bg-black/60 text-[20px] font-bold text-white';
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`Photos of ${title}`} className="fixed inset-0 z-[60] bg-black">
      <ul
        ref={strip}
        onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))}
        className="flex size-full snap-x snap-mandatory overflow-x-auto overscroll-contain"
      >
        {photos.map((id, i) => (
          <li key={id} className="size-full shrink-0 snap-center">
            <img src={photoUrl(client, id)} alt={`${title}, photo ${i + 1} of ${photos.length}`} className="size-full object-contain" />
          </li>
        ))}
      </ul>
      <button type="button" autoFocus onClick={onClose} aria-label="Close photo" className={`${round} absolute top-[max(12px,env(safe-area-inset-top))] right-3`}>
        ✕
      </button>
      {photos.length > 1 && (
        <div className="absolute inset-x-0 bottom-[max(16px,env(safe-area-inset-bottom))] flex items-center justify-center gap-4 text-white">
          <button type="button" disabled={at === 0} onClick={() => go(at - 1)} aria-label="Previous photo" className={`${round} disabled:opacity-30`}>
            ‹
          </button>
          <span className="rounded-full bg-black/60 px-2 text-[14px] tabular-nums" aria-live="polite">
            {at + 1} / {photos.length}
          </span>
          <button type="button" disabled={at === photos.length - 1} onClick={() => go(at + 1)} aria-label="Next photo" className={`${round} disabled:opacity-30`}>
            ›
          </button>
        </div>
      )}
    </div>,
    document.body,
  );
}
