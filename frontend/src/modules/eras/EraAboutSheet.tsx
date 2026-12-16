import { BottomSheet } from '../common';
import { EraProgress } from './EraCard';
import { ERA_ROADMAP, milestoneState, milestoneThresholdLabel } from './roadmap';
import { useEras } from './store';

interface Props {
  residents: number;
  onReplay: (eraN: number) => void;
  onMuseum: (eraKey: string) => void;
  onPrologue: () => void;
  onClose: () => void;
}

const LAYERS = [
  { title: 'My house', detail: 'Lv1 tent → Lv8 landmark house from your Talk & reactions' },
  { title: 'My community', detail: 'Flag → small hall → independent village → town' },
  { title: 'Calgary', detail: 'Advances through historical eras as residents join' },
];

/**
 * About & Era Roadmap sheet (requirement.md v2.8 §7.1): opened by tapping the top MakeCalgaryTalk
 * banner. Explains what the site does, how Materials & eras advance, and provides Era Museum and
 * arrival replay links.
 */
export function EraAboutSheet({ residents, onReplay, onMuseum, onPrologue, onClose }: Props) {
  const status = useEras((s) => s.status);
  const currentN = status?.era.n ?? 1;
  const arrived = status?.reached.filter((r) => r.n > 1) ?? [];
  const latest = arrived[arrived.length - 1] ?? null;
  const museums = status?.museum ?? [];

  return (
    <BottomSheet title="About MakeCalgaryTalk" onClose={onClose}>
      <div className="space-y-4">
        <section className="space-y-2" aria-label="What is MakeCalgaryTalk">
          <p className="text-[14.5px] leading-relaxed">
            <b>MakeCalgaryTalk</b> is a neighbourhood community for real Calgary residents. Share local news, answer today’s question,
            and trade safely with verified neighbours — every post and reaction grows our shared low-poly city.
          </p>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
            {LAYERS.map((layer) => (
              <div key={layer.title} className="rounded-xl border border-line bg-chip px-3 py-2">
                <b className="block text-[13px]">{layer.title}</b>
                <span className="text-[12px] leading-snug text-muted">{layer.detail}</span>
              </div>
            ))}
          </div>
          <p className="text-[12px] text-muted">
            Every Material earned from Talk counts toward your house, your community, and Calgary at once. Materials are never sold.
          </p>
        </section>

        <section className="space-y-2 rounded-xl border border-line bg-chip p-3" aria-label="Current era progress">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[13.5px] font-bold">
              Current era: {status ? `Ch. ${status.era.n} · ${status.era.name}` : 'Ch. 1 · Fort Era'}
            </h3>
            <span className="text-[12px] text-muted">{status?.era.years ?? '1875–1882'}</span>
          </div>
          <EraProgress residents={residents} />
          <div className="flex flex-wrap gap-1.5 pt-1">
            {latest && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onReplay(latest.n);
                }}
                className="min-h-9 rounded-full bg-accent px-3 text-[12.5px] font-semibold text-on-accent"
              >
                Watch {status?.era.name ?? 'era'} arrival
              </button>
            )}
            {museums.map((m) => (
              <button
                key={m.key}
                type="button"
                onClick={() => {
                  onClose();
                  onMuseum(m.key);
                }}
                className="min-h-9 rounded-full border border-line bg-panel px-3 text-[12.5px] font-semibold"
              >
                {m.name} Museum
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                onClose();
                onPrologue();
              }}
              className="min-h-9 rounded-full border border-line bg-panel px-3 text-[12.5px] font-semibold"
            >
              Read Prologue (Mohkinstsis)
            </button>
          </div>
        </section>

        <section className="space-y-2" aria-label="Era progression roadmap">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-[14px] font-bold">How Calgary grows through eras</h3>
            <span className="text-[12px] text-muted">Unlocks by total residents</span>
          </div>
          <ol className="space-y-1.5">
            {ERA_ROADMAP.map((step) => {
              const state = milestoneState(step, currentN);
              const isCurrent = state === 'current';
              const isReached = state === 'reached';
              const isNext = state === 'next';
              const badge = isCurrent
                ? 'Now'
                : isReached
                  ? 'Reached'
                  : isNext && !step.implemented
                    ? 'Next · Coming soon'
                    : isNext
                      ? 'Next era'
                      : 'Planned';
              return (
                <li
                  key={step.key}
                  className={`rounded-xl border px-3 py-2 ${
                    isCurrent ? 'border-accent bg-accent/10' : isNext ? 'border-gold/70 bg-chip' : 'border-line bg-chip/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13.5px] font-bold">
                      {isReached ? '✓ ' : ''}Ch. {step.n} · {step.name}{' '}
                      <span className="font-normal text-muted">({step.years})</span>
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        isCurrent
                          ? 'bg-accent text-on-accent'
                          : isReached
                            ? 'bg-panel text-ink'
                            : isNext
                              ? 'bg-gold/25 text-ink'
                              : 'bg-panel text-muted'
                      }`}
                    >
                      {badge}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[12px] text-muted">
                    <b className="text-ink">{milestoneThresholdLabel(step)}</b> · {step.landmarks}
                  </p>
                  <p className="text-[12px] text-muted">Unlocks: {step.unlocks}</p>
                </li>
              );
            })}
          </ol>
        </section>
      </div>
    </BottomSheet>
  );
}
