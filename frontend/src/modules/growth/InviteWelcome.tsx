import { useGrowth } from './store';

/** For someone who arrived with an invite link and has not joined yet: who invited and where. */
export function InviteWelcome() {
  const p = useGrowth((s) => s.preview);
  if (!p) return null;
  return (
    <section className="panel space-y-1 px-3 py-2.5" aria-label="Invitation">
      <h2 className="text-[15px] font-bold">
        {p.inviterName ?? 'A neighbour'} invited you{p.communityName ? ` to ${p.communityName}` : ''}
      </h2>
      <p className="text-[12.5px] text-muted">
        {p.communityName && p.toIndependence !== null && p.toIndependence > 0
          ? `${p.communityName} needs ${p.toIndependence} more active resident${p.toIndependence === 1 ? '' : 's'} to become an independent village. `
          : ''}
        Sign in on Home to pitch your tent.
      </p>
    </section>
  );
}
