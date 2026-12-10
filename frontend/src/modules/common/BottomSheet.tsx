import { useEffect, type ReactNode } from 'react';

interface Props {
  title: string;
  onClose: () => void;
  children: ReactNode;
}

/**
 * A sheet over the page (above the navigation), with its own scroll and a max height so its top
 * and bottom stay on a phone screen. Escape or the backdrop closes it.
 */
export function BottomSheet({ title, onClose, children }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center" role="dialog" aria-modal="true" aria-label={title}>
      {/* Backdrop: a click outside closes (the Close button and Escape do the same for keyboards). */}
      <div aria-hidden="true" className="absolute inset-0 bg-black/25" onClick={onClose} />
      <div className="panel relative mx-2.5 mb-[max(10px,env(safe-area-inset-bottom))] flex max-h-[85vh] w-full max-w-[560px] flex-col">
        <div className="flex items-center justify-between gap-2 border-b border-line px-3.5 py-2.5">
          <h2 className="text-[17px] font-bold">{title}</h2>
          <button type="button" onClick={onClose} className="min-h-9 rounded-full border border-line bg-chip px-3 text-[13px] font-semibold">
            Close
          </button>
        </div>
        <div className="overflow-y-auto px-3.5 py-3">{children}</div>
      </div>
    </div>
  );
}
