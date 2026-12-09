# MakeCalgaryTalk

A mobile-first website where real Calgary residents share neighbourhood news, answer a daily local question, and trade safely with verified neighbours. Every post and reaction grows a shared low-poly map of Calgary: your house, your community (from a flag in the settlement around the 1875 fort to an independent village) and the whole city through historical eras.

The site itself, **makecalgarytalk.com**, is the game.

## Status

🚧 **v2 redesign.** Launch version v1.0 is being planned (`PLAN.md`). The v1 project (voxel islands) is archived at git tag `v1-final`.

## Documents

| Path | Purpose |
|---|---|
| [`requirement.md`](./requirement.md) | **Source of truth**: what to build, with every feature tagged [v1.0] or [Update] |
| [`PLAN.md`](./PLAN.md) | Build order, modules and status |
| [`CLAUDE.md`](./CLAUDE.md) | Working rules for Claude Code (and humans) |
| [`changelog/`](./changelog) | Change history of the requirement and the plan (and the archived v1 texts) |
| [`data/calgary/`](./data/calgary) | Calgary source data (boundaries, rivers, CTrain, anchors, personas, real places) and the scripts that build it |
| `docs/references/` | Visual reference: `fort-era.html` (low-poly first-screen prototype) and reference photos (photos are not committed) |
| `docs/legal-drafts/` | v1 Terms, Privacy and Credits pages, to be rewritten for v2 |
| `supabase/` | SQL migrations, pgTAP tests, local config |
| `frontend/` | React + react-three-fiber app (scaffolded in the first v2 module) |

Read `requirement.md`, `PLAN.md` and `CLAUDE.md` before starting any work.
