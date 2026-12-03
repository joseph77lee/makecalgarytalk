import type { QueueState } from './actionQueue';
import type { ServerCommunityState, ServerProject } from './api';

/**
 * Today's helps on the construction bars (requirement.md v1.60 §7.6): progress is applied the next
 * day, but every bar shows today's helps from everyone at once as a lighter part.
 *
 * The server's `today` count is read when the state loads; my helps confirmed or still waiting
 * since then are added on top, so a help shows at once without another request.
 * `mineAtLoad`: my confirmed helps per project when the state was loaded (already in `today`).
 */
export function todayHelps(p: ServerProject, queue: QueueState | null, mineAtLoad: Record<string, number>): number {
  const mine = queue?.today[p.id] ?? 0;
  const waiting = queue?.pending.filter((x) => x.projectId === p.id).length ?? 0;
  return (p.today ?? 0) + Math.max(0, mine + waiting - (mineAtLoad[p.id] ?? 0));
}

/** Today's helps as a share (0..1) of the required helps, never past what is still missing. */
export function todayShare(p: ServerProject, helps: number): number {
  if (p.required <= 0) return 0;
  const missing = Math.max(0, p.required - p.progress);
  return Math.min(helps, missing) / p.required;
}

/** Today's share per building key, for every active project (the island and the build map). */
export function todayShares(server: ServerCommunityState, queue: QueueState | null, mineAtLoad: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of server.projects) {
    const share = todayShare(p, todayHelps(p, queue, mineAtLoad));
    if (share > 0) out[p.building_key] = share;
  }
  return out;
}
