# Hanchae Maeul (한채마을) — competitor analysis

- Site: https://hanchae-maeul.pages.dev/ (Instagram: @hanchae.maeul)
- Analysed: 2026-12-08, by Claude Code
- Method: public files (`index.html`, `/build/app.js`, model files), public API answers (`/api/world`, `/api/cell/N`, `/api/walk/live`, `/api/shop`, `/api/me`), and playing the site as a guest in a browser (desktop and 390×844 phone size).
- **Limits:** REA was not connected in this session. There is no public source map, so the 2 MB bundle was read minified. The server code is not visible; everything about the server is inferred from client behaviour and API answers. Signed-in screens (own house, work screens, dungeon inside) were not seen. **Planned: an exact re-analysis with REA in the next session.**
- Purpose: input for re-planning MakeCalgaryTalk (development paused 2026-12-08 during M16).

---

## 1. Summary

"Log in once and you own a house." The game is an **individual progression game**: earn money without limit, raise your house through **100 stages**, climb **18 social ranks**, and appear on rankings. Around it sits one shared 3D village with daily events, a daily auto-written village broadcast, weekly votes and social features.

| Figure (from `/api/world`) | Value |
|---|---|
| Days running | 33 (started about 2026-11-06) |
| Houses / owned houses | 4,193 / 3,525 |
| Instagram followers | 4,148 |
| People walking at once | about 30 |
| Top house | stage 61 "육백 칸 월궁", 51.7 M nyang earned |
| 계모임 (weekly pot) members | 825 |

---

## 2. Gameplay

### 2.1 Joining (almost no barrier)
- First visit: a 3-card intro: (1) what the village is (2) log in = move in at once (3) how to earn money. Buttons: "마을 구경하기" (look around) / "내 집 입주하기" (move in).
- Sign-in: Kakao, Google, Apple. A house number is given the moment you sign in.
- **Instagram sign-in by DM code:** the page shows a code; the player sends "입주" by DM to @hanchae.maeul; the page polls (`/api/login/start` → `/api/login/poll`). This grows the Instagram account. The link goes only to followers.
- "Trial move-in" without an account (`/api/login/preview`).
- Guests can see everything (map, rankings, chat, guide); only actions are locked behind "입주하기".

### 2.2 Core loop: earn nyang → raise the house → rank up → rankings
Currency: 100 pun = 1 nyang.

| Earning | How |
|---|---|
| 떡메치기 (rice-cake pounding) | Tap game, 16 pun per tap; best tool up to 5 nyang 28 pun per tap |
| 개울 낚시 (fishing) | Timing game (pull on the bite), 80 pun – 24 nyang; better rods up to 33× |
| 배달 심부름 (errands) | Take a parcel at the market and **walk** it to the hall or a neighbour's house; farther pays more |
| 일꾼 (worker) | Idle income: 10 nyang/hour into the barn while away; tasks: fields, wood |
| 농사 (farming) | Plant, water, harvest on your own field; lettuce 2 min 16 nyang – ginseng 1 day 720 nyang |
| 사냥 (hunting) | Back mountain, 4 zones unlocked at hunt level 1/6/13/21; loot (fur, horn, scale, cloud piece) for sword upgrades; about 2 – 147 nyang per monster, "flash" doubles |
| 도깨비굴 (dungeon) | Walk in with torches: **3 torches a day, 4 minutes each**; beat the boss of a floor to go deeper; 3 – 313 nyang per fight; skills and gear |
| 요괴 대접 (daily quiz) | Once a day, 1–5 nyang |

Spending:
- House: 100 stages (거적때기 → 움막 → 초가 → 기와 → 대궐 → 궁 → 천 칸 옥황궁). Higher stages also need a job condition.
- Land: widen your field (furrows 1 → 8 lines; 60 – 250,000 nyang). Some houses are blocked by roads or streams.
- Gear (each bought step by step): sword 26 levels (forged at the market with loot plus nyang), pounding mallet 16, fishing rod 16, shoes 4 (walking speed 1.1–1.4×, 100 – 25,000 nyang), mounts 5 (donkey 500 – 초헌 450,000 nyang).
- Clothes, house colour palette, decorations, limited numbered houses (한정집, with serials).

Social rank (신분), 18 levels from 노비 to 하늘 정승: needs **both** total nyang earned **and** house stage (for example 상민 = 80 nyang earned + stage 3; 영의정 = 15,000 + stage 10; 하늘 정승 = 80 M + stage 100). It never goes down.

Rankings: rich (house stage), this week (nyang earned this week), rank. The weekly winner gets a 솟대 (pole) in the yard until next Sunday.

### 2.3 Daily return hooks
- **Village head's daily broadcast (이장 방송)**, auto-written every day. It names yesterday's new residents, the quiz result and the first three to answer, the dungeon record holder, today's visiting monster with a hint, today's lucky zodiac sign, and weekly results. **Players' names appear in it daily.**
- **Visiting monster quiz:** a hint ("평상만 보면 엎드리고 싶어 한답니다") → pick a treat (떡 / 국밥 / 노래 / 안마). Right answer = 5 nyang; the first 3 are named in the broadcast. A monster collection (14 so far: todo, spam, monday, interest, overtime, boss, noise …, all office-life jokes).
- **Lucky zodiac of the day:** flags and lanterns in the yards of houses of that sign.
- **계모임 (rotating savings club):** every member pays 20 nyang every Sunday night; one member, in order of least received, takes the whole pot (about 16,700 nyang).
- **반상회 (weekly vote):** "what should the village build: mill or sauna?" The winner is built in the village with the proposer's name (wishes list with `by`). Buildings by the village head (operator) are marked `chief`.
- **Village fund:** shared goal (level 1, 199,336 / 1,500,000 nyang) → **village era** (eraIndex 2).
- Timers that pull you back: idle worker, 3 torches a day, crop timers.

### 2.4 Social features
- Chat: 80 characters, messages disappear after 2 days; read by anyone, write only as a resident.
- Board, guestbook on every house, replies, friends, presents, house visits.
- Roommates (invite someone to live in your house).
- **Statues (동상 세우기):** a paid sponsor slot (card payment) showing a name, a line and an Instagram handle; two slots, time-limited.
- Founding resident badges (house numbers 1–92), "first" flags.
- Pets, rides, a café.

### 2.5 The 3D space
- Default view: a high camera over the village. "나들이" (outing) switches to **third-person walking**: WASD/arrows, Shift to run, Q/E to turn, drag to look around; on the phone, touch controls.
- Other residents walk around with speech bubbles ("가까이 9명 · 나들이 32명" — 9 nearby, 32 out walking).
- Name labels over houses (rank + name, founding number).
- HUD: top left village name, house count, game clock; top right minimap with "지금 감나무골" (current area) and "입주하기"; bottom a 7-tab bar (찾기 search, 돈 벌기 earn, 던전 dungeon, 순위 rankings, 나들이 outing, 장터 market, 이야기 chat); bottom right menu (guide, news, café, village era, sound, follow the 이무기).
- Seasons (winter snow now), day/night, sound.
- Landmarks: 당산나무 (village tree), 소원 돌탑 (wish stone tower), 마을회관, 목탑, 장터, 정자, 주막, 서낭당, 도깨비굴, plus the voted buildings.
- In-game guide ("무엇을 하고 싶으세요?") with one card per goal and a "go there" button.

---

## 3. Technical implementation

| Area | Finding |
|---|---|
| Frontend | **No UI framework:** plain JS with its own small DOM helper, plus three.js |
| Bundle | One JS file of 2.07 MB, about 660 KB transferred with brotli (larger than ours, about 546 KB gzip) |
| 3D models | Own gzip-compressed binary formats (`.kit`, `.yk`, `.ck`; 59 files) loaded on demand, decompressed with `DecompressionStream`. Most of the 100 house stages appear to be built in code; only large pieces (palaces `gung11…gung100`, whale, turtle, tiger, workplaces) are model files |
| Rendering | BatchedMesh, InstancedMesh, LOD, frustum culling, device pixel ratio ≤ 2 |
| Hosting | Cloudflare Pages + Pages Functions (`/api/*`, about 140 endpoints). Strict CSP (`connect-src 'self'`), no third-party calls apart from Google Fonts |
| World data | `/api/world` = whole-village summary (CDN `s-maxage=30`). House stages and colours for all 4,193 lots are packed into strings, one character per lot (`stages`, `paints`, `grown`). Details only for visible map **cells**: `/api/cell/N` (CDN `s-maxage=60`) |
| "Real-time" walking | **No WebSockets.** While walking, the client samples its position every 500 ms and POSTs batches of up to 16 points to `/api/walk`. Others poll `/api/walk/live` every 3–6 s (`fast 3000`, `slow 6000`), cached at the CDN for 3 s, and **replay** the received paths. The server returns the next poll interval; polling slows when idle (after 60–180 s) and stops when the tab is hidden. Limits shared in the client config: max 150 walkers, 120 posts/min per user, 180 per IP |
| Tap game | Taps are batched (send after 25 taps or a timer). The server caps how many count (`took`), adds an anti-macro check (`ask`), and answers 429 when tapping is too fast |
| Requests | POSTs carry a custom `x-hanchae: 1` header (CSRF guard) and the build version (`x-hc-build`); a stale build forces a reload |
| Chat limits | 40 messages kept, 2 s gap, 10 per minute, 200 per day, kept 2 days |

---

## 4. Differences from MakeCalgaryTalk (for discussion)

| | Hanchae Maeul | MakeCalgaryTalk |
|---|---|---|
| Space | One fictional village | Real Calgary, 223 communities |
| Joining | Sign in = house at once | First visit, then location verification (3 of 7 days) |
| Growth unit | **Personal house**, no end | **Community**, daily energy limit |
| Currency | Nyang: earn, spend, rank | None |
| Things to do daily | Many (tap, fish, farm, dungeon, quiz, zodiac …) | A few daily actions |
| Where names appear | Broadcast, rankings, labels, poles | Mostly community level |
| Walking together | Walk + path replay (polling) | Asynchronous only |
| Marketing | Instagram DM sign-in grows followers | None |

Points worth discussing:
1. Polling + CDN cache + path replay to look real-time without WebSockets (fits our cost principles, `requirement.md` §20.3).
2. A daily auto-written broadcast that names players.
3. A weekly vote that builds a shared building with the proposer's name.
4. Personal progression (house, rank) next to shared progression (fund → village era).

## 5. To check with REA next session
- Server-side rules behind the endpoints (economy numbers, anti-macro check, weekly settlement, broadcast generation).
- How lots are laid out and how a house's look is built from its stage (procedural house builder).
- The `.kit` / `.yk` model format.
- Signed-in screens: own house, work screens, dungeon, market.
- Phone controls while walking, and phone performance.

---

## 6. Re-analysis with REA and the public API (2026-12-08)

Method: downloaded `index.html`, `/build/app.js` (2.08 MB, no source map), `village-touch.js` and one model file; fetched public read-only endpoints (`/api/world`, `/api/news`, `/api/fund`, `/api/statue`, `/api/cell/0`, `/api/talk/board`). REA `analyze_javascript_application` ran on the bundle but hit its alias-state limit on the single 2 MB minified file and returned no requests or endpoints (coverage partial), so the facts below come from searching the bundle text and reading API responses. REA's page tools need a Chrome CDP connection and its source recovery is Linux-only; neither was used.

### 6.1 API surface
- About **190 endpoints** in the client (not 140). Groups: `me/*` (stage, parts, tap, fish, farm/barn, errands, job, wear, guestbook, invite, vote, rent), `hunt/*` and `cave/*` (dungeon), `room/*` (interior), `ride/*`, `pet`, `shop`/`yshop`/`signshop`, `cafe`, `kotgan`, `present`, `friend`, `talk/*` (board, chat, replies, report), `fund`, `sponsor/*` (paid), `statue`, `rank`/`ranking`, `news`, `walk/*`, `auth/*` (Instagram, Apple, handoff).
- Server rules are not in the client; only display constants are (below).

### 6.2 Economy (client constants)
- **House stages 1–100.** Cost table `Qr`: stages 2–10 cost 0, 1, 3, 6, 30, 150, 1,500, 6,000, 35,000, 200,000 nyang; stages 11–100 cost `300,000 × 1.03^(n−11)` rounded to 3 digits (stage 50 ≈ 950,000, stage 100 ≈ 4.17 M). Stages 1–20 have hand-written names and one-line jokes; 21–100 are generated (`<number> 칸 <type>`).
- House parts (wall, gate, pond, garden, maru) each have 5 levels, 1,000 → 800,000.
- Tools multiply earnings (tap hammer ×1, ×2, ×3, ×5 … for 0, 10, 100, 600 …).
- "Golden hours": at 19:00/21:00/23:00 tapping pays ×1.5 for 10 min; fishing at :30 of the same hours.
- **Paid sponsorship converts real money to nyang:** ₩10,000 → 250,000, ₩30,000 → 875,000, ₩50,000 → 1,750,000 (`$p.tiers`). Paid gold statues: 30,000 (won) for 30 days, custom statue modelled in Blender from a photo.

### 6.3 Daily broadcast and shared events (from `/api/news`, `/api/world`)
- The broadcast is **template-generated once a day** (kind `daily`): a random opening line by the village chief, then yesterday's new residents (first three names, "and N others"), the result of the daily **monster visit**, the first three correct guessers, the deepest dungeon run, and the savings-club payout on its day.
- Monster visit: each day a "monster" visits with a hint; players pick one of 4 treats (rice cake, gukbap, song, massage); correct pickers get 5 nyang and the first three are named. **Only 3–12 people answer per day.**
- Weekly vote ("반상회"): two buildings to choose from, winner is built. **Last vote: 2 votes vs 0; current vote: 1 vote.**
- Savings club (계): 825–836 members pay in, one member wins the pot (16,720) each club day.
- Village fund: level 1, 199,336 / 1,500,000 raised by 59 givers.
- **Lots follow Instagram followers:** `followers` 4,148, `lots` 4,193, `named` 3,525, `vacant` 291; a gift of 50 to everyone every 500 followers. The village size is a follower count, not active players.

### 6.4 World data and house look
- `/api/world` packs all 4,193 lots into strings: `stages` (one letter per lot, `a`–`j`/`A`–`J` code), `paints` (one digit), `grown` (base-64 pairs), `signshops`. Per-cell detail (`/api/cell/N`, 32 lots) adds name, zodiac, job, palette, decor, flags.
- Houses and props are **built in code** from primitives (`box`, `cyl`, `blob` with `jit`/`wob` noise for a hand-made look); only large pieces are model files.
- `.kit` format: gzip → header `HKIT` (uint32 1414089544), version 1, flags, vertex and index counts, float32 bounding box and quantisation ranges, then quantised uint16 positions stored as **delta-encoded, byte-split streams** (decoder `RE`) — a small custom mesh codec, about 62 KB gzip for the forge.

### 6.5 Walking ("live" without WebSockets) — exact config
- Sender (`as`): sample every 500 ms, max 16 points per post, poll fast 3 s / slow 6 s, show 12 nearby, max 150 walkers, 120 posts/min per user, 180 per IP, gestures (wave, bow, dance, heart) with 6 s duration.
- Watcher (`hi`): server returns the next interval (3–30 s, 20 s when quiet, 6 s when busy); after 180 s without input it slows to ≥ 20 s; stops while the tab is hidden, the world is not running, or the player is walking; ignores replies older than the last one; replays others' paths.
- Phone: `village-touch.js` stops iOS Safari from treating short taps on the map, joystick and card as zoom gestures (Pointer Events + `preventDefault` on taps < 450 ms that moved < 12 px). A virtual joystick (`#stick`) drives walking.

### 6.6 What this means for us (to discuss)
1. Their numbers look big (4,193 houses) but daily participation is small (≤ 12 guessers, 1–2 votes). Most "residents" are Instagram followers given a lot automatically. Shared features need a few active people to feel alive; ours (community streak, half of Active Verified Residents) has the same risk at launch.
2. The broadcast is cheap to copy: one daily template built from yesterday's facts (new residents, results, first names). It fits our compute-on-read / snapshot rules.
3. The polling walk config is a ready reference for a later "walk together" phase (`requirement.md` §20.3 allows polling, not WebSockets).
4. Their growth is personal and pay-to-win (money → nyang). We have no currency; copying that would conflict with our community model and privacy/fairness goals.

### 6.7 Tech stack confirmed with REA over Chrome CDP (2026-12-08)
- REA `analyze_web_bundle` worked once its JavaScript limits were raised (`javascript.member_mutation_alias_states` 2,097,152, heap 6 GB): about 600,000 AST nodes parsed, 2 scripts, no workers, no WebSockets, no service worker. It found only 1 direct endpoint because every other call goes through one wrapper (below); the bundle text search (6.1) is the better endpoint list.
- **three.js r169**, no UI framework; the bundle has no esbuild/webpack runtime helpers, so it is probably an esbuild/Rollup ESM build. `BatchedMesh` used; shadows configured in many places; device pixel ratio set in 14 places; Web Audio for sound; `navigator.vibrate` for haptics; `localStorage` only for small conveniences (seen patch notes, settings).
- **One request wrapper** (`fetch` with `credentials: same-origin`): GET helper and POST helper; maps network failure to an "offline" error; reads `x-hc-front-build` from every response and shows a reload prompt when the server says the client is `stale`. A "what changed in this build" card is shown once per build.
- Observed while idle (guest, 15 s): only `GET /api/walk/live`, about 4 KB each, with `{at, n, next, w:[{k, n, w, s, p:[[x, z, t] × 16], g?, gs?}]}` — 36 walkers, 16 path points each, `g`/`gs` = gesture and its start. The server-chosen `next` sets the poll interval.

### 6.7b Signed-in play recorded with REA (3 min, desktop Chrome)
The operator signed in and played (walk, tap, fish, farm, own house, stage up) while REA recorded the page for 180 s. 161 requests, all `200`, no `429`, no WebSockets, about 265 KB in total.

| Requests | Endpoint | Bytes | Notes |
|---|---|---|---|
| 92 | `GET /api/cell/N` | 138 KB | ~1.5 KB per map cell, loaded as the camera moves; biggest share of traffic |
| 23 | `POST /api/walk` | 14 KB | path batches while walking (16 points at 0.5 s ≈ one post per 8 s) |
| 7 | `GET /api/walk/live` | 27 KB | others' paths; paused while the player walks |
| 7 | `POST /api/me/tap` | 6 KB | taps sent in batches, not one request per tap |
| 6 / 5 | `POST /api/me/fish/cast` / `hook` | 9 KB | fishing is two server steps (cast, then hook) so timing is checked on the server |
| 6 | `GET /api/me` | 12 KB | own state refreshed after actions |
| 3 | `GET /api/world` | 52 KB | whole-village summary (CDN cached) |
| 1 each | `farm`, `farm/sow`, `farm/water`, `barn/collect`, `stage/up`, `cave`, `ride`, `lot/N`, `friend/card` | small | |

Takeaways: the server is called for every scoring step (cast → hook, batched taps), so rules stay on the server — same principle as ours. Reads are split into a cached whole-world summary plus small per-cell pages; that is the pattern to copy for our World Map if it grows. Response field shapes were not captured in this run (REA reported the shape collector unavailable).

### 6.8 Not checked
- Signed-in response shapes and the dungeon/market screens (the 3-min recording has request lists only).
- Phone frame rate and memory: needs a CDP-connected browser on a phone-sized viewport.
- Server-side anti-macro and settlement logic: not visible from the client.

---

## 7. Play map (from the client bundle, 2026-12-08)

### 7.1 Screen layout
- **HUD (top):** village era badge with a ring showing followers left until the next 50-nyang gift; lot count; today's broadcast headline (opens the news); own nyang and house; preview tag for guests.
- **Bottom tabs (7):** Find (찾기) · Earn (돈 벌기) · Dungeon (던전, only once signed in) · Rank (순위) · Walk (나들이, toggles walking mode) · Market (장터) · Talk (이야기: board + chat).
- **Quick menu (☰ 메뉴):** while walking — go home, dungeon, chat, clothes shop, joystick side, greetings (wave, bow, dance, heart), end walk; always — sound on/off, follow the Imoogi (a serpent that tours the village).

### 7.2 Ways to earn (each is a place in the village you walk to)
| Activity | Place | Notes |
|---|---|---|
| Rice-cake pounding (tap) | Water mill | taps batched; hammer upgrades ×1 → ×2 → ×3 → ×5 …; golden hours 19/21/23 h ×1.5 |
| Errands | Market | take, deliver, drop |
| Fishing | Stream/pond | cast → hook, server-timed; golden carp at :30 of 19/21/23 h |
| Farming | Own field | sow, water, harvest; barn with hired help and collection |
| Hunting | Back hill | 4 fields: Foothill (lv 1), Pine wood (lv 6), Mid-slope (lv 13), Summit (lv 21); loot (fur, horn, scale, cloud, orb) → forge gear |
| Goblin cave | Cave | floors to 30, a boss every 5th floor, 3 lives; goblin mini-games (arm wrestling, jegi …) |
| Café | Café Dadam | order snacks with neighbours present |
| Pets | Own yard, pet seller | feed, pat, play, walk, name |
| Instagram | — | first comment 10, top comment 50, story tag 10, suggestion becomes a building 200, keeping a house 1/day |

### 7.3 Daily structure
- **To-do list (10 tasks):** pound 300 times (50), catch 5 fish (50), 2 errands (60), 1 harvest (50), chase 5 monsters (60), 10 cave monsters (60), visit 3 neighbours' guestbooks (40), write in a guestbook (40), like a board post (30), say something in chat (30). Chests at 3 / 6 / 9 tasks done: 200 / 500 / 1,000.
- **7-day attendance:** 50, 80, 120, 160, 200, 300, 1,000.
- **Village-wide daily:** monster visit guess (5 nyang), lucky zodiac (yard flag and lantern), broadcast at 00:05.
- **Weekly:** neighbourhood vote on the next shared building; savings club payout.
- **Achievements:** pounding master, angler, monster hunter, cave fighter, deepest floor, house stage, most visited house, attendance, diligent hands (each with 4 tiers).

### 7.4 Progression
- **House stages 1–100** (cost in 6.2). 1–10: straw mat → hut → one-room thatch → three-room thatch → seven-room thatch → tile house → guest-wing tile house → high-gate house → twelve-gate house → 99-room mansion. 11–20: palace names (100-room mansion … Nine-layer palace). 21–100: eight named palace types, 10 stages each (Blue-tile, Jade-tower, Seven-treasure, Cloud, Moon, Yellow-dragon, Heaven, Jade Emperor).
- **House parts:** wall, gate, pond, garden, maru — 5 levels each; paint palette; decorations; sign shop; interior room (buy, place, store items).
- **Identity:** 25 jobs (farmer, fisher, woodcutter, hunter, smith, tavern keeper, teacher, doctor, constable, peddler, potter, painter, singer, clerk, farmhand, scholar, cook, housekeeper, merchant, idler, seamstress, butcher, diver, nurse, tea maid) with career XP, changeable every 30 days; 12 zodiac groups (no competition, daily lucky group); clothes; rides; pets.
- **Village eras (by follower count):** pit-house (0) → thatch (100) → tile (1,000) → enlightenment (10,000) → alley/villa (100,000) → apartment (1 M) → sky (10 M). Currently era 3 of 7 (tile).
- **Shared goals:** village fund levels, steles with givers' names, wish buildings with the proposer's name, paid gold statues.

### 7.5 Social
Guestbooks on every house (with replies and unread badges), neighbour visits, friend cards, presents/parcels, board posts with "me too" and replies, live chat while walking, greetings, invites to live together (mates), find by name.

### 7.6 Map view ↔ walking: one camera, one world
- **One 3D scene and one perspective camera** for everything; there is no separate map scene. A custom orbit controller keeps `focus`, `dist`, `yaw`, `tilt`, `lift`. Pitch follows distance (`pitchFor`): far away the view looks almost straight down, close up it drops toward eye level. FOV 30° in map view, 46° when walking. Distance range 26 – 3,000.
- **Map view:** drag pans with inertia, right-drag/shift rotates, pinch zooms. `flyTo` animates focus, distance, yaw, tilt and lift together with easing and an optional arc (default 1.6 s; 0 s with reduced motion). First visit: a 5–7 s intro flight, then a slow spin. Tapping a house flies to it (2.2 s) and opens its card; houses taller than stage 10 get a farther, higher shot.
- **Map → walking** (`startWalk`): the character appears at home (or at the errand spot), and the camera glides from wherever it is to behind the character at distance 15 in 0.8–2.2 s (longer the farther it travels). While walking, one-finger drag orbits around the character and pinch zooms 5–60. Movement: joystick or keys, walk 5.5 / run 9.5 units/s, rides faster; ground, water and buildings block movement.
- **Walking → map** (`endWalk`): the camera pulls back to distance 120 over 1.4 s, straight up and level, so the player sees where they were.
- **Getting around:** one village only (about 4,193 lots, named neighbourhoods, landmarks). You can walk anywhere inside it. Shortcuts move you instantly: the big 2D map (canvas overlay from the minimap) places the walker at the tapped spot, and "go to work" from the Earn tab places you at the mill, pond, field, hill or cave. Shortcuts are blocked while carrying an errand bundle, so errands must be walked. Interiors (own room, café) are separate "room" views.
- **Zoom limits differ by mode:** walking 5–60 (only the character's surroundings); map view 26 up to `max(900, village radius × 2.6)`, so pinching out in map view shows the whole village in 3D. The 2D big map (from the minimap) is a second way to see everything.
- **Loading:** map cells (`/api/cell/N`) load as the camera or walker moves; full house models load only nearby.

---

## 8. Ways in, moving in, and the nudges (from the client bundle, 2026-12-08)

### 8.1 Ways to reach the site
| Path | How it works |
|---|---|
| Instagram account `@hanchae.maeul` | Profile link; posts drive daily play: commenting "대접: 국밥" on a post is how you join the daily monster guess. A house is pre-built for every follower; a comment or DM puts your name on it |
| Instagram DM bot | DM "입주" → a personal entry link (followers only). Other DM commands: 직업, 띠, 대접, 건의, 이야기, 닉네임, 그만 (stop messages), 삭제 (delete my data). DM again to get a link on another device |
| Shared links | `?lot=N` opens a neighbour's house; `?invite=CODE` live-together invite; `?statue=N` a gold statue; `?home` from the DM link; `?x=&z=&yaw=&d=` a camera position; `?sponsor=back` after payment |
| Friend invite message | Ready-made text: "Let's live together in Hanchae Maeul! Follow …, move in by DM, then enter invite code …" (up to 4 housemates) |
| Direct visit | Entry card (below) |
| Native app shell | `globalThis.HanchaeApp` bridge; Apple sign-in only inside the app |
| In-app browsers | Detects Instagram/Facebook/KakaoTalk browsers, warns they forget the login, offers "open in external browser" and Android `intent://` links to the Instagram app |

### 8.2 Moving in (three routes)
1. **Kakao or Google** ("지금 바로 입주하기"): one tap, house created at once, **no Instagram follow needed**.
2. **Instagram code:** "입주 코드 받기" → copy the code → "copy and open DM" sends it to the account → the page polls `/api/login/poll` and opens your house by itself. If you do not follow yet, the screen says so and shows a "open Instagram" button; the house deed comes after following. Warning: never send a code someone else gave you.
3. **Trial move-in** (preview mode only): a temporary house, records deleted after 3 days.
- After moving in: toast "〇〇님, 입주를 축하합니다", camera flies to your house, the home sheet opens, then a short guide (card steps) runs once. Social logins can be linked to the Instagram house later (prompted for 14 days).
- **Unfollowing empties the house**; re-follow and comment to return to the same lot with savings kept (move-in bonus not paid again).

### 8.3 Nudges toward moving in
- **Entry card (first screen):** hook headline; today's visiting monster with countdown and "+N nyang" reward; "this week's top earner" button; big numbers (lots, nameplates, era); "find my house by Instagram ID" search; two buttons — "look around the village" and **"move into my house" (focused by default)**.
- **A house already waits for you:** lots = followers; empty lots are visible in the 3D village, so you are claiming, not creating.
- **Every feature shows what you are missing:** at each work spot "move in to earn here by pounding/fishing/…"; locked buttons read "move in and vote / donate / treat / join the savings club / sponsor"; "move in and you appear on the rankings / on neighbours' screens"; "move in and you get a worker who fills your barn while you are away"; "move in for daily to-dos and attendance nyang". About 90 different move-in messages.
- **Group rewards for growth:** every 500 new followers, every resident gets 50 nyang (HUD ring shows followers left) — residents benefit from bringing friends.
- **Status for early comers:** "founding resident" title per era (pit-house founder, thatch founder …), first-house list, numbered houses.
- **Public welcome:** the next day's broadcast names new residents.
- **Small anti-abuse waits:** gifts and nyang transfers unlock 3 days after moving in.

### 8.4 Notes for us
- Their funnel is Instagram-first: follow → comment/DM → house. Daily play (monster treat) happens in Instagram comments, which feeds the account's reach. We have no social channel in the loop.
- They show the whole village to guests and lock actions with "move in to …" labels everywhere; our first-visit flow (M28) is similar in spirit but has fewer visible "what you'd get" cues.
- One-tap social login with no follow requirement was added next to the Instagram route — a sign the DM route alone lost people.

### 7.7 House interiors (own and neighbours')
- Every house has a 3D interior ("집 안"). Enter from the house card ("집 안 들어가기" / "놀러 가기") or by walking to the door and pressing "들어가기"; walk out through the door on the right to return to the village. The village renderer pauses while inside.
- **Neighbours' interiors are open to visit:** "〇〇네 집 안입니다"; the owner's avatar (clothes, pet) stands inside; visits are counted (today / total) and shown on the house card; visiting guestbooks gives "visit stamps" (5 houses → nyang).
- Own interior: furniture shop (tiers: starter, household, show-off, limited serial items), wallpaper and floor, drag to place and rotate, storage; room 8×6 tiles growing in 6 steps with the house stage; up to 40 placed / 160 owned items; sit and lie down; take a room photo. Decoration value (furniture + wall/floor) has its own ranking ("집 안 자랑").
- Rules: you cannot jump in while carrying an errand bundle (walk to the door) or while seated at the café; leaving the door spot closes the interior. Your position inside is still sampled for the walk feed (every 1 s).
