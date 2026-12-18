import { useEffect, type ReactNode } from 'react';

interface Props {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** 'tall' uses most of the phone viewport for comfortable reading and commenting (M14B). */
  size?: 'default' | 'tall';
  /** Optional control left of the title (e.g. ← Back for in-sheet detail navigation). */
  headerLeft?: ReactNode;
  /** Optional control right of the title, before the close button (e.g. 🔍 Search toggle). */
  headerRight?: ReactNode;
  /** Optional sticky footer pinned below the scroll area (e.g. comment composer). */
  footer?: ReactNode;
}

/**
 * A sheet over the page (above the navigation), with its own scroll and a max height so its top
 * and bottom stay on a phone screen. Escape or the backdrop closes it.
 */
export function BottomSheet({ title, onClose, children, size = 'default', headerLeft, headerRight, footer }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Use dynamic viewport height (dvh) so iOS Safari/Chrome toolbars never push the header & Close button off-screen.
  const heightClass = size === 'tall' ? 'h-[88dvh] max-h-[88dvh]' : 'max-h-[82dvh]';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center pt-[max(12px,env(safe-area-inset-top))]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      {/* Backdrop: a click outside closes (the Close button and Escape do the same for keyboards). */}
      <div aria-hidden="true" className="absolute inset-0 bg-black/25" onClick={onClose} />
      <div className={`panel relative mx-2 mb-[max(8px,env(safe-area-inset-bottom))] flex ${heightClass} w-full max-w-[560px] flex-col overflow-hidden sm:mx-2.5 sm:mb-[max(10px,env(safe-area-inset-bottom))]`}>
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-3 py-2.5">
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            {headerLeft}
            <h2 className="truncate text-[17px] font-bold">{title}</h2>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {headerRight}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              title="Close"
              className="grid size-9 place-items-center rounded-full border border-line bg-chip text-ink hover:border-accent/40"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain px-3.5 py-3 [-webkit-overflow-scrolling:touch]">
          {children}
        </div>
        {footer && <div className="shrink-0 border-t border-line bg-panel px-3 py-2">{footer}</div>}
      </div>
    </div>
  );
}
