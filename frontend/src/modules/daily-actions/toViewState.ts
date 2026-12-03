import { BUILDING_TREE, MAX_MINI_VILLAGERS, type BuildingView, type CommunityViewState } from '../island-view';
import type { ServerCommunityState } from './api';

const MAX_LAND_STAGE = BUILDING_TREE.landTiers.length - 1;

/**
 * Server community state → what the island draws. The server owns the building tree:
 * every status, level, progress and land stage comes from it unchanged (the client never
 * decides what is unlocked). `actedToday`: I helped today (my window lights up at once, before
 * the next snapshot). `today`: today's helps per building key as a share of the required
 * (`todayShares`), drawn lighter on the bars (v1.60 §7.6).
 */
export function toViewState(s: ServerCommunityState, actedToday = false, today: Record<string, number> = {}): CommunityViewState {
  const mySlot = s.me?.house_slot ?? null;
  // A player still in the Welcome sign tutorial sees the sign as a construction site of their own
  // 3 helps, even when it already stands for everyone else (v1.55 §7.6d), and the island as it is
  // before a Welcome sign: what follows it is not drawn yet and others' helps are not replayed, so
  // the island matches the task; the real island rises when the sign does (playtest 2026-12-03).
  const tutorial = s.me?.tutorial_project ?? null;
  const buildings: BuildingView[] = s.buildings.map((b) => ({
    key: b.key,
    ...(tutorial && b.key === tutorial.building_key
      ? { status: 'building' as const, level: 1, progress: tutorial.progress / tutorial.required }
      : tutorial
        ? { status: 'locked' as const, level: 1, progress: 0 }
        : { status: b.status, level: b.level, progress: b.progress, today: b.status === 'building' ? (today[b.key] ?? 0) : 0 }),
    title: b.name,
    remaining: b.remaining && { residents: b.remaining.residents, streakDays: b.remaining.streak_days, landResidents: b.remaining.land_residents, requires: b.remaining.requires },
  }));
  return {
    communityName: s.community.name,
    // Clamped so a server with more tiers than this build's plan files still draws.
    landStage: Math.min(s.community.land_stage, MAX_LAND_STAGE),
    vitality: s.community.vitality,
    // Houses are scenery (requirement v1.48 §7.2): the island fills every house lot; only my own
    // house is marked, on my fixed slot. Nobody else's house is listed.
    houses: mySlot === null ? [] : [{ id: 'my-house', slot: mySlot, nickname: '', activeToday: actedToday, founding: false, mine: true }],
    extraResidents: 0,
    replay: tutorial ? [] : s.today_actions.map((a) => ({ nickname: a.nickname, title: a.title })),
    buildings,
    miniVillagerCount: Math.min(MAX_MINI_VILLAGERS, s.community.mini_villagers),
    speechBubbles: [],
  };
}
