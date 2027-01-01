# CLAUDE.md — Working rules for this project

These rules apply to every task in this repository. Read this file and `requirement.md` before starting any work.

---

## 1. Core working rules

### Rule 1. Never code without enough information. Ask → plan together → implement.
- Before writing code, confirm you understand the goal, the relevant section of `requirement.md`, and the current code.
- If anything is unclear or missing, **ask first**. Do not guess requirements.
- For any non-trivial task, propose a short plan (what changes, which files, how to verify) and **wait for approval** before implementing.
- Work in small steps. One feature or change at a time.

### Rule 2. Never just agree. Review problems and alternatives first.
- When the user proposes something, check it against `requirement.md`, the existing code, cost, security, and privacy.
- If you see a problem, say so clearly and suggest at least one alternative, with trade-offs.
- If the request conflicts with `requirement.md`, point out the conflict and ask whether to update the requirement.
- Agreeing is fine when the idea is good, but say why.

### Rule 3. Passing basic tests is not "done".
- Tests must cover the actual rules, including edge cases (e.g. daily caps resetting at Calgary midnight, "Helpful" given counted once per author per day, reactions from accounts younger than 24 hours, posts under 20 characters, era and stage thresholds exactly at the boundary, active-resident 30-day window, 3-different-days-in-7 verification, duplicate action IDs).
- Report what was tested **and what was not tested**.
- Never say "done" just because the build passes or a happy-path test passes.

### Rule 4. Run it and look at the screen. It is not finished until a human has played it.
- After implementing, run the app and check the actual screen/behaviour yourself (and describe what you saw). For 3D work, also check it at a phone-sized viewport.
- **Every UI/UX change follows [`docs/ui-device-checklist.md`](docs/ui-device-checklist.md):** run `npm run check:devices` (phones, tablets and desktop in WebKit and Chromium), look at the device screenshots, check on a real phone when touch or the keyboard is involved, and list in the report which devices were checked. A change checked only in desktop Chromium is not Verified.
- Use these status words honestly:
  - **Implemented** — code written, builds
  - **Verified** — tests pass and you ran it and checked the screen/behaviour
  - **Ready for playtest** — verified and waiting for the user to play it
  - **Done** — only after the user has played it and confirmed
- Never mark a task "Done" yourself. The furthest you can go is "Ready for playtest".

### Rule 5. Never repeat the same mistake. Log every mistake here in one line.
- When a mistake happens (yours or a recurring bug), add **one line** to [§4 Mistake Log](#4-mistake-log) at the bottom of this file.
- Format: `- YYYY-MM-DD: <what went wrong> → <rule to follow from now on>`
- Read the Mistake Log before starting each task.

---

## 2. Project rules

### Source of truth
- `requirement.md` is the source of truth for what to build.
- **Never change requirements silently.** If a requirement must change:
  1. Add a changelog entry at the top of `changelog/requirement.md` (date, version, Changed, Why, Previous text verbatim)
  2. Then update the body
  3. Bump the version and last-updated date
- Get the user's approval before any requirement change.
- The v1 (voxel island) project is archived at git tag `v1-final`. Look there only when the user asks; do not carry v1 designs into v2 by default.

### UX & wording (every user action)
Follow [`docs/ux-guidelines.md`](docs/ux-guidelines.md). In short:
- Decide every button, menu item, chip, flow step and confirm **from a first-time user's point of view first**: a plain verb that says the result, no words with a second meaning, icons alone only when almost everyone reads them the same way (✕ ← › ▾ ✓; not "⋯"), the same name for the same action on both sides, one place per job, at most one or two next-step buttons (the rest in a labelled menu), and no feature that repeats what people do anyway.
- Say what happens after the tap (confirm or short grey hint); ask first for anything others see or that ends something.
- **Names:** never put a user's name in a button, menu item or hint; shorten names in one-line titles (`shortName()`), show the full name in panels and details. Display names can be 24 characters with no spaces — screen-check that case on `iphone-se`.
- Put the proposed labels (with the long-name case) and a small mock in the plan before coding (Rule 1).

### Language
- **Always talk with the user in Korean** (every reply, report, question and plan in the conversation, including long reports and after context summaries). Only what goes into the repository is English.
- All code, comments, commit messages, docs, and identifiers in **English**. No Korean in code or comments.
- Use the terms defined in the `requirement.md` Glossary for names in code (e.g. `Materials`, `ActiveResident`, `VerifiedResident`, `FortCommons`, `HoldTheWall`).

### Privacy & security
- **Never store exact location coordinates.** Check community boundary on the server, then discard coordinates; store only the community ID and the day.
- Never collect home addresses.
- Never expose activity times in public data (day-level only: posts, footprints, visits, streaks).
- Store IP addresses only as a salted hash, and delete them after 30 days.
- Marketplace and payments are 18+; record the self-declaration (time and wording version).
- Never commit secrets (API keys, Supabase service keys, Stripe keys, etc.). Use environment variables.

### Game logic
- All game rules (Materials, daily caps, house levels, community stages, votes, verification, marketplace permissions, purchases) are **validated on the server** (Supabase Postgres functions or Edge Functions). The client may update the screen optimistically but is never trusted.
- **Row Level Security on every table.** The frontend only uses the anon key; the service-role key never reaches the frontend or git.
- Day boundary is **America/Edmonton midnight**, computed **only on the server** (`common.calgary_day()` / `common.calgary_day_start()`). Alberta is UTC-6 year-round since 2026-11-01; never hardcode offsets, and never compute Calgary dates, seasons or time zones in the client. The server sends `calgary_day`, the next-midnight instant, the season and sunrise/sunset instants; the client only compares instants. A frontend test enforces this.
- Follow the server-cost principles in `requirement.md` (static files via CDN, compute-on-read, snapshots, **no WebSockets in v1.0**).
- Follow the game-logic principles in `requirement.md`: **append-only actions** (never update a shared counter per action), stateless functions, connection pooling, **idempotent action IDs**, rate limiting.
- **Growth comes only from Talk.** Never give Materials for mini interactions (Hold the Wall, polls, NPC taps, hidden objects).

### Rendering (react-three-fiber low-poly map)
- Stack: React + react-three-fiber + drei. Use drei helpers before writing custom code (`Instances`, `Html`, controls).
- Visual reference: `docs/references/fort-era.html` (low-poly, flat-shaded, vertex colours, season and snow dials, oblique perspective camera; since requirement v2.2 it rotates freely with a compass, tilt fixed). If unsure about a visual choice, ask.
- Keep rendering separate from game logic. Game objects are drawn through **asset keys**; an asset key maps to a Polyfork model, a custom landmark model, or a code-built model. Never hardcode models or meshes inside game logic.
- **Polyfork:** free plan only. Never commit Polyfork `.mjs` sources or original mesh files (the Polyfork folder is git-ignored; only the fetch script is committed). Self-host compressed models by default. Set tone mapping and exposure once for the whole scene so Polyfork models and code-built shapes match (Polyfork models look about a third darker under ACES at exposure 1).
- **Per-frame updates (NPCs, animation, effects) go in `useFrame` with refs, never React state.** Avoid re-rendering the scene every frame.
- Rain, snow and water waves run in **GPU shaders**, not per-frame JavaScript loops over vertices or particles.
- Game state lives in Zustand stores; subscribe with selectors so 3D components re-render only when their data changes.
- Three zoom levels (city / community / alley); NPCs and smoke animate only at alley zoom; cap animated NPCs (about 30 phone, 60 desktop).
- Follow the 3D performance principles in `requirement.md`: InstancedMesh for repeated models, modest shadows, device pixel ratio ≤ 2. Mention phone performance in reports.
- Name labels and speech bubbles are **HTML overlays** (drei `Html`), not 3D text, and never sit under the top card or the bottom navigation.
- House positions are **deterministic from the resident ID** (same spot on every load and device); never use unseeded randomness for anything that must look the same next time.
- NPCs are client-only: their behaviour is never sent to the server, and they never represent a real resident.
- Calgary geography (community boundaries, rivers, CTrain, anchors, personas, real places) comes from the project's data folder; regenerate derived files with the committed scripts, never by hand.

### Scope
- Build only features tagged **[v1.0]** in `requirement.md`, in the order of `PLAN.md`. If a feature is tagged **[Update]**, say so and ask before building it.

### Plan & modules
- `PLAN.md` defines the build order. **Work on one module at a time** — the module marked 🟦 In progress.
- Do not start the next module until the current one is ✅ Done (user confirmed).
- When a module reaches 🟨 Ready for playtest, update its status in `PLAN.md` and tell the user.
- `PLAN.md` has **no time estimates**. Do not add schedules or durations; use the checklists to track completeness.
- If a bug belongs to a finished module, mark it 🔁 Reopened, fix it there, and log it.
- Plan changes follow the same rule as requirements: an entry at the top of `changelog/plan.md` first (with previous text), then edit `PLAN.md`.

### Branches & merging
- **Never commit directly to `main`.** `main` only contains work the user has checked together with the active agent (Claude Code or Google Antigravity).
- One branch per piece of work, created from an up-to-date `main`:

| Work | Branch | Example |
|---|---|---|
| A `PLAN.md` module | `module/m<number>-<name>` | `module/m0-foundation` |
| Bug in a ✅ Done module (🔁 Reopened) | `fix/m<number>-<topic>` | `fix/m3-daily-cap-reset` |
| Visual / 3D / UI work | `visual/<topic>` | `visual/polyfork-trees-fort` |
| QA / UI-UX / security review fixes | `review/<topic>` | `review/security-hardening` |
| Docs/rules change not tied to a module | `docs/<topic>` | `docs/v2-redesign` |

- Requirement or plan changes made during a module go on that module's branch.
- Push the branch to `origin` regularly (backup + CI runs on every push).
- **Merge to `main` only when all of these are true:**
  1. The user and the agent have checked it together and it works (for modules: the user played it and confirmed ✅)
  2. CI is green on the branch (check with `gh run list --branch <branch>`)
  3. `PLAN.md` status is already updated on the branch (✅ for modules) so `main` is correct the moment it is merged
- Merge with `git merge --no-ff` (keeps the branch's commits and one clear merge commit per module), push `main`, then delete the branch (local and remote).

### Multi-agent collaboration (Claude Code & Google Antigravity)
Both **Claude Code** and **Google Antigravity (AGY)** work on this repository turn-by-turn (never simultaneously). Both agents follow all rules in this file.
- **Full-stack turn-by-turn roles:**
  - Both **Claude Code** and **Google Antigravity (AGY)** may work across **any part of the repository** as directed by the user — including `PLAN.md` modules, backend (Supabase migrations, RPCs, Edge Functions, pgTAP), core game logic, frontend features, bug fixes, tests, visual/3D/UI design, and QA/security reviews.
  - Either agent may pick up, continue, verify, and finish an active branch started by the other agent (for example, during handoffs or usage limits).
  - AGY remains a primary partner for visual/3D/UI design and project QA/security audits, without being restricted to presentation-only files.
- **Conflict prevention:**
  - Always work on a dedicated branch created from an up-to-date `main` (matching the branch table above) or continue the active task branch, and merge to `main` only after user review and green CI.
  - Follow Rule 1 (propose plan, files, and verification and get user approval before non-trivial code, backend/RPC, or logic changes).
  - Leave a clean working tree before finishing a turn so the next agent can inspect `git status`, read the latest commits/changelogs, and continue cleanly.
- **Protecting merged work (do not delete or overwrite):**
  - Once either agent's changes (features, backend/RPCs, game logic, tests, visual/3D/UI improvements, QA fixes, or security hardening) have been reviewed by the user and merged into `main`, **the other agent must not silently delete, revert, overwrite, weaken, or redesign those merged changes** without the user's explicit approval.
  - If a task requires changing files or design decisions recently merged by the other agent, stop and ask the user first (Rule 1). During merges or rebases, preserve the other agent's merged commits and report any conflict to the user rather than dropping their changes.

### Modular code (modular monolith)
Each `PLAN.md` module maps to a code module with clear boundaries, so a problem can be fixed in one place.
- **Frontend (React):** one folder per module under `frontend/src/modules/<module-name>/` (e.g. `feed`, `house`, `map`), containing its components, hooks, stores and tests. Each module exposes a small public API through its `index.ts`; other modules import **only** from that API, never from internal files.
- **Backend (Supabase):** each module owns its database objects in **its own Postgres schema** (e.g. `talk`, `houses`, `communities`), which is **not exposed** by the API. The only callable surface is `public.<module>_<name>()` RPC functions, granted explicitly to `anon`/`authenticated` (`auto_expose_new_tables = false` in `supabase/config.toml`). No tables or views in `public`. Migrations are named with the module (e.g. `supabase/migrations/<timestamp>_talk_posts.sql`); Edge Functions live in `supabase/functions/<module>-<name>/`. Other modules call a module's **public functions (RPC)**, never its tables directly. These rules are enforced by `supabase/tests/database/common_health.test.sql` (add new module prefixes to its list).
- **Shared code** lives in a minimal `common` module only (e.g. Calgary day-boundary utility, IDs, shared types). Do not put feature logic in `common`.
- Keep modules **loosely coupled**: pass data through interfaces/DTOs or events; no circular dependencies.
- **Each module has its own tests.** Changing one module must not require changing another module's internals.
- If a change needs to cross module boundaries, stop and propose the interface change first (Rule 1).

---

## 3. Workflow

### Session start (every new session)
Each module is usually worked on in a **new session** with no memory of earlier ones. Before doing anything, rebuild context from the repository:
1. `git status`, `git branch -a` — which branch you are on, uncommitted work, an unfinished module/fix branch
2. `git log --oneline --graph -20 main` (and the current branch if it is not `main`) — what was done recently
3. `PLAN.md`: the header (current module, plan version) and the **Handoff** notes of finished modules the current module depends on; the **top 2–3 entries** of `changelog/plan.md` (read the beginning of the file only)
4. The **top 2–3 entries** of `changelog/requirement.md` (beginning of the file only) and the `requirement.md` sections the current module touches
5. This file's Mistake Log
6. Local environment: Docker Desktop running, `supabase status` (ports 554xx), `frontend/.env.local` present; run the tests once to confirm a green starting point
7. Tell the user in a few lines what you found (last finished module, current module, anything unfinished) before starting

### Module steps
1. Read `CLAUDE.md` (including the Mistake Log), the current module in `PLAN.md`, and the relevant parts of `requirement.md`
2. Ask questions about anything unclear
3. Propose a plan → wait for approval
4. Create the branch from an up-to-date `main` (see Branches & merging)
5. Implement in small steps
6. Test, including edge cases
7. Run the app and check the screen (UI changes: on every device in `docs/ui-device-checklist.md`)
8. Report: what changed, what was tested, what was not tested, what you saw on screen, status (`Implemented` / `Verified` / `Ready for playtest`)
9. Update `PLAN.md`: tick completed checklist items (`- [x]`), update the module status, and write the module's **Handoff** note (decisions not obvious from the code, deviations from the plan, known gaps / not tested, follow-ups for later modules, environment gotchas)
10. Commit on the branch with a clear message, scoped by module (e.g. `feat(feed): add Fort Commons tab`, `fix(talk): daily cap reset at Calgary midnight`), and push the branch
11. Check it together with the user; when it works, CI is green and `PLAN.md` says ✅, merge to `main` with `--no-ff`, push, delete the branch
12. If a mistake happened, add one line to the Mistake Log

---

## 4. Mistake Log

Lessons from the v1 project (generalised where the feature no longer exists) and from v2 onward.

- 2026-11-17: requirement.md bumped without updating PLAN.md "Based on" → after every requirement version bump, update PLAN.md header in the same commit
- 2026-11-18: wrote day-boundary test cases from memory assuming Alberta still had DST (it ended 2026-11-01) → derive time zone expectations from current tzdata/official sources, never from memory; keep time zone math on the server
- 2026-11-18: DB tests silently depended on local seed data → DB tests start by clearing their module's tables inside the test transaction; run `supabase test db` both after `db reset` (with seed) and in CI (without)
- 2026-11-19: screen-check scripts filtered out React console errors, which hid labels that rendered empty → never filter console errors in screen checks; explain or fix every one
- 2026-11-19: named a helper `buildMap.ts` next to `BuildMap.tsx`; macOS treats them as one file, so imports broke and Vite served the stale module → never give files in one folder names that differ only in case (also when splitting or renaming a file); restart Vite after renames and run `git status` to confirm every new file exists before committing
- 2026-11-20: ran a doc-editing script and `git commit` in one shell command, so the commit ran even though the edit failed → run doc edits and commits as separate steps and check the edit succeeded before committing; limit plan replacements to the part above the Change Log
- 2026-11-20: a Playwright screenshot landed in the repo and `git add -A` committed it → run screen-check scripts from the scratchpad folder (or the git-ignored `.playwright-mcp/`) and read `git status` for stray files before every commit
- 2026-11-22: a DB test inserted next-day actions before same-day ones, but finished days are recorded once, so counts came out wrong → in DB tests insert actions day by day in date order, as real play does
- 2026-11-22: a canvas draw loop read React state captured when its listeners were set up (stale values) → loops and listeners set up once must read changing values through a ref
- 2026-11-23: `git add <dir>` committed Python `__pycache__` files → check `git status` for generated files before committing a directory; bytecode is in .gitignore
- 2026-11-24: moved clouds and checked them only in still screenshots, so they ended up almost not moving → for anything animated, compare two screenshots a few seconds apart (or measure its speed) before calling it verified
- 2026-11-24: started edits on `main` right after a merge (caught before committing) → create the module/fix branch before the first edit
- 2026-11-24: a dev tab left open hot-loaded half-finished edits, threw every frame and hung Vite → close the browser tab before multi-file edits and reopen it once the code type-checks; never edit files in the Vite graph during a long in-browser run
- 2026-11-24: ran a throwaway vitest with `--root /`, which crawled the whole disk → put throwaway tests inside `frontend/src`, run them normally and delete them right after
- 2026-11-24: chased "missing" objects in a scene whose data simply did not contain them → before debugging rendering, confirm the object is in the data/layout (count asset keys, log the input)
- 2026-11-24: fixed one changelog entry with a file-wide `sed`, which also rewrote older entries → edit only the new entry; never run file-wide replacements on changelogs
- 2026-11-24: `git add frontend` committed the user's untracked files and a `grep -v` on the status output hid it → add exact paths; never filter `git status` output right before a commit
- 2026-11-25: a tap feature used ids I imagined (the real kind was `buck`, not `deer`) → map per-kind behaviour with a `Record<Kind, …>` typed on the real union, and check ids from the running app (log them) before calling a feature verified
- 2026-11-25: a time-based effect broke after a timer expired, and I had only checked the first seconds → for anything time-based, look again after every timer in it has fired, and put the state logic in a pure tested function
- 2026-11-26: bundled several real landmarks into one model → one landmark model = one real building; surroundings are only dressing
- 2026-11-26: replied to the user in English several times although they asked for Korean → every message to the user is in Korean (§2 Language); check the language before sending, especially after long English tool work
- 2026-11-27: a per-device "closed today" flag hid a card from the next player on that browser → per-device conveniences store only what the player still needs; screen-check with two users in one browser
- 2026-11-27: a sheet grew and its top went off a phone screen → every dialog with a form gets a max height and its own scroll; check its top and bottom at phone height
- 2026-11-27: a full-screen view opened from a sheet sat under the sheet (z-index) → a full-screen view opened from a sheet or dialog must sit above it; tap through it in the screen check
- 2026-12-01: wrote agreed decisions into requirement.md with one item in a different order than agreed, without saying so → when writing agreed decisions, re-read the agreed list and point out every place where the text differs from it
- 2026-12-01: local Auth had email confirmations off, so linking accepted any typed address → test sign-in and linking flows end to end against the local mail server, and keep local Auth settings the same as production for anything that verifies identity
- 2026-12-02: ran Prettier with defaults, which this repo does not use, and it rewrote a whole file → never run a formatter the project has not configured; check `git diff --stat` after any tool that writes files
- 2026-12-03: a server response lost a field but the frontend parser still required it, so an operator screen stopped loading → when a server response loses a field, search the frontend for its parser and screen-check every screen that reads it
- 2026-12-09: used `hashFiles()` in a job-level `if` in the CI workflow, which GitHub rejects, so the run failed as a workflow file error → `hashFiles` works only in step-level `if`; after any workflow edit, watch the first run until it finishes
- 2026-12-09: put CSS resets (`button { font: inherit; color: inherit }`) outside a layer with Tailwind v4, so they beat utility classes and buttons lost their weight and colour (caught in the screen check) → with Tailwind v4 put base styles in `@layer base`; compare buttons and nav text with the reference after any global CSS change
- 2026-12-09: SQL comparisons with `auth.uid()` returned null (not false) for anonymous viewers, so signed-out feeds failed the frontend parser; DB tests only used signed-in users → wrap viewer comparisons in `coalesce(..., false)` and test every public RPC as anon too
- 2026-12-10: passed a subquery row to a function that takes a table row type (`talk.post_json(p, …)`) again, which fails at migration time → select ids in the subquery and join the table to get whole rows
- 2026-12-10: the map tested every river-bank edge for each terrain vertex, face, tree and house (~3 s of main-thread work on a laptop, far worse on phones), caught only when e2e pages stopped responding → precompute heavy geometry offline (distance fields in the data build) and benchmark map setup before the screen check
- 2026-12-10: a read RPC that also records "seen" ran from a React effect, which runs twice in development, so the second call always returned nothing new → RPCs with side effects run once per user per page load (cache the promise), never directly in an effect
- 2026-12-10: called the city rivers continuous after checking a few oblique views; they still broke where the fort square met the city ground (different scales, overlapping meshes) → check map geometry from straight above over the whole area (dev `?tilt=0.05`), at every seam between data sources, before calling it fixed
- 2026-12-10: patched the fort-square terrain/water and the city terrain/water at their seam several times, and each fix made the seam worse → when two systems draw the same thing (ground, water), replace them with one shared source instead of patching the join
- 2026-12-10: river shapes from a polygon dataset without holes put St. George's and St. Patrick's islands under water and nobody noticed for several modules → check water polygons against a map for islands (look at the mask image), and subtract islands when the source has no holes
- 2026-12-10: 460k triangles of terrain and water made the headless e2e page starve its feed (stuck on Loading) → keep the map within a triangle budget (tests enforce it) and run e2e after any change that grows the scene
- 2026-12-12: water drawn without a polygon offset lost to village land that had one, so a lake vanished only when zoomed out → give every overlapping flat layer an explicit polygon-offset layer (shared constants) and check flat overlaps at near, mid and far zoom
- 2026-12-12: used drei `Html` for NPC speech bubbles although labels.tsx says it unmounts roots mid-render under React 19; the e2e console check caught it → never use drei `Html`; put map overlays in the label layer (LabelLayer/LabelProjector)
- 2026-12-12: NPCs placed once at mount were not placed again when the map's houses arrived and the people were rebuilt, so they walked in from far away → anything initialised once per data set must reset when that data changes (key it on the data)
- 2026-12-13: left a map tab open during multi-file edits again; it hot-loaded a half-added helper and logged ~9,000 errors (caught by reading the console log, not the summary) → close the tab before multi-file edits (rule of 2026-11-24) and read the full console log of every page the check used, not only the last one
- 2026-12-13: merged a character's skinned parts without checking where its bones lived (under the body mesh) or how each part was quantised, so people vanished, lay flat, then crumpled → when merging skinned meshes, keep the bones' parent space and bring every part into one bind space; compare against the unmerged model in the bench before using it
- 2026-12-13: posed bones on top of an animation clip each frame; the three.js mixer only writes changed values, so the pose piled up and twisted people → undo last frame's pose before every mixer update (`actor.update`), and read bone values across frames to confirm a pose is stable
- 2026-12-13: checked a straight walk by sampling points, which missed the corner cells of a footprint, so people clipped house corners → check lines on a grid with a grid walk (every cell touched), never by sampling
- 2026-12-13: a whole-day walking test passed while nobody moved (the per-frame route budget was never refilled in the test) → tests of moving things also assert they actually arrived somewhere
- 2026-12-13: rewrote a JSON file with Python's default json.dumps, which escaped § as \u00a7 → write JSON with ensure_ascii=False and read the diff for changes you did not mean
- 2026-12-13: picked character models from two different art families (square faces next to rounded ones), which the operator noticed at once → keep all people in one model family (the Polyfork `-base` family here) and check them side by side in the bench before using them
- 2026-12-13: a Python str.replace meant for the 3D scene also matched the same line in the HTML panel, so a `<group>` landed in the DOM (React console error) → when patching by text, anchor on a string that occurs once (or assert the count) before replacing
- 2026-12-13: used three's `getVertexPosition` on a compressed skinned part, which crashed on joint indices its skeleton did not have → skin vertices by hand with a guard for missing joints when reading parts out of compressed models
- 2026-12-13: drew held props as thin code boxes and a canopy placed over the head, and hid a hat part leaving a hole in the head; the operator found all of it stuck-on and cut-off → hold props in the fist from the hand bones (real models where they exist), replace a removed hat with something that covers the head, and inspect every prop up close in the bench before calling it done
- 2026-12-14: the houses DB test read the era from tables another module filled when the local app was opened (the Railway Era got recorded), so it failed only locally → a DB test also clears the tables of every module whose state its checks depend on (here eras.reached), not only its own
- 2026-12-14: drove the app from a screen check with `await import('/src/...')`, which after hot reloads loads a second copy of the module (different store), so my calls never reached the app and the results looked like bugs → screen checks drive the app only through dev hooks the app itself sets on window (e.g. __eras, __scene)
- 2026-12-14: added a new look flag (railway cap) to the bench's posed branch only and hardcoded it off in the walking branch, so the first close-up showed no cap → when adding a field to a call made in several places, grep every call site and set it in each; look at the bench in both posed and walking modes
- 2026-12-14: the local city reached the Railway Era, so seeded e2e residents got the arrival cutscene over the navigation and e2e failed locally (CI has no seed) → e2e helpers handle every one-time overlay a seeded resident can get (prologue, era arrival) wherever the test returns to the map
- 2026-12-14: an e2e helper waited a blind 6 s for an overlay that usually never comes, six times per test, so the suite ran past its timeout → e2e helpers wait for the app's own state (dev hooks such as `window.__eras`) and only then for the overlay
- 2026-12-14: wrote `void client.rpc(...)` for a fire-and-forget call; the Supabase query builder only sends when awaited or then-ed, so nothing was counted (caught in the metrics screen check) → never `void` a Supabase builder; call `.then()` (or await) and check the server side changed
- 2026-12-14: a unit test used `sessionStorage`, which the local Node has but CI's does not, so it passed locally and failed in CI → tests that touch browser storage stub it (`vi.stubGlobal`); check the CI Node version when a test passes locally only
- 2026-12-14: replaced Fort Era (1875) period NPCs in the visual showcase with modern/seasonal Polyfork characters (parka, puffy coat, modern station suit) and swapped the cast between winter ON/OFF so characters like children disappeared → always read `docs/character-models.md` and `polyforkModels.json` before touching character models; keep the exact era-appropriate cast across season/winter toggles (only change coat tones and winter headwear), preserve `body` face geometry (`preserveBody: true`), and hide `garment-hair` when fitting a winter toque so hair never pokes through like a headband
- 2026-12-15: dressed the base man in shoes without boots and his shins and feet were missing (Polyfork bodies leave out skin their own clothes cover), and a hat fitted by the neck bone's tilt slid over the eyes → never remove a base garment without covering that area again (check the body for holes), and never take orientation from short bones; screen-check every era × season up close
- 2026-12-15: reset a scaled, offset character to its rest pose with `skeleton.pose()`, which rebuilds bones from bind inverses in world space and crushed the body into the ground → to show a rig's rest pose, save the bones' local transforms when it is built and copy them back
- 2026-12-15: took in a dress torso and pressed its collar down after checking only the front; at the back the collar sank into the neck and opened a second neckline → after any change to a garment round the neck or shoulders, look at the front, the side and the back, standing and walking
- 2026-12-15: the railway clerk's map model hid its jacket, so his arms were empty (Polyfork bodies have no skin under their clothes), and several bench screen checks walked past it; dev-page chips used `bg-ink text-white`, unreadable in dark mode → for every `hide` of a garment, look at that model up close for holes; dev pages use theme tokens (`text-on-ink`), never fixed white/black on theme colours, and get one screen check in dark mode
- 2026-12-16: wrote a new test file with `cat >` over an existing `buildingSpecs.test.ts` (an `ls` had even printed its name) and deleted its catalogue test; caught from `M` in `git status` → before writing a file, check whether it exists and read it; add tests to an existing file with Edit, never with a shell redirect
- 2026-12-16: ran e2e while my screen-check browser tab was still rendering the map; e2e slowed to the timeout and looked like the scene had become too heavy (it passed in 1.9 min once the tab was closed) → send screen-check tabs to about:blank before running e2e, and compare e2e times only under the same conditions
- 2026-12-20: told the user trade reminders stop on cancel ("server verified") without a test; the reminder trigger only fired on status changes, so the two-sided flow never queued reminders at all → never call a server behaviour verified without a DB test that exercises it through the current flow; when a workflow moves state into new columns, re-check every trigger's `update of` column list
- 2026-12-20: sheets were `position: fixed` inside the app's scrolling `<main>` (momentum scroller with its own z-index); Chromium checks looked fine but on iPhone Safari the sheet drifted with the list, would not scroll and sat under the bottom nav → render overlays (sheets, dialogs) into document.body with a portal, and screen-check overlays in WebKit (`npx playwright install webkit`) as well as Chromium
- 2026-12-20: collapsed the Town Crier place field behind a button without updating the e2e that typed into it, and CI stayed red for several pushes → when a UI flow changes, grep `frontend/e2e` for its labels, update the steps, and run the affected e2e locally before pushing
- 2026-12-22: told the operator the market shows all of Calgary and proposed a "near me" filter that already existed (requirement §13.3 default scope, `market_listings(scope 'near')`) → check requirement.md and the code before describing how a feature currently behaves
- 2026-12-22: a `git rm` staged a file deletion early, and a later docs commit swept it in (caught before pushing) → check `git diff --cached --stat` right before every commit, and stage deletions together with the code commit they belong to
- 2026-12-23: moved the deal strip's More button out of the button group to fix the two-button case and checked only that case, so with one button More dropped to its own line → when changing a layout that depends on how many buttons there are, screen-check every count (0, 1, 2) on a narrow phone
- 2026-12-23: picked "the latest migration that defines a function" with `grep -l … | tail -1`, but `grep -l` does not print files in name order, so it pointed at an older definition → when copying a function into a new migration, list the files with `ls supabase/migrations/*.sql | xargs grep -l 'function <name>(' | sort | tail -1` and check the copied body against that file
- 2026-12-25: cached a house's market record by house id only; a `?house=` link loaded it before the session was ready, so a signed-in resident kept the visitor view → key per-viewer data (and its caches) on the signed-in user, and screen-check deep links signed in
- 2026-12-25: ran `supabase db reset` for a new migration in the middle of the operator's playtest, which erased their test trades and closed the market switch → before a reset during a playtest, say so; after it, re-run the market setup script and tell the operator their test data is gone
- 2026-12-30: listing photos could only be swiped, so a PC with a mouse had no way to the next one; my desktop check never tried it the way a mouse user would → for every swipe or drag, give mouse and keyboard a way too, and in the desktop check do each action with clicks and keys only
- 2026-12-30: put a file input in a sheet without a 16px text class (it is visually hidden, but the device check measures it) and saw it only in the full run → after adding any input to a sheet, run that sheet's device check first
- 2026-12-30: a screen check clicked before the dev sign-in finished, acted as a visitor and looked like an app bug → in screen checks wait for the "Dev · <name>" label before the first action
- 2026-12-31: a one-line effect returned the result of `scrollIntoView`, which is a promise in newer Chrome, so opening the report form crashed the page there while Safari was fine → effects use braces and return only a clean-up function; screen-check every change in Chromium and WebKit before reporting it
- 2026-12-31: a new DB test used the market without opening it; it passed only because the local market switch was on, and CI failed → a DB test sets every switch and era it depends on itself; before pushing, run a new test once with those states unset
- 2026-12-31: a resident who tapped Report right after opening a shared link was told to sign in, because "still loading" was shown as "signed out", and a lost connection showed "TypeError: Load failed" → treat loading as its own state, and screen-check first taps with slow and cut requests
- 2026-12-31: ran device checks twice against a dev server that had not started (another Vite of this project was already running on 5173 and Vite refuses a second one) → before a check, look for a running dev server (`lsof -nP -iTCP -sTCP:LISTEN | grep node`) and pass its address as BASE_URL
- 2026-12-31: "the trees are out of proportion" did not say too big or too small; I took real metres beside people, made them far bigger, and checked mostly the fort view; beside the small-drawn cabins they were giants → size scenery by the houses it stands next to, look at the close house view, and say which way the size changes before reporting
- 2026-12-31: started e2e with BASE_URL while another Vite of this project was running, and told the operator it was running; `playwright.config.ts` ignores BASE_URL (only the device config reads it), so it had stopped at once → before e2e make sure its own address (5180) answers, and read the first output of a background check before reporting on it
- 2026-12-31: gave the operator coordinates for new map places after checking only today's houses, so four of the six overlapped lots or lanes communities can still get → before proposing a map spot, test it against every community's plan (as `hiddenPlaces.test.ts` does)
- 2026-12-31: wrote a December sunset in docs/npc-life.md from memory (16:35), an hour off because Alberta is UTC-6 all year now → take every sunrise, sunset or clock time from the server's values or a calculation, also in documents and examples
- 2026-12-31: chose who loses a hat from the job table (`spec.hat`), but the drawn models differ, so a brimmed hat flew off a cook in a headscarf; the fire was also missing from the obstacles, so a child stood in it → for anything visible, ask the model that is drawn (e.g. `wearsHat`), and add every solid prop to `buildObstacles` when it is placed
- 2026-12-31: a time-of-day check used 07:30 as dawn, but in late December that is still night, so the whole dawn column was missing → read the part's name on the picture (or from the app) before counting a cell as checked
- 2026-12-31: the canoe became a detailed model while its crew stayed two small boxes that sank inside it, so the operator saw empty canoes; I had never looked at the boats up close → when a stand-in is replaced by a model, look at everything that rides on it or is held with it up close, and look at every moving thing on the map in a whole check
- 2026-12-31: a local e2e run failed because its test resident had already written the 20 posts a day the server allows (each run writes one) → when the Talk e2e fails at the new post, count that resident's posts today first; CI starts from an empty database
