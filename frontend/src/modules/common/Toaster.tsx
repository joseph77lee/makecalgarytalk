import { useToasts } from './toast';

const TONE: Record<'info' | 'reward' | 'error', string> = {
  info: 'text-ink',
  reward: 'text-ink',
  error: 'text-accent',
};

/** Renders toasts above the bottom navigation, or at the top of the screen while a bottom sheet is
 * open (above the nav they covered the sheet's deal strip and its next button). */
export function Toaster() {
  const toasts = useToasts((s) => s.toasts);
  const sheetOpen = useToasts((s) => s.sheets > 0);
  const place = sheetOpen ? 'top-[max(12px,env(safe-area-inset-top))]' : 'bottom-[calc(max(10px,env(safe-area-inset-bottom))+80px)]';
  return (
    <div aria-live="polite" className={`pointer-events-none fixed inset-x-0 ${place} z-[60] flex flex-col items-center gap-2 px-3`}>
      {toasts.map((t) => (
        <p key={t.id} role={t.tone === 'error' ? 'alert' : 'status'} className={`panel px-4 py-2 text-sm font-semibold ${TONE[t.tone]}`}>
          {t.tone === 'reward' && <span className="mr-1.5 text-gold">◆</span>}
          {t.text}
        </p>
      ))}
    </div>
  );
}
