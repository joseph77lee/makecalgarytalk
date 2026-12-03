# Server API (Supabase RPC)

The frontend talks to the database **only** through these Postgres functions
(`supabase.rpc('<name>', args)`). Tables live in module schemas that the API does not
expose; Row Level Security is on for every table. All game rules run on the server.

Times: the server owns the Calgary day (America/Edmonton). Responses include
`calgary_day` (date) and `next_day_start` (instant of the next Calgary midnight). The
client never computes time zones; it only counts down to `next_day_start`.

| Function | Who | Purpose |
|---|---|---|
| `common_health()` | anon, authenticated | Connectivity check |
| `gamecore_list_communities()` | anon, authenticated | All game communities |
| `gamecore_get_community_state(p_community_id)` | anon, authenticated | Buildings, streak, Vitality, changes, my energy |
| `gamecore_submit_actions(p_actions)` | authenticated | Spend energy on projects |
| `gamecore_world_map()` | anon, authenticated | Level, Vitality, residents and built places of every community with a snapshot |
| `news_calgary_board()` | anon, authenticated | The Calgary Board's announcements running today and the Calgary day |
| `news_admin_*` | operators | List, save and take down announcements |
| `gamecore_get_me()` | authenticated | My community, visitor flag and visitor help left, energy |
| `identity_get_profile()` | authenticated | My nickname, shirt, villager look, account type |
| `identity_save_profile(p_nickname, p_shirt, p_look)` | authenticated | First-visit setup and later changes |
| `identity_check_link_email(p_email)` | authenticated | Whether an email can link the account (format, disposable domains) before asking Auth to send the link |
| `identity_mark_changes_seen()` | authenticated | "What changed since yesterday" seen today |
| `residency_get_status()` | authenticated | My residency: my community, verifying, verified, moving |
| `residency_check_location(p_lat, p_lon, p_accuracy)` | authenticated | "Near me" suggestion or verification check (coordinates never stored) |
| `residency_choose_community(p_community_id)` | authenticated | Pick my community, or change it (a move for a Verified Resident) |
| `residency_cancel_move()` | authenticated | Cancel my move |
| `invites_get_mine()` | authenticated | My invite code, counts, who invited me, badges |
| `invites_accept(p_code)` | authenticated | Accept an invite (once) |
| `invites_lookup(p_code)` | anon, authenticated | Who sent an invite link (nickname, community) |
| `news_get_newspaper(p_community_id)` | anon, authenticated | Today's community newspaper (incl. local news posts) |
| `ranking_weekly()` | anon, authenticated | Weekly ranking: last week (fixed) and this week so far, top 10 + my community |
| `posts_create(p_kind, p_body)` | authenticated | Post local news (Verified Residents) |
| `posts_delete(p_post_id)` | authenticated | Delete my post |
| `posts_report(p_post_id)` / `posts_unreport(p_post_id)` | authenticated | Report a post / take it back |
| `posts_thank(p_post_id)` | authenticated | Thank a post |
| `questions_today(p_community_id)` | anon, authenticated | Today's question for the whole city, as a viewer of this community sees it |
| `questions_answer(p_choice)` | authenticated | Answer today's question (once per Calgary day, final) |

**Accounts (Identity, M6, M28):** a visitor gets a Supabase Auth account with
`signInAnonymously` (no form) when they tap "Start with this community" or "📍 near me" on the
first-visit card (requirement v1.54 §5.1), never just by opening the page. Sign-ups need a Cloudflare **Turnstile** token
(`options.captchaToken`); Supabase Auth checks it and limits anonymous sign-ups per IP
(`[auth.rate_limit] anonymous_users`). Anonymous players use the `authenticated` role like
everyone else. Optional Google linking uses `linkIdentity` (same user id, progress kept);
signing in with a Google account that is already linked restores that account
(`signInWithOAuth`).

---

## `gamecore_list_communities()`
Residential Calgary communities (City of Calgary Open Data, see `docs/data-sources.md`).

```json
[{ "id": "uuid", "code": "MAH", "name": "Mahogany", "sector": "Southeast", "population": 13860 }]
```
`population` is `null` for brand-new communities without census data.

## `gamecore_get_community_state(p_community_id uuid)`
State on the current Calgary day. The shared part comes from a **snapshot** per community,
rebuilt every 5 minutes by pg_cron (`gamecore.refresh_snapshots()`), on the first read of a
new Calgary day, and right after someone joins or leaves the community. Building the snapshot
also updates the build map (newly unlocked steps are recorded as opened, new constructions
start while fewer than 3 are active; these rows are written once). `streak` and
`me` are computed live on every read.

```json
{
  "calgary_day": "2026-12-02",
  "next_day_start": "2026-12-03T06:00:00+00:00",
  "community": { "id": "uuid", "code": "MAH", "name": "Mahogany", "sector": "Southeast", "population": 13860,
                 "persona": "lake", "residents": 4, "land_stage": 1, "next_land_residents": 2, "settled": true,
                 "level": 2, "vitality": 64, "mini_villagers": 5 },
  "streak": { "days": 5, "today": { "acted": 2, "active_residents": 6, "needed": 3, "attended": false } },
  "changes": {
    "actions": 4,
    "progress": [{ "building_key": "fire-pit", "title": "Fire pit", "level": 1, "added": 4 }],
    "built": [{ "building_key": "frozen-pond", "title": "Frozen pond", "level": 1 }],
    "opened": [{ "building_key": "playground", "title": "Playground" }],
    "new_residents": 1, "land_grew": false, "vitality_before": 58
  },
  "buildings": [
    { "key": "welcome-sign", "name": "Welcome sign", "track": "root", "step": 0, "stage": 0, "landmark_order": null,
      "tiles": [1, 1], "site": "entrance", "status": "built", "level": 1, "progress": 1, "remaining": null },
    { "key": "place.lake.sailing-dock", "name": "Sailing dock", "track": "persona", "step": 1, "stage": 1, "landmark_order": null,
      "tiles": [2, 2], "site": "shore", "status": "building", "level": 1, "progress": 0.25, "remaining": null },
    { "key": "warming-hut", "name": "Warming hut", "track": "community", "step": 2, "stage": 2, "landmark_order": null,
      "tiles": [3, 3], "site": "plaza", "status": "locked", "level": 1, "progress": 0,
      "remaining": { "residents": 0, "streak_days": 3, "land_residents": 0, "requires": ["fire-pit"] } }
  ],
  "projects": [
    { "id": "uuid", "building_key": "welcome-sign", "title": "Welcome sign", "level": 2,
      "required": 4, "progress": 1, "stage": "scaffolding" }
  ],
  "today_actions": [{ "nickname": "Snowy Moose", "building_key": "fire-pit", "title": "Fire pit" }],
  "me": { "member": true, "visitor": false, "visitor_help_left": null, "energy_max": 3, "energy_left": 2, "tutorial_left": 0, "linked": true, "founding": false, "attended_today": true, "helped_elsewhere": false, "house_slot": 0 }
}
```
- `community.residents`: cumulative residents = distinct people who have ever joined
  (**temporary:** joining stands in for verification until M7). `land_stage`: 0–5 from the
  land tiers; `next_land_residents`: residents still needed to grow, `null` at the largest
  island. `settled`: the first building has been built.
- `community.vitality`: 0–100 (§7.4), changes once a day; `null` before the first finished
  day (draw the normal mood). `mini_villagers`: ambient villagers to draw (3–20).
- `streak.days`: consecutive attendance days up to yesterday, +1 once today is an attendance
  day. `streak.today`: members who acted today, 7-day active residents, how many are needed
  (half, rounded up, at least 1), and whether today already counts.
- `changes`: what changed since yesterday — yesterday's actions (total and per building
  level), places that became built today, steps unlocked since yesterday (not the root), new residents yesterday, whether the land grew, and
  yesterday's Vitality.
- `community.persona`: one of 10 patterns (requirement §7.9). `community.level`: development
  level 0–4 (§7.4): Welcome sign, first persona place, Community hall, signature landmark.
- `buildings`: every step of this community's build map (requirement v1.48 §7.6), root first,
  then the community, persona and nature tracks in step order.
  - `track`, `step`: `root` (the Welcome sign, step 0) or a track and its place in it.
    `landmark_order`: 1 signature landmark, 2 and 3 later landmarks, else null. `tiles`
    (footprint; `[0, 0]` = no lot) and `site` place it on the island. `stage`: multiplier stage.
  - `status`: `locked` (conditions not met), `opened` (unlocked, waiting for a free
    construction slot), `building` (a construction is active), `built`.
  - `level`: always 1 (no upgrades in place any more).
  - `progress`: 0–1 while building, 1 when built.
  - `remaining`: only for `locked`; what is still missing (`residents`, `streak_days` and
    `land_residents` — neighbours until the step's lot rises — are shortfalls, `requires` the
    previous step when it is not built yet).
- `projects`: the active constructions (at most 3); the ids to send to
  `gamecore_submit_actions`. `progress` counts actions from **before today** (today's
  actions show tomorrow), capped at `required`. `stage`: `scaffolding` below half, `frame`
  from half. A building is `built` the day after its goal was reached.
- Houses are scenery (requirement v1.48 §7.2): the state lists no residents' houses. The island
  draws a house on every house lot of the risen land.
- `today_actions` (§7.3): today's real actions, newest first, at most 20, without times (live);
  Visitor help is included; old pending rows (before v1.54) are left out. Mini villagers replay them.
- `me.house_slot`: my house here, or `null`: a fixed slot, mapped by the client to the stored
  plan's house lots ordered by land stage, then plan order (`houseLotOrder`). Assigned once while
  the snapshot is built (lowest free slot on risen land; when all have an owner, the least shared
  slot — residents share lots, only the owner sees the marker). Never taken back; moving away
  frees it. Lots per land stage: `gamecore.house_capacity`, from the island plans.
- `me`: `null` when not signed in. `member`: this is my community. `visitor`: I am not a Verified
  Resident of this community (v1.55 §6.3): my help reaches its Welcome sign and starter steps only.
  `tutorial_left`: Welcome sign tutorial helps still to give here (my community only, §7.6d).
  `linked`: my account is linked (Google or email; needed for the Community Hall). `founding`: I
  helped build this community's Community Hall. `visitor_help_left` is always `null` (the daily
  visitor help limit is gone; the field goes away with the v1.55 screens). The starter guide
  (v1.57 §5.3): `attended_today`: I checked in at the Welcome sign today (any island);
  `helped_elsewhere`: I have helped a community other than the one I played in that day.
- Errors: unknown community → `P0002`.

## `gamecore_world_map()`
```json
[{ "code": "MAH", "id": "uuid", "level": 1, "vitality": 67, "residents": 6, "landmark": null,
   "built": ["welcome-sign"], "building": ["real.splash-park@MAH"] }]
```
One row per community that has a snapshot (communities with residents are rebuilt every 5
minutes); any community not listed is unsettled. `level` (requirement §9): 0 no Welcome sign,
1 Welcome sign, 2 + first persona place, 3 + Community hall, 4 + signature landmark (computed
in the snapshot, `community.level`). The
shapes come from the static file `frontend/public/worldmap/calgary.json` (generated by
`frontend/scripts/world_map.py`; metres, simplified; 60 KB). `built` / `building`: build-map
keys built and under construction; the diorama (v1.59 §9) draws them from the community's island
plan. The diorama's other static files: `land.json` (city boundary, other districts, parks,
water, runways, landmark points; `scripts/world_map_land.py`) and `ctrain_sections.json`
(CTrain tunnels and bridges; `scripts/world_map_ctrain_tunnels.py`).

## `news_calgary_board()`
```json
{ "calgary_day": "2026-12-03",
  "posts": [{ "id": 3, "kind": "event", "title": "Skate night", "body": "…", "starts_on": "2026-12-03", "ends_on": "2026-12-07" }] }
```
Anyone (anon too). The Calgary Board on the World Map (v1.59 §9): announcements running today,
newest first; `kind` notice | event | maintenance. `calgary_day` gives the map its season
before anyone signs in.

## `news_admin_announcements()`, `news_admin_save_announcement(p_id, p_kind, p_title, p_body, p_starts_on, p_ends_on)`, `news_admin_end_announcement(p_id)`
Operators only (`42501` otherwise; the admin screen's Calgary Board section). List every
announcement with `ended`; save adds (`p_id` null) or edits and answers `{ok, id}` or
`{ok: false, problem: kind | title | body | dates | not_found}` (title 1–80 characters, text up to
500, the end date not before the start); end takes one down at once (kept for the record).

## `gamecore_submit_actions(p_actions jsonb)`
```json
[{ "id": "client-generated uuid", "project_id": "uuid" }]
```
At most 10 entries per call. Each entry is processed in order and gets a result:

```json
{
  "calgary_day": "2026-12-01", "next_day_start": "2026-12-02T06:00:00+00:00",
  "visitor": false, "visitor_help_left": null, "energy_max": 3, "energy_left": 0, "tutorial_left": 0,
  "results": [
    { "id": "…", "status": "accepted" },
    { "id": "…", "status": "duplicate" },
    { "id": "…", "status": "rejected", "reason": "no_energy" }
  ]
}
```

| Status / reason | Meaning |
|---|---|
| `accepted` | Stored; one energy spent (none for a Welcome sign tutorial help) |
| `duplicate` | This id was already accepted for you (safe retry; no energy spent, even after midnight) |
| `rejected` · `no_energy` | 3 actions already today (Calgary day) |
| `rejected` · `not_member` | You have no community yet (none picked) |
| `rejected` · `full_today` | The construction already has all its help today (ready tomorrow; no energy spent) |
| `rejected` · `residents_only` | Persona, nature and Hall steps: only Verified Residents of that community |
| `rejected` · `link_account` | The Community Hall: link an account (Google or email) first |
| `rejected` · `project_not_active` | The construction is finished (goal reached) |
| `rejected` · `project_not_found` | Unknown project id |
| `rejected` · `id_conflict` | Another player already used this id |
| `rejected` · `invalid` | Missing or malformed `id` / `project_id` |

- **Idempotency:** always generate the id once per tap (e.g. `crypto.randomUUID()`) and
  reuse it on retries.
- The action's day is the **server's** Calgary day when it arrives. An action queued
  offline before midnight and sent after midnight counts for the new day.
- Actions go to the project's community, any community (v1.55 §6.3, §7.6): the Welcome sign and
  the 5 starter steps take anyone's help; the Community Hall only Verified Residents of that
  community with a linked account; every other step only its Verified Residents. Help from someone
  who is not a Verified Resident there is stored with `visitor = true`; it counts toward progress
  like everyone's (shown the day after) but never for the streak, Vitality or ranking.
- **Welcome sign tutorial (§7.6d):** a player's first 3 helps on the Welcome sign of their own
  community are tutorial helps (energy slots 4–6): no daily energy, accepted even when the sign
  already stands, once per account. The Welcome sign counts today's helps at once.
- Errors: not signed in → `28000`; body not an array or more than 10 entries → `22023`.

## `gamecore_check_in_attendance()` (signed in)
Check in at my community's Welcome sign (requirement v1.55 §7.6d): once per Calgary day, no
energy, from the day after the player's Welcome sign tutorial. Returns
`{ "result": "checked_in | already | not_yet | no_community", ...board }` (the board of my
community, as below; nothing else for `no_community`). Errors: not signed in → `28000`.

## `gamecore_attendance_board(p_community_id uuid)` (anyone)
```json
{ "calgary_day": "2027-01-02", "next_day_start": "…", "month": "2027-01", "verified_only": false,
  "top": [{ "rank": 1, "nickname": "Aspen Owl", "days": 2, "me": false }],
  "last_month_top": [{ "rank": 1, "nickname": "Aspen Owl", "days": 22 }],
  "me": { "days": 1, "rank": 2, "attended_today": true, "can_attend": true } }
```
Top 10 by attendance days in the current Calgary month (resets on the 1st); ties share a rank
and are listed by nickname, never by who came first (day-level only). `last_month_top`: last
month's top 3 during the first 7 days of a month, otherwise `null`. `me`: `null` when not signed
in; `can_attend` only on my own community. `verified_only` follows the operator setting
`gamecore.settings.leaderboard_verified_only` (0 everyone, 1 Verified Residents of the community;
change it with SQL and announce it in the newspaper). Errors: unknown community → `P0002`.

## `gamecore_get_me()`
```json
{ "calgary_day": "2026-12-01", "next_day_start": "…", "community_id": "uuid | null", "visitor": true, "visitor_help_left": null, "energy_max": 3, "energy_left": 3, "tutorial_left": 3, "linked": false }
```
`community_id` comes from Residency: my community (the one I picked; during a move, the new one,
as a Visitor). `null` = no community picked yet.

## `identity_get_profile()`
```json
{ "calgary_day": "2026-12-01", "is_anonymous": true,
  "profile": { "nickname": "Snowy Moose 42", "shirt": 3,
               "look": { "age": 0, "skin": 3, "hair": 2, "hair_colour": 1, "skirt": false, "beard": false, "glasses": true } },
  "changes_seen_today": false, "customized": true }
```
- `customized`: the player saved the look form at least once (the automatic first profile does
  not count; the guide's "Make your villager" ✓, v1.57 §5.3).
- `profile` is `null` until the player starts: the app then saves a random look and the
  suggested nickname (no form, v1.54 §5.1); the player changes both from the profile.
- `shirt`: index 0–7 into the client's palette.
- `look` (requirement §10.2): `age` 0 adult (always 0 from the app since v1.56; 1 child / 2 elder only in older looks); `skin` 0–5; `hair` style 0–6
  (short, long, bun, curly, ponytail, bald, headscarf); `hair_colour` 0–9 (7 colours, then 3
  greys); `skirt`, `beard`, `glasses` booleans. `null` for profiles saved before v1.52 (the
  client keeps the nickname-based look).

## `identity_save_profile(p_nickname text, p_shirt integer, p_look jsonb default null)`
Creates or updates my profile. Returns `{ "ok": true, ...identity_get_profile }`, or
`{ "ok": false, "problem": "length" | "characters" | "blocked" | "shirt" | "look" }`.
- `p_look`: every part, in range, no beard for children (`look`); `null` keeps the stored look,
  so changing the nickname never changes it.
- Nickname is trimmed and inner spaces collapsed, then: 2–16 characters; letters (any
  language), digits, spaces and `- _ . '`, with at least one letter or digit; not a blocked
  word (`identity.blocked_words`: equal to one of its words, or contained in it with symbols
  removed for words of 5+ letters).

## `identity_check_link_email(p_email text)`
`{ "ok": true }` or `{ "ok": false, "problem": "format" | "disposable" }` (requirement v1.55 §6.1).
The app calls it before `supabase.auth.updateUser({ email }, { emailRedirectTo })`; Auth then
emails a confirmation link (Confirm email must be on), and opening it makes the anonymous account
permanent with the same user id. A player already linked elsewhere signs in with
`signInWithOtp({ email, options: { shouldCreateUser: false } })`. Server side, an account counts as
linked (the Community Hall rule) only with a Google identity or a **confirmed** email whose domain
is not in `identity.disposable_domains` (add domains with SQL).

## `identity_mark_changes_seen()`
Records today's Calgary day as seen; returns the same shape as `identity_get_profile()`.

## `residency_get_status()`
```json
{
  "calgary_day": "2026-12-03",
  "status": "verifying",
  "community": null,
  "my_community": { "id": "uuid", "name": "Mahogany", "since": "2026-12-01", "visitor": true, "days": 2, "needed": 3, "checked_today": true },
  "play_community": { "id": "uuid", "name": "Mahogany" },
  "visitor": true,
  "move": null,
  "can_move": { "allowed": false, "reason": "not_verified" },
  "checks_left": 19
}
```
- `status`: `new` (no community picked) · `verifying` (a Visitor of my community) · `verified` ·
  `moving`.
- `community`: my verified community with `verified_on` (kept during a move), or `null`.
- `my_community`: the community I picked (`since` = the day it became mine); for a Verified
  Resident not moving, their community (`visitor: false`, `days` null). While a Visitor, `days` =
  verification days in it within the last 7 Calgary days and since `since`.
- `visitor`: whether I am a Visitor in my community.
- `move`: `{ started_on, last_day, free_correction }` while moving (cancelled automatically
  after `last_day`).
- `can_move`: `{ allowed: true, free_correction, correction_until? }` or
  `{ allowed: false, reason: not_verified | moving | cooldown, available_on? }`.

## `residency_check_location(p_lat float8, p_lon float8, p_accuracy float8)`
The server finds the residential community that contains the point and **forgets the
coordinates**: they are never written to a table, a log or the response. Only "this player
checked in from this community on this Calgary day" is kept (no clock time). The frontend
rounds coordinates to 4 decimals (about 11 m) before sending.

Returns the status above plus `result` and `checked_community` (`{id, name}` or `null`):

| `result` | Meaning |
|---|---|
| `found` | No community picked yet: a suggestion ("near me"); starting there today counts this check as day 1 |
| `counted` | A verification day counted for my community |
| `verified` | That was the 3rd day within 7: now a Verified Resident (or the move completed) |
| `other_community` | Inside another community: the app asks "Make it your community?" (nothing counted; picking it today makes this check day 1) |
| `not_needed` | Already verified and not moving: only a suggestion (`checked_community`), nothing recorded |
| `limit` | More than 20 checks today (Calgary day) |
| `inaccurate` | Accuracy missing or worse than 1 km ("verify on your phone") |
| `no_community` | Not inside a Calgary residential community |
| `current_community` | Moving, but this is the community I am moving from |

Every check counts toward the 20 a day (suggestions too). Once location is allowed, the app checks
on every open while `verifying` or `moving`.

Errors: not signed in → `28000`; latitude/longitude out of range, NaN or a negative accuracy →
`22023`.

## `residency_choose_community(p_community_id)` / `residency_cancel_move()`
`residency_choose_community`: before verification it simply sets my community; for a Verified
Resident it starts a move to it (cooldown and free correction as before; picking the old
community during a move cancels it). Returns the status plus `ok`, or `{ ok: false, problem }`
with `not_residential | cooldown`. `residency_cancel_move`: `not_moving` when there is none. A
cancelled move (by the player or after 7 days) loses nothing and does not start the cooldown.

## `invites_get_mine()`
```json
{
  "code": "K7QM2XPA",
  "invited": 3, "joined": 2,
  "invited_by": "Snowy Moose",
  "badges": [
    { "key": "founding_resident", "community": "Mahogany" },
    { "key": "good_neighbour", "count": 2 },
    { "key": "pioneer_sponsor", "count": 1 }
  ]
}
```
- `code`: my personal code (created on first call; 8 characters, no I/O/0/1). Link:
  `<app>/?invite=<code>`.
- `invited`: accounts that accepted my invite; `joined`: those whose first verification was in
  the community I lived in that day.
- Badges (computed from history, never lost when anyone moves; a move never creates one):
  **Good Neighbour** (both people, ×N), **Pioneer Sponsor** (my invitee became the first Verified
  Resident of a community), **Founding Resident** (I was the first Verified Resident there).

## `invites_accept(p_code text)`
`{ ok: true }` or `{ ok: false, problem }`: `unknown` code, `self`, `already` accepted someone
else's invite, `too_late` (already verified somewhere). Accepting the same invite again is `ok`.
The app remembers the link's code on the first visit and accepts it right after sign-in.

## `invites_lookup(p_code text)`
`{ "nickname": "Snowy Moose", "community": "Mahogany" }` (community `null` if the inviter has
none yet), or `null` for an unknown code. Works before sign-in (invite landing banner).

## `news_get_newspaper(p_community_id uuid)`
```json
{
  "calgary_day": "2026-12-02",
  "community": "Mahogany",
  "locked": null,
  "resident": false,
  "announcements": [{ "title": "Maintenance Sunday", "body": "Short break at night." }],
  "lines": [
    { "icon": "👋", "text": "2 new neighbours joined yesterday: Maple Fox and Snowy Moose. Welcome!" },
    { "icon": "💐", "text": "Sarah moved to Bridgeland — thanks for everything, neighbour!" }
  ],
  "board": { "open": false, "roadmap": [] }
}
```
- `lines`: real people news about yesterday: how many new neighbours joined (with nicknames) and
  farewells (with the new community). Game events stay in the community state's `changes`. Written
  **once per community per Calgary day** on the first read, then served from `news.editions`.
  No clock times.
- Opens with the community's Community Hall (v1.55 §11): before the Hall is built `locked` is
  `community_hall` and nothing else is filled (no announcements, lines or posts; `can_post.reason`
  `no_hall`; `board.open` false). Once built it is open to everyone (`locked` null). `resident`:
  the reader is a Verified Resident of this community (Thanks, today's question, posting).
- `announcements`: global operator notices running today (always shown), `{kind, title, body}`;
  the same ones as the Calgary Board, written in the admin screen (not taken down ones only).
- `posts`: residents' local news, newest first: `{id, kind, body, nickname, days_ago, thanks, mine,
  thanked, reported}` (no times, no user ids); `can_post`: `{allowed: true, kinds, active_days,
  next}` (`kinds` open to the viewer; `next` = `{kinds, days, to_go}` for the next personal step,
  null at the last) or `{allowed: false, reason: not_signed_in | not_verified | no_hall |
  daily_limit | other_community}` for the viewer.
- `board.open` true once the Hall stands; `board.roadmap` = "Coming soon" items
  from `news.roadmap` (set `done = true` to hide one).
- The app opens it when the player taps the Welcome sign, later the Community hall; a "📰 News"
  chip marks it.

## `ranking_weekly()`
```json
{
  "min_residents": 5,
  "results_day": false,
  "home": { "code": "MAH", "name": "Mahogany" },
  "last_week": {
    "week_start": "2026-11-09",
    "top": [{ "rank": 1, "code": "MAH", "name": "Mahogany", "score": 0.53, "acting_residents": 9, "needed": 0 }],
    "ranked": 6,
    "mine": { "rank": 1, "code": "MAH", "name": "Mahogany", "score": 0.53, "acting_residents": 9, "needed": 0 },
    "champions": ["MAH"]
  },
  "this_week": { "week_start": "2026-11-16", "updated_at": "2026-11-22T20:00:00Z", "top": [], "ranked": 0, "mine": null, "champions": [] }
}
```
Requirement §12.1. Week = Monday–Sunday, Calgary days. `score` = (sum of daily active Verified
Residents ÷ 7) ÷ max(population, 1,000) × 1,000, two decimals (no population figure = 1,000).
Ranked only with 5+ Verified Residents who acted during the week (`rank` null otherwise; `needed`
= how many more). Equal scores share a rank. `last_week` is fixed on the first read on or after
Monday and never changes; `this_week` is cached for 5 minutes. `home` / `mine` are the caller's
community (null for visitors). `champions` of last week wear the crown on the World Map;
`results_day` (Monday) drives the "Since yesterday" announcement.

## `posts_create(p_kind text, p_body text)` and friends
- `posts_create`: Verified Residents, own community, once its Community Hall is built (`no_hall`
  before, v1.55 §14); `kind` =
  `talk | lost_found | safety`, plus `event | deal` after 14 active days (Calgary days with at
  least one daily action, any community; requirement §14 personal steps); 1–300 characters (spaces
  tidied); 1 per Calgary day (a deleted post still counts). `{ok: true, post_id}` or `{ok: false,
  problem}`: `not_verified | no_hall | daily_limit | kind | kind_locked | length | link | phone |
  address | blocked`.
  Links, phone numbers, street addresses (house number + street type, or + NW/NE/SW/SE) and
  blocked words are refused. Visible for 7 Calgary days (the posting day and the next six).
- `posts_delete(id)`: my own post. `posts_report(id)`: once per player per post, at most 3 per
  Calgary day (`limit`); Verified Residents of the post's community 2 points, others 1; 3 points
  hide the post only when one report is from a Verified Resident of that community (visitors
  alone never hide; listed on the admin dashboard); not my own; refused (`blocked`) for accounts
  in `posts.report_blocks`. `posts_unreport(id)`: take my report back (removes its points, frees
  the day's slot). `posts_thank(id)`: Verified Residents of the post's community (`not_resident`
  otherwise), once per player, not my own.

## `questions_today(p_community_id uuid)` and `questions_answer(p_choice integer)`
**On or off by the operator setting `questions.settings.enabled` (v1.55 §14.1), off at launch:**
when off, `questions_today` returns `null`, `questions_answer` returns `{ok: false, problem: "off"}`
and the newspaper's `question` is `null`. Turn it on with SQL:
`update questions.settings set value = 1 where key = 'enabled';`

```json
{
  "calgary_day": "2026-12-02",
  "question": { "id": "Q002", "category": "weather", "text": "On a Chinook day…?",
                "choices": [{ "emoji": "🧥", "text": "Winter coat all day" }, { "emoji": "🧅", "text": "Layers, peeling off by noon" }] },
  "can_answer": false,
  "reason": "answered",
  "answered": 2,
  "counts": { "total": 5, "choices": [1, 3] }
}
```
Requirement §14.1. One question per Calgary day for the whole city, picked on the first read of
the day and stored (`questions.days`): season (winter Nov–Mar, spring Apr–May, summer Jun–Aug,
fall Sep–Oct) + year-round, weekday/weekend questions only on those days, not shown in the last
60 days, never yesterday's category (a short pool relaxes the 60 days first). `reason`:
`not_signed_in | not_resident | other_community | answered` or null (`can_answer`). `counts` (this
community, today) come after answering and for those who cannot answer; never before answering,
never who chose what. `questions_answer`: Verified Residents of their own community (v1.54;
visitors get `not_resident`), 1-based choice; `{ok: true, choice}` (also for the same answer again) or `{ok: false,
problem: not_resident | choice | answered, choice?}`. Answering is not an active day. Questions
come from `supabase/data/daily_questions.csv` (`daily_questions_seed.py` writes the seed
migration). The newspaper's `question` is yesterday's `{question, counts}` for the community, or
null when nobody answered.
- Operator (SQL):
  - hide a post: `update posts.posts set hidden = true where id = '…';`
  - restore a post hidden by reports (it then ignores reports): `update posts.posts set restored = true where id = '…';`
  - who reported restored posts: `select reporter_id, count(*) from posts.reports r join posts.posts p on p.id = r.post_id where p.restored group by 1 order by 2 desc;`
  - block a reporter: `insert into posts.report_blocks (user_id) values ('…');`
- Badge: 10 thanks received in total → `community_reporter` in `invites_get_mine().badges`.

---

## Rules (starting values, `requirement.md` §7.7, §8, §22.8)
- 3 energy per player per Calgary day; enforced by a database constraint (energy slots 1–3).
- Build map (`supabase/data/build_map.json` + `community_personas.csv`, seeded into
  `gamecore.building_types` and `gamecore.community_personas` by `supabase/data/build_map_seed.py`;
  `requirement.md` v1.48 §7.6). A community's steps: per track and step number the most specific
  applicable row (this community's landmark > its persona's place > every community). A step
  **opens** when the previous step of its track is built (step 1: the Welcome sign), the
  community has enough cumulative residents and streak days, and its lot has risen
  (`gamecore.place_lots`, from the island plans; no row = no land condition). Openings are
  recorded once, so a step never locks again when residents leave.
- At most 3 constructions at a time. Opened steps start in the order they opened, then by step,
  taking turns between the tracks. No upgrades in place.
- Required actions, frozen when a construction starts:
  `ceil(max(10, 5 × active residents) × stage multiplier)`, at least 3 for the root and first
  steps. Stage multipliers: 0–1: 0.3, 2: 1, 3: 1.5, 4: 2, 5: 2.5, 6: 3 (landmarks and step 6).
  Active residents = members whose last active day (later of joining and last action) is
  within the last 30 Calgary days.
- Land tiers (cumulative residents → land stage): 0, 3, 6, 11, 26, 51 → 0–5.
- **Members** are Verified Residents (Residency, M7): players whose latest verification on or
  before that day was into the community, **excluding players with a move in progress** (§6.4).
  Cumulative residents = distinct people ever verified there (movers stay counted, returners
  count once). gamecore reads these only through `residency.*` functions.
- **Verification** (§6.3): check-ins from the same community on 3 different Calgary days within
  7 (today and the 6 days before). **Moving** (§6.4): started by the player; re-verification in
  another community from the move's start; cancelled after 7 days or by the player; cooldown 90
  days from the last completed move, or from the first verification before any move; one free
  correction within 14 days of the first verification.
- **Community streak** (§7.5): an attendance day = at least half (rounded up) of the members
  who acted within the last 7 Calgary days acted that day; 0 active → not an attendance day.
- **Vitality** (§7.4): daily ratio = members who acted ÷ members whose last active day (later
  of joining and last action) is within the last 30 days; Vitality = 100 × max(average of the
  last 3 finished days, average of the last 7), only days since the first resident.
- Finished days are stored once in `gamecore.community_days` (they never change).
- Mini villagers = clamp(3, 20, ⌈shown residents × (0.5 + Vitality/100)⌉), Vitality 50 if unknown.
- Actions are append-only; progress and completion are computed from the action log.

## Local development
- `supabase db reset` applies migrations and `supabase/seed.sql`, which creates two **local-only**
  dev users, `dev@makecalgarytalk.local` and `dev2@makecalgarytalk.local` (password
  `dev-password`), Verified Residents of Mahogany with profiles ("Dev One", "Dev Two").
- The app signs in as them only with `?devuser=1` or `?devuser=2` (dev builds). Without the
  parameter it uses the real flow: anonymous account → first-visit example → profile setup.
  A private window gives a fresh anonymous player.
- Turnstile runs locally with Cloudflare's public **test** keys (always pass): the secret in
  `supabase/config.toml`, the site key in `frontend/.env.local` (`VITE_TURNSTILE_SITE_KEY`).
  The browser loads the widget from `challenges.cloudflare.com`, so local play needs internet.
- **Location in dev:** `?devloc=MAH` (dev builds only) pretends the browser is inside that
  community (any community code); the server still checks the point. Without it the browser's
  real location is used (computers locate by Wi-Fi and can be off).
- **Phone testing on the same Wi-Fi:** `npm run dev:phone` (in `frontend/`) serves
  `https://<computer's LAN IP>:5181` with a self-signed certificate (accept the warning once on
  the phone) and proxies `/supabase` to the local API, so the phone's GPS works (browsers allow
  location only on https). Nothing is exposed outside the local network.
