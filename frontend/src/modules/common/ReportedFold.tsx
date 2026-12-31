import { useState, type ReactNode } from 'react';

/** Something I reported stays out of my sight until I ask for it; everyone else sees it as before (requirement v2.39 §12.1). */
export function ReportedFold({ reported, what = 'post', className = '', children }: { reported: boolean; what?: string; className?: string; children: ReactNode }) {
  const [show, setShow] = useState(false);
  if (!reported || show) return children;
  return (
    <div className={`flex items-center justify-between gap-2 text-[13px] text-muted ${className}`}>
      <span>You reported this {what}.</span>
      <button type="button" onClick={() => setShow(true)} aria-label={`Show the ${what} you reported`} className="min-h-9 shrink-0 rounded-full border border-line bg-chip px-3 font-semibold text-ink">
        Show
      </button>
    </div>
  );
}
