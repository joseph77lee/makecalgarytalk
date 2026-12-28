import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useToasts } from './toast';

interface Props {
  title: string;
  /** Optional quiet single-line subtitle under the title (e.g. counterpart role & status). */
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  /** 'tall' uses most of the viewport for comfortable reading and commenting (M14B). */
  size?: 'default' | 'tall';
  /** Optional control left of the title (e.g. ← Back for in-sheet detail navigation). */
  headerLeft?: ReactNode;
  /** Optional control right of the title, before the close button (e.g. 🔍 Search toggle). */
  headerRight?: ReactNode;
  /** Optional sticky footer pinned below the scroll area (e.g. comment composer). */
  footer?: ReactNode;
}

/** Track the visual viewport so soft keyboards on iOS & Android never push headers or composers off-screen. */
function useVisualViewport(): { top: number; height: number } | null {
  const [vv, setVv] = useState<{ top: number; height: number } | null>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const sync = () => {
      // Only override CSS inset-0 when the visual viewport actually differs from the layout viewport (e.g. soft keyboard open).
      const keyboardOpen = window.innerHeight - viewport.height > 80;
      if (keyboardOpen) {
        setVv({ top: Math.max(0, Math.round(viewport.offsetTop)), height: Math.round(viewport.height) });
      } else {
        setVv(null);
      }
    };
    viewport.addEventListener('resize', sync);
    viewport.addEventListener('scroll', sync);
    return () => {
      viewport.removeEventListener('resize', sync);
      viewport.removeEventListener('scroll', sync);
    };
  }, []);
  return vv;
}

/**
 * A sheet over the page (above the navigation), with its own scroll and a max height so its top
 * and bottom stay on screen across iOS, Android, tablets, and desktop. Escape or the backdrop closes it.
 * Rendered into document.body through a portal: inside the app's scrolling <main> (a momentum
 * scroller with its own z-index), iOS Safari let the fixed sheet drift with the list, sent touches
 * to the list behind it, and drew the bottom navigation over it.
 */
export function BottomSheet({ title, subtitle, onClose, children, size = 'default', headerLeft, headerRight, footer }: Props) {
  const vv = useVisualViewport();

  // While a sheet is open, toasts move to the top so they never cover its buttons.
  useEffect(() => {
    useToasts.getState().sheetOpened();
    return () => useToasts.getState().sheetClosed();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Use dynamic viewport height (dvh) normally, or full visualViewport height when a mobile keyboard is open.
  // From md (tablets, desktop) the sheet docks left with no backdrop and stops above the bottom
  // navigation (58px nav + its 10px/safe-area gap + 8px), so the nav and the map stay usable beside it.
  const heightClass = vv
    ? 'max-h-[calc(100%-8px)]'
    : size === 'tall'
      ? 'h-[88dvh] max-h-[88dvh] md:h-[calc(100dvh-max(12px,env(safe-area-inset-top))-max(10px,env(safe-area-inset-bottom))-66px)] md:max-h-[calc(100dvh-max(12px,env(safe-area-inset-top))-max(10px,env(safe-area-inset-bottom))-66px)]'
      : 'max-h-[82dvh] md:max-h-[calc(100dvh-max(12px,env(safe-area-inset-top))-max(10px,env(safe-area-inset-bottom))-66px)]';

  return createPortal(
    <div
      className="fixed inset-x-0 z-50 flex items-end justify-center px-2 pt-[max(12px,env(safe-area-inset-top))] sm:px-3 md:pointer-events-none md:justify-start md:px-3"
      style={vv ? { top: `${vv.top}px`, height: `${vv.height}px` } : { top: 0, bottom: 0 }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      {/* Mobile backdrop: a click outside closes; hidden on desktop so the 3D village stays draggable beside the panel. */}
      <div aria-hidden="true" className="fixed inset-0 bg-black/25 md:hidden" onClick={onClose} />
      <div className={`panel pointer-events-auto relative mb-[max(8px,env(safe-area-inset-bottom))] flex ${heightClass} w-full max-w-[560px] flex-col overflow-hidden sm:mb-[max(10px,env(safe-area-inset-bottom))] md:mb-[calc(max(10px,env(safe-area-inset-bottom))+66px)] md:max-w-[460px]`}>
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-3 py-2.5">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {headerLeft}
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-[16.5px] leading-tight font-bold">{title}</h2>
              {subtitle && <p className="truncate text-[11.5px] leading-tight text-muted">{subtitle}</p>}
            </div>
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
    </div>,
    document.body,
  );
}
