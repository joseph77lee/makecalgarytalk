import type { ReactNode } from 'react';

/**
 * A designed banner instead of a finished-island picture (requirement.md v1.53 §5.1, §7.6a): players
 * imagine the final look. The first visit uses it for Calgary, the build map for the community.
 */
export function TogetherBanner({ title, tag, children }: { title: string; tag?: string | null; children?: ReactNode }) {
  return (
    <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-sky-200 via-sky-100 to-amber-100 p-4 shadow-inner" data-testid="together-banner">
      {/* soft voxel clouds and hills, drawn with boxes */}
      <span className="absolute right-6 top-3 h-3 w-10 rounded-sm bg-white/80" aria-hidden />
      <span className="absolute right-3 top-5 h-3 w-6 rounded-sm bg-white/70" aria-hidden />
      <span className="absolute -bottom-3 -right-4 h-12 w-28 rounded-t-lg bg-emerald-300/60" aria-hidden />
      <span className="absolute -bottom-4 right-16 h-9 w-20 rounded-t-lg bg-emerald-400/50" aria-hidden />
      <span className="absolute -bottom-2 left-6 h-6 w-16 rounded-t-md bg-emerald-300/40" aria-hidden />
      <div className="relative pb-5">
        {tag && <span className="inline-block rounded-full bg-white/80 px-2 py-0.5 text-[11px] font-semibold text-sky-800">{tag}</span>}
        <h3 className="mt-1 text-xl font-extrabold leading-tight text-sky-950">{title}</h3>
        {children}
      </div>
    </div>
  );
}
