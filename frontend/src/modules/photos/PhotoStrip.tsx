import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { SupabaseClient } from '@supabase/supabase-js';
import { photoUrl } from './photos';

/** The small cover in a list row; nothing without a photo. `count` says how many more there are ("+3"). */
export function PhotoCover({ client, photos, count = false }: { client: SupabaseClient; photos: string[]; count?: boolean }) {
  if (!photos[0]) return null;
  const img = <img src={photoUrl(client, photos[0], true)} alt={count ? 'Photo' : ''} loading="lazy" className={`${count ? 'size-18' : 'size-14'} shrink-0 rounded-lg bg-line object-cover`} />;
  if (!count) return img;
  return (
    <span className="relative shrink-0">
      {img}
      {photos.length > 1 && (
        <span className="absolute right-1 bottom-1 rounded-full bg-black/65 px-1.5 text-[11.5px] font-semibold text-white">
          +{photos.length - 1}
          <span className="sr-only"> more</span>
        </span>
      )}
    </span>
  );
}

const ROUND = 'grid size-11 place-items-center rounded-full border border-white/40 bg-black/60 text-white';

// Drawn, not typed: a ‹ or ✕ from the font does not sit in the middle of the circle.
const ICON = { prev: 'M15.5 5l-7 7 7 7', next: 'M8.5 5l7 7-7 7', close: 'M6 6l12 12M18 6L6 18' };
function Icon({ d }: { d: string }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

/** Which photo a strip shows; the last one may stop short of its own left edge, hence the rounding. */
const step = (strip: HTMLElement) => Math.max(1, strip.scrollWidth > strip.clientWidth ? (strip.lastElementChild as HTMLElement).offsetLeft / Math.max(1, strip.children.length - 1) : strip.clientWidth);
const shown = (strip: HTMLElement) => Math.round(strip.scrollLeft / step(strip));
const show = (strip: HTMLElement | null, i: number, behavior: ScrollBehavior = 'smooth') => strip?.scrollTo({ left: i * step(strip), behavior });

/** Photos of an open listing or post: swipe sideways (arrows with a mouse), tap one to see it whole. */
export function PhotoStrip({ client, photos, title }: { client: SupabaseClient; photos: string[]; title: string }) {
  const [viewing, setViewing] = useState<number | null>(null);
  const [at, setAt] = useState(0);
  const strip = useRef<HTMLUListElement>(null);
  // A mouse cannot swipe; touch-only devices keep the photo clear.
  const arrow = `${ROUND} absolute top-1/2 -translate-y-1/2 disabled:pointer-events-none disabled:opacity-0 not-any-pointer-fine:hidden`;
  if (photos.length === 0) return null;
  return (
    <>
      <div className="relative">
        <ul ref={strip} onScroll={(e) => setAt(shown(e.currentTarget))} aria-label="Photos" className="relative flex snap-x snap-mandatory gap-2 overflow-x-auto overscroll-x-contain [touch-action:pan-x_pan-y]">
          {photos.map((id, i) => (
            <li key={id} className={`shrink-0 snap-start ${photos.length === 1 ? 'w-full' : 'w-[86%]'}`}>
              <button type="button" onClick={() => setViewing(i)} aria-label={`Open photo ${i + 1} of ${photos.length}`} className="block w-full">
                <img src={photoUrl(client, id)} alt={`${title}, photo ${i + 1} of ${photos.length}`} className="aspect-[4/3] w-full rounded-xl bg-chip object-cover" />
              </button>
            </li>
          ))}
        </ul>
        {photos.length > 1 && (
          <>
            <button type="button" disabled={at === 0} onClick={() => show(strip.current, at - 1)} aria-label="Previous photo" className={`${arrow} left-2`}>
              <Icon d={ICON.prev} />
            </button>
            <button type="button" disabled={at === photos.length - 1} onClick={() => show(strip.current, at + 1)} aria-label="Next photo" className={`${arrow} right-2`}>
              <Icon d={ICON.next} />
            </button>
          </>
        )}
      </div>
      {viewing !== null && <PhotoViewer client={client} photos={photos} title={title} start={viewing} onClose={() => setViewing(null)} />}
    </>
  );
}

function PhotoViewer({ client, photos, title, start, onClose }: { client: SupabaseClient; photos: string[]; title: string; start: number; onClose: () => void }) {
  const strip = useRef<HTMLUListElement>(null);
  const [at, setAt] = useState(start);
  useEffect(() => {
    show(strip.current, start, 'instant');
  }, [start]);
  useEffect(() => {
    // Before the sheet's own Escape handler, so only the photo closes.
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && strip.current) {
        e.preventDefault();
        show(strip.current, shown(strip.current) + (e.key === 'ArrowRight' ? 1 : -1));
      }
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`Photos of ${title}`} className="fixed inset-0 z-[60] bg-black">
      <ul
        ref={strip}
        onScroll={(e) => setAt(shown(e.currentTarget))}
        className="relative flex size-full snap-x snap-mandatory overflow-x-auto overscroll-contain"
      >
        {photos.map((id, i) => (
          <li key={id} className="size-full shrink-0 snap-center">
            <img src={photoUrl(client, id)} alt={`${title}, photo ${i + 1} of ${photos.length}`} className="size-full object-contain" />
          </li>
        ))}
      </ul>
      <button type="button" autoFocus onClick={onClose} aria-label="Close photo" className={`${ROUND} absolute top-[max(12px,env(safe-area-inset-top))] right-3`}>
        <Icon d={ICON.close} />
      </button>
      {photos.length > 1 && (
        <div className="absolute inset-x-0 bottom-[max(16px,env(safe-area-inset-bottom))] flex items-center justify-center gap-4 text-white">
          <button type="button" disabled={at === 0} onClick={() => show(strip.current, at - 1)} aria-label="Previous photo" className={`${ROUND} disabled:opacity-30`}>
            <Icon d={ICON.prev} />
          </button>
          <span className="rounded-full bg-black/60 px-2 text-[14px] tabular-nums" aria-live="polite">
            {at + 1} / {photos.length}
          </span>
          <button type="button" disabled={at === photos.length - 1} onClick={() => show(strip.current, at + 1)} aria-label="Next photo" className={`${ROUND} disabled:opacity-30`}>
            <Icon d={ICON.next} />
          </button>
        </div>
      )}
    </div>,
    document.body,
  );
}
