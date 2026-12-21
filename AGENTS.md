# Repository Guidelines

## Project Sources & Session Start

`CLAUDE.md` contains the working rules; read it, including its Mistake Log, before each task. `requirement.md` is the product source of truth; `PLAN.md` sets scope and order. Start by checking Git status/branch/history, the current module and relevant handoffs, the newest 2–3 entries in both changelogs, and relevant requirement sections. Report unfinished work and constraints. Clarify unclear requirements. For non-trivial work, propose files and verification, then wait for approval. Finish the current module before starting another.

## Structure & Commands

Frontend source and colocated tests are in `frontend/src/modules/<module>/`; tests use `*.test.ts(x)`. The low-poly map lives in its own frontend module; the visual reference is `docs/references/fort-era.html`. Supabase migrations and database tests are in `supabase/migrations/` and `supabase/tests/database/`; Calgary source data and its generator scripts are in the data folder named in `PLAN.md`. The v1 project is archived at git tag `v1-final`.

From `frontend/`, use `npm run dev`, `npm run dev:phone`, `npm run check:devices`, `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build`. From the repository root, use `supabase start`, `supabase db reset`, and `supabase test db` as appropriate.

## Implementation & Safety

Use English in code, comments, identifiers, and docs; follow nearby TypeScript style. Keep frontend modules independent; import across modules only through `index.ts`. Backend tables stay in private schemas; expose explicitly granted, module-prefixed RPCs only. Keep game rules and Calgary day-boundary calculations on the server. Never store exact coordinates, collect home addresses, expose activity times publicly, or commit secrets. Build only `[v1.0]` features; ask before any `[Update]` feature. Growth (Materials) comes only from Talk. Store IP addresses only as salted hashes for 30 days. Never commit Polyfork `.mjs` sources or original meshes. For 3D, use refs in `useFrame`, GPU shaders for weather effects, deterministic house placement, and preserve phone performance; follow `requirement.md` for rendering decisions.

## Tests, Screens & Status

Cover rules and edge cases; report what was and was not tested. Run the app and inspect behavior; check phone-sized screens for 3D changes. For every UI/UX change follow `docs/ui-device-checklist.md`: run `npm run check:devices` (phones, tablets, desktop in WebKit and Chromium), look at the device screenshots, and list the devices checked. Compare animation over time and investigate console errors. Use status terms accurately: **Implemented** (code/build), **Verified** (tests and screen checked), **Ready for playtest** (user review pending), **Done** (user played and confirmed). Never mark work Done yourself.

## Plans, Branches & Changes

For requirement edits, get approval and add a dated/versioned changelog entry (Changed, Why, Previous verbatim) before editing; update its version/date. Plan edits follow the same process; keep `PLAN.md`'s “Based on” current. At playtest readiness, update checklist, status, and handoff. Reopen the owning module for bugs. Branch from up-to-date `main`: `module/m<number>-<name>`, `fix/m<number>-<topic>`, `visual/<topic>`, `review/<topic>`, or `docs/<topic>`; never commit directly to `main`. Claude Code and Google Antigravity (AGY) work turn-by-turn as full-stack collaborators across code, backend, tests, visual/3D/UI, and QA/security review as directed by the user; neither agent may delete, revert, weaken, or overwrite the other's merged work on `main` without explicit user approval (see `CLAUDE.md` §2 Multi-agent collaboration). Use scoped subjects (`feat(feed): ...`). Merge only after user confirmation, green CI, and correct plan status. Log mistakes. Before commits, inspect full Git status and add exact paths; exclude generated files and screenshots unless requested.
