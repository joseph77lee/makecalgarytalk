/**
 * A construction bar (requirement.md v1.60 §7.6): the applied progress in full colour, then
 * today's helps as a lighter striped part (they become real progress the next day).
 * `progress` and `today` are shares of the required helps (0..1).
 */
export function ProgressBar({ progress, today = 0, tone = 'emerald', className = 'h-1.5' }: { progress: number; today?: number; tone?: 'emerald' | 'amber'; className?: string }) {
  const done = clampShare(progress);
  const extra = Math.min(clampShare(today), 1 - done);
  const solid = tone === 'amber' ? 'bg-amber-400' : 'bg-emerald-400';
  const light = tone === 'amber' ? '#fcd34d' : '#6ee7b7';
  return (
    <span className={`flex overflow-hidden rounded-full bg-slate-200 ${className}`}>
      <span className={`block h-full ${solid} transition-[width] duration-700`} style={{ width: pct(done) }} />
      <span
        data-testid="today-bar"
        className="block h-full opacity-80 transition-[width] duration-700"
        style={{ width: pct(extra), backgroundImage: `repeating-linear-gradient(135deg, ${light} 0 3px, #ffffffb0 3px 5px)` }}
      />
    </span>
  );
}

function pct(x: number): string {
  return `${Math.round(x * 1000) / 10}%`;
}

function clampShare(x: number): number {
  return Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0;
}
