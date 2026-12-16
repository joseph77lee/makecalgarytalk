/**
 * The era on screen (requirement.md v2.5 §5, §7.1): the chapter chip and progress line on the top
 * card, and the countdown on the Fort Calgary board (from the next era's teaser), with the arrival
 * replay and the Era Museum once an era has arrived.
 */
import { useEras } from './store';
import { chapterLabel, progressLine, progressPercent } from './status';

/** "Ch. 1 · Fort Era 1875" on the top card. */
export function EraChip() {
  const era = useEras((s) => s.status?.era);
  return (
    <span className="shrink-0 whitespace-nowrap rounded-full bg-accent px-2 py-0.5 text-[11.5px] font-semibold text-on-accent sm:px-2.5 sm:py-1 sm:text-[12.5px]">
      {era ? chapterLabel(era) : 'Ch. 1 · Fort Era 1875'}
    </span>
  );
}

/** Residents and the way to the next era, under the brand. Set `compact` for the collapsed drawer bar. */
export function EraProgress({ residents, compact = false }: { residents: number; compact?: boolean }) {
  const status = useEras((s) => s.status);
  const line = status ? progressLine(status) : `${residents} resident${residents === 1 ? '' : 's'} · ${Math.max(0, 50 - residents)} more until the railway arrives`;
  const pct = status ? progressPercent(status) : Math.min(100, Math.round((residents / 50) * 100));
  const next = status?.next;
  return (
    <div className={compact ? 'mt-1' : 'mt-1.5'}>
      {!compact && (
        <p className="mb-1 text-[13px]">
          <b>{line.split(' · ')[0]}</b>
          {line.includes(' · ') ? ` · ${line.split(' · ').slice(1).join(' · ')}` : ''}
        </p>
      )}
      <div className={`${compact ? 'h-1' : 'h-1.5'} overflow-hidden rounded-full bg-chip`} role="progressbar" aria-label={next ? `Residents until ${next.name}` : 'Residents'} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <i className="block h-full rounded-full bg-gradient-to-r from-gold to-accent" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/**
 * On the Fort Calgary board: the countdown to the next era once its teaser shows, and after an
 * arrival the replay and the museum.
 */
export function EraCountdown({ onReplay, onMuseum }: { onReplay: (n: number) => void; onMuseum: (key: string) => void }) {
  const status = useEras((s) => s.status);
  if (!status) return null;
  const next = status.next;
  const arrived = status.reached.filter((r) => r.n > 1);
  const latest = arrived[arrived.length - 1];
  const museum = status.museum[status.museum.length - 1];
  if (!latest && !(next && next.teaser)) return null;
  return (
    <section className="mb-3 rounded-xl bg-chip px-3 py-2.5 text-sm" aria-label="Era">
      {next && next.teaser && !next.comingSoon && (
        <p>
          <b>{next.key === 'railway' ? 'The railway is coming.' : `${next.name} is coming.`}</b>{' '}
          {next.left > 0 ? `${next.left} more resident${next.left === 1 ? '' : 's'} and ${next.name} begins (${next.years}).` : `${next.name} begins now.`}
        </p>
      )}
      {next && next.comingSoon && (
        <p>
          <b>{next.name} is coming soon.</b> The city has grown enough; it is being built.
        </p>
      )}
      {latest && (
        <div className={next?.teaser ? 'mt-2' : ''}>
          <p>
            <b>{status.era.name} arrived</b> on {latest.calgaryDay} with {latest.residents} residents.
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <button type="button" onClick={() => onReplay(latest.n)} className="min-h-9 rounded-full bg-accent px-3 text-[13px] font-semibold text-on-accent">
              Watch the arrival
            </button>
            {museum && (
              <button type="button" onClick={() => onMuseum(museum.key)} className="min-h-9 rounded-full bg-panel px-3 text-[13px] font-semibold">
                {museum.name} in the Era Museum
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
