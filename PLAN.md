# Development Plan — MakeCalgaryTalk

| Item | Value |
|---|---|
| Plan version | v3.32 |
| First written | 2026-11-16 |
| Last updated | 2026-12-23 |
| Based on | `requirement.md` v2.26 |
| Current module | M14D Market Safe Trade Chat, Blocks & Onboarding Rewards (🟨 Ready for playtest: market trade flow through requirement v2.26; M14A–M14D 🟨; next M14E, then M15) |

The v1 plan (M0–M35, voxel islands) is archived in [`changelog/plan-v2.33.md`](changelog/plan-v2.33.md) and the v1 code at git tag `v1-final`. Module numbers restart at M0 for v2.

---

## 📌 How this plan works

1. `requirement.md` defines **what** to build; this plan defines **in what order and in what pieces**. If they conflict, `requirement.md` wins — update one of them.
2. Only **[v1.0]** features are planned here. **[Update]** features are listed at the end and are not started without the operator's go-ahead.
3. v1.0 is built in **4 stages**. The operator playtests at the end of each stage. The site opens to the public **only after stage 4** (M15).
4. **One module at a time.** Only one module is 🟦 In progress. A module is finished (✅) before the next one starts.
5. Each module has a goal, scope, out-of-scope, dependencies, a checklist, and a **Definition of Done**. Tick each checkbox (`- [x]`) when that item is implemented and verified.
6. A module is ✅ **Done only after the operator has played it and confirmed** (`CLAUDE.md` Rule 4).
7. If something breaks later, **reopen only the module that owns it** (🔁) and log it.
8. Before changing this plan, add an entry at the top of [`changelog/plan.md`](changelog/plan.md) (date, version, Changed, Why, Previous text verbatim), then edit the body.
9. **No time estimates.**
10. **One branch per module** (`module/m<number>-<name>`), merged to `main` (`--no-ff`) only after ✅, green CI, and this file already showing ✅ on the branch. Reopened modules use `fix/m<number>-<topic>`.
11. **Each module ends with a Handoff note** in its section before it goes to 🟨: decisions not obvious from the code, deviations from the plan, known gaps / not tested, follow-ups for later modules, environment gotchas.

### Status legend
| Mark | Meaning |
|---|---|
| ⬜ | Not started |
| 🟦 | In progress |
| 🟨 | Ready for playtest |
| ✅ | Done (operator confirmed) |
| 🔁 | Reopened |

### Every module's Definition of Done (in addition to its own)
- Server rules validated on the server with pgTAP tests, including edge cases (`CLAUDE.md` Rule 3); frontend unit tests for its logic.
- New backend schema added to the module-prefix list in `common_health.test.sql`; RLS on every table; only `public.<module>_*` RPCs exposed.
- Screen checked on desktop and a phone-sized viewport (and two users in one browser where relationships are involved); no unexplained console errors.
- Report lists what was tested and what was not; Handoff note written; this file updated.

---

## Module overview (launch version v1.0)

| Stage | # | Module | Area | Depends on | Status |
|---|---|---|---|---|---|
| 1 | M0 | Foundation | FE + BE | — | ✅ |
| 1 | M1 | Talk & Materials | BE + FE | M0 | ✅ |
| 1 | M2 | Houses | BE + FE | M1 | ✅ |
| 1 | M3 | Daily Question | BE + FE | M1, M2 | ✅ |
| 1 | M4 | Fort Map & First Screen | FE (R3F) + data | M2, M3 | ✅ |
| — | | **Stage 1 playtest** | | M0–M4 | |
| 2 | M5 | Relationships | BE + FE | M4 | ✅ |
| 2 | M6 | Community Stages | BE + FE (R3F) | M4 | ✅ |
| 2 | M7 | Construction & Votes | BE + FE (R3F) | M6 | ✅ |
| 2 | M7A | Look Pass | FE (R3F) + data | M7 | ✅ |
| 2 | M7B | Roads & Neighbourhood Layout | data + FE (R3F) | M7A | ✅ |
| 2 | M7C | Terrain & Rivers | data + FE (R3F) | M7B | ✅ |
| — | | **Stage 2 playtest** | | M5–M7C | |
| 3 | M8 | Weather & Time | BE + FE (R3F) | M4 | ✅ |
| 3 | M9 | NPCs & Discovery | BE + FE (R3F) | M8 | ✅ |
| — | | **Stage 3 playtest** | | M8–M9 | |
| 4 | M10 | Railway Era | BE + FE (R3F) | M9 | ✅ |
| 4 | M11 | Verification & Marketplace | BE + FE | M10 | ✅ |
| 4 | M12 | Operations | BE + FE | M11 | ✅ |
| 4 | M13 | Growth & Sharing | BE + FE | M10 | ✅ |
| 4 | M14 | Payments & Legal | BE + FE | M12 | ✅ |
| 4 | M14A | Map HUD, Controls & Loading | FE (UI + R3F) | M14 | 🟨 |
| 4 | M14B | Talk Boards, Safety & Votes UX | BE + FE | M14A | 🟨 |
| 4 | M14C | Visitor, Home & Market Flows | BE + FE | M14B | 🟨 |
| 4 | M14D | Market Safe Trade Chat, Blocks & Onboarding Rewards | BE + FE | M14C | 🟨 |
| 4 | M14E | House Market Section | BE + FE | M14D | ⬜ |
| 4 | M15 | Launch Readiness | all | M10–M14E | ⬜ |
| — | | **Stage 4 playtest → public opening** | | | |

Build order: M0 → M1 → M2 → M3 → M4 → (playtest) → M5 → M6 → M7 → M7A → M7B → M7C → (playtest) → M8 → M9 → (playtest) → M10 → M11 → M12 → M13 → M14 → M14A → M14B → M14C → M14D → M14E → M15 → (playtest, opening).

---

## Module details

### M0 — Foundation ✅
**Goal:** a fresh, tested skeleton that every later module plugs into.

**Scope**
- [x] Frontend scaffold in `frontend/`: React + Vite + TypeScript + Tailwind, react-three-fiber + drei on the project's three.js version, Zustand; oxlint, Vitest; `npm run dev`, `dev:phone`, `lint`, `typecheck`, `test`, `build`
- [ ] Playwright end-to-end suite in the repo (deferred to M1, see Handoff; screen checks done with Playwright MCP)
- [x] Module folder convention `frontend/src/modules/<module>/` with `index.ts` public APIs; `common` module (Supabase client, env, shared types)
- [x] Server time RPC `public.common_server_time()` returning `now`, `calgary_day`, next Calgary midnight, season, sunrise and sunset (§15.1); built on the kept `common.calgary_day()`
- [x] Frontend guard test: no Calgary time zone or date math in the client (no `America/Edmonton`, no fixed offsets, no `getMonth()`-style date reads, no locale date formatting)
- [x] Accounts: email-link sign-in (Turnstile) and Google button via Supabase Auth; local Auth settings match production (email confirmation on); sign out; profile row with display name (community choice UI comes in M2)
- [x] App shell: bottom navigation (Square, Map, Write, Market, Home) with placeholder screens; dark/light tokens; safe-area handling
- [x] CI frontend job runs again (lint, typecheck, test, build)
- [x] Turnstile on sign-up; edge rate limiting noted for deployment (M15)

**Out of scope:** any game rule, feed or map content.
**Done when:** a user can sign in with an email link (via the local mail server) and with Google on a phone viewport, sees the empty app shell, and the server time values show in a dev panel; CI green.
- [x] operator has played it (2026-12-09; Google sign-in left untested, no OAuth client yet)

**Handoff**
- **Backend:** `common.season(day)` (meteorological seasons) and `common.sun_times(day)` (sunrise equation at Calgary centre 51.0447 N, 114.0719 W; within 40 s of sunrise-sunset.org for June/December 2026) feed `public.common_server_time()`. New module schema `accounts` (`accounts.profiles`: display name only) with RPCs `accounts_me()` (creates the row on first call) and `accounts_set_display_name()`; name rules 2–24 chars, letters/digits/space and `. _ ' -`, mirrored in `frontend/src/modules/accounts/displayName.ts`.
- **Anonymous sign-in is off** (`enable_anonymous_sign_ins = false`): browsing needs no account, writing needs email link or Google (requirement §6.1). The v1 email-confirmation setting stays on.
- **Frontend:** modules `common` (env, Supabase client, `serverTime` parser, `useServerTime` store with clock offset, `useServerTimeRefresh` reloads just after Calgary midnight, `dayPhase()` for day/sunset/night) and `accounts` (store driven by `onAuthStateChange`, `AccountPanel`, Turnstile, `?devuser=1|2` dev sign-in). App shell in `src/app/`. Design tokens from `fort-era.html` in `src/index.css` (Outfit font, serge red accent, light/dark).
- **Look and feel** follows `docs/references/fort-era.html`: frosted `panel` utility, prototype colours (media-query light/dark instead of `light-dark()` for older iPhones), 15px Outfit, top stack left-aligned max 440px with brand + era chip (fixed text "Ch. 1 · Fort Era 1875" until M4 reads the era), crier-style cards, tilt-shift blur bands, bottom nav max 560px.
- **Dev panel** (`Dev` chip above the nav, right) exists only in development; checked absent from the production bundle.
- **Fixes during M0:** Turnstile widget now removed through `turnstile.remove()` (no console warning); the empty `#` left after an email link is cleaned; dev sign-in signs out locally (a global sign-out returned 403).
- **Tested:** 73 pgTAP tests (season boundaries incl. leap day, sunrise/sunset vs table, RPC consistency, name rules, auth checks, no direct table access, guardrails) after `db reset`; 73 Vitest tests (server time parser, clock offset, day-phase boundaries, name/email checks, architecture rules). Screen-checked at 390×844 (light and dark) and 1440×900: email link end to end through Mailpit for two new users, name validation, reload keeps the session, sign out, Write tab asks to sign in, dev users; no console errors or warnings left.
- **Not tested:** **Google sign-in** (no OAuth client configured locally; the button shows only with `VITE_GOOGLE_SIGNIN=true` — rename the old `VITE_GOOGLE_LINKING` key in `frontend/.env.local`), `npm run dev:phone` on a real phone, Calgary-midnight refresh in a live browser (logic unit-tested only).
- **Follow-ups:** M1 adds the Playwright e2e suite (first real user flow) and CI for it; Google OAuth client setup belongs to M15 (production) or earlier if the operator wants to test it.

### M1 — Talk & Materials ✅
**Goal:** residents can post, react and comment; every rewarded action lands in an append-only Materials ledger with server-enforced caps.

**Scope**
- [x] Schemas `talk` (posts, comments, reactions, reports, notices) and `materials` (append-only ledger); idempotent client action IDs on every write
- [x] Market posts refused until M11 ("the market opens when the railway arrives")
- [x] Categories General (default) / Question / Event (requirement v2.1 §7.2); one stream, no destination choice; optional group on each post for the [Update] group buildings
- [x] ~~Feeds: Fort Commons, Calgary Square, My community, Neighbouring communities~~ (built, then replaced in v2.1; neighbours are still computed with PostGIS for later use)
- [x] Fort Calgary board: every post, category chips and scope chips (All Calgary / My community), Popular posts (5+ Helpful) first; hall windows by community (server ready; halls appear in M6); notice board (server function now, posting screen in M12)
- [x] No house-level limit for city-wide posts (v2.1 removes the Lv3 / one-post-a-day rule)
- [x] Helpful reaction, comments, reports
- [x] Popular at 5 Helpful (replaces the promotion to Calgary Square)
- [x] Materials §11 rows owned by M1 (post, event post, Helpful received and given, comment), daily caps reset at Calgary midnight
- [x] Anti-abuse: < 20 characters earns nothing; own posts cannot be marked Helpful; same IP-hash reactions don't count; accounts < 24 h don't count; giving counted once per author per day; removal revokes Materials
- [x] IP stored as salted hash with a daily 30-day purge (pg_cron)
- [x] Moderation base: auto-hide at 3 reports from qualified residents (Lv3+ and 7+ days, or verified)
- [x] Day-level public times only ("Today", "Yesterday", date)
- [x] Write sheet (v2.1 §7.4): the top line says who reads it, category chips, the board opens with the new post highlighted
- [x] App shell (v2.1 §7.1): no Square tab; Map tab shows the places list until the real map arrives in M4; Market tab hidden; Home opens my account and Materials (my house comes in M2); boards open as sheets
- [x] Per-user rate limits in server logic (posts 20, comments 100, Helpful 200, reports 20 per day)
- [x] Playwright end-to-end suite in the repo (phone viewport) covering sign-in → post → react, run in CI (moved from M0)
- [x] Choose community (moved from M2): picker with search, 90-day change rule

**Out of scope:** houses, map, daily question, notifications, group buildings ([Update]).
**Done when:** two users can post, react and comment on the Fort Calgary board (opened from the places list) with categories and scope chips; tests prove every cap and anti-abuse rule at the boundaries (Calgary midnight, 20 characters, 24 h, once per author, duplicate action IDs).
- [x] operator has played it (2026-12-10)

**Handoff**
- **Backend modules:** `communities` (223 communities with boundaries from `data/calgary`, generated by `data/calgary/source/build_communities_sql.py`; neighbours = boundaries within 60 m, or within 500 m for a community cut off by a highway — Osprey Hill; `independent_since` column for M6), `accounts` (community + 90-day rule, internal lookups), `materials` (append-only `entries`; grants unique per user/reason/ref, revocations are negative rows; caps count grants so revoking never frees room; each entry keeps the earner's community), `talk` (posts with `category`, `community_code`, `group_id`, `popular_at`; comments, reactions, reports, `given_log`, `notices`), `common.request_ip_hash()` (salted SHA-256; salt generated in the DB).
- **RPCs:** `talk_board(community, category, before, page_size)` (Fort Calgary = no community; a hall = its community), `talk_popular(community)`, `talk_notices()`, `talk_post`, `talk_create_post(action_id, category, body)`, `talk_add_comment`, `talk_set_helpful`, `talk_report`; internal `talk.post_notice()` and `talk.remove_post()` for the operator (M12).
- **Decisions:** Popular at 5 Helpful and the per-day rate limits are starting values in `talk.limits()`; own posts cannot be marked Helpful at all (stricter than "does not count"); Helpful is a desired-state call (idempotent) with stable ledger refs (`talk.received_ref`), so taking it back and giving again never earns twice; `created_at` uses `clock_timestamp()` so posts in one transaction keep their order; public JSON exposes `day`/`days_ago`, never timestamps; group posts (`group_id` set) stay out of the main stream.
- **Frontend modules:** `communities` (list, accent-insensitive search, picker), `materials` (card on Home, reward toasts), `talk` (PlacesList, BoardSheet with scope/category chips and Popular strip, PostCard, PostSheet with comments and report, NoticeSheet, WriteSheet); `common` gained toasts (above sheets), `BottomSheet` (max height, own scroll, Escape, backdrop click) and `newActionId()`. App shell: Map (places list) / Write (+) / Home; after posting the Fort Calgary board opens with the new post outlined.
- **Fixed during M1:** anonymous viewers got `null` instead of `false` for `mine` → `coalesce`, anon tests; the sheet's backdrop was a second "Close" button → plain click area; dev sign-in no longer calls sign-out (403); Dev chip below sheets; reward toasts were hidden behind sheets → toasts above sheets.
- **Tested:** 189 pgTAP tests (communities and neighbours, 90-day rule, ledger caps and Calgary-day rollover, 19/20-character boundary, action-ID replays, categories, 2000/2001 characters, no house-level limit, 21st post, board windows by community and category, cursor, group posts out of the stream, hidden/removed visibility, notices operator-only, anon reads with booleans, Helpful rules, Popular at 5 and staying Popular, comment cap 10, reports, removal revocations, IP hash format and purge); 124 Vitest tests; 1 Playwright e2e (Ann writes a Question without choosing a place and lands on Fort Calgary with it outlined; Ben opens Fort Calgary from the places list, narrows to Auburn Bay and back, filters Question, marks Helpful, comments; Ann sees both; a visitor reads and is asked to sign in) — green locally; screen-checked at 390×844.
- **Not tested / gaps:** device fingerprinting (IP hashes only); production IP header (verify in M15); pg_cron purge schedule not observed firing; operator notice and removal screens come in M12; hall boards appear only when M6 creates halls; the Popular strip was not seen with real Popular posts on screen (covered by DB tests).
- **Testing without sign-in:** in development the app signs in as Dev One (Ann, Mahogany) automatically; the Dev panel switches to Dev Two (Ben, Auburn Bay) or Visitor (`?devuser=1|2|visitor`, remembered on the device). Both dev accounts are seeded with profiles and dated 30 days back. Production builds contain none of it.
- **Follow-ups:** M2 reads house level from `materials.total_of()`; M3 adds `daily_answer` grants; M4 replaces the places list with buildings (badges, bubbles, flying to places); M6 creates halls (the write sheet already takes a `hallName`); M11 replaces `accounts.is_verified()`.

### M2 — Houses ✅
**Goal:** every resident owns a house that levels up from their Materials.

**Scope**
- [x] Choose community at sign-up; community change once per 90 days, level kept (moved to M1 and done there; M2 only checks that the level carries over)
- [x] House levels Lv1–8 from cumulative Materials (Lv3 = 30) with Lv7 (verified) and Lv8 (top contributor of a completed community building) conditions stubbed until M7/M11
- [x] Era style asset keys per level (`house.<era>.lv<n>`; Fort Era now, Railway keys follow the same pattern; models come in M4/M10)
- [x] Deterministic placement inputs: a stable seed from the public house id (layout itself in M4/M6)
- [x] Dormant state after 30 Calgary days without Talk (vines flag); one Talk clears it
- [x] My house page: status line (~50 chars), "my Talk", level progress (badges list waits for the first badges in M5)
- [x] Unlocks per level (house colour at Lv3, yard slots, name your house) as server-validated settings
- [x] ~~Unlock Calgary Square posting at Lv3~~ (dropped in requirement v2.1; Lv3 now unlocks proposing a group building, an [Update])

**Out of scope:** guestbook (M5), map rendering (M4), decorations from relationships (M5).
**Done when:** levels follow Materials exactly at each threshold, the house page shows the right unlocks, and placement inputs are stable across reloads.

**Handoff**
- **Backend module `houses`:** `houses.houses` (public `id`, `user_id`, `colour`, `house_name`, `status_line`); the level is computed on read by `houses.level_of()` from `materials.total_of()`, `talk.last_talk_day()` (Lv2 "first Talk"), `accounts.is_verified()` (Lv7, false until M11) and `houses.is_top_contributor()` (Lv8, false until M7). `houses.current_era()` returns `fort` until the era engine (M10). `houses.slot_seed(house_id)` is a stable 28-bit number for the map layout. RPCs: `houses_mine()` (creates the row; level, next level, unlocks, Materials, my posts), `houses_get(house_id)` (public, no user id), `houses_set_status/colour/name`. `talk` gained `last_talk_day()` and `posts_by()` (later Talk kinds — daily answers M3, guestbook M5 — must be added to `last_talk_day`).
- **Decisions:** "first Talk" = any post or comment; dormant = last Talk more than 30 Calgary days ago, or an untouched account older than 30 days (younger accounts never dormant); a revocation can lower the level (computed, not stored); colours are 8 fixed keys; house names follow display-name rules; dev accounts are dated 20 days back so they are past the 24 h reward rule but not dormant.
- **Frontend module `houses`:** `MyHouseCard` on Home (flat SVG `HouseIcon` per level, colour, vines; progress text per next-level need; status line; colour picker from Lv3; house name from Lv6; unlock list; My Talk), keyed by the signed-in user.
- **Fixed during M2:** the house card kept the previous user's house after a sign-in change → remounted per user id.
- **Tested:** 42 houses pgTAP tests (Lv1 without Talk, every threshold at and below, Lv7/Lv8 conditions, revocation lowering the level, community change keeping it, unlocks, dormant at 30/31 days and for untouched tents, settings locked/unlocked by level, 50/51-character status, public view without user id, seed stability) — 231 DB tests in all; 145 Vitest tests; e2e extended (the new post shows in My Talk, level ≥ 2). Screen-checked at 390×844: tent → cabin after the first post, Lv6 colour and house name.
- **Not tested / gaps:** Lv7/Lv8 can't be reached until M11/M7; badges list waits for badges (M5); house rows exist only for residents who opened Home (`houses.ensure`) — M4 must create missing rows when it lays out the settlement.
- **Follow-ups:** M3 adds daily answers to `talk.last_talk_day()` (or a shared Talk-activity function); M4 draws `asset_key` models at `slot_seed` spots and opens `houses_get` on tap.

### M3 — Daily Question ✅
**Goal:** one Town Crier question per Calgary day that turns answers into lasting community knowledge.

**Scope**
- [x] Schema `questions`: bank (203 questions generated from `data/calgary/questions/daily-questions.reviewed.csv` by `build_questions_sql.py`, open questions with season), schedule (operator overrides), picks; answers are posts in the talk stream
- [x] Calgary-wide question until a community reaches the alley stage (per-community questions wait for M6 stages)
- [x] First Talk: the welcome question answered → tent becomes cabin (Lv2)
- [x] Answer Materials (5, cap 1, 20+ characters); answer streak → lanterns count (on the house and the crier sheet)
- [x] Resident picks: answers ranked by Helpful (then newest), optionally by community; comments on old answers work because answers are posts
- [x] Signposts: answers can name a public place (free text; anything that looks like a street address or has 4+ digits is refused); stored as place name only
- [x] Crier card component for the first screen (on the Map tab now; on the map's top card in M4)

**Out of scope:** operator scheduling screen (M12; seed + SQL until then), sponsored questions (Update).
**Done when:** a new user answers the welcome question and gets a cabin; the daily question changes at Calgary midnight; lanterns and picks are right in tests and on screen.

**Handoff**
- **Backend:** `questions.bank` (code, prompt, season `winter|spring|summer|autumn|any`, category; `WELCOME` is the first-Talk question), `questions.schedule` (day → code overrides). `questions.code_for(day)`: override, else rotation by Calgary day through the bank's current-season + all-year questions in code order — so the question changes exactly at Calgary midnight with no job. RPCs `questions_today()` (welcome until answered, answered flag, today's answer count, lanterns), `questions_answer(action_id, question_code, body, place)` (welcome once ever, today's question once a day, replays idempotent), `questions_picks(code, community)`. `talk` gained `question_code`, `prompt` (copied text) and `place_name` on posts, `talk.add_answer()` (answers earn `daily_answer`, not `post`, and count toward the 20-posts-a-day limit), `has_answered`, `action_seen`, `answer_days`, `answers_to`, `answer_count`; `houses.house_json` now includes `lanterns`.
- **Decisions:** answers are ordinary posts (category General) so Helpful, comments, reports, Popular, Fort Calgary and Lv2 all work unchanged; the daily-answer Materials cap (1) is shared by the welcome and the daily answer on the same day; the 20-character earning rule applies to answers too (a short welcome answer still builds the cabin); lanterns = consecutive answer days ending today or yesterday; v1's multiple-choice options are dropped (open questions).
- **Frontend module `questions`:** `CrierCard` (welcome or today's question; sheet with answer + optional place; after answering a "Thanks" sheet with the result, streak and Resident picks, then "Next: today's question"); post cards show "Answer to …" and the place; the house card shows lanterns.
- **Fixed during M3:** after answering the welcome question the sheet jumped straight to the next question → the answered question's result and picks stay until closed.
- **Tested:** 34 questions pgTAP tests (stable per day / changes next day / season filter / override, welcome first and once, cabin after welcome, replay, today-only and once-a-day, shared daily cap, address and long-number places refused, public place kept, short answer earns nothing but builds the cabin, answers in Fort Calgary with their question, picks order and community filter, lanterns 4 / broken / ending yesterday, house lanterns) — 265 DB tests in all; 155 Vitest; e2e 2 tests (talk flow + crier answer and picks). Screen-checked at 390×844.
- **Not tested / gaps:** a live Calgary-midnight rollover in the browser (rotation is a pure function of the day, tested in SQL); per-community questions (M6); place names are not matched against the community's real places (data is in `data/calgary/source/community_real_places.json` if suggestions are wanted later).
- **Follow-ups:** M4 puts the crier card in the map's top card and draws signposts for `place_name` answers; M12 adds the scheduling screen over `questions.schedule`.

### M4 — Fort Map & First Screen ✅
**Goal:** the low-poly Fort Era map from `docs/references/fort-era.html`, live on the first screen and driven by real data.

**Scope**
- [x] Port the prototype to react-three-fiber (§19.7): terrain with the real Bow/Elbow banks from `data/calgary` (built by `data/calgary/map/build_fort_scene.py`), fort, tents, cabins, trees, flag; labels as DOM overlays (horses, smoke and walking people come with NPCs in M9)
- [x] Prologue (Mohkinstsis) introduction on the first visit; community choice stays on Home
- [x] First screen: the map with a top card (brand, era chip, era progress) and the crier card; full-screen map behind all panels
- [x] Fixed oblique camera, pan/zoom with clamps, closer default zoom; labels sit under the panels (DOM layer behind them)
- [x] Settlement around the fort: community areas on the side of their real direction; houses placed deterministically (oldest first, new houses never move old ones) with their level, colour, vines and lanterns
- [x] Taps: house → house sheet (owner, level, status, recent Talk); Fort Calgary → its board; notice board → notices (requirement v2.1 §7.3)
- [x] New-post badge and latest-post speech bubble on Fort Calgary; places list flies the map to the place; Home flies to my house; after posting the map flies to Fort Calgary; `?post=<id>` links open the board with the post
- [x] Era progress bar from server data (registered residents, 50 for the Railway Era)
- [ ] Polyfork pipeline (deferred to M9/M10: all M4 models are code-built through asset keys; the operator's picks list `docs/polyfork-picks-v2.json` is ready for the fetch script)
- [x] Custom fort landmark model (code-built)
- [x] Season from the server (M0) for the palette; time of day from server sunrise/sunset; weather fixed to clear until M8
- [x] Market lot silhouette with teaser on the map (Market tab stays hidden)
- [x] Phone performance baseline recorded (see Handoff)

**Out of scope:** weather sync and shaders (M8), NPCs and zoom levels (M9), independence (M6).
**Done when:** the first screen shows the live settlement with real residents' houses on a phone; reloading keeps every house in place; fps baseline noted.

**Handoff**
- **Data:** `frontend/src/modules/map/fortScene.json` (generated, 132 KB / 21 KB gzip): real river banks around the confluence (1 unit = 10 m, x east, z south, fort at the origin), a **signed distance field** to the banks on a 2-unit grid (O(1) lookups; exact polygon tests took ~3 s on a laptop) and every community's bearing/distance from the fort.
- **Server reads:** `accounts_resident_count()`, `houses_settlement()` (all residents' houses oldest first, creates missing rows), `questions_signposts()` (≤3 places per community, 90 days), `talk_new_count(seen_post)`.
- **Frontend module `map`:** `scene.ts` (pure, tested: bank distance, terrain height, `layoutSettlement`, tree spots, palettes), `models.tsx` + `modelKit.ts` (code-built house Lv1–8, fort, notice board, market lot, signpost — asset-key stand-ins), `MapView.tsx` (lazy-loaded chunk; MapControls without rotation, clamped target; lights by day phase; terrain coloured per season on a fresh copy), `labels.tsx` (DOM label layer projected each frame through refs — drei `Html` mounted a React root per label and unmounted mid-render under React 19), `mapStore.ts` (map data, fort badge via a last-seen post id in localStorage, `flyTo`). `HouseSheet` in `houses`. Panels take taps; the space around them goes to the map.
- **Dev only:** `?phase=day|sunset|night` and `?season=…` override the server values for checking looks.
- **Performance:** first bundle 640 KB (169 KB gzip), map chunk 950 KB (252 KB gzip); scene setup ~27 ms (was ~3.3 s before the distance field); 120 fps at 390×844 on an M3 Pro (headless) — **not measured on a real phone yet** (M15). e2e runs at pixel ratio 1: several 3D pages at once overload headless software WebGL.
- **Fixed during M4:** drei `Html` label errors (replaced); main-thread freeze from per-vertex polygon tests (distance field); night too dark; frozen river invisible against snow.
- **Not tested / gaps:** real phone fps; Home's fly-to is hidden behind the house card on phones; the top card is two panels (brand/era + crier) rather than one; tapping houses and the fort is screen-checked but not in e2e (e2e opens boards through the places list); a visitor reached by `?devuser=visitor` with a stale session can briefly see a "You" label (dev-only path); Polyfork models.
- **Follow-ups:** M6 adds alleys/small halls inside community areas and moves independent villages out; M8 weather and shaders; M9 NPCs, smoke, horses, zoom levels; M10 Railway models; signposts could use real-place positions later.

**Stage 1 playtest:** sign up, choose community, answer the welcome question, see the cabin on the map, post, react, comment, level to Lv3 with a second account.

### M5 — Relationships ✅
**Goal:** reasons to visit each other's houses and come back.

**Scope**
- [x] Guestbook (public entries, owner delete, block), Materials for writer and owner (cap rules §11)
- [x] Footprints: daily visitor count per house (no names, no times)
- [x] Housewarming banner for a day after a level-up; congratulation entries hang a wreath
- [x] Earned decorations (badges and items) and decoration gifts after a relationship exists (guestbook exchange; completed trade added in M11)
- [x] Neighbour favourites boosting feed order (a "Favourite neighbours" strip at the top of the Fort Calgary board)
- [x] Return summary card and "the town moved while you were away" line (from real Talk only)
- [x] Dormant vines rendered on the map

**Out of scope:** email notifications (M12), paid gifts (Update), private messages (Update).
**Done when:** two users exchange guestbook entries, see footprint counts, a wreath, a gift, and a correct return summary after a day away.

**Handoff**
- **Backend module `social`:** tables `guestbook`, `visits`, `blocks`, `favourites`, `badges`, `items`, `seen`; `social.badge_catalog()` maps badges to items (first_post→flower_bed, welcome→birdhouse, lanterns_3→lamp_post, lanterns_7→bench, helpful_10→well, guestbook_3→mailbox); badges are awarded on read in `social_mine()`. Guestbook: 20+ chars, once per writer/house/Calgary day, own house refused, blocked writers refused, 30 entries/day limit; 1 Material each to writer and owner (owner only when the writer's account is 24h+ old). Gifts need a relationship (either side signed the other's guestbook). Wreath = a guestbook entry on the owner's level-up day. Return summary records the day as seen on every call.
- **Shared pieces in other modules (migration `relationships_base`):** `common.public_key(user)` (salted 20-hex key; posts and houses carry `author_key` / `owner_key` so favourites work without user ids), `talk.activity` + `talk.note_activity()` (guestbook counts as Talk for Lv2/dormancy/active days), `public.talk_by_authors(keys)`, `houses.max_level` / `level_up_day` noted by `houses_mine` and `houses_settlement`.
- **Frontend module `social`:** `HouseSocial` (inside `HouseSheet` through its new `extra` slot), `MySocialCard` on Home (badges, decorations with yard placement — slots by level: Lv4 one, Lv6 three — and my guestbook with remove/block), `ReturnSummary` (called once per user per page load, because the call records the day as seen), `useFavourites` store. The map draws yard items (code-built `YardItemModel`), the wreath and a gold star over favourite neighbours' houses; the "You" label now sits by house height.
- **Deviation:** "favourites boosting feed order" is a strip of their latest 3 posts above Popular/Latest (each post shows once), not a re-ranked feed — the feed stays chronological.
- **Not tested:** e2e does not cover the guestbook (house taps are canvas clicks; covered by 37 DB tests and a manual two-user screen check); gifts and badge awarding only in DB tests; the wreath and yard items were checked with temporary local rows (Lv4+ is not reachable quickly).
- **Follow-ups:** M11 adds completed trades as a relationship for gifts; M12 may email the return summary; the return summary's "new neighbours" counts only my community.

### M6 — Community Stages ✅
**Goal:** communities grow from a flag to an independent village at their real place.

**Scope**
- [x] Active residents (Talk in the last 30 Calgary days) per community, computed on read / snapshots
- [x] Stages: flag (1), alley (5 active), independent village (25 active incl. 5 verified once verification is open), growing village (60), town (150, slots only)
- [x] Alley look in the settlement; independence move to the community's real direction and rough distance on the city map (`data/calgary` anchors and boundaries); houses keep relative spots
- [x] Union villages for small neighbouring communities, with exit at own threshold
- [x] Small hall appears automatically at the alley stage as a window onto the community's posts; it becomes the village hall at independence; per-community daily question switch (M3) (requirement v2.1 §7.3, §7.6)
- [x] "<community> independence: N to go" in the hall (or next to the tag in Fort Calgary)
- [x] City zoom showing independent villages and community names/flags

**Out of scope:** building votes and construction (M7).
**Done when:** with seeded residents, a community passes each threshold exactly, moves out at independence, and feeds/questions switch as specified.

**Handoff**
- **Backend (`communities`):** `communities.stages` (stage, union, counts, the day each stage was first reached), `communities.unions`, `communities.refreshed`. `communities.refresh(force)` recounts at most once a minute (the snapshot) from `accounts.community_members()` and `talk.active_users(since)` (posts, comments, answers, guestbook in the last 30 Calgary days), then forms unions. `public.communities_stages()` (anon too) returns every community with residents: stage, counts, union members, `to_independence`, `next_stage`, `to_next`. Independence needs 5 verified only when `accounts.verification_open()` (false until M11). `questions.code_for_user()` gives an alley+ community its own question (same bank, per-community rotation offset); `questions_today` returns `scope` and `community_name`.
- **Decisions to review (not in requirement.md yet):** (1) **stages never go down** — a village does not move back when activity drops; (2) **union villages** form when an alley community and its alley neighbours (one hop, not yet in a union or village) reach 25 active together; larger communities lead; communities do not join a union after it forms; a member leaves when it reaches its own 25, the rest stay; (3) **city view** compresses distance beyond 1.5 km of the fort to 22 % (true scale near the fort), so Calgary fits one map; (4) union village name = member names ("Auburn Bay & Mahogany").
- **Frontend:** scene data gained the whole-city Bow, Elbow and Glenmore Reservoir and each community's village spot (`build_fort_scene.py`, same compression); far ground is low and flat with rivers drawn as flat shapes (`CityRivers`), the fort area keeps the carved riverbeds. `layoutMap(houses, stages)` places settlement houses as before, village houses around their village square (oldest first, never moving older houses), and small halls after the houses. Houses in the settlement fly their community flag; small halls and village halls carry flags (`flagColour`). Camera: pan and zoom-out grow to cover villages (city zoom); fog follows the zoom; settlement labels hide when zoomed out; flying to a hall, home or the fort also zooms in. The map view reports spots (my house, halls) to the store, so `App` no longer imports the scene data (first chunk 651 → 522 KB; the map chunk 1.28 MB / 296 KB gzip).
- **Boards:** halls open `BoardSheet` for the community; a union village hall shows member chips (one board each). The places list lists halls. The write sheet says the post also shows in my hall once there is one. The crier says "The town crier asks <community>".
- **Not done / gaps:** "N to go" is shown in halls only (not next to tags in Fort Calgary, not in invite links — invites come later); no alley paths or community sign model beyond the hall flag; village area does not draw paths to a gate; no trees on the city ground; a growing village/town looks the same as a village until M7 buildings; operators cannot see or override unions yet (M12 admin).
- **Not tested:** phone performance at city zoom (laptop long tasks 85 ms at map start); verification-gated independence (switch is false until M11); many villages at once on screen; e2e does not cover halls (DB tests: 39 stage cases incl. exact thresholds, 30-day window, never down, snapshot, union form/exit, questions by stage; Vitest: layout and city data).

### M7 — Construction & Votes ✅
**Goal:** residents decide and build together.

**Scope**
- [x] Pre-made building catalogue (fort buildings, village buildings, persona buildings by community persona from `data/calgary`)
- [x] Weekly building vote: settlement-wide before independence, per village after; closes Sunday night Calgary; one vote per account
- [x] Live tally from snapshots (no WebSockets)
- [x] Construction progress from the community's active residents' Materials since construction start (compute on read); building appears on completion
- [x] Persona building vote for independent villages; union village shared goals
- [x] One-line polls (no reward)
- [x] Lv8 condition: top contributor of a completed community building (connect M2)

**Out of scope:** role elections (Update).
**Done when:** a full weekly cycle (propose → vote → close at Calgary Sunday midnight → construction → completion) works in tests and on screen.

**Handoff**
- **Backend `construction`:** `catalogue` (10 fort, 8 village, 10 persona buildings, the signature landmark, the union hall), `votes`, `ballots`, `projects`. A polity is `settlement` / `c:<code>` / `u:<union id>` (`communities.polity_of`, `communities.polities`; personas from `communities.personas`, generated by `data/calgary/source/build_personas_sql.py`). `construction.tick()` (lazy, at most once a minute, from `construction_state` / `construction_map`) starts union halls, completes projects (records `top_contributor`), closes due votes (most votes; ties → first option; no votes → no winner) and opens a vote when nothing is being built. Votes close at Calgary Monday 00:00 (`week_close`); the winner starts then. Progress = Materials of the polity's active residents since the start. `houses.is_top_contributor` now reads construction (Lv8).
- **Backend `polls`:** writers ask (5–120 chars, 2–4 answers, one a day, idempotent), vote once while open (7 Calgary days), results hidden until I vote (author and closed polls show them); no Materials; the author can remove.
- **Frontend:** `construction` module (`BuildSection`: vote card with countdown from server instants, progress bar, built list; refreshes every 30 s), `polls` module (`PollsStrip` with an ask form) — both in the Fort Calgary board through a new `header` slot; village halls show their own polity. The map draws finished buildings (code-built by catalogue key, `buildingSpecs.ts`; a test checks every catalogue key has a model) and scaffolds with a progress label on fixed lots: 10 settlement lots around the fort (houses never take them) and lots around each village square (village houses now ring outside them).
- **Decisions to review:** one building at a time per polity (no vote while building); options are three unbuilt catalogue buildings turned by the week; a village's first vote is its persona vote (persona building + its signature landmark); union villages first build a union hall (no vote), then vote; a ballot cannot be changed; the top builder's name is shown on finished buildings.
- **Not done / gaps:** polls cannot be reported (operator tools M12); no notification when a vote closes or a building completes; small halls (alley) show no build section (they build with the fort); growing village/town unlocks (market area, event square) not built; persona/landmark models are generic shapes.
- **Not tested:** e2e does not cover votes/polls (DB tests: construction 38, polls 17; Vitest parsers and specs; manual screen check: vote as a Dover resident, poll asked, finished stable and ferry landing on the map, scaffold with label); phone performance with many buildings.

**Stage 2 playtest:** two or more accounts in two communities: guestbooks, gifts, alley, a vote, construction finishing, an independence move (seeded).

### M7A — Look Pass ✅
**Goal:** the map looks the way the operator wants before more models are built on it (stage 2 feedback, 2026-12-10).

**Scope**
- [x] City view rivers continuous (no gaps between river pieces) — M6 bug
- [x] Free camera rotation around the view centre (tilt fixed) and a compass (N/E/S/W; tap turns back to north) (requirement v2.2 §4.2); labels, pan bounds and shadows work at every angle
- [x] House and cabin look: two or three styles side by side (improved code-built, Polyfork free models, a mix) → operator picks → applied to Lv1–Lv8 through asset keys
- [x] More trees around the fort and across the city ground (instanced, off water, houses, lots and villages)

**Out of scope:** clouds (M8), animals and boats (M9).
**Done when:** the operator has picked the house look and checked rotation, compass, rivers and trees on a phone.

**Handoff**
- **Operator decisions (2026-12-10):** Polyfork models for houses; a different house set per era (the level ladder stays the same). Fort Era set (`polyforkModels.json`): Lv1 canvas wall tent, Lv2 log cabin, Lv3 porch log cabin, Lv4 western false-front house, Lv5 two-storey family house, Lv6 farmhouse, Lv7 stone farmhouse, Lv8 two-storey balcony house (Polyfork "Hotel"). The Railway Era set comes with M10 (keys `house.railway.lv*`).
- **Pipeline:** `npm run fetch-models` downloads the free GLBs, compresses them (dedup, flatten, join, weld, prune, meshopt; 23–33 KB each) into `frontend/public/models/` (git-ignored; never commit originals, requirement §19.6). CI runs it before e2e. A missing or failed model falls back to the code-built kit (`houseKit.ts`), so the map never breaks.
- **Rendering:** `modelPrep.ts` merges each model into one geometry scaled to the level's footprint and marks roof faces (`paint`, the resident's colour keeps the roof's stripes; colour shows from Lv3 as roof colour) and bluish window faces (`glass`, glow at dusk/night); snow whitens upward faces in the shader (`houseMaterial`). `HouseInstances` draws one instanced mesh per model key (draw calls stay flat however many houses) and switches to block-and-roof stand-ins beyond camera distance 150 (LOD). Yards, wreaths, flags, lanterns, vines and stars stay per house (`HouseExtras`).
- **Rivers:** the city view's water comes from a mask PNG (`cityWater.png`, from the unsimplified river shapes) drawn as one plane, and the coarse city distance field is computed from the same mask so river valleys match; the water level ramps from the fort square's carved rivers up over the city ground.
- **Camera:** `MapControls` rotates (two fingers / right-drag) with the tilt fixed; `compass.tsx` follows the heading through a module-level link and turns back to north on tap.
- **Dev tool:** `?lookbook=1` shows Lv1–Lv8 exactly as the map draws them, with `&glow=2&snow=1&paint=1` dials and a red arrow for each model's front.
- **Not done / gaps:** tone mapping and exposure unchanged (Polyfork models looked right under the current lights; revisit if they look dark on phones); the fort's inner buildings, halls and community buildings are still code-built; Lv4 (false-front) has no glass faces, so no window glow; houses within one view do not switch LOD individually (zoom-based only).
- **Not tested:** real phones (laptop: 120 fps, longest task 123 ms at map start; e2e locally slower with many seeded residents — local timeout 120 s); the fallback path in a browser (unit-tested only).

### M7B — Roads & Neighbourhood Layout ✅
**Goal:** the settlement and villages look like places with streets, laid out like the real city but never tied to real addresses (requirement v2.3 principle 8, §4.5, §10.2).

**Scope**
- [x] Data build (offline, committed script; same radial compression as the rivers): historic trail routes (Macleod Trail south, Edmonton Trail north, a trail west — routes checked against official sources), the CPR main line (City of Calgary Open Data if available, else traced from official maps), CTrain lines (`calgary_ctrain.json`), each community's main roads, centre and residential/open areas (`community_anchors.json` + overrides) and outline (`calgary_boundaries.json`), each line tagged with the era it appears in
- [x] Reserved corridors: no house, lot, hall or building ever on a trail, road, rail or CTrain corridor (also before the line appears)
- [x] Settlement: streets from the fort gate toward each community's quarter, lanes between houses, houses on street-side lots (deterministic, oldest first, never moving older houses)
- [x] Independent and union villages: smoothed real outline as land, real main roads as main streets, hall at the real centre, houses filling real residential areas from the centre outward with rule-made lanes and lots; parks/schools/shopping and corridors stay open; rule-made streets for communities without data; union villages join their members' outlines
- [x] Fort Era look: dirt trails with ruts and lanes drawn as merged meshes or decals through asset keys (`road.fort.trail`, `road.fort.lane`), fords and a ferry landing where trails meet rivers
- [x] Tests: corridors stay clear, layouts deterministic and never moving older houses, every village fits its residents, performance at city zoom

**Out of scope:** NPCs, riders and carts on the roads (M9); Railway Era streets, rails, bridges (M10); CTrain and paved roads (later eras, Update); persona-specific street patterns (grid for mature suburbs, crescents for new ones) [Update].
**Done when:** with seeded residents in several communities, the settlement shows streets and lanes, an independent and a union village show their community's recognisable shape with main streets and lanes, corridors are clear, and the operator has checked it on a phone.

**Revision for requirement v2.4 (operator review, 2026-12-11)**
- [x] Roads only where they lead to residents: plaza in front of the fort gate → each community's quarter → each independent/union village; trail stretches leading to no one are not drawn (corridors stay reserved)
- [x] Routes by 8-direction grid pathfinding with costs (water, steep ground, lots, houses, corridors), branching from the nearest existing road (a tree); the historic trail is used where it runs that way
- [x] Settlement: plaza (irregular disc on flattened ground) instead of the ring road; curving roads and lanes instead of straight spokes and rings; lots along them; driveways from each door to its road
- [x] Villages: lanes branch off the main streets in curves (crescents, loops, short dead ends) instead of the grid; a road links each village to the settlement
- [x] Drawing: Gaussian-smoothed polylines, slightly noisy width and colour, rounded ends, built without long main-thread tasks (reference: docs/references/everhearth-analysis.md)
- [x] Still: deterministic, houses placed oldest first and never moved, every lot off corridors and water; tests and phone screen check

**Revision for requirement v2.5 (operator review, 2026-12-11)**
- [x] Union villages removed everywhere: unions table and formation/exit in `communities`, the union polity and union hall in `construction`, union layout/name/hall chips in the frontend, pgTAP and Vitest updated, local seed scripts without unions (touches M6 and M7 code; both are 🟨, changed on this branch)
- [x] One road per independent village, from the plaza in front of the fort gate (no second road for a village's other parts); routes may share a historic trail on the way

**Handoff** (rewritten for the v2.4 revision)
- **Data (offline, committed scripts):** `data/calgary/source/build_routes.py` → `calgary_routes.json` (Overpass/OSM, generic client name, `--cache`): trail centrelines (Macleod = Macleod Trail S; Edmonton = across the Bow by the fort then Edmonton Trail NE; Morley = Memorial Dr NW + Bowness Rd NW then toward Cochrane) and the CPR main line (CPKC Brooks + Laggan; the City has no freight rail layer). `data/calgary/map/build_city_layout.py` → `cityLayout.json` (302 KB): lines by era (trail/rail/ctrain/community road) in fortScene units and compression; per community the smoothed outline, centre and a 2-unit land grid (`l`/`h`/`o`, lakes count as open); the **plaza** (0, 13.5); and **links**: one tree of roads from every community's centre to the plaza (A* on a 6-unit grid, trails and earlier links cheap, rivers costly so they ford, inside the settlement square only along the trails), with trails, community roads and links beyond the fort square pushed off the drawn water (`cityWater.png`).
- **Corridors:** trails, CPR and CTrain (all eras) plus the link roads are reserved from the start: no lot, hall or building lot within 1.7 of their edge. Community main roads are reserved only inside their own village.
- **Settlement (`layout.ts`, `network.ts`):** the plaza is the root. 24 quarters (by bearing) each get an anchor (dry, clear of corridors) and a road found by Dijkstra on a 1.5-unit cost grid (slope, rivers fordable, rail crossings, trails/links cheap) to the nearest road already in the tree; the trails inside the settlement are tree roads too. Lanes grow from the roads (gently turning walks, 8.2 apart, side lanes, continuations, loops) in two passes; lots line them (2.3 from lanes, 2.8 from roads, 3.4 apart) — about 810 lots. A house takes the best free lot of its quarter (angle to its community's bearing, distance from the anchor); halls likewise after the houses. When every lot is taken a house becomes a **homestead** on a fixed spiral (never moving).
- **Villages:** hall at the real centre; real main roads (or a rule-made cross) join the tree where they come closest; lanes grow inside the outline (7.2 apart; homes first, open land never), then overflow lanes up to 40 units beyond it, then homesteads.
- **What is drawn:** only roads that lead somewhere — `drawNeeded` walks from each occupied lot (and hall) back to the root; village main streets too only as far as houses need them (operator review: a small village showed every street); a village's link road down to the plaza (`linkStretches`); each house's short path from its door; the lane from the fort gate. Before anyone lives there only the gate lane and the plaza show.
- **Look:** asset keys `road.fort.trail` (roads, links), `road.fort.lane`, `road.fort.path` (house paths), `road.fort.plaza`, `road.fort.ford`, `land.fort.village(.edge)`. Plain dirt roads (operator review 2026-12-11: the two rut stripes looked like rails, removed). `addRoad` smooths (Gaussian), varies width ±12 % and colour with noise, rounds both ends, lies on `groundHeight`; drawn pieces that continue one another are joined into one line (`joinChains`) so routes bend smoothly. **Fords** (operator choice A: Fort Era keeps fords, bridges come with the Railway Era): roads follow the ground and dip under the river with its bed; two staggered rows of flat stepping stones at the water's surface mark each crossing (fort square: field; city: the decoded water mask, `waterMask.ts`); a ferry landing sits beside the ford over the Bow by the fort. Trail stretches lying along inside a river are moved to the bank in the data build (only crossings stay wet). The fort square's riverbed is shallower (−0.75) and its ground mesh finer (150 segments, 2 units) so the banks are slopes, not dark jagged walls. Links judge water by the drawn mask (cost 40 a cell) so they cross rivers only when they must, and trails are rerouted on land around a river bend they would ford twice. **Terrain at the fort square's edge** (operator review: a straight 'canyon' by Hillhurst): the hills now settle into the low ground before the edge (115–148), the city rivers sit at 0.15 just under the low ground with a narrow lowered band (5–14 units), the square's shore meets the water exactly at the bank line, and the fort's water is opaque like the city's. Reference study: `docs/references/everhearth-analysis.md` (ideas only, nothing copied).
- **Other changes:** market lot (15, 4.5); fort building lots include a 30-unit ring; trees keep off drawn roads, houses, squares and building lots.
- **Known gaps:** villages hold fewer lots inside their outline than the earlier grid (Mahogany ~75; Hillhurst's data is mostly park/school/shops, so it fills mostly overflow lanes and homesteads); the settlement holds ~810 houses before homesteads; Bridgeland, East Village, Ramsay and Sunnyside (centres inside the settlement square) have no link road; an inner village shares land with the settlement; a new house can still take a small hall's lot (as in M6); CPR/CTrain reserved but not drawn (M10 / Update).
- **Not tested:** real phones (laptop production build: longest map-start task 87–94 ms; first build of the settlement tree ~70 ms in tests); many villages at once; e2e does not cover roads (Vitest: 34 layout/road tests incl. corridors from raw lines, determinism, never moving older houses, roads reaching the plaza, links drawn only for existing villages, lanes out of rivers, roads dipping under fords with stepping stones, joined road pieces, fords/ferry, village fill and overflow; screen checks: fort plaza and quarter roads, Banff Trail hall, Auburn Bay & Mahogany, Hillhurst incl. its ford, city view, phone 390×844). Map chunk 1.71 MB / 429 KB gzip.

### M7C — Terrain & Rivers ✅
**Goal:** one terrain and one water surface for the whole city that follow Calgary's real relief and lie exactly where the rivers are drawn (requirement v2.5 §4.1).

**Scope**
- [x] Data build (offline, committed script): open elevation data for Calgary (public terrain tiles that include NRCan elevation; source and licence recorded), compressed like the rivers, heights exaggerated for map scale; river channels carved from the same unsimplified water shapes as the water mask; a water-surface height that falls gently downstream; written as compact height textures
- [x] One terrain mesh for the whole map (finer around the fort, coarser far out) from that data, no seam; `groundHeight`, roads, houses, trees and village land read the same heights
- [x] One water surface for all rivers and lakes at the data's water heights (replacing the fort-square plane and the city mask plane)
- [x] Settlement, villages, roads and trees still placed correctly on the new terrain (lots off steep slopes and water; tests updated)
- [x] Tests: heights match the data, rivers continuous across the whole map, no water above land, performance at map start and city zoom

**Out of scope:** flowing water, ice and weather effects (M8); bridges (M10).
**Done when:** the operator recognises the Bow and Elbow valleys and the hills, rivers are continuous with no strips, canyons or seams, and the map starts as fast as before on a phone.

**Handoff**
- **Data:** `data/calgary/map/build_terrain.py` → `frontend/src/modules/map/terrain/` (`terrain.bin` 1.7 MB, 350 KB gzipped; `terrain.json`; `water.png`). Elevation = Terrain Tiles on AWS (Mapzen terrarium, z12), OGL–Canada; tiles cached outside git (`--cache`). Two int16 grids (cm of scene units): fine ±160 at 0.8 units, coarse ±720 at 4 units (coarse cells average the elevation over their footprint). Each grid has ground, water surface and signed water-edge distance. Heights = (elevation − 1040 m) × 0.08.
- **One water:** `water.png` = every river, creek and lake ring of the City Hydrology snapshot (thin rivers ≥ 3 px), minus the islands in `data/calgary/source/calgary_islands.json` (new `build_islands.py`: OSM islands and island parks whose outline lies inside a City water polygon — St. George's, St. Patrick's, Elbow Islands; the City polygons have no holes, so the Bow by the fort used to look like a lake). The same mask feeds the drawn water, the carving, `bankDistance` (now `terrain.ts` `waterEdgeDistance`, which replaced fortScene's distance fields) and the road ford test (`useWaterMask`). Lots, trees and fords therefore also avoid lakes and creeks now (Mahogany's lake shore is kept clear).
- **Surface:** water level = 30th percentile of the wet cells' elevation around, then 4 averaging passes (calm), spread to land by BFS. Dry land within 4 units of water is lifted above it, fading out over 12 units. `terrainHeight` adds a smooth bank profile from the continuous edge distance (at the water level on the edge, sloping 0.4/unit to a 0.55 bed), then flattens the fort and the plaza.
- **Meshes (`terrainMesh.ts`):** one flat-shaded terrain mesh on `MESH_LINES` (2 units across the fort square, 8 beyond; 173k triangles; a-b-d / b-c-d split that `groundHeight` assumes) and one water mesh on the same grid, only the triangles near water (~39k). Inside the fort square the water is level; beyond it the water is lifted over the coarse ground (the compressed rivers are narrower than its cells). Face colours: bed only in/next to water, steep faces get the slope colour, hashed jitter (a sine made stripes).
- **Loading:** `loadMapView` fetches `terrain.bin` first, then imports MapView (scene.ts computes the fixed lots and trees on import). Tests load it from disk in `terrain.testSetup.ts` (vitest `setupFiles`).
- **Creeks vs rivers (operator check 2026-12-11):** the Bow, the Elbow and lakes are drawn ≥ 3 mask pixels wide and carved 0.55 deep; creeks (Nose Creek, West Nose Creek, canals …, a few metres wide) only 2 pixels, carved 0.2 deep and only at their centre cell, so north Calgary no longer looks like it has rivers. Ponds under 5 units² are left out.
- **Outer rivers (operator check 2026-12-11):** beyond the fort square the ground is no longer carved (its 4–8-unit cells were wider than the drawn rivers and left dark trenches and spikes beside them); the water is laid over the natural ground there. The water mesh keeps every cell the mask image touches (sampled from the decoded `water.png`), since the point-sampled coarse edge distance missed thin creeks and cut them into dashes. The bed colour is used only well under the water (no dark saw-tooth along banks).
- **Breaks and splits (operator check 2026-12-11):** the City data drops pieces under 800 m² and leaves gaps between river pieces, so creeks broke into dashes, Nose Creek did not reach the Bow and the Bow split into slivers. The mask is now closed (river gaps ≤ ~4 px, creek gaps ≤ ~8 px) before the islands are cut out; irrigation canals are left out (they read as a second Bow and did not exist in 1875); the water surface is always lifted above the drawn ground (the Elbow was hidden by uncarved ground at the fort square's edge). `waterMask.test.ts` decodes water.png and checks the Bow and Elbow form one connected system with almost no tiny fragments.
- **Lakes that were not there (operator check 2026-12-11, compared with Google Maps):** beyond the fort square the Elbow's meanders are compressed to a few pixels apart, and the 3-pixel minimum width plus a 2-pixel closing filled the land inside its loops (it looked like lakes, and a road under that false water showed only from far away). Now rivers are at least 2 px, river seams are closed by 1 px only, the creek closing may only add water next to a creek, and Bow/Elbow pieces smaller than 400 px left apart from the river (compressed side channels) are left out. The water mesh's normals point straight up, so water lifted over uneven ground no longer shades in stripes.
- **South Bow and Mahogany ponds (operator check 2026-12-12; only this area changed):** the City polygon of the Bow south of the fort includes gravel bars and flood channels (about 600 m wide near Carburn Park), which read as lakes once compressed: inside `SOUTH_BOW` reaches wider than ~9 px are narrowed to a ~5 px channel along the river's thinned middle line (Zhang–Suen, side branches under 25 px cut). The Pine Creek wastewater lagoons beside the Bow and unnamed ponds under 6 ha within 3.5 km of Mahogany Lake are left out (`MAN_MADE_PONDS`, `MAHOGANY_PONDS`); Mahogany's named lake and wetland stay. A mask diff confirmed nothing changed outside the south-east. OSM was unreachable, so the Bow's real centreline was not used (follow-up if the channel still looks off).
- **Lake vanishing when zoomed out (operator check 2026-12-12):** village land and roads use a polygon offset (layers 1–3) that pulls them toward the camera more the farther it is, so far away the village land covered Mahogany's lake. The water now draws at layer 5 and the ford stones at layer 6 (`WATER_LAYER`, `STONE_LAYER` in roadAssets.ts); water only shows where the mask is wet.
- **Turning the view (operator check 2026-12-11):** free rotation already worked (right-drag, Shift+drag, two fingers) but was hard to find on a trackpad; turn-left / turn-right buttons under the compass and the Q / E keys turn 45° with easing (`compassLink.turnTo`, pure `turnStep`/`turnTarget` tested).
- **Paused map:** while a sheet or dialog is open the map stops drawing frames (`MapView` `paused`, Canvas `frameloop='never'`), which saves phone battery; the three-resident e2e flow went from about 2 minutes to 51 s (it had failed CI's 180 s limit twice). The local Playwright timeout now matches CI (180 s).
- **Lots:** new `tooSteep` (slope > 0.3 per unit over ±1 unit) keeps settlement lots, village homes, building lots and homesteads off valley sides.
- **Checked on screen:** desktop oblique, straight above (`?tilt=0.05`), far city zoom, winter, phone 390×844 (120 fps headless desktop). Rivers continuous across the fort square edge, islands visible, no seam, no strips.
- **Known gaps / not tested:** real phone performance not measured (mesh build ~0.2 s on a laptop, more on phones); `fortScene.json` still ships its unused distance fields (~330 KB raw) because `build_city_layout.py` reads them — move them to a build-only file later; link roads (`cityLayout.json`) are still routed on `cityWater.png` (rivers only, no islands/lakes); the banks at 2-unit cells look stepped in close views; one settlement trail fords the tip of a small pond north of the fort; water surface far from the fort follows coarse cells; no flowing water yet (M8).
- **Follow-ups:** M8 rebases onto this branch (its water shader must use the new Water mesh/material in MapView); bridges (M10) can use `waterEdgeDistance` and `waterLevel`.

### M8 — Weather & Time ✅
**Goal:** the map follows real Calgary weather, seasons and time of day.

**Scope**
- [x] Scheduled Edge Function: ECCC Calgary current conditions → one of 7 states; one stored row; fallback rules (§15.2)
- [x] Chinook rule (draft) and snow cover state on the server
- [x] Client: season palette and snow dial, day/sunset/night from server sunrise/sunset instants, lit windows and lamps
- [x] Rain, snow and water waves as GPU shaders; lightning flash; chinook arch; frozen river
- [x] Winter deciduous trees as trunk and branches
- [x] Drifting low-poly clouds and their shadows, following the weather state (more and darker on cloudy and rainy days)
- [x] Hold the Wall on severe-weather days (badge/decoration only)
- [x] Square ticker (weather, visitors today count, residents to next era); ECCC attribution
- [x] First-snow crier question hook (M3)

**Out of scope:** NPC weather reactions (M9).
**Done when:** each weather state and time of day renders correctly from server data (forced values in dev tools), the fetch job handles failures, and phone fps stays at or above the M4 baseline.

**Handoff**
- **Branch:** `module/m8-weather-time` was rebuilt on `module/m7c-terrain-rivers` (the WIP of 2026-12-10 is kept locally as `backup/m8-wip-9e44558`). Its migrations were renamed to `20261212120000`–`120300` so they run after M7C's union-removal migrations. The map files were taken from M7C and the M8 changes re-applied (snow cover on ground/roads/plaza/village land, bare branches, fog/sun/sky by weather, water shader).
- **Server:** `weather` schema — one row per sync in `weather.observations` (condition → state, severe flag, chinook draft rule, snow cover stepped from the previous row), `public.weather_record` (service role, called by the Edge Function), `public.weather_now()` (falls back to the season default after 3 hours), Hold the Wall (`public.weather_hold_wall`, severe days only, once a Calgary day, badge + wall-shield decoration, never Materials), first-snow crier question scheduled for the next Calgary day, visitors-today count. pgTAP `weather.test.sql`.
- **Edge Function `weather-sync`:** ECCC GeoMet `citypageweather-realtime` ab-52; accepts only `x-weather-sync-secret`. Checked locally against the live ECCC feed (Clear, −7.7 °C, stored) and without the secret (403). Operator setup (deploy, secret, pg_cron + Vault): docs/launch.md §2a.
- **Map:** rain and snow are GPU point shaders in a box that follows the view (point size capped so flakes never become big discs near the camera); lightning flashes; clouds are instanced puffs that cast real shadows (low-poly, so shadows are angular); chinook arch to the west from mid zoom; rivers freeze in winter once snow lies (not in a chinook). **Flowing water:** the terrain build now also writes the distance along the water to where the Bow leaves the city (`downstream_distance` in build_terrain.py; terrain.bin 2.3 MB, ~0.4 MB gzipped); `waterFlow` takes the way it falls, so ripples and streaks drift downstream (tributaries into the Bow), lakes stay still, and a light shore band with foam lines every bank. Water levels from the elevation tiles were tried first and gave wrong directions (pixels too coarse for a few metres of fall).
- **UI:** the top card shows "Calgary now · temp · condition · visitors today" with "Weather: Environment and Climate Change Canada" (residents to the next era is the existing progress line). On phones (< 520 px) the compass and turn buttons moved to the bottom right, since the top card grows with the weather line and Hold the Wall.
- **Dev:** `?weather=clear|cloudy|rain|snow|fog|storm|chinook&snow=0..1` forces values in development only (with `?phase=` and `?season=`). Hold the Wall was checked end to end with a local severe observation (`select public.weather_record(now(), 'Thunderstorm with rain', 18, 270, 30);`), then removed.
- **Checked:** every state on desktop, storm and Hold the Wall at phone size, fps at phone size on a laptop GPU (clear/storm/snow all 75 fps, no drop), unit 277, pgTAP 466, e2e 2.
- **Not tested / gaps:** real phone fps; the chinook arch only shows looking west; cloud shadows are angular low-poly patches (very visible on snow); the chinook rule is a draft to tune with real data; the scheduler itself (pg_cron) runs only after the operator sets it up.

### M9 — NPCs & Discovery ✅
**Goal:** a lively fort with people to watch and tap.

**Scope**
- [x] Three zoom levels (city / community / alley) with LOD; NPCs and smoke animate only at alley zoom; caps (about 30 phone, 60 desktop)
- [x] Procedural walk cycle (legs, arms, head bob), kids run, elders slow, dogs follow
- [x] All Fort Era jobs with work spots and animations; era/season clothing
- [x] Daily schedule by Calgary time of day (server instants); social idles
- [x] Weather reactions (rain, snow, chinook, storm)
- [x] Animals wander and run across the land around the fort and villages (deer, horses, bison at the edges, dogs, birds), within the animated caps
- [x] River traffic by era: ferry, canoes and rafts on the Bow and Elbow in the Fort Era (log drives arrive with the Railway Era in M10)
- [x] Travellers on the trails (M7B roads): riders on horseback (NWMP officers, the mail rider) and carts (Red River carts, freight wagons), within the animated caps
- [x] Tap reactions with emote bubbles and rotating reviewed lines; tap reactions for houses, trees, horses, dogs, flags, water
- [x] NPC journal and "Met everyone in the fort" badge
- [x] Density follows each community's active residents
- [x] December festival mode; hidden cat badge
- [x] Respectful depiction review (§4a)

**Out of scope:** Railway Era jobs (M10).
**Done when:** on a phone, NPCs can be tapped at alley zoom, follow schedules and weather, the journal fills, and fps stays within budget.

**Handoff**
- **Server (`discovery` module):** `discovery.met` (one row per resident and Fort Era job) and `discovery.found` ('cat'); `public.discovery_journal()` (anon: job list, nothing met), `discovery_meet(job)` and `discovery_find_cat()` (signed in, idempotent, unknown jobs refused). Badges via social: `met_fort` → hitching post, `found_cat` → cat's bowl (both redefine `social.badge_catalog` / `social.award` with every earlier badge). Never Materials. pgTAP `discovery.test.sql` (24). The 13 job keys are shared with the client (`FORT_JOBS`, tested against the migration).
- **Client, pure:** `npcSim.ts` (population: every job at least once, + `settlementExtra(active)` and `villagePeople(active)` by active residents; work spots; `goalFor` schedule by day/sunset/night + storm/snow/festival; `dressFor` winter coats and toques, chinook coats off; state machine with walking, errands, reactions, chinook hat gusts; `settle` puts everyone at their goal when the map opens or the people change), `lifeSim.ts` (animals, travellers on trail polylines, boats drifting with the water flow, the cap and `nearest`), `lifeWorld.ts` (walkable land, routes around water, bank/woods/prairie spots, boat starts, trails near the fort, where the cat hides by Calgary day), `npcLines.ts` (reviewed lines; sources and the respectful-depiction review in docs/npc-lines.md), `festival.ts` (December from the server date; no imports so the shell can use it).
- **Client, drawing:** `lifeView.tsx` — people as one instanced mesh per body part (legs, arms, torso, head, hair, hats, umbrella, cane, tool, lantern, invisible hit box), posed per frame (walk cycle, work animations, reactions, chatting pairs, kids playing tag), drawn 1.45× true scale so they read and can be tapped; smoke from the nearest chimneys; tap effects (house puff, water ripple, snow off trees); job props (anvil, chopping block, laundry line, cookfire, bench, easel, furrows); festival lights, snowmen and carollers; snow-day snowman and snowballs. `lifeActors.tsx` + `lifeModels.ts` — **animals, riders' horses, the wagon and its horse, canoes and the cat are Polyfork free models** (polyforkModels.json `animal.*`, `cart.fort`, `boat.canoe`; rigged with Walk/Idle/Run, birds Fly), each a SkeletonUtils clone with an AnimationMixer, only the nearest within the cap shown and updated; code-built stand-ins stay for any model that is missing. Bison use the water buffalo tinted dark brown (Polyfork has no bison; a `report_need` could be filed). Flags wave at community zoom and harder when tapped (`WavingFlag`). Bubbles and the carols use the map's label layer (never drei `Html`).
- **Wiring:** `MapView` builds the life world from the layout; props `calgaryDay`, `festival`, `onMeetNpc`, `onFindCat`. `App` records meetings and the cat through `useDiscovery` (signed-in residents; toasts for each new job and the badges) and shows the Fort journal card on Home. Dev: `?festival=1|0`; `window.__lifePeople()` (development only) lists shown people with screen positions for screen checks.
- **Checked:** desktop and phone, day/sunset/night, rain/snow/chinook/storm, festival; tap → bubble line + "Met the mail rider (1/13)" toast + server row; laptop GPU fps at phone size 75 (clear/rain/snow, festival on) with the 30 cap; unit 302, pgTAP pass, e2e 2.
- **Character models and no overlaps (2026-12-13, after the operator's review — full notes in `docs/character-models.md`):** people are Polyfork "base"-family characters by job (`personKey`): farmer, elder, settler, man, woman (older woman with a basket), child (child-base recoloured to period wool) and the **historical Mounted Police officer** (cowboy model recoloured: red serge, navy breeches, brown campaign hat and belts). Walk/Run are paced to each body's real ground speed from the clip's measured foot speed (no sliding); simulation speeds were lowered to match the clips; the chicken is now a rigged model. Work, sitting, chatting and every tap reaction are shared body poses (`personPose.ts`) laid over the clips (`posePerson`, always through `actor.update`); winter coat colours, toques, the chinook gust and hat tipping go through a per-person shader; tool, umbrella, lantern and toque follow the model's bones (`personProps.ts`). People and animals route around footprints (houses, fort, halls, buildings, market, notice board, trees, signposts; `obstacles.ts`, A* with wading at a cost) and are pushed apart every frame. Dev page `?bench=1` shows every model and pose; `__lifeOverlap()` counts overlaps on the map.
- **Second review (2026-12-13):** riders and wagon drivers are character models seated on the saddle / wagon front (`seatAt`, `ridePose`, `drivePose`); children play tag (`stepPlay`) instead of circling; held things come from the hand bones (Polyfork maul, axe, lantern, bucket, book; code-built rod, broom, spoon, crate and a proper umbrella); the winter beanie and the hair shown when a chinook takes a hat are parts carried over from other base-family models (`loadPart`); tipping the hat is a hand to the brim and a nod; women for farmer, settler, elder and child (the 1875 Mounted Police stay men). Details and traps in `docs/character-models.md`.
- **Not tested / gaps:** real phone fps (≈30 skinned people + animals; laptop at phone size 75 fps); riders and wagon drivers on the map only through the bench (trails are away from the plaza view); work and reaction movements are code poses over Idle, plain up close; people's walk slip is 12–23 % (inside the clips); the "Met everyone" badge end to end in the browser (tested in pgTAP); some job props sit a little off their NPC; the Red River cart is a four-wheel freight wagon model.

### M10 — Railway Era ✅
**Goal:** the first era transition as a city-wide event.

**Scope**
- [x] Era engine: total registered residents (never decreases), thresholds, teaser from 30, silhouette and progress for the next era, "coming soon" beyond implemented eras
- [x] Railway Era models (station, general store, post office, frame house styles) and NPC jobs (station master, porter, telegraph operator, shopkeeper)
- [x] Railway Era character models: every Fort Era person model re-dressed for the 1880s (women's bustled skirts, men's sack suits and bowlers, railway uniforms; the Mounted Police keep red serge) and models for the new jobs, through the M9 character pipeline (`person.<era>.<role>` keys, same Polyfork base family, `parts`/`recolor`/`hide`, held props from bones), checked in `?bench=1` before the map — see docs/character-models.md §7
- [x] Railway Era house set (`house.railway.lv1`…`lv8`, Polyfork free models picked with the operator, same pipeline as M7A)
- [x] CPR main line on its reserved corridor (M7B), trails become graded streets with boardwalks, bridges replace fords and the ferry; log drives on the Bow
- [x] Transition event: countdown in the Square, low-poly cutscene (first train arriving), fireworks, shareable clip
- [x] Original-resident badges for each era
- [x] Era Museum: snapshot of the whole city saved at each transition and viewable later
- [x] Opens the marketplace switch by default at 50 (connects to M11)

**Out of scope:** eras 3+ (Update).
**Done when:** a seeded city crossing 50 residents plays the transition once, switches styles, awards badges and saves a museum snapshot.

**Handoff**
- **Server (`eras` module, `20261214100000_eras_core.sql`):** `eras.eras` (8 eras; fort 0, railway 50 with teaser from 30, the rest `implemented = false` → "coming soon"), `eras.reached` (one row per era, residents and Calgary day when reached), `eras.museum` (whole-city snapshot `eras.city_snapshot()` saved when the *next* era arrives), `eras.seen` (arrival watched, per resident), `eras.settings.market_override`. Compute-on-read: `public.eras_status()` calls `eras.reach()` (idempotent, advisory lock) so the era advances on the first read after the threshold. The arrival auto-plays only for residents whose profile existed before the era was reached. `eras_museum(key)`, `eras_mark_seen(n)`. `houses.current_era()` now follows the era; `original_fort` badge → `fort_plaque`. pgTAP `eras.test.sql` (30).
- **Server (`discovery`, `20261214200000_discovery_railway.sql`):** Railway jobs (`discovery.railway_jobs()`) join the journal and can be met only once the Railway Era is reached (`discovery.jobs_now()`); meeting all four gives `met_railway` → luggage cart. Journal JSON gained `met_all_railway`. pgTAP discovery now 36.
- **Client `eras` module:** status parser, `useEras` store (dev hook `window.__eras`), chip/progress on the top card, countdown + replay + museum on the Fort board, `ArrivalOverlay` (skip, share clip via MediaRecorder), `MuseumBanner`. Dev: `?era=fort|railway`, `?era=fort&teaser=1` (teaser silhouettes and stakes on any data).
- **Map:** `railwayLine.ts` (CPR from cityLayout `rail`, trestles over water, station spot south of the plaza, train timetable), `railway.tsx` (track, code-built station, Polyfork general store and post office on reserved `RAILWAY_LOTS`, loco + tender + 2 carriages, teaser ghosts and stakes), `cutscene.ts` / `cutsceneView.tsx` (18 s timeline, camera, fireworks), graded streets with boardwalks (`eraRoadKey`), road bridges instead of fords/ferry, log drive on the Bow, `house.railway.lv1–8`.
- **People:** railway jobs work at the platform, post office and store doors (`railwaySpots`); `personKey(spec, era)` re-dresses townsfolk and puts railway staff in uniform with a navy peaked cap (details and what is still missing in docs/character-models.md §7.1). Life rebuilds actors when the era changes. Bench `?bench=1` has the railway lanes.
- **Checked (2026-12-14):** bench close-ups (official with cap, shopkeeper); map day/summer and winter night with the railway people placed and tappable (station master meeting recorded on the server, line bubble shown); teaser view; phone 390×844 map and journal ("At the station" 0/4); cutscene to the end with fireworks and the share card; museum shows the Fort Era city. Unit 334, pgTAP 532, e2e 2 (the e2e helper skips the arrival when the local city has reached the Railway Era).
- **Not done / not tested / for the operator:** bustled skirts, sack suits and bowlers (recolours of base models for now); the locomotive is a British-style Polyfork model, not a CPR 4-4-0; the station is code-built; `house.railway` changes only Lv3 so far (picks to confirm); railway NPC history line "first train August 1883" marked *to verify* (docs/npc-lines.md); real phone fps with the train and railway people; the first-visit prologue still says "Enter the Fort Era" in the Railway Era; original-resident badges exist for the Fort Era only (railway originals come with era 3, an Update); the market label says "opening soon" until M11 builds the marketplace.

### M11 — Verification & Marketplace ✅
**Goal:** safe trades between verified neighbours.

**Scope**
- [x] Operator switch (default on at 50 residents, earlier by operator); the market building and the Market tab appear when it opens
- [x] Location verification: 3 different Calgary days within 7 days inside the community; PostGIS point-in-polygon; coordinates discarded, community ID and day stored
- [x] 18+ self-declaration (time and wording version) for the marketplace
- [x] Listings: sell (verified only), free/giveaway, swap, looking for; scope my + neighbouring communities, widen to Calgary
- [x] Appointment confirm, reminders (email in M12), no-show reports, trust score
- [x] Safe exchange spots on the map; scam pattern warnings
- [x] Completion by both sides, mutual reviews, trade Materials (§11), seller stall decorations
- [x] Lv7 verified condition (connect M2); independence verified condition (connect M6)

**Out of scope:** market boost (Update).
**Done when:** two verified test accounts complete a trade with reviews; unverified accounts can only post giveaways and looking-for; verification edge cases tested (day boundaries, 7-day window, outside boundary).

**Handoff**
- **Server `verification` (`20261214300000_verification_core.sql`):** `public.verification_check(lat, lng, accuracy)` tests the position against the resident's own community boundary (PostGIS `st_contains`) and discards it; stores only `(user, community, calgary_day)` in `verification.checks`, attempts per day in `verification.attempts` (10/day), and `verification.verified` once 3 different Calgary days fall within 7 days (window `d−6 … d`). Refuses while the marketplace is off and when accuracy > 500 m. Verification belongs to a community: moving needs a new one. `accounts.is_verified()` now reads it, so house Lv7 (M2) and the verified share of independence (M6) are live. pgTAP `verification.test.sql` (26): window edge −6 in / −7 out, one day counted once, outside boundary, limits, community change, no coordinate or time columns.
- **Deviation:** the check is a Postgres RPC, not an Edge Function (§13.2 says Edge Function). Same guarantees (server-side test, nothing kept); one fewer moving part. Operator to confirm or ask for the Edge Function.
- **Server `market` (`20261214300100_market_core.sql`, `…300200_market_calgary_time.sql`):** 18+ declaration (`market.adults`, wording `v1`, time recorded); listings sell/free/swap/looking (sell and swap verified only; prohibited-item word list refused; scam patterns `prepayment` / `overpayment` returned as warnings); scope near (my community + neighbours) or Calgary; trades: the other side proposes a safe spot and a **Calgary wall-clock time** (the server converts it; `meet_local` is formatted on the server), the owner confirms, both mark done → completed (listing closes, other proposals cancelled), mutual reviews only then, both reviews → `trade` Materials for each (10, cap 3/day via materials.rule); no-show after the time while confirmed; trust score `50 + 5·completed + 5·good − 10·bad − 25·no-shows` (0–100); reports hide at 3 qualified; `market_stalls()` top 24 traders with tier 1/5/15; `social.related` now includes a completed trade (decoration gifts). Market posts note Talk activity and earn `market_post` (3, cap 2). pgTAP `market.test.sql` (66).
- **Safe exchange spots:** the 8 CPS district offices open to the public (calgarypolice.ca district offices page, read 2026-12-14); that page does **not** call them "safe exchange zones" (third-party listings say Districts 2, 3 and 8 have one) — §22 open item, operator to confirm with CPS. Franklin's office is matched to Marlborough (nearest community; `approx`).
- **Client `market` module:** `MarketScreen` (18+ gate, my live trades, near/Calgary and kind filters, listings), `ListingSheet` (scam warnings, safety note, nearest 3 spots, propose with a Calgary day/time, trade actions, report, close), `NewListingSheet`, `VerifyCard` (browser geolocation → RPC; nothing kept in the client), `TradeCard`. The Market tab shows only while `eras.market_open()`. Map: `MarketPlace` — covered market hall + up to 5 stalls (Polyfork `building.market_hall`, `stall.t1–t3`), tap or the "Market" label opens the tab.
- **Checked (2026-12-14):** phone 390×844 in the browser: 18+ gate → verification (2 earlier days seeded locally, real check with an emulated position) → "Verified resident" → sale listed (+3) → Ben proposes Tue 2:30 PM at CPS District 8 → Ann confirms → both done → both reviews (+10 toast); map shows the hall and two stalls. Unit 344, pgTAP 624.
- **Not done / not tested / for the operator:** email reminders (day before, 1 hour before) are M12; reading listings needs no 18+ declaration (only posting and trading do) — confirm; no listing photos; no chat between traders (spot + time only, by design for safety); past trades list beyond live ones; operator tools for reports and the switch are M12 (admin); trade Materials daily cap 3 not tested in pgTAP (it is materials.rule); real phone geolocation accuracy not tested; e2e: the first test is slow locally (≈3 min with three 3D pages) and timed out once under load — passed on rerun.

### M12 — Operations ✅
**Goal:** the operator can run the site in 30–45 minutes a day.

**Scope**
- [x] Admin screen (operators only): reports queue, restore/remove, warn/suspend/ban
- [x] Marketplace switch control
- [x] Daily question scheduling (bulk import of reviewed drafts)
- [x] "Calgary Today" posts by the Town Crier account; notices on the notice board
- [x] Building catalogue management
- [x] Metrics dashboard (§20.3), day-level own analytics events
- [x] Email notifications: new guestbook entry, trade reminders (day before, 1 hour before); per-type toggles; max 3 per day; transactional email service
- [x] Reports on comments and guestbook entries; lift a suspension or ban; a banned resident's house fades over 30 days (requirement v2.7)

**Done when:** the operator handles a report, schedules a week of questions, posts Calgary Today and reads the metrics on a phone; emails arrive via the local mail server.

**Handoff**
- **Operators:** `ops.operators` (added by hand in SQL; dev seed makes Ann one). Home shows **Operator tools** → `AdminSheet` (phone sheet with Reports, Calgary Today + notices, Questions, Market, Buildings, Metrics). Every action → `ops.log`. All `public.ops_*` RPCs refuse non-operators.
- **Moderation:** queue = hidden or reported posts (`talk.moderation_queue`) and listings (`market.moderation_queue`); restore (reports stop counting) or remove (Materials revoked; a removed listing cancels its live trades). Sanctions are chosen **by item** (`ops_sanction(kind, item_id, …)`), so the operator never handles user ids: warn / suspend 1–365 days (ends at the start of its Calgary day) / ban, stored in `accounts.sanctions`. `talk.require_writer` now refuses suspended and banned accounts — every content write (posts, comments, answers, guestbook, polls, votes, market) goes through it. Residents see the notice once (`StandingNotice`, "I understand") and a short line while blocked.
- **Town Crier:** a system account (`talk.crier_id()`, no email, no community → not a resident, no house). `ops_post_today` posts Calgary Today in the main stream (`community_code 'CALGARY'`, https source required, Facebook links refused); posts show a "Calgary Today" badge and the source site. Notices: `ops_post_notice` / `ops_remove_notice`.
- **Questions:** `ops_import_questions` (paste lines `day | season | question`; same wording is not added twice; past days refused), per-day schedule with a bank dropdown or back to the rotation (`questions.schedule_day`, `questions.upcoming`).
- **Market switch:** `ops_market('auto'|'on'|'off')` over `eras.settings.market_override`.
- **Buildings:** `construction.catalogue.active`; `options_for` offers only active buildings; rename and goal changes. New buildings still need a 3D model, so adding keys stays a code change.
- **Metrics (§20.3):** `ops_metrics` — first-Talk conversion (sign-ups in 30 days who answered WELCOME), 7-day return (cohort 8–37 days, `accounts.seen`), Talk volume (writers ÷ residents), question participation (answers ÷ visits), completed trades with both reviews, independent villages; paying conversion waits for M14. Per-day table for 14 days. Own analytics: `ops.events` counts one visit per browser and Calgary day (`ops_track`, no ids or times).
- **Email (`notify` module):** queue `notify.outbox` filled by triggers on `social.guestbook` (owner, not own entries) and `market.trades` (confirmed → reminders the day before and 1 hour before for both sides if still ahead; cancelled / completed / no-show → dropped). Per-kind settings (`notify_prefs`, `notify_set`; turning off drops queued ones) on Home; at most 3 a Calgary day; stale reminders (> 2 h late) skipped; failures retry every 10 minutes, then give up after 3 attempts. Edge Function `notify-send` claims due emails (service role), composes text + HTML (`compose.ts`, unit-tested from Vitest) and sends over SMTP. Operator setup: docs/launch.md §2b (service, secrets, pg_cron every 5 minutes).
- **Checked (2026-12-14):** phone 390×844 as Ann: operator card → reports (warned Ben, restored the post), Calgary Today posted (badge + source in Fort Calgary), 3 questions imported (2 scheduled), metrics; as Ben: the warning notice. Guestbook email received in Mailpit through `notify-send` (403 without the secret). Unit 353, pgTAP 700 (`ops` 52, `notify` 24), e2e 2.
- **Requirement v2.7 additions (2026-12-14, after the operator's review):** comments and guestbook entries have a Report link (`talk_report_comment`, `social_report_entry`; same 3-qualified-reports rule; a hidden one is taken off at once with `removed_at` + `hidden_at`, so no read function changed); they are in the operator's queue (restore / remove with Materials revoked — the owner's guestbook Materials too) and can be sanctioned by item. **Suspensions** tab lists sanctions in force with **Lift** (`ops_sanctions`, `ops_lift`). A banned resident's house fades over 30 Calgary days (`houses.fade_of` → `fade` in `houses_settlement`; the map shrinks and sinks it under dormant vines, then stops drawing it; the lot stays in the list so no house moves; lifting brings it back). A suspension leaves no public mark (operator's choice: only bans fade). pgTAP `moderation.test.sql` (25). Checked: Ben's house at 15 days of a ban (smaller, vines), lifted from Ann's phone screen; the comment report reasons.
- **Not done / not tested / for the operator:** choosing the email provider and SMTP secrets (launch); trade reminder emails tested in pgTAP only (not sent through Mailpit); suspended residents can still change their house name/status line and give Helpful (not routed through require_writer); metrics are computed on read (fine at launch scale; snapshot later if slow); the Market switch, catalogue and questions screens were only spot-checked on the phone.

### M13 — Growth & Sharing ✅
**Goal:** every resident can bring neighbours in.

**Scope**
- [x] Invite links preselecting the inviter's community; invite Materials when the friend writes their first Talk (cap 10/month)
- [x] Era share card image ("Calgary: N residents until …") with invite link
- [x] OG previews for shared links (posts, houses, communities)
- [x] PWA: manifest, install prompt once after sign-up (iPhone "Add to Home Screen" guidance)

**Done when:** a shared link previews correctly in common apps and an invited friend lands in the right community with the reward recorded once.

**Handoff**
- **Server `growth` (`20261216100000_growth_core.sql`):** invite code = first 8 hex of the salted public key (`growth.code_of`; stable, unguessable, no ids in links). `growth_invite_preview(code)` (anon: inviter's first name, community, way to independence), `growth_claim(code)` (once; not own link, not after 7 days, not after a first Talk), triggers on `talk.posts` / `talk.comments` / `talk.activity` reward the inviter 20 (`materials.rule` gained `invite`; at most 10 rewarded invites a Calgary month), `growth_me()` (code, counts, "This era: N Talks, M invited"), `growth_og(kind, id)` (link preview titles; day-level public facts; hidden/removed posts and faded houses give nothing). pgTAP `growth.test.sql` (24).
- **Client `growth` module:** `?invite=` is read once and kept for the visit (sessionStorage); a visitor sees "Ann invited you to Mahogany"; the community step offers the inviter's community first ("I live in Mahogany too"); the claim runs when the newcomer has a name and community. Home: **Invite neighbours** card (link, Share / Copy, the contribution line, **Share era card** — a 1200×630 canvas image "Calgary: N residents until <next era>" with the link, shared as a file where the phone allows, else downloaded). `?house=<id>` links open that house.
- **Link previews:** `frontend/functions/_middleware.ts` (Cloudflare Pages Function) fills title/description/OG tags for `?post=`, `?house=`, `?community=`, `?invite=` from `growth_og`; the pure helpers are in `growth/og.ts` (tested). Default tags and `/og.png` (the site card) in `index.html`. Setup: docs/launch.md §4 (Functions variables `SUPABASE_URL`, `SUPABASE_ANON_KEY`).
- **PWA:** `vite-plugin-pwa` 2.0.0 (generateSW, autoUpdate; app shell precached ≈2.4 MB; models and fonts cached on first use, never precached; no service worker in dev). Icons 192/512/maskable + apple-touch-icon from `favicon.svg`. `InstallPrompt` once after joining: the browser's install button where available, Share → Add to Home Screen guidance on iPhone Safari, nothing when installed.
- **Checked (2026-12-14):** visitor with Ann's invite link sees the invitation card; Ann's invite card on a phone; build output has the manifest, `sw.js` and icons. Unit 363, pgTAP 749, e2e 2.
- **Not done / not tested / for the operator:** the Pages Function was not run on Cloudflare (no local wrangler) — only its pure helpers are tested; previews must be checked after deploy (launch.md §4). The full sign-up-with-invite flow in the browser (needs a fresh email sign-in) — tested in pgTAP only. The share card download was not caught in the headless check. `?community=` links preview but do not open the hall yet. The install prompt was not seen on a real phone. `frontend/public/_headers` (security/cache headers) does not exist yet — for M15.

### M14 — Payments & Legal ✅
**Goal:** support the site and meet legal duties before opening.

**Scope**
- [x] Stripe Checkout: one-time support (from $3), monthly $3/$5, supporter packs ($4.99/$9.99/$19.99); Stripe Tax for GST; webhook → Edge Function, idempotent by Stripe event ID
- [x] 18+ check for payments; first offer only after 2 weeks and house Lv3
- [x] Supporters' Monument (opt-in), monthly supporter badge and lantern, "server costs N% covered" bar
- [x] Terms of Use (incl. trades, refunds, content removal), Privacy Policy (PIPEDA; Alberta PIPA check), credits page — rewritten from `docs/legal-drafts`
- [x] Account settings: delete account (self-serve) with the §18 retention rules; data export on request
- [x] Email consent handling (CASL)

**Done when:** test-mode purchases of every item record correctly once (including webhook retries) and account deletion removes personal data as specified, tested end to end.

**Handoff**
- **Server `payments` (`20261217100000_payments_core.sql`):** six products (support once from $3, monthly $3/$5, packs $4.99/$9.99/$19.99). `payments_prepare` (signed in, 18+ via the shared declaration `market.adults`, account ≥ 14 days and house Lv3, amount $3–$500, one monthly at a time) creates `payments.checkouts`; `payments_record` (service role) records each Stripe event once (`payments.events` by event id; purchases unique by Stripe session/invoice id): `paid`, `invoice_paid` (works before or after the subscription event; later invoices by subscription id), `subscription` status, `refunded` (full refunds; a pack's roof skins are taken back). Rewards: packs → `pioneer_supporter` badge + pioneer flag, $9.99 gold roof, $19.99 gold + copper roofs (`payments.entitlements`, `houses_set_colour` allows them only to owners); monthly → `monthly_supporter` badge + supporter lantern; Monument opt-in (`payments_monument`, days only); "server costs N% covered" from this Calgary month's paid amounts (before tax) over `payments.settings.monthly_cost_cents` (operator: Market → Server costs bar). Never Materials.
- **Edge Functions:** `payments-checkout` (as the resident: prepare → Stripe Checkout Session with inline CAD prices, `automatic_tax`, tax code `txcd_10000000` to confirm, checkout id in client_reference_id and metadata on session/payment/subscription; idempotency key per checkout) and `payments-webhook` (signature via `constructEventAsync` + SubtleCrypto; `normalize.ts` reduces events, old and new invoice shapes; 500 → Stripe retries). stripe@23.3.0. Setup: docs/launch.md §2c.
- **Accounts (`20261217100100_accounts_delete_export.sql`):** `accounts_delete_me('DELETE')` deletes the auth user (every table cascades or clears the link; purchases kept with no person for tax; monthly support must be cancelled first); `accounts_export()` returns everything kept. Home → Account → Your data (download, delete) and legal links.
- **Legal pages:** `/terms`, `/privacy`, `/credits` (static `frontend/public/*.html` + `legal.css`; excluded from the service worker's app-shell fallback). Rewritten for v2 from `docs/legal-drafts` (v1). CASL: no commercial email is sent; notification emails now identify the sender with a contact address and say how to turn them off.
- **Checked (2026-12-14):** webhook end to end locally with the real Stripe SDK — bad signature 400, first event recorded (purchase, Pioneer badge), the same event again reported duplicate; checkout function locally up to the Stripe call (prepare row created, amount < $3 refused; Stripe refused the dummy key → 502 message); support card, data panel and privacy page on a phone. Unit 370, pgTAP 791 (`payments` 42), e2e 2.
- **Not done / not tested / for the operator:** no real Stripe test-mode run (needs the operator's test keys and webhook endpoint — launch.md §2c lists the steps); Stripe Tax registration and the tax code need an accountant's check; the legal pages are plain-language drafts for professional review (§18); refunds of monthly invoices are not matched on newer Stripe API versions (no payment intent on the invoice) — recorded only for one-time payments; "within 30 days from backups" in the Privacy Policy depends on the Supabase plan's backup retention (check); account deletion was tested in pgTAP, not clicked through in the browser; the 18+ wording shared with the market mentions trades.

### M14A — Map HUD, Controls & Loading 🟨
**Goal:** declutter the phone map screen so the 3D city breathes, give residents control over map overlays, explain the site & era ladder on tap, and show clear loading progress.

**Branch:** `module/m14a-hud-loading`

**Scope**
- [x] Top `MakeCalgaryTalk` banner collapsible drawer (`▴/▾`) that keeps a slim progress bar visible when collapsed
- [x] Tapping the top banner opens an **About & Era Roadmap** sheet (what the site does, Talk → Materials → house/community/era progression, full era unlock table, Prologue replay, and Era Museum / arrival replay links)
- [x] Dismissible `CrierCard` (`×` hides for the current Calgary day per user, collapses to a tiny megaphone restore button on the map)
- [x] `PlacesList` Find search bar + collapsible sections (`▾` for Community Halls; main places & my hall pinned at top)
- [x] Map building-label On/Off toggle beside the Compass (`localStorage`-persisted; keeps tapped NPC dialogue bubbles visible)
- [x] Initial 3D map loading progress bar overlay (Suspense + asset progress manager) and clean skeleton loaders for loading states

**Out of scope:** Talk board layout/categories/votes (M14B), Visitor/Home/Market flows (M14C).
**Done when:** on a phone viewport, the top banner collapses/expands and opens the About & Era Roadmap sheet, the Crier card dismisses and restores cleanly (isolated per user), Places search/collapse works, building labels toggle on/off without hiding NPC tap bubbles, and the initial 3D loading progress bar renders smoothly before fade-out.

**Handoff**
- **UI & modules:** `eras` gained `roadmap.ts` (8-era table + `milestoneState`/`milestoneThresholdLabel`), `EraAboutSheet.tsx` (site intro, 3 growth layers, current era progress, Prologue/Arrival/Museum actions, era roadmap), and `EraProgress compact` mode. `questions` gained `dismiss.ts` (per-user & server-`calgaryDay` `localStorage` key so one resident hiding the card never hides it for another in the same browser) and a dismiss `×` button on `CrierCard`, restoring from a compact megaphone pill beside `Places list`. `talk` gained `placesFilter.ts` and a searchable, collapsible `PlacesList` (pinned main places + your community hall + auto-collapsing Community Halls when > 4 halls or manually toggled). `map` gained `labelPrefs.ts`, `showLabels`/`toggleLabels` on `useMapData`, a `Labels` toggle button below the compass turn buttons (filtering out static building/place/house labels while preserving tapped NPC bubbles and festival carols), and `InitialMapLoader` (`@react-three/drei` `useProgress` + first-frame reporter + 4.5s safety fallback). `common` gained `Loading.tsx` (`MapLoadingOverlay`, `SkeletonLines`) and `loadStage.ts` (`mapLoadStage`).
- **Fixes during M14A:** 390px phone screen check caught `EraChip` shrinking inside flex and truncating the brand name → added `shrink-0` and responsive sizing on `EraChip` + top brand row; added `id`/`name` to Places search input to clear DevTools form-field warning. Updated `e2e/talk.spec.ts` crier click locator to match `/^Answer/` now that `CrierCard` also has a dismiss button.
- **Tested:** 43/43 Vitest files (430/430 tests, including new tests for era roadmap, per-user/server-day Crier dismiss, Places search/auto-collapse, label prefs, and map load stages), `tsc -b`, `oxlint --deny-warnings` (0 warnings), production `vite build` + PWA. Browser screen-checked at `390×844` (phone) and `1280×800` (desktop) across Ann (`?devuser=1`) and Ben (`?devuser=2`) in the same browser context: loading bar 18%→100% fade-out, header collapse/expand, About & Era Roadmap sheet, Crier dismiss/per-user isolation/restore, Places search & hall accordion, Labels On/Off toggle; 0 console errors, 0 DevTools issues.
- **Not tested:** Playwright e2e locally (runs in GitHub CI on branch push), real phone touch/FPS (operator playtest on `dev:phone`), dark-mode visual check of the new About sheet & loader.
- **Follow-ups:** M14B removes `EraCountdown` duplication from Fort Calgary board top (now accessible from `EraAboutSheet`), adds `Safety` category, server search, in-sheet List↔Detail navigation, sticky comment composer, and re-voting/hiding on votes.

### M14B — Talk Boards, Safety & Votes UX 🟨
**Goal:** make reading, searching, commenting, and voting effortless on a phone — removing nested modals and visual clutter from Fort Calgary and community halls.

**Branch:** `module/m14b-boards-votes`

**Scope**
- [x] Add `Safety` post category (DB migration, pgTAP tests, `talk` module, distinct badge styling and write hint)
- [x] Server-side search in `talk_board` (DB migration, pgTAP tests, toggleable `🔍` Find bar in `BoardSheet`)
- [x] Full-height board sheet (`~94vh`) with clear `×` close, in-sheet List ↔ Detail navigation (no nested modal-over-modal), and sticky bottom comment composer bar
- [x] Fort Calgary internal tabs (`Talk` | `Votes & Polls`) so posts appear immediately; relocate `EraCountdown` (`Watch the arrival` / `Era Museum`) to the Era Roadmap sheet with a compact link
- [x] Building votes (`Choose our persona building`, weekly vote) & Quick Polls: show vote counts + `%`, allow changing vote before closing (DB migration + pgTAP tests), and add collapse/hide controls per vote/poll

**Out of scope:** Visitor/Home/Market flows (M14C).
**Done when:** on a phone viewport, Ann/Ben/Visitor can browse, search, filter (including Safety), read, and comment without nested popups, Fort Calgary leads with Talk, and residents can vote, see live `%` tallies, change votes before close, and hide/collapse votes.

**Handoff**
- **Backend migrations:** `20261218100000_talk_safety_search.sql` adds `'safety'` to `talk.posts` CHECK constraint, `public.talk_create_post`, and `public.talk_board` (replaces 4-arg signature with 5-arg `search text default null`, escaping `%`/`_`/`\` literals and matching `body`, `place_name`, and `prompt` case-insensitively). `20261218100100_votes_allow_change.sql` updates `public.construction_vote` and `public.polls_vote` to upsert on `ballots_pkey` / `votes_pkey` while open (still strictly one vote per account, still refused after closing).
- **Frontend:** `BottomSheet` gained `size="tall"` (`92vh`), `headerLeft` (`← Back`), `headerRight` (`🔍` search toggle), `×` close icon button (`aria-label="Close"`), and sticky `footer`. `BoardSheet` switches directly to `PostSheet` in-place (zero nested modals), adds debounced server search, amber `⚠ Safety` chip/badge, and `Talk` | `Votes & Polls` (Fort Calgary) / `Talk` | `Village Build` (independent villages) tabs. `BuildSection` and `PollsStrip` show `votes · pct%`, allow changing votes until close (`Vote updated` toast), and support per-user hiding (`votePrefs.ts`, `pollPrefs.ts`) with restore strips.
- **Tested:** 25/25 pgTAP test files (801/801 DB tests, incl. Safety posting/filtering, literal `%` search, community+category+search combos, construction & poll vote changing and closed refusal); 43/43 Vitest files (433/433 tests); `tsc -b`, `oxlint --deny-warnings` (0 warnings), `vite build`. Phone screen-checked at `390×844` as Ann: Safety post creation/badge/filter, server search, single-sheet List↔Detail with `← Back` + sticky bottom composer, comment submission, building vote & quick poll `%` tally + vote change + hide/show; 0 uncaught errors, 0 interaction console errors.
- **Not tested:** Playwright e2e locally (runs in CI on branch push), real phone touch/keyboard behavior (operator playtest on `dev:phone`).
- **Follow-ups:** M14C tackles Visitor CTAs, sign-in OTP/social UX, Market `Near <community>` clarity & Verified header badge, VerifyCard alert styling & dismiss, and Home `×` close + sub-tabs (`My Talk` & `Guestbook`).

### M14C — Visitor, Home & Market Flows 🟨
**Goal:** polish sign-in conversion, Market locality clarity, verification visibility, and Home navigation across Ann, Ben, and Visitor journeys.

**Branch:** `module/m14c-home-market-ux`

**Scope**
- [x] Visitor `Sign in / Join` primary CTA buttons inside `CrierCard` and `MarketScreen` / `ListingSheet` (opening sign-in directly)
- [x] Sign-in polish: prominent Google button when configured, email 6-digit OTP code alongside magic link, clearer passwordless explanation copy (plus optional Apple button hook via env flag for M15)
- [x] Market `Near me` vs `All Calgary`: clear `Near <My Community>` label + subtext for signed-in residents; default `All Calgary` for visitors with explicit sign-in prompt for local filtering
- [x] `VerifyCard`: high-visibility warning/success alert styling naming the resident's community, dismiss/collapse `×`; verified residents (Ann) see a compact green `✓ Verified` badge in the Market header; unverified residents (Ben) see a compact collapsible top banner so listings never bury it
- [x] Home & Market `×` close button returning to Map; Home sub-tabs (`House & Talk` | `Badges & Yard` | `Account`) with clickable `My Talk` posts and immediately reachable `Guestbook`

**Out of scope:** production deployment, OAuth/Stripe/Sentry keys (M15).
**Done when:** Ann, Ben, and Visitor flows on a phone viewport all have clear close/navigation paths, prominent sign-in CTAs, obvious verification feedback/badges, unambiguous Market scopes, and one-tap access to My Talk and Guestbook on Home.

**Handoff**
- **Backend fix:** `20261218100200_eras_market_switch_where.sql` adds `where id = true` to `eras.set_market` — caught during the M14C phone check when toggling **"Open now"** in Operator tools failed with Postgres `pg_safeupdate` (`UPDATE requires a WHERE clause`).
- **Frontend (`accounts`, `questions`, `market`, `houses`, `social`, `App`):** `accounts/api.ts` gained `verifyEmailOtp` (6-digit code) and `signInWithApple` (`VITE_APPLE_SIGNIN=true`); `AccountPanel` promotes configured social buttons, adds inline 6-digit OTP entry after email send, clearer passwordless copy, and exports `CommunityLine`. `CrierCard`, `MarketScreen`, and `ListingSheet` show primary `Sign in / Join` CTAs for visitors. `MarketScreen` defaults visitors honestly to `All Calgary` + `Near my community (Sign in)`, labels residents' local chip `Near <community>` with `"Showing <community> & neighbouring communities"`, places unverified `VerifyCard` at the top (dismissible to a 1-line bar, high-visibility `⚠`/`✓` alerts naming the community), and replaces the bottom card with a tappable green `✓ Verified` header badge for verified residents. Home & Market gained `×` (`Back to map`) buttons; Home is split into `House & Talk` (clickable `My Talk` opening the post detail + `Guestbook` directly below), `Badges & Yard`, and `Account`.
- **Tested:** 25/25 pgTAP test files (801/801 DB tests); 43/43 Vitest files (433/433 tests); `tsc -b`, `oxlint --deny-warnings` (0 warnings), `vite build`. Phone screen-checked at `390×844` across Visitor (`?devuser=visitor`), Ben (`?devuser=2`), and Ann (`?devuser=1`): operator `Open now` switch (HTTP 200), Visitor Crier & Market CTAs, Ben top `VerifyCard` + collapse/restore + `Near Auburn Bay` + Home sub-tabs & `Guestbook`, Ann clickable `My Talk` → Post detail + `×` close; 0 uncaught page errors.
- **Not tested:** live verified-resident `✓ Verified` badge in browser (local reset starts Ann unverified; verified conditional rendering is unit/type-checked), real email OTP delivery through Mailpit, Google/Apple OAuth (keys configured in M15), Playwright e2e locally (runs in CI on branch push).
- **Follow-ups:** After operator playtest and merge of M14A–M14C, proceed to M15 Launch Readiness (including production OAuth/Stripe/Sentry setup and QA/security audit).

### M14D — Market Safe Trade Chat, Blocks & Onboarding Rewards 🟨
**Goal:** deliver a realistic, safe neighbour-to-neighbour marketplace trade flow with 1:1 listing-bound messaging, unread alerts, and verified-only participation, plus self-serve guestbook unblocking and day-one daily question rewards.

**Branch:** `module/m14d-market-chat-blocks`

**Scope**
- [x] Separate `welcome_answer` (+5 Materials, once per account) from `daily_answer` (+5 Materials, 1/day) so newcomers earn Materials on both Welcome and Today's question on day one (DB migration + pgTAP tests)
- [x] Collapsible optional neighbourhood place picker in `CrierCard` with community real-place suggestion chips + free-text fallback
- [x] Verified-only marketplace participation: only verified 18+ residents can post listings (any kind) or start trade requests/messages; unverified residents and visitors can browse (DB migration + pgTAP tests + UI gates)
- [x] Listing-bound 1:1 trade chat (`market.messages`, `market_start_trade`, `market_send_message`, `market_trade_messages`, `market_unread_count`) with Market bottom-nav unread badge and `My Trades & Messages` inbox
- [x] Post-confirmation meeting arrangement: after confirming a trade, choose `Public safe spot` or `Front-door / Porch pickup` (one-time pickup note never saved to profiles, auto-erased 24h after trade end); 30-day trade message purge with dispute/report hold (`market.purge_expired_data()`)
- [x] Guestbook silent block confirmation + `Home → Account → Blocked neighbours` list with `Unblock` (`social_blocked_list`, `social_unblock` + pgTAP tests)
- [x] Two-sided trade confirmation flow (`market_request_deal`, `market_accept_deal`, `market_propose_pickup`, `market_confirm_pickup`, `market_reject_pickup`, `market_share_pickup_address`), 48h post-meeting auto-complete, and coarse seller response-time bucket (3+ reply samples)
- [x] 1-tap quick-reply & price offer/counter-offer templates, 1-hour-before-pickup porch address reveal mode (`now` / `1h_before`), and multi-buyer `Pending` listing lock/auto-reopen + `All / Selling / Buying` inbox filter
- [x] Live trade chat (requirement v2.12): messages, deal/meeting steps and unread badges update while the chat is open, through a Supabase Realtime private Broadcast signal per resident (`market:user:<id>`, trade id only) and RPC re-reads
- [x] Card rule (requirement v2.16): the person handing over sends the first Deal & meet card; the other side gets an "Ask for a card" chat button, then accepts or sends a changed card; only the giver can choose front-door pickup, shown as "<name>'s front door" / "Your front door"
- [x] Three-step trade flow (requirement v2.13): one Deal & meet card (price + place + time, either side proposes), one after-meeting question (👍 Went well / 😕 Had a problem / ✗ Didn't meet) instead of the completion button and separate review, first confirmation closes the trade (48h objection/undo, 48h auto-close + seller Sold?/Relist), Materials and trust only when both confirm within 7 days, ratings hidden until both answer or 7 days, once per 30 days per pair, trust shows different neighbours, no-show against a confirmer becomes a dispute, at most two post-meeting reminder emails
- [x] Karrot-style trade flow (requirement v2.17, `docs/market-trade-workflow.md`): handover + preferred safe spot on the listing; optional appointment (either side proposes, the other OKs; reminders to both; front door only by the giver); Reserved and Done set by the giver with app prompts (reserve after OK, after the appointment time, still reserved after 7 days); Done picks who (or outside the app) and the picked resident can tap "Not me"; "Tell me if it's available again"; porch address only for the reserved receiver who OK'd a front-door appointment; optional reviews after Done (30 days, revealed when both wrote or after 7 days, 😕 operator-only); no market Materials; trust = 👍 received from different neighbours (once per pair per 30 days), 🤝 badge at 5, stalls by 👍 in 90 days; no-show reports to the operator; end reasons for closing, removal, hiding, blocking, leaving and quiet chats; every scenario A–F of the workflow doc tested
- [x] Handover rework (requirement v2.18, first playtest step): listing ticks *pickup at my place* / *meet somewhere else* and the payment accepted (cash / e-Transfer); no preferred safe spot and no safe-spot list (police lobbies only in the safety tips); appointment place is "<giver>'s place" or typed text; pickup address only after reserving, shows at once, removed 48 hours after sending unless done, kept when the appointment changes; DB, unit and device checks updated
- [x] Cancel releases (requirement v2.19, playtest step 3): cancelling the appointment of a reserved chat also opens the listing again and removes the pickup address (confirm first; "Change" keeps both); "Accept offer" shows only after a price offer in the chat
- [x] Deal bar (requirement v2.20, playtest step 2): chat → reserved → done; one deal bar at the top of the chat with the state sentence and next-step buttons; other actions in ⋯; messages only in the chat; the reminder time (no OK) only after reserving; removing a time keeps the reservation (v2.19 withdrawn)
- [x] Deal line at the bottom (requirement v2.21): the deal bar joins the chips and the message box as one bottom group; More replaces the header ⋯; panels open above the deal line; chips hide while a panel is open; focusing the message box closes it
- [x] Deal strip (requirement v2.22): the deal line is a full-width tinted strip with a divider above the chips and message box
- [x] No pickup time (requirement v2.23): reminder time and its emails removed; "Did you sell it?" a day after reserving (Not yet → 2 days); one email when a reservation ends; no-show reports while reserved or 30 days after; More: Cancel reservation, End chat with a reason, ✓ I got it

**Out of scope:** Google/Apple OAuth production credentials (M15), general non-market 1:1 DMs ([Update]).
**Done when:** verified neighbours can message on a listing, see an unread badge on the Market tab, confirm a trade, share a one-time porch pickup note (never saved to profile, auto-erased 24h after close), unverified residents are cleanly gated to browse-only, newcomers earn Materials for both Welcome and Today's question, and blocked neighbours can be viewed and unblocked in Account.

**Handoff**
- **Backend migrations:** `20261218110000_questions_welcome_reward.sql` splits `welcome_answer` (+5 once) from `daily_answer` (+5/day). `20261218110100_social_blocks_manage.sql` adds `public.social_blocked_list()` and `public.social_unblock(public_key text)`. `20261218110200_market_verified_chat.sql` & `20261218120000_market_twosided_workflow.sql` enforce verified-only posting/trading, add `market.messages` with RLS, deliver the 5-step two-sided confirmation workflow (`market_request_deal` → `market_accept_deal` → `market_propose_pickup` → `market_confirm_pickup`/`market_reject_pickup` → post-mutual-confirm `market_share_pickup_address`), 48h post-meeting `market.auto_complete_trades()` (Materials still require mutual reviews), 24h porch-note erase & 30d message purge with dispute hold (`market.purge_expired_data()`), and coarse `market.reply_bucket()` (3+ samples only).
- **Frontend (`questions`, `social`, `market`, `BottomNav`, `BottomSheet`, `App`):** `CrierCard` collapses the optional place field with 1-tap community place chips. `HouseSocial` adds silent-block confirmation; `BlockedNeighboursCard` in `Home → Account` supports `Unblock`. `MarketScreen` splits `Browse` and `My trades` tabs and displays coarse seller response-time buckets (`⏱ Usually replies within an hour`, etc.). `TradeChatSheet` is a single messenger-style window: the header carries the title plus a one-line counterpart/role/stage subtitle (`BottomSheet` `subtitle` prop); the active step (confirm deal, accept, propose place/time, confirm pickup, porch address, completion, review, cancelled) is always one card right under the last message; quick-reply/offer chips show only while chatting; no synthetic state-change bubbles (the only notice bubble is the porch-address one, which drives the buyer's unread badge without the address text); `···` opens a sticky, opaque (`bg-panel-solid`) menu with `Cancel trade` (confirm step) and `Report no-show`; plus iOS/Android `visualViewport` + `16px` mobile input protection in `BottomSheet` and `index.css`.
- **Live trade chat (2026-12-20, requirement v2.12):** `20261220110000_market_live_signals.sql` — triggers on `market.messages` / `market.trades` call `market.live_signal()` → `realtime.send()` on the private topic `market:user:<id>` with only `{trade_id}` (read receipts alone do not signal, to avoid ping-pong; a status change also signals the other buyers on the listing for Pending/reopen); RLS policy `market_own_channel_receive` on `realtime.messages`. Without the Realtime service (CI database job) the signal is a no-op and the 7 live pgTAP tests skip — they run locally. Frontend `market/live.ts` subscribes once in `App` (signed in + market open), catches up on (re)connect and when the page becomes visible; the store reloads trades (coalesced 250 ms) and the open chat re-reads its messages at once. `dev:phone` proxies WebSockets (`ws: true`). Two-person check: `device-checks/live-chat.spec.ts` (local, needs the market seed). Production setup in `docs/launch.md` §2-1.
- **Sheets on every device (2026-12-20):** `BottomSheet` is portalled to `document.body` (on iPhone Safari it drifted with the scrolling `<main>`, would not scroll and sat under the nav) and from `md` stops above the bottom navigation so the nav stays tappable beside the docked sheet. `npm run check:devices` (`frontend/device-checks/`, 11 WebKit/Chromium phone, tablet and desktop profiles) checks every sheet; see `docs/ui-device-checklist.md`. Local only, not in CI.
- **Reminder fix (2026-12-20):** `20261220100000_notify_trade_reminders_twosided.sql` — the reminder trigger only fired on `update of status`, and the two-sided flow sets the meeting time without changing status, so day-before/hour-before reminders were never queued. The trigger now also watches `meet_at`/`pickup_proposed_at`/`pickup_confirmed_at`, queues reminders only once the buyer confirms the pickup, and skips pending ones when the time changes, the agreement is withdrawn, or the trade ends. DB tests cover cancel after mutual confirmation (address hidden at once, chat closed, listing reopens and a new buyer can start, reminders skipped, trust unchanged).
- **Three-step trade flow (2026-12-21, requirement v2.13):** `20261220120000_market_three_step_flow.sql` replaces the two-step deal/pickup calls (dropped: `market_request_deal`, `market_propose_pickup`, `market_confirm_pickup`, `market_reject_pickup`, `market_confirm`, `market_set_pickup`, `market_propose`, `market_done`, `market_review`, `market.auto_complete_trades`; dropped columns `deal_requested_at`, `deal_accepted_at`, `pickup_proposed_at`, `pickup_confirmed_at`, `owner_done`, `other_done`). New calls: `market_propose_deal` (either side; price required on sale listings; a new card on an agreed trade keeps the listing held, clears the address and the old meeting's answers), `market_accept_deal` (the other side; listing-level lock so two buyers cannot both win), `market_answer` (good/problem = confirm + rating, stored in `market.reviews`; the first answer closes the trade), `market_undo_answer`, `market_didnt_meet` (objection reopens as agreed + `market.disputes` row; on a time-closed trade it ends it and reopens the listing = relist), `market_no_show` (against someone who already answered → dispute, no penalty). `market.auto_close_trades()` (hourly via `purge_expired_data`) closes agreed trades 48 h after the meeting, ends disputed/unaccepted ones. Credit (`credited_at`, Materials, trust, stalls) only when both answer within 7 days and the pair has no credit in 30 days (`market.flow_rules()` = 48 h / 7 d / 30 d). The porch address belongs to the giver (`market.giver`: the owner, or the other side on a "looking for" listing). `20261220120100_notify_trade_checkins.sql`: outbox kind `trade_checkin` (meet + 1 h and 10 a.m. Calgary next day, both sides; follows the `trade_reminder` setting; skipped per resident on answer, for both on cancel/no-show/meeting change; stale after 12 h). `20261220120200_ops_trade_metrics.sql`: `ops_metrics` reads `market.trade_day_counts()` (confirmed / closed per day) and `market.trade_flags()` (2+ disputes, or 4+ confirmed trades among ≤2 neighbours in 30 days). Frontend: `TradeSteps.tsx` holds the one step card (chat prompt → Deal & meet form/card → agreed + porch address → after-meeting question with ✗ options → answered/closed); `stageLabel` and the new `Trade` fields live in `market.ts`. Dev seed rewritten as S1–S12 (see its header). Known choice to revisit with the operator: a one-sided 😕 rating never touches trust (requirement: trust counts only when both confirm), so a resident who never confirms cannot be rated down by it — no-shows still count.
- **Karrot-style flow (2026-12-22, requirement v2.17; replaces the card rule, the three-step flow and both-confirm credit below):** scenario map `docs/market-trade-workflow.md` (approved). `20261222100000_market_reserve_flow.sql`: listings get `handover` (meet/porch/either), `spot_id` (preferred), `reserved_trade_id/reserved_at/reserve_checked_at`, `done_trade_id/done_outside/done_at/done_day`; trades rename `deal_by/deal_proposed_at/deal_agreed_at/cancelled_by` → `appt_by/appt_proposed_at/appt_ok_at/ended_by`, drop the price/credit/dispute columns, add `end_reason`, `appt_cancelled_by/at`, `released_by/at`, `picked_up_at`, `not_me_at`; status is only proposed (live) / completed (the chat the item went to) / cancelled; `other_id` is nullable with `on delete set null` so a partner who deletes their account leaves the chat as `left` (trigger `market_partner_left`, reservation released); `market.disputes` and `market.flow_rules` dropped; new `market.watchers`; `reviews.note_public` (true for 👍 notes from v2.17, for M14E); `no_shows.note/created_at`. Calls: `market_propose_appointment / ok / cancel_appointment`, `market_reserve`, `market_release` (giver opens again; receiver "can't make it" also cancels the appointment), `market_didnt_happen`, `market_keep_reserved`, `market_picked_up`, `market_complete(listing, trade|null)`, `market_not_me` (7 days), `market_review` (30 days), `market_report_no_show` (operator only), `market_end_chat(trade, 'ended'|'not_available')`, `market_watch`, `market_my_spots`; `market_create_listing` takes `handover, spot_id` and grants no Materials (the market gives none). `trade_json` carries `listing_state`, `appointment`, `prompt` (reserve / after_meet / picked_up / still_reserved) and `can_*` flags; `market.party` is now null-safe (a left partner must not make every user a party). Finishing actions use `market.require_party()` (signed in + 18+), so they work with the market switched off or after a move; starting ones keep `require_trader()`. Blocks: trigger `market_social_block` on `social.blocks` (cross-module on purpose: the guestbook block is the one block) ends live chats silently. Trust = distinct 👍 authors on revealed reviews of standing completions + completed count + `trusted` at 5; stalls rank 👍 neighbours over 90 days. `20261222100100_notify_trade_appointments.sql`: reminders on an OK'd appointment (porch texts say how to pay: cash or e-Transfer after pickup; the giver's day-before text says to share the address), one `trade_cancelled` email when an OK'd appointment still ahead ends (cancel, chat ended, listing closed, sold elsewhere, removed; not blocked/quiet/left; send_after = clock_timestamp so two cancellations are two emails), check-ins dropped, `notify_trade_gone` skips queued mail of a deleted chat. `20261222100200_ops_market_metrics.sql`: days carry `trades` (completed with a neighbour) and `trades_reviewed`; flags `small_group` (4+ 👍 from ≤2), `not_me`, `no_shows` (2+). Frontend: `TradeSteps.tsx` (notices → the app's question → appointment block with porch address → reserve/done row → pay line + no-show), `TradeChatSheet` (··· End chat, "Sold / unavailable" asks then ends the chat, offers only on sale listings, direction by `iGive`), `ListingSheet` (handover + preferred spot, Reserved + "Tell me", owner "Sold outside the app" and confirmed Close), `NewListingSheet` (handover chips + preferred spot from `market_my_spots`), `MarketScreen` ("available again" banners, My listings Reserved/Sold · name, Selling = `iGive`), ops admin labels. Dev seed rewritten S1–S14 (header). Tested: 988/988 DB tests on 25 files after `supabase db reset` (market 239: every row of workflow §7 A–E incl. reserve/release/watch, porch consent and address hiding, Not me window, review window and reveal, quiet chats, block, left, market off, anon refusals, Realtime 7 locally; notify 32); 447 unit tests; `tsc -b`, oxlint; `npm run check:devices` 45 passed / 10 skipped; a throwaway two-person walk (Ben iPhone 13 WebKit + Ann desktop) of chat → Ann suggests a time → Ben OKs live → "Reserve this for Ben?" → Reserved for you → Sold → Done card with Not me → both 👍 with note shown to Ann; and Ben's views of reserved-for-another + Tell me, picked up, still reserved, locked address, Not me, did-it-happen, My trades and the new-listing handover; 0 console errors. Not tested: real phones; emails actually sent; e2e locally (no market e2e; CI runs the suite); the hourly purge on a real schedule. Known gaps: the operator sees no-show reports and 😕 notes only as flags/counts (no list screen; rows are in `market.no_shows` / `market.reviews`), pausing someone's market access uses the existing suspend; the house Market section and the 🤝 badge by the house name are M14E; old migrations keep their v2.13–v2.16 objects until this branch is squashed (not planned).
- **Handover rework (2026-12-22, requirement v2.18):** migration `20261223100000_market_handover_pickup.sql` stores the two handover ticks as `handover` home / meet / either and adds `pay_cash` / `pay_etransfer` (a sale needs one); `market.spots`, `market_spots()`, `market_my_spots()` and the listing's preferred spot are dropped; trades get `place` (typed, 2–80 chars) and `pickup_note_at`, and lose `spot_id` and `pickup_reveal_mode`. `market_share_pickup_address(trade, note)` needs only the reservation (no OK'd front-door appointment) and the listing allowing home pickup; the note shows at once, is hidden and purged 48 h after sending on a live chat, stays 24 h after Done, and a new or cancelled appointment keeps it; `release_listing` also clears `picked_up_at`. Sending an address is news for the receiver (`trade_unread`). Reminders (`20261223100100_notify_trade_place.sql`) say "<giver>'s place" or the typed place; the giver's reminder says to send the address if not sent yet. Tests: DB 995/995 (market 246, notify 32), unit 447, device checks 45 passed / 10 skipped, throwaway two-person check (ticks, typed place, reserve → send → Ben sees it live, a new time keeps it). Not tested: real phones; the 48 h expiry only by moving `pickup_note_at` in tests. Gap: the 18+ declaration text (`ADULT_TEXT`, wording v1) still says "one-time front-door pickup" — changing it needs a new wording version, left for the operator to decide.
- **Cancel releases (2026-12-22, requirement v2.19):** `20261223100200_market_cancel_releases.sql`: `market_cancel_appointment` releases a reservation for the chat in the same step (address and "picked up" cleared, `released_by/at` set in the same update as the cancel so `notify.on_trade` sees both); the cancel email then says "Your listing is open again" (giver) or "It is no longer reserved for you" (receiver) and that the address was removed. The chat asks first when reserved ("Cancel and open again"; "Change" keeps both) and shows one combined notice to the other side. "Accept offer" shows only after a 💵 offer in the chat. Tests: DB 1003/1003 (market 254), unit 447, device checks 45 passed / 10 skipped, throwaway two-person check of the cancel on a reserved chat with an address.
- **Deal bar (2026-12-22, requirement v2.20; v2.19's release-on-cancel withdrawn):** `20261223100300_market_reminder_time.sql` drops `market_ok_appointment`; `market_propose_appointment` now needs the listing reserved for that chat, OKs at once (`appt_ok_at` = now, so `notify.on_trade` queues reminders as before) and either side may pick the giver's place; `market_cancel_appointment` removes only the time; `market_release` always clears the time (one update with `released_*`, so the email says it is no longer reserved); `trade_unread` counts a time set by the other side; the `reserve` prompt is gone and `can_propose` = reserved for this chat. Frontend: `TradeSteps.tsx` replaced by `DealBar.tsx` (sticky at the top of the chat: `dealLine()` sentence + next-step buttons; all other actions are listed in the bar when the header ⋯ is open; panels for time, address, review, confirms); the chat shows messages only (no address notice bubble, no step cards); chips lost "Sold / unavailable" (now ⋯ "Not available"). Seed S3–S7 reworked for the new flow. Tests: DB 1001/1001 (market 252), unit 449 (dealLine cases for giver and receiver), device checks 45 passed / 10 skipped (sheets + live-chat specs updated), throwaway two-person walk (chat → reserve → address → time → picked up → sold → review), screens checked on iPhone SE. Not tested: real phones; the reminder/cancel emails only in DB tests.
- **Deal line at the bottom (2026-12-22, requirement v2.21):** `DealBar` is now controlled (`panel` / `setPanel` from `TradeChatSheet`, keyed on status + listing state so a changed state closes it) and renders inside the sheet footer above the chips and the message box; panels (More menu, forms, address, confirms) open above the line with a ✕ and max 55vh; chips hide while a panel is open; focusing the message box closes it; the header lost ⋯ and the stage text (only Back, item, other person, Close). Short button labels: 🏠 Address, Review, ✓ Sold, 🔔 Tell me. The More button keeps the accessible name "More trade options". Tests: unit 449, device checks 44 passed / 10 skipped / 1 timed out under the parallel run (galaxy-tab-s4-landscape market sheet, 2.0 min; passes alone in 1.1 min), throwaway walk on iPhone 13 and iPhone SE (panels above the line, More, time form, focus closes the panel).
- **Deal strip (2026-12-22, requirement v2.22):** the deal line is a full-width strip (`-mx-3`, tinted, 3px left accent, divider below) at the top of the footer; the sentence keeps at least 11rem and the buttons wrap to the line below on narrow phones (so a question like "Did you sell it to Ann?" is never cut). Device checks: live-chat message locators made exact (the new message also shows as the list row's preview behind the sheet); the market sheet test gets 180 s (it timed out on galaxy-tab-s4-landscape under the full parallel run twice; about 1 minute alone). Full run: 43 passed / 10 skipped / those 2 failed, then both passed alone after the fixes.
- **Strip facts vs More info (2026-12-22, operator playtest):** `dealLine()` now returns `title`, at most one short `sub` fact for the strip (📅 short time via `shortWhen()` — text trimming only, 🏠 Address sent; an ended chat keeps its reason) and `info[]` (guidance, payment, full time and place, address expiry, reviews) shown at the top of the More panel; More shows whenever there is info. Tests: unit 450; device checks 44 passed / 10 skipped / live-chat failed once under the full parallel run (Realtime slower than 5 s) and passed twice alone.
- **Long names (2026-12-22, operator playtest):** display names can be 24 characters with no spaces. Buttons no longer carry the name ("Reserve", "Send"); `dealLine()` shortens the name in strip titles with `shortName()` (12 characters + …) and, when shortened, More starts with "Trading with <full name>" and its other lines use the full name; strip and panels break long words anywhere; the header subtitle already truncates. Checked with a 24-character name on iPhone SE and iPad mini (no sideways scroll). Tests: unit 451, device checks 45 passed / 10 skipped.
- **No pickup time (2026-12-22, requirement v2.23):** `20261223100400_market_no_pickup_time.sql` drops `market_propose_appointment`, `market_cancel_appointment` and `market_didnt_happen` (appointment columns stay, unused) and skips pending reminders; `trade_json` prompt is `sold_check` (reserved > 1 day and not checked in the last 2 days; `market_keep_reserved` snoozes) or `picked_up`; `can_report_no_show` / `market_report_no_show` allow a reserved chat or 30 days after `released_at`; `market.end_chat` sets `released_by/at` in the same update when the chat was reserved; `notify.on_trade` now only emails the other side when `released_at` changes (skips blocked / quiet / left / not_me). Frontend: TimeForm and the time menu items removed; More = Change the address / Cancel reservation / report a no-show / End chat (giver picks a reason; "no longer available" sends the old message and ends as not_available) for the giver, ✓ I got it / Cancel reservation / report / End chat for the receiver; "✓ Sold" always asks first. Seed: times removed, S7/S11 reserved 25 h ago. Tests: DB 968 (market 223, notify 28), unit 450, device checks 45 passed / 10 skipped, throwaway screens on iPhone SE (seller More, End chat reasons, Not yet, buyer More).
- **More without names (2026-12-22, operator playtest):** More items never carry a name either ("✓ I got it", "Report a no-show", "✓ Mark as sold", "Not me"); less obvious items get a short grey hint without a name; confirm panels still name the person. Checked with a 24-character name on iPhone SE. Tests: unit 450, device checks 45 passed / 10 skipped.
- **"I received the item" (2026-12-22, requirement v2.24):** the receiver's "✓ I got it" read as "I understand"; it is now "✓ I received the item", and the giver sees "<name> says they received it".
- **No "Not me" (2026-12-22, requirement v2.25):** `20261223100500_market_no_not_me.sql` drops `market_not_me` and `can_not_me`; `market.trust_json` counts a completion only when the receiver confirmed it (`picked_up_at` set, or the receiver wrote a review). Old `not_me` rows and the `not_me` end reason / flag stay readable but nothing creates them. Tests: DB 964 (market 219), unit 450.
- **Receiver strip (2026-12-23, requirement v2.26):** while reserved the receiver sees `🏠 See address` (when an address was sent) and `✓ I received the item` in the strip; the latter opens a confirm panel (`received`) and is no longer in More. Frontend only.
- **Card rule (2026-12-21, requirement v2.16):** `market_propose_deal` refuses the first card from anyone but `market.giver` (42501 "the person handing over the item sends the first Deal & meet card — ask them for one", checked before price/place/time) and refuses `porch` from the receiver unless the current card is already porch (they may keep it while changing time or price). `trade_json` `suggest_day/time` now start a changed card from the card's own meeting while it is ahead (v2.15 reset it to the next suggestion — found in the screen check). Frontend: the receiver's chat step says "<name> sends one card" with a `📋 Ask for a card` button that sends `ASK_CARD_MESSAGE` (then "Asked — …", from `askedForCard(messages)`); the form hides front-door pickup for the receiver ("Front-door pickup is <name>'s choice"); `porchLabel` shows "Your front door" / "<name>'s front door" in the form, card and after-meeting question. Dev seed S3/S6/S8 now start from the giver's card. Tested: 938/938 DB tests after `supabase db reset` (buyer's first card refused, receiver porch refused, receiver keeps porch, changed card starts from its time; older flows re-ordered so the giver proposes); 445 unit tests; `npm run check:devices` 45 passed / 10 skipped (two flaky failures in an earlier run under load passed on rerun); a two-person walk (Ben iPhone 13 WebKit, Ann desktop): Ben sees no Deal & meet button, asks, Ann sees the request, sends "Your front door" card, Ben sees "Ann's front door" and Change… keeps the card's day; Ben's own safe-spot card offers no front door; 0 console errors. Not tested: real phones.
- **User-journey fixes (2026-12-21, requirement v2.15):** `market.trades.cancelled_by` (set by `market_cancel`, redefined in the three-step migration, and by the relist path); the other side's `trade_unread` turns true and `trade_json` says `cancelled_by_me/them` + `ended_local`; `notify.on_trade` queues one `trade_cancelled` email (follows the trade-reminder setting, stale after 12 h) when an agreed meeting still ahead is cancelled. Unread ended trades stay in Active until opened. `market.suggest_meet()` (Calgary wall time ≥ 2 h ahead on the hour, 9 a.m.–9 p.m., else noon) → `suggest_day/time`; the past-time error now says "that time has already passed — pick a later time". The card starts from `lastOfferCents` (last 💵 Offer/Counter in the chat). `market_my_listings` (redefined) adds `live_chats`, `sold` (a trade closed by an answer) and `unconfirmed` (closed by time, nobody answered); My trades shows My listings (3, then "Show all") with Open · N chats / Pending / Sold·Given away·Swapped·Found / Did it happen? / Closed; Browse marks my listings "Yours"; Active puts `needsMe` trades first (`sortActive`). Tested: 934/934 DB tests after `supabase db reset`; 444 unit tests; `npm run check:devices` 45 passed / 10 skipped; a two-person journey (post → Yours/My listings → offer/counter → card prefilled $28 at the suggested time → accept → Pending → buyer cancels → "Cancelled by Ann" first in Active, notice "You don't need to go", listing open again, one email queued), 0 console errors. Known: Browse does not refresh on its own when someone else posts (reload or switch tabs), by the no-live-listings cost rule. Not tested: real phones, the email actually sent.
- **Playtest fixes (2026-12-21, requirement v2.14):** `trade_json` hides a 😕 note from the person it is about (kept in `market.reviews` for the operator) and adds `pending_with_name` (seller only). After an objection the after-meeting card says "You said you didn't meet — <name> said it went well" with the choices open (👍 Actually it went well / didn't come / called it off / new time); a time-closed trade marked didn't-happen reads "Didn't happen · relisted" (stage stays `cancelled`, told apart by `auto_closed`); trade changes also reload Browse; a seller's other chats on a pending listing say "You agreed with <name>". Tested: 916/916 DB tests after `supabase db reset` (note hidden for problem, kept for operator, good note shown, pending name seller-only); 441 unit tests; `npm run check:devices` 45 passed / 10 skipped; a two-person walk (iPhone 13 WebKit + desktop) of all four fixes, 0 console errors. Not tested: real phones.
- **Tested (v2.13, 2026-12-21):** 911/911 DB tests on 25 files, also after `supabase db reset` (market: card validation, unread, Pending lock, reminders + check-ins, answer before/after the meeting, close on first answer, undo, objection, credit and Materials only on both answers, 30-day pair limit, 7-day window just inside/outside, 48 h undo/objection limits, auto-close at 47 h vs 49 h, relist, no-show vs dispute claim, operator flags, porch giver and 1 h reveal, changed card after agreement, retention holds, anon refused, 7 live signals ran locally; notify: check-in times, stop on answer, setting covers check-ins, 12 h staleness); 441 unit tests; `tsc -b`, oxlint; `npm run check:devices` 45 passed / 10 skipped (live check runs once, passed) incl. the after-meeting question and the Deal & meet form; a two-person screen walk (iPhone 13 WebKit + desktop) of answer → confirm too → revealed rating, Didn't meet options, undo, pair-limit text and relist with 0 console errors. Not tested: real phones, e2e locally (no market e2e; CI runs the suite), the check-in emails actually sent by `notify-send`.
- **Tested (earlier):** 25/25 pgTAP test files (840/840 DB tests, incl. two-sided deal request/accept, pickup propose/reject/confirm, porch address refusal before mutual confirm, 48h auto-complete with 0 Materials until mutual review, `reply_bucket` <3 sample guard, 24h pickup erase & 30d purge vs no-show dispute hold); 43/43 Vitest files (439/439 tests); `tsc -b`, `oxlint --deny-warnings` (0 warnings), `vite build`. Phone screen-checked at `390×844` across Ben and Ann (incl. unread badge `1`, Browse/My trades tabs, scrolling, `← Back`/`×` header visibility); 0 console/page errors.
- **Not tested:** live 2-verified-resident confirm + porch-pickup UI round-trip in browser (verified end-to-end in pgTAP + component typecheck/unit tests), Playwright e2e locally (runs in CI on branch push), real phone keyboard/touch playtest on `dev:phone`.
- **Follow-ups:** After operator playtest of M14A–M14D on real phone and merge to `main`, proceed to M15 Launch Readiness (including Google & Apple OAuth production developer registration).

### M14E — House Market Section ⬜
**Goal:** one place on the house for a trader's market record (requirement v2.17 §9): the owner sees everything they listed and traded; other residents see a safe, privacy-first trust record.

**Scope**
- [ ] Public RPC for another resident's house market section: open listings (Browse visibility), listings completed in the last 90 days as title + month (no price, no partner), trust summary ("👍 from N different neighbours · M completed", 🤝 Trusted trader at 5; no 😕 or no-show counts), 👍 notes signed "A neighbour in <community> · <month>" (only notes written after v2.16); history and notes for signed-in residents only, hidden from people the owner blocked
- [ ] Owner RPC/view: all my listings with state, completed trades, received 👍 notes, trust details; My trades → My listings "Show all" opens it
- [ ] 👍 note box says the note is shown on the other person's house (done in M14D v2.17); store a consent/version flag on each review so older notes stay private
- [ ] Notes with address- or phone-like text are not published (warning to the writer); report button on a public note
- [ ] DB tests: anon vs signed-in, blocked viewer, 90-day boundary, "Not me" completions excluded, old notes excluded, 😕 notes and counts never returned, no times/places/prices/partners in the payload; device checks of both views; the 🤝 badge next to the house name

**Done when:** a resident can open their own house and see all their listings and trades, and another resident's house shows their open listings and trust record without prices, partners, times, 😕 or private notes.

### M15 — Launch Readiness ⬜
**Goal:** open the finished v1.0 to the public.

**Scope**
- [ ] Production Supabase (Canada Central) and Cloudflare Pages/R2 setup; secrets in environment variables; edge rate limiting
- [ ] Sentry error monitoring
- [ ] Phone performance check on a low-end Android and an iPhone at all zoom levels, in snow and rain, at night
- [ ] Historical facts and NPC lines checked against official sources
- [ ] Polyfork licence re-check; credits
- [ ] Seed content for 2–3 communities; first month of daily questions scheduled
- [ ] Full end-to-end playtest by the operator on production
- [ ] Public opening

**Done when:** the operator has played the production site end to end and decides to open it.

---

## After launch — updates (not planned yet)

Era 3+ models and features — including each era's own character set (people's clothing, jobs and props change with every era, through the same character pipeline) — (role elections, events calendar, league, help board), group buildings (requirement v2.1 §7.5), local business buildings, sponsors, market boost, custom houses, era-limited and festival skins, paid gifts, photoreal cinematic layer, web push, weekly digest email, AI moderation, weekday fixed content, era slider and onboarding journey, private messages. Each needs the operator's go-ahead and a plan change.

---

## Change Log

The full change history is in **[`changelog/plan.md`](changelog/plan.md)**, newest first.
