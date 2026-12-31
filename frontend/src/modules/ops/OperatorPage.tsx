import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { reveal } from '../common';
import { UnsavedContext, type View } from './hooks';
import { Buildings, MarketSwitchPanel, MetricsPanel, Questions, ServerCostPanel, Suspensions, Today } from './panels';
import { Reports } from './Reports';
import { sectionFrom, SECTIONS, sectionUrl, type Section } from './sections';

/**
 * The operator dashboard (requirement v2.42 §20.1): a page of its own in a new tab. A section stays
 * mounted once opened, so what is being written there survives a look at another menu; its data is
 * read again each time it comes on screen, when the tab is shown again, and with Refresh.
 */
export default function OperatorPage({ client, shown }: { client: SupabaseClient; shown: boolean }) {
  const [section, setSection] = useState<Section>(() => sectionFrom(window.location.search));
  const [opened, setOpened] = useState<ReadonlySet<Section>>(() => new Set([section]));
  const [tick, setTick] = useState(0);
  const unsaved = useMemo(() => new Set<string>(), []);

  const show = (s: Section) => {
    setSection(s);
    setOpened((o) => (o.has(s) ? o : new Set([...o, s])));
  };
  const go = (s: Section) => {
    if (s === section) return;
    window.history.pushState(null, '', sectionUrl(s, window.location.search));
    show(s);
  };

  useEffect(() => {
    const onPop = () => show(sectionFrom(window.location.search));
    const onVisible = () => {
      if (document.visibilityState === 'visible') setTick((t) => t + 1);
    };
    const onLeave = (e: BeforeUnloadEvent) => {
      if (unsaved.size > 0) e.preventDefault();
    };
    window.addEventListener('popstate', onPop);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('beforeunload', onLeave);
    return () => {
      window.removeEventListener('popstate', onPop);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('beforeunload', onLeave);
    };
  }, [unsaved]);

  const page = (s: Section, render: (view: View) => ReactNode, own = false) =>
    opened.has(s) && (
      <section key={s} hidden={section !== s} aria-label={SECTIONS.find(([k]) => k === s)?.[1]} className={`h-full ${own ? '' : 'overflow-y-auto p-4 pb-[max(16px,env(safe-area-inset-bottom))]'}`}>
        {own ? render({ active: shown && section === s, tick }) : <div className="max-w-6xl text-sm">{render({ active: shown && section === s, tick })}</div>}
      </section>
    );

  return (
    <UnsavedContext value={unsaved}>
      <div className="flex h-full flex-col lg:flex-row">
        <nav aria-label="Operator" className="flex shrink-0 gap-1.5 overflow-x-auto border-b border-line p-2 lg:w-52 lg:flex-col lg:overflow-y-auto lg:border-r lg:border-b-0 lg:p-3">
          {SECTIONS.map(([s, label]) => (
            <button
              key={s}
              ref={section === s ? reveal : undefined}
              type="button"
              aria-current={section === s ? 'page' : undefined}
              onClick={() => go(s)}
              className={`min-h-10 shrink-0 rounded-full px-3 text-left text-[13.5px] font-semibold lg:rounded-xl ${section === s ? 'bg-accent text-on-accent' : 'bg-chip'}`}
            >
              {label}
            </button>
          ))}
          <button type="button" onClick={() => setTick((t) => t + 1)} className="min-h-10 shrink-0 rounded-full border border-line px-3 text-left text-[13.5px] font-semibold lg:mt-2 lg:rounded-xl">
            Refresh
          </button>
        </nav>
        <main className="min-h-0 flex-1">
          {page('reports', (view) => <Reports client={client} view={view} />, true)}
          {page('suspensions', (view) => <Suspensions client={client} view={view} />)}
          {page('today', (view) => <Today client={client} view={view} />)}
          {page('questions', (view) => <Questions client={client} view={view} />)}
          {page('market', (view) => (
            <div className="grid items-start gap-6 lg:grid-cols-2">
              <MarketSwitchPanel client={client} view={view} />
              <ServerCostPanel client={client} view={view} />
            </div>
          ))}
          {page('buildings', (view) => <Buildings client={client} view={view} />)}
          {page('metrics', (view) => <MetricsPanel client={client} view={view} />)}
        </main>
      </div>
    </UnsavedContext>
  );
}
