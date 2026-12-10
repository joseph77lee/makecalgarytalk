# Requirements — MakeCalgaryTalk (makecalgarytalk.com)

| Item | Value |
|---|---|
| Document version | v2.2 |
| First written | 2026-11-16 |
| Last updated | 2026-12-10 |
| Status | v2 redesign baseline; launch version v1.0 in development |

**How this document changes:** follow `CLAUDE.md` (changelog entry at the top of `changelog/requirement.md` first, with the previous text, then edit the body and bump the version). The full v1 text (v1.65) is kept verbatim in `changelog/requirement-v1.65.md` and at git tag `v1-final`.

**Tags.** Every feature carries one tag:
- **[v1.0]** — part of the launch version. The site opens to the public only when all [v1.0] items are finished.
- **[Update]** — added after launch as an update.

Companion documents (Korean, live docs; this file wins on any conflict):
- Operations plan: https://claude.ai/artifact/UdjYo2nsu4GCfuUGxR3ogW
- Era build map: https://claude.ai/artifact/F4YbbauN4eRiyJUFfizip5
- Low-poly first-screen prototype: https://claude.ai/artifact/Jz8955E3kweedCxxBngAwY (source: `docs/references/fort-era.html`)

---

## 1. Product in one paragraph

MakeCalgaryTalk is a mobile-first website where real Calgary residents share neighbourhood news, answer a daily local question, and trade safely with verified neighbours. Every post and reaction is visualised as growth on a shared low-poly map of Calgary: a resident's own house grows, their community grows from a flag in the settlement around the fort into an independent village at its real place in the city, and the whole city advances through historical eras. The site itself is the game; there is no separate game name.

## 2. Core principles (do not break)

1. **Talk is the engine, the city is the dashboard.** All growth (Materials, house levels, community stages, construction) comes only from Talk and reactions. No exceptions: mini interactions such as Hold the Wall and polls give badges or decorations only, never Materials.
2. **Talk is read through the map.** The first screen is the map. All posts form one stream; buildings are windows onto it (Fort Calgary shows everything, a community's hall shows that community's posts). Writing never requires choosing a place (§7).
3. **Recognition over volume.** Rewards weight reactions from others, with daily caps, so useful posts beat spam.
4. **Money cannot buy a voice.** Paid items are cosmetic, support, or (later) clearly labelled business exposure. Materials, votes and roles are never sold. No selling personal or location data.
5. **Low barrier.** A house appears within 30 seconds of sign-up. Location verification is optional, never an entry gate.
6. **The server is the referee.** Every game rule is validated on the server; the client only shows results (§19.3).
7. **Keep server cost low.** Static hosting, compute-on-read, snapshots, one shared weather fetch for everyone, no WebSockets in v1.0 (§19.4).

## 3. Three layers that grow together

| Layer | What grows | Driven by |
| --- | --- | --- |
| Me | My house (tent → community landmark house) | My Talk and the reactions I give and receive |
| Community | Flag → alley → independent village → town | Active residents of that community |
| Calgary | Era (Fort Era → Future City) | Total residents |

Every Material earned counts for all three layers at once.

## 4. Visual direction

### 4.1 Style [v1.0]
- Low-poly, flat-shaded, vertex colours, one palette per season, real-world 1 m scale. Season and snow are each a single dial applied to every model (terrain, trees, roofs).
- Reference: `docs/references/fort-era.html` (mood, palette, weather, UI layout). Port rules in §19.7.
- **Models:** generic models (trees, rocks, fences, farm and village props, people parts) come from **Polyfork free-plan** low-poly kits; landmarks (the fort, station, sandstone city hall, …) are **custom-made** for distinctiveness and are "inspired by", not exact replicas. Pipeline and licence rules in §19.6.
- **Tone mapping and exposure are set once for the whole scene** so Polyfork models and code-built shapes look like one set (Polyfork models come out about a third darker under ACES tone mapping at exposure 1). Check side by side before adding a new model source.

### 4.2 Camera and zoom [v1.0]
- Oblique aerial perspective with **free rotation** around the view centre (tilt stays fixed); a **compass** shows north, east, south and west and turns the view back to north when tapped. Drag to pan, pinch/scroll to zoom, clamped pan bounds.
- The default zoom is close enough that people (about 1.6 m) can be tapped on a phone.
- Three zoom levels (LOD):

| Zoom | Shows | Animation |
| --- | --- | --- |
| City (aerial) | Rivers, terrain, building masses, community names and flags | Water, clouds, weather only |
| Community | Individual buildings, notice boards, village hall | + flags |
| Alley (max zoom) | House details, mailbox, footprints, walking NPCs, chimney smoke | + NPCs, smoke, animals |

- Name labels are HTML overlays and never sit under the top panel or the bottom navigation.

### 4.3 Life on the map
- **No player avatar.** Life comes from non-controllable NPCs, horses, smoke and flags. Tapping a landmark, house or NPC opens a bottom sheet or a reaction. [v1.0]
- **Seasons** (spring, summer, autumn, winter), **weather** (clear, cloudy, rain, snow, fog, storm with lightning, chinook) and **time of day** (day, sunset, night with lit windows, lamps and campfire glow). Winter: snow on ground and roofs, the river freezes; chinook partly melts snow and adds the western cloud arch. Winter deciduous trees show trunk and branches, not grey blobs. All values come from the server (§15). [v1.0]
- **Cinematic layer** (photoreal AI images and video at the same camera angle for the landing hero, era cutscenes, Era Museum and Reels; zooming from the photoreal aerial shot into the low-poly map) [Update]. v1.0 era cutscenes are made from the low-poly scene itself (§5.3).

### 4.4 Performance [v1.0]
- Instancing for repeated models (trees, palisade logs, tents); lower shadow resolution on phones; device pixel ratio ≤ 2.
- Rain, snow and water waves run in **GPU shaders**, not per-frame JavaScript loops.
- NPCs and smoke animate only at alley zoom; cap simultaneous animated NPCs (about 30 on phones, 60 on desktop).
- Fall back to pre-rendered sprites for far houses if thousands of houses become slow.
- Phone performance check (§20.2) is a launch requirement.

## 4a. NPCs (residents of the map)

NPCs make the map feel alive and give people something to watch and play with. They never replace Talk, never give Materials, and never represent or impersonate a real resident.

**Variety** [v1.0 for the Fort and Railway eras; later eras' jobs Update]
- All ages and genders: children, teens, adults, elders; varied body proportions, skin tones, hair, hats.
- Clothing follows **era** and **season** (winter coats and toques, summer shirts, rain umbrellas).
- Every NPC has a **job** with a work spot and a work animation. Fort Era jobs (all in v1.0): NWMP officer (red serge), blacksmith, carpenter, trader/storekeeper, cook, laundress, farmer, schoolteacher, doctor, mail rider, fisher, kids playing, elder on a bench; plus dogs and horses. Railway Era adds station master, porter, telegraph operator, shopkeeper. Later eras swap in era jobs [Update].
- Depict people respectfully, no stereotypes or costume clichés. Indigenous people, if shown, appear as everyday community members, never as props or enemies.
- **Density follows activity:** the number of NPCs near a community's area scales with its active residents.

**Movement and behaviour** (simple state machine per NPC) [v1.0]
- Walk along roads and paths with a proper walk cycle: leg and arm swing, slight head bob and body sway; kids run, elders walk slowly (some with a cane), dogs trot and follow owners.
- Daily schedule by Calgary time of day (from the server): morning to work, midday work and errands, evening home, night mostly indoors (a few lantern carriers).
- Work animations at job spots: hammering at the anvil, chopping wood, sweeping, carrying sacks, fishing, feeding horses, hanging laundry.
- Social idles: two NPCs stop and chat with small emote bubbles; sit on benches; kids chase each other.
- Weather reactions: rain → umbrellas and hurrying; snow → kids build snowmen and throw snowballs; chinook → hats blow off, coats come off; storm → everyone heads indoors.
- Festival behaviour (December festival in v1.0): lights, carolling group, snowman building. Parades and fireworks [Update].
- Animals: horses graze and swish tails, chickens peck, dogs wag tails.

**Tap actions** [v1.0]
- **Tap an NPC:** it stops, turns toward the camera, reacts (wave, jump, bow, tip hat, laugh) with an emote bubble (!, ♥, ♪), then says one short line: local trivia ("The fort was built here in 1875"), a seasonal line, or a gentle hint toward Talk ("The crier has a new question today"). Lines rotate so repeat taps stay fun. Lines come from a reviewed list; historical lines are checked against official sources.
- **NPC journal:** each job met is recorded; meeting every job of an era gives a cosmetic badge ("Met everyone in the fort"). No Materials.
- **Tap other things:** house → door opens and chimney puffs; tree → leaves shake (snow falls off in winter); horse → head toss; dog → wag and bark bubble; flag → stronger wave; water → ripple; notice board → opens that board's posts.
- Optional short vibration on Android (`navigator.vibrate`); sound off by default.

**Tech** [v1.0]
- Procedural animation in code (rotate limb pivots with sine curves) for most NPCs. Rigged GLB + AnimationMixer only for a few hero NPCs.
- NPC behaviour runs on the client only and is never sent to the server.
- Tap detection by raycasting with an enlarged invisible hit box.

## 5. Eras (city progression)

### 5.1 Era table

City eras unlock by **total registered residents** (never goes backward). Thresholds are starting values; tune after launch. Build only one era ahead of the current one; show the next era as a silhouette with a progress bar.

| # | Era | Real years | Unlock (total residents) | Landmark buildings | Site feature unlocked | Tag |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | Prologue: Mohkinstsis | before 1875 | first visit | Bow/Elbow confluence landscape | Tutorial, choose community | [v1.0] |
| 1 | Fort Era | 1875–1882 | start | Log fort, tents, cabins | My house, the Fort Calgary board, the notice board | [v1.0] |
| 2 | Railway & Town | 1883–1893 | **50** (teaser from 30) | Station, general store, post office | Celebration of the marketplace + location verification (§13) | [v1.0] |
| 3 | Sandstone City | 1894–1911 | 300 | Sandstone city hall, bank, school | City hall takes over the central board from Fort Calgary, verified-resident crest visuals, weekly role elections | [Update] |
| 4 | Stampede & First Oil | 1912–1946 | 1,000 | Rodeo grounds, derricks, streetcar | Community events calendar, summer festival | [Update] |
| 5 | Oil Capital | 1947–1979 | 3,000 | Office towers, observation tower, suburbs | Local business buildings | [Update] |
| 6 | Olympic City | 1980–1999 | 7,000 | LRT, arena, ski jump | Monthly community league | [Update] |
| 7 | Modern Skyline | 2000–2025 | 15,000 | Pedestrian bridge, library, towers | Help & share board | [Update] |
| 8 | Future City | 2026+ | 30,000 | Chosen by resident vote | Resident-proposed features | [Update] |

In v1.0, eras 3+ exist only as the next-era silhouette and progress bar ("Sandstone City at 300 residents"). If total residents reach 300 before the Sandstone update ships, the bar shows "coming soon" and nothing breaks.

### 5.2 Story rules
- The Prologue introduces the land respectfully (Blackfoot name Mohkinstsis; Blackfoot Confederacy, Tsuut'ina, Stoney Nakoda). Indigenous history is never used as enemies or obstacles. [v1.0]
- The 1886 fire and the 2013 flood are real disasters: present them as "we rebuilt together" events, not raids. [Update]
- Verify historical dates and facts against official sources (Fort Calgary, City of Calgary, Glenbow) before publishing. [v1.0]
- Festival themes (fantasy week, medieval fair) are time-limited skins clearly named as festivals, never mixed into the historical line. [Update]

### 5.3 Era transitions
- Transition event: countdown on the Fort Calgary board and the map's top card, a cutscene built from the low-poly scene (camera move, construction, the first train arriving), a shareable Reel-friendly clip, fireworks. [v1.0 for Fort → Railway]
- **Original resident badge** ("Original resident of the Fort Era") for everyone who joined during that era. [v1.0]
- **Era Museum:** a snapshot of the whole city saved at each transition, viewable later. [v1.0]
- Era slider on the map; new-resident personal journey (tent fast-forwards through eras in onboarding). [Update]

## 6. Accounts and user journey

### 6.1 Accounts [v1.0]
- Sign-in: the existing **email link** flow and **Google** (Supabase Auth). Reading the map and its boards needs no account; writing, reacting and owning a house need one.
- Ages **13+** to join. **18+** (self-declared checkbox, recorded) for the marketplace and for payments.
- Account settings: display name, community, notification toggles, linked sign-in methods, delete account (§18).

### 6.2 Journey
1. **Arrive** via Instagram Reels, community Facebook groups, or invite links (invite links preselect the inviter's community). [v1.0]
2. **Browse without login:** the map; tapping a building opens its board; show "N residents of <community> are talking". [v1.0]
3. **Sign up and choose community.** A tent with the user's name appears in that community's area of the settlement around the fort. [v1.0]
4. **First Talk:** the Town Crier asks "What's your favourite spot in your neighbourhood?" Answering turns the tent into a cabin with a name plate and community flag. Unanswered tents stay, faded, as a return hook. [v1.0]
5. **First week:** daily question, reading and reacting, browsing the market. Numbers are tuned so the house visibly grows on day 3 (Lv3) and again around day 7. [v1.0]
6. **Verified resident** (once the marketplace switch is on, §13): location checks on 3 different Calgary days within 7 days, inside the community. Unlocks selling, longer notices, Lv7. Optional. [v1.0]
7. **Regular:** leads their community toward independence; role candidate from era 3 [Update].
8. **Supporter:** the first self-purchase offer appears only after 2 weeks and house Lv3. [v1.0]

Community change: allowed once per 90 days; house level carries over. [v1.0]

## 7. Talk on the map

All posts form **one stream**. Buildings on the map are **windows** onto it: tapping a building opens its board as a sheet over the map. Writing never requires choosing a place, so nothing is posted in the wrong place and early activity is not split.

### 7.1 First screen and navigation [v1.0]
- **The first screen is the map** (settlement, or my village once independent) with one compact top card: era progress, today's Town Crier question and the ticker (§14).
- Buildings with new posts show a **badge** (number of new posts since my last visit) and a short **speech bubble** with the latest post's first line, so looking at the map shows what is new.
- Bottom navigation:
  - **Map**: the whole map with the main places marked (Fort Calgary, my hall, the notice board, the market once it exists, my house); tapping one flies the map there.
  - **Write (+)**: the write sheet (§7.4).
  - **Market**: shown only once the marketplace exists (§13).
  - **Home**: flies the map to my house; tapping the house opens my house (profile, Materials, settings).
- **Places list** (accessibility and fallback): every place with a board as a plain list, for screen readers and when 3D is slow or fails. It opens the same boards; it is not a feed.
- **Links** (shared posts, notifications) open the map at the post's place with its board and the post open.

### 7.2 Posts [v1.0]
- **Category** (one per post): **General** (default: news, information, chat, greetings), **Question** (asking and recommendations), **Event** (something with a date). Market posts are written only in the market (§13).
- Each post carries the author's community automatically (shown as a tag).
- **Popular**: a post with 5 or more Helpful is marked Popular and Popular posts of the last days lead the Fort Calgary board.
- Reactions in v1.0: **Helpful**, comments, report.
- Public post times are shown at **day level only** ("Today", "Yesterday", "Dec 3"), never as clock times (§18).

### 7.3 Places (windows onto the stream)

| Place on the map | Board shows | Appears | Tag |
| --- | --- | --- | --- |
| **Fort Calgary** (the central building; the city hall from Sandstone City) | Every post. Category chips (All / General / Question / Event) and scope chips (All Calgary / My community); Popular posts first | From the start | [v1.0] |
| **Small hall** (in the community's area of the settlement) | Posts by residents of that community | Automatically at the alley stage (5 active residents) | [v1.0] |
| **Village hall** (independent village) | The same window, moved with the village | At independence (the small hall becomes the village hall) | [v1.0] |
| **Market** | Market posts (§13) | When the marketplace opens | [v1.0] |
| **Notice board** (in the square) | Operator notices only | From the start | [v1.0] |
| **My house** | Status line (~50 chars), guestbook, "my Talk" (auto-collected posts) | At sign-up | [v1.0] |
| **Group building** | Posts written in that group (§7.5) | When a proposal is approved | [Update] |

- Neighbouring communities' talk is read in Fort Calgary (by their tags) or by visiting their halls on the map.

### 7.4 Writing [v1.0]
1. **Write (+)** opens the write sheet. Its top line says who will read the post: "Everyone in Calgary can read this" (plus "It also shows in <community> hall" once my community has a hall).
2. Category chips (General selected) and the text.
3. After posting, the map flies to Fort Calgary (or my hall) and its board opens with the new post highlighted.
4. "Write" inside a hall board is the same post (the community is added automatically). Market posts are written from the market.
5. [Update] Once I have joined group buildings, the sheet first asks "Where?": **Everyone (Fort Calgary)** or one of my groups, each with who reads it, chosen every time (no silent default).

### 7.5 Group buildings (sub-boards) [Update]
Places for shared interests, built only when residents ask for them (e.g. "Calgary Hikers", "Korean Community Hall").
1. **Propose**: a resident with house Lv3+ (or verified) proposes a name, a one-line description and a building look.
2. **Support**: 10 residents (house Lv2+) support it within 14 days; meanwhile a silhouette stands in the group quarter around the square.
3. **Operator approval**: no hate, political campaigning or impersonation; groups for an ethnic, cultural or faith community are allowed when they serve their members and are reviewed with care (rules in the Terms of Use).
4. **Built**: the building appears in the group quarter; the Town Crier announces it.
5. Residents join or leave; only members write there; everyone can read. Posts with 5+ Helpful also show on the Fort Calgary board as "From <group>".
6. **Dormant**: no posts for 60 days → vines on the building; 120 days → closed (posts kept read-only).
- v1.0 prepares the data: every post has an optional group (none = the main stream).

### 7.6 Daily question by stage [v1.0]

| My community's stage | Where my community's posts show | Daily question |
| --- | --- | --- |
| Flag (< 5 active) | Fort Calgary (tagged) | One Calgary-wide question |
| Alley (5 active) | Fort Calgary and the new small hall | Per-community question starts |
| Independent village (25 active) | Fort Calgary and the village hall | Per-community question |

## 8. Daily, weekly and seasonal loops

| Cycle | Residents do | Site does | Tag |
| --- | --- | --- | --- |
| Daily | Answer the Town Crier's question, react to news, check the market | Answers raise the day's construction; Hold the Wall on weather days | [v1.0] |
| Weekly | Propose and vote on the next building; one-line polls | Sunday night (Calgary) vote closes; Monday construction starts | [v1.0] |
| Weekly | Village meeting on one local issue, role vote | Roles announced, meeting result banner | [Update] |
| Monthly | Community-vs-community league | Medal and decoration for the top community | [Update] |
| Season | Fill the era goal together; December festival | Era cutscene, city remodel, original-resident badges | [v1.0] |

### 8.1 Daily question [v1.0]
- One per Calgary day, scheduled by the operator in the admin screen.
- Answer streaks show as **lanterns** in front of the house.
- Answers accumulate per community as "Resident picks" (ranked by Helpful, shown again when the topic returns; residents can comment on old answers).
- Answers that include a public place appear as small **signposts** on the community map (place name only; never home addresses).
- Sponsored daily questions [Update] must be labelled **"Sponsored"**.

### 8.2 Weekday fixed content [Update]
Auto-assembled from resident Talk (Mon growth, Tue recommended places, Wed popular market items, Thu building proposals open, Fri weekend events, Sat shared-goal progress, Sun vote results).

## 9. House progression [v1.0]

House **level** comes from my cumulative Materials; house **style** follows the city's era (Lv5 is a log two-storey in the Fort Era and a frame two-storey in the Railway Era).

| Lv | House | Requirement (cumulative Materials) | Unlocks |
| --- | --- | --- | --- |
| 1 | Tent | Sign up | Name shown |
| 2 | Cabin | First Talk | Name plate, community flag |
| 3 | Small house | **30** | House colour; can propose a group building [Update] |
| 4 | House with yard | 150 | 1 yard decoration slot |
| 5 | Two-storey house | 400 | Customise house visit page |
| 6 | Large house | 1,000 | 3 yard slots, name your house |
| 7 | Manor | 2,500 + verified | Crest flag, manor decorations |
| 8 | Community landmark house | 5,000 + (v1.0) top contributor of a completed community building / (Update) held a role once | Shown large on the community map |

- **Placement:** each house sits in its community's area (§10.2) at a spot **derived deterministically from the resident ID**, so it is in the same place on every load and every device.
- Tapping a house shows recent Talk, badges, and trade record (trust signal for the market); role history [Update].
- **Decorations:** earned (badges, Hold the Wall, NPC journal, construction contribution) in v1.0; paid skins in supporter packs (§17). Paid items never change level.
- **Dormant houses:** after 30 days with no Talk, vines grow on the house (visual only, no loss). One Talk removes them.

## 10. Community progression

### 10.1 Stages [v1.0 unless tagged]

Communities are the real City of Calgary communities. They are not pre-placed; they appear as residents arrive. Counts use **active residents** (Talked in the last 30 Calgary days).

| Stage | Requirement | Look | Unlocks |
| --- | --- | --- | --- |
| Flag | 1 resident | Community flag on houses in the settlement | Per-community resident count |
| Alley | 5 active | Community sign, alley and a small hall in the settlement | The small hall (window onto the community's posts, §7.3), per-community daily question |
| Independent village | 25 active, incl. 5 verified (the verified part applies only once verification is open, §13) | Own village at the community's real direction from the fort, with hall and square | Persona building vote, village construction |
| Growing village | 60 active | Buildings chosen by vote | Village market area, event square |
| Town | 150 active | Village expands to town scale | Local business slots [Update] |

### 10.2 Settlement around the fort [v1.0]
- Before independence, every community has its **own area in the settlement around the fort** (not inside the palisade). Areas are allocated around the fort on the side facing the community's real direction from downtown, so neighbours sit near each other.
- **Independence move:** the village moves out to its real direction and rough distance from the fort on the city map (e.g. Mahogany to the southeast, Silverado to the southwest). Houses keep their deterministic spots relative to the new village.
- Area size grows with the community's houses; layout rules (spacing, paths to the fort gate) are deterministic so the same data always gives the same map.

### 10.3 Community rules [v1.0]
- Show "<community> independence: 7 to go" in the community's hall (or next to its tag in Fort Calgary) and inside invite links.
- **Persona building:** an independent village votes on a building that represents it (e.g. a lakeside beach house), from the catalogue.
- **Union village:** small neighbouring communities can share a village with shared goals (union hall construction, representative building vote, joint posts, recruiting toward independence). Each community leaves when it reaches its own threshold.
- **Construction progress:** each community building has a Materials goal; progress = Materials earned by that community's active residents since construction started (computed on read from the action log).
- Community identity (intro line, keywords) emerges from Resident picks and votes, not set by the operator.

### 10.4 Counting rules [v1.0]

| Target | Counted by |
| --- | --- |
| Era transitions | Total registered residents (keeps invite motivation; never decreases) |
| Alley / independence / union exit | Active residents (Talk in the last 30 Calgary days) |
| Construction progress | Active residents' Materials |

## 11. Reward economy (Materials) [v1.0]

Materials come only from Talk and reactions. Each Material counts for me, my community and Calgary. Numbers are starting values. All caps reset at Calgary midnight and are enforced on the server.

| Action | Materials | Daily cap |
| --- | --- | --- |
| Answer the daily question | 5 | 1 |
| Community news post | 3 | 3 posts |
| "Helpful" received on my post | 1 per reaction | 30 |
| Give "Helpful" to another resident's post | 1 | 5 (once per author per day) |
| Comment | 1 | 10 |
| Market post | 3 | 2 posts |
| Completed trade + both reviews | 10 | 3 |
| Community event post | 5 | 1 post |
| Guestbook entry (both writer and owner) | 1 | 5 (once per person per day) |
| Invited friend writes first Talk | 20 | 10 per month |

Hold the Wall, one-line polls, NPC taps and the hidden cat give **no Materials** (badges/decorations only).

Anti-abuse:
- Posts and comments under 20 characters earn nothing.
- Reactions on your own post, or from the same device or IP hash, do not count.
- Reactions from accounts younger than 24 hours do not count toward rewards.
- Giving rewards count only on posts of 20+ characters and only **once per author per day**.
- Materials from posts removed after reports are revoked.
- Materials cannot be bought, sold or transferred.

Show **personal contribution** next to the era bar: "This era: 12 Talks, 2 residents invited".

## 12. Moderation, governance and votes

### 12.1 Moderation [v1.0]
- **Auto-hide:** a post is hidden when 3 different qualified residents report it. Qualified = house **Lv3+ and account 7+ days old**, or a verified resident. The operator reviews hidden posts daily and restores or removes them.
- Operator actions: hide, remove, warn, suspend, ban (admin screen, §20.1). Removed posts revoke their Materials.
- Banned: personal information, hate, harassment, election campaigning or party promotion, spam ads, prohibited market items (weapons, drugs, alcohol, tobacco/cannabis, animals, recalled items, etc.).
- AI pre-flagging of risky posts [Update].

### 12.2 Votes [v1.0]
- **Weekly building vote:** settlement-wide for the next fort building while my community is not independent; per village once independent. Options come only from a **pre-made catalogue**. Closes Sunday night (Calgary), construction starts Monday.
- **Live tally** with closing time, refreshed from snapshots (no WebSockets).
- **One-line polls:** quick questions on the Fort Calgary board; no rewards.
- One vote per account per vote; validated on the server.

### 12.3 Roles [Update, from era 3]
Town Crier, Merchant guild master, Reeve, Mayor (weekly/monthly, pins and decorations only, never the power to delete others' posts).

## 13. Safe neighbour marketplace and location verification

### 13.1 Opening [v1.0]
- Controlled by an **operator switch**. Default: it opens automatically when total residents reach **50**, together with the Railway Era cutscene, and is celebrated on the Fort Calgary board. The operator can open it earlier.
- While off: the Market tab is hidden, the market lot on the map shows a silhouette with a teaser, and location verification is hidden. When it opens, the market building and the Market tab appear.

### 13.2 Location verification [v1.0]
- Verified resident = location checks from inside the community on **3 different Calgary days within 7 days**.
- Browser Geolocation → Edge Function point-in-polygon (PostGIS) against City of Calgary community boundaries. **Coordinates are discarded after the check; only the community ID and the day are stored.**

### 13.3 Marketplace rules [v1.0]
- **18+ only** (§6.1).
- **Only verified residents can sell.** Before verification: free giveaways and "looking for" posts only.
- Categories: sell, free/giveaway, swap, looking for.
- Default scope: my community + neighbouring communities; search can widen to all of Calgary.
- **Appointment confirm + no-show record:** trade time confirmed on the site; email reminders the day before and 1 hour before; no-show reports affect a trust score.
- **Safe exchange spots** on the map (public places; prioritise official safe exchange zones if Calgary has them).
- **Scam pattern warnings** (prepayment requests, overpay-and-refund requests) shown automatically.
- The seller's stall on the map gets decorations with completed trades.
- Mutual reviews only after both sides confirm completion.
- Terms state the site is not a party to trades.
- Market boost (paid) [Update].

## 14. Social features and return hooks

- **Guestbook** [v1.0]: public entries on a friend's house, mailbox icon + email notification on new entries; owners can delete entries and block people. Private 1:1 messages [Update].
- **Footprints** [v1.0]: the number of visitors to my house **per day** (count only, no names, no times).
- **Housewarming** [v1.0]: a banner for one day after a level-up; congratulation entries hang a wreath.
- **Decoration gifts** [v1.0]: give an earned decoration to a friend's house; only after a relationship exists (guestbook exchange or completed trade). Paid gifts [Update].
- **Neighbour favourites** [v1.0]: favourite residents' posts float to the top of boards, and their houses are marked on the map.
- **Return summary card** [v1.0]: after an absence, one card shows new buildings, visitor counts, reactions on my posts, open votes, new market items.
- **"The town moved while you were away"** [v1.0]: e.g. "Village hall 72% complete, +14% since yesterday" (from real Talk only).
- **Hold the Wall** [v1.0]: on severe-weather days (blizzard, hail, storm) a 10-second "Hold the Wall" button; the defence is the number of participants; reward is a badge/decoration only.
- **Email notifications** [v1.0]: new guestbook entry, trade appointment reminders. Each type can be turned off; max 3 per day. Web push [Update]; weekly digest email [Update].
- **Ticker** [v1.0] (in the map's top card): current Calgary weather and temperature, residents who visited today (count), residents left until the next era.
- **Shareable era card** [v1.0]: auto-generated image "Calgary: 23 residents until the Railway Era" with my invite link; OG previews for shared links.
- **PWA** [v1.0]: "Add to Home Screen" with a one-time prompt after sign-up.

## 15. Server time, seasons and real Calgary weather [v1.0]

### 15.1 Time and season from the server
- The server computes and sends: today's `calgary_day`, the next Calgary midnight instant, the **season**, and today's **sunrise and sunset** instants for Calgary. The client derives day/sunset/night only by comparing the current instant with these server-sent instants. The client never computes Calgary dates or time zones (and never uses `new Date().getMonth()` for the season).
- Day boundary: America/Edmonton midnight (`common.calgary_day()`), see §19.3.

### 15.2 Weather sync
- **Source:** Environment and Climate Change Canada (MSC GeoMet / Datamart open data). Free and anonymous; attribution required. Do **not** use the Open-Meteo free tier (non-commercial only).
- **Architecture:** a scheduled Supabase Edge Function (every 30–60 min) fetches Calgary current conditions, maps them to one of the 7 weather states, and stores one row. Clients read that row (with the time/season values above). About 24–48 external calls per day.

| ECCC condition | Map weather |
| --- | --- |
| Sunny, Clear, Mainly clear | clear |
| Cloudy, Mostly cloudy, Overcast | cloudy |
| Rain, Showers, Drizzle | rain |
| Snow, Flurries, Blowing snow | snow |
| Fog, Mist, Haze, Smoke | fog |
| Thunderstorm | storm |

- **Chinook rule (draft, tune with real data):** Dec–Feb, temperature rises 10 °C+ within 12 h, westerly wind.
- Snow cover accumulates with real snow and melts after warm days (server state).
- Fallback: keep the last weather on failure; after 3 h stale, revert to the season default.
- Show "Weather data: Environment and Climate Change Canada" on screen and on the credits page.
- Tie to Talk: first-snow crier question ("How are the roads in your neighbourhood right now?"), Hold the Wall on blizzard/hail days, chinook line in the ticker ("Calgary now · -8°C · Light snow").

## 16. Festivals and things to discover

- **December festival** [v1.0]: lights, snowmen, carolling NPCs.
- Stampede bunting and parade, era-transition fireworks beyond Railway [Update].
- **Hidden cat in the alleys** [v1.0]: find it for a badge.
- Community time capsules, wandering pedlar NPC, one new prop in the square each day [Update].

## 17. Monetisation

| Item | For | Price (starting) | Tag | Notes |
| --- | --- | --- | --- | --- |
| Support the site | Residents | One-time from $3; monthly $3 / $5 | [v1.0] | Name on the Supporters' Monument (opt-in); monthly supporters get a badge and lantern; no game advantage; public "server costs N% covered this month" bar |
| Supporter pack | Residents | $4.99 / $9.99 / $19.99 one-time | [v1.0] | House skin, yard decoration, "Pioneer supporter" badge |
| Era-limited skin | Residents | $2.99–$4.99 | [Update] | Sold only during that era |
| Paid decoration gift | Residents | $1.99–$4.99 | [Update] | Only after a relationship exists |
| Festival theme skin | Residents | $2.99–$4.99 | [Update] | |
| Market boost | Sellers | $1–$3 per day | [Update] | Verified only; max 2 boosted posts per screen |
| Custom house | Residents | $29.99 | [Update] | Operator-made, monthly cap |
| Local business building | Local shops | $19–$49 / month | [Update] | Shop building, news/discount posts; labelled; no big chains |
| Sponsors (daily question, era transition, league prizes) | Local businesses | Varies | [Update] | Always labelled **"Sponsored"** |
| Display ads | Ad network | Per impression | Last resort | Labelled "Ad"; max 1 per 15 board items |

- Payments [v1.0]: **Stripe Checkout** (one-time and subscriptions) with **Stripe Tax** for GST; webhook → Edge Function records the purchase (idempotent by Stripe event ID). 18+ only. Refund and cancellation terms in the Terms of Use.
- Never sold: Materials, votes, roles, personal or location data.
- Trademarks: no official names or logos (e.g. "Calgary Stampede") in paid items or event names; use generic terms.

## 18. Privacy and legal [v1.0]

- **Law:** PIPEDA (Canadian standard) and CASL for email. Terms of Use and Privacy Policy pages before launch; professional review once revenue starts.
- **Location:** never store coordinates; the server checks the community boundary and keeps only the community ID and the day. Never collect home addresses.
- **Activity times:** public data shows days only (posts, footprints, visits, streaks). Footprints are a daily count without names.
- **IP addresses:** stored only as a salted hash, used for abuse checks, **deleted after 30 days**.
- **Ages:** 13+ to join; 18+ for marketplace and payments (self-declared, recorded with the time and wording version).
- **Email:** sign-in email is used only for sign-in and service notifications the user can turn off; any newsletter or digest needs separate explicit opt-in (consent time and wording version recorded).
- **Account deletion:** self-serve in account settings. Personal data, posts, comments, guestbook entries, house and decorations are deleted within 30 days. Counts that never go backward (era totals, completed buildings) keep their numbers without any link to the person. Purchase records needed for tax are kept for the legally required period (Canada: 6 years) with minimal data. Market reviews written about others are removed with the author.
- **Data location:** Supabase Canada Central region.
- Contact: hello@makecalgarytalk.com. Pages: `/terms`, `/privacy`, `/credits`.
- Data credits: City of Calgary Open Data (Open Government Licence – City of Calgary), OpenStreetMap (ODbL), ECCC weather.
- Operator may remove inappropriate content (Terms).

## 19. Technical requirements

### 19.1 Stack
All TypeScript (+ SQL), serverless. No always-on backend server.

| Need | Tool |
| --- | --- |
| UI | React + Vite + TypeScript + Tailwind |
| 3D map | react-three-fiber + drei (Instances for repeated models, Html for labels). Prototype is plain three.js and is ported (§19.7) |
| Client state (zoom, selection, UI) | Zustand |
| Auth | Supabase Auth (email link + Google) |
| Data | Supabase Postgres + PostGIS + Row Level Security |
| Game rules | Postgres functions (RPC) and Edge Functions; validated on the server only |
| Scheduled jobs (weather, snapshots, era checks, vote close) | pg_cron + Edge Functions |
| Files (GLB models, photos) | Self-hosted static files (Cloudflare Pages/R2) or Supabase Storage |
| Payments | Stripe Checkout + Stripe Tax + webhook to Edge Function |
| Email | Transactional email service (e.g. Resend) |
| PWA | vite-plugin-pwa (install prompt; web push later) |
| Hosting / CDN | Cloudflare Pages / R2 |
| Bot protection, rate limiting | Cloudflare Turnstile + Cloudflare rate limiting + per-user limits in server logic |
| Testing | Vitest (unit), Playwright (end-to-end, phone viewport), database tests against local Supabase |
| Error monitoring | Sentry |
| Analytics | Own day-level events in Supabase (operator dashboard) + Cloudflare Web Analytics (no cookies) |

### 19.2 Data
- City of Calgary Open Data: community boundaries (verification, real direction for independent villages).
- OpenStreetMap: rivers and major roads for the city map base.

### 19.3 Game logic principles
1. **Every game rule is validated on the server:** Materials, daily caps, house levels, community stages, votes, verification, marketplace permissions, purchases. The client may update the screen optimistically but is never trusted.
2. **Row Level Security on every table**; the frontend uses only the anon key; the service-role key never reaches the frontend or git.
3. **Day boundary is America/Edmonton midnight**, computed only on the server. Alberta is UTC-6 year-round since 2026-11-01; never hardcode offsets.
4. **Append-only actions.** Every Talk, reaction and vote inserts a row; never update a shared counter per action. Totals (community Materials, construction progress, era counts) are aggregated on read or in snapshots.
5. **Idempotent action IDs.** Every action carries a client-generated unique ID; duplicates are ignored.
6. **Rate limiting** at the edge per IP plus per-user limits in server logic.
7. **Stateless functions** and **connection pooling** from day one.

### 19.4 Server cost principles
1. Anything that doesn't change (models, map base, boundaries) is served as static files via CDN.
2. Growth is computed from stored actions + rules (no bulk updates of all records).
3. Map state, boards' counters, vote tallies and rankings are built as **JSON snapshots** on a short schedule and served via CDN.
4. **No WebSockets in v1.0.** "Live" tallies refresh from snapshots; Supabase Realtime only if a later feature truly needs it.
5. Weather is fetched once on the server for everyone.

### 19.5 Rendering layer
- Game objects (house, building, landmark, NPC, decoration) are drawn through **asset keys**, separate from game logic. An asset key maps to a Polyfork model, a custom landmark model, or a code-built model.
- Unknown asset keys render a generic placeholder.
- Per-frame updates run in `useFrame` with refs, never React state.

### 19.6 Polyfork asset pipeline
- **Free plan only** (no Pro/HD). Commercial use is allowed; models used inside the game need no attribution. A credits page is optional but kept as a courtesy.
- **Never commit** Polyfork `.mjs` sources or original mesh files to the public repo: the Polyfork folder is in `.gitignore`; only the fetch script is committed. `.mjs` sources must not be redistributed; sharing original mesh files as-is requires CC BY attribution.
- **Self-host by default:** `npm run fetch-models` downloads the needed kit parts, picks parts by node name, compresses them (gltf-transform, meshopt/Draco), and writes them to an ignored build folder that is deployed. CDN hotlinking is allowed but not the default.
- Set tone mapping and exposure so Polyfork models match the code-built shapes (§4.1).
- Kits referenced: Nature & Forest (https://polyfork.dev/kit/nature-forest-kit-f29d6a), Cozy Farm (https://polyfork.dev/kit/cozy-farm-cc979f).

### 19.7 Porting the prototype (`docs/references/fort-era.html`)
- Port to react-three-fiber on the project's three.js version (the prototype uses r160 from a CDN).
- Merge the era progress bar and the Town Crier card into one compact card; the season/weather/time test panel is dev-only and never in the production build.
- Labels never overlap the top card or the bottom navigation.
- Closer default zoom; three zoom levels; NPCs and smoke animate only at alley zoom (§4.2).
- Winter deciduous trees: trunk and branches, not grey blobs.
- Rain, snow and water waves move to GPU shaders.
- Era progress uses the 50-resident Railway threshold from server data, not hardcoded text.
- Season, time of day and weather come from the server (§15); remove `new Date().getMonth()`.
- Houses come from resident data with deterministic placement (§9, §10.2), not seeded random placement.
- Market tab is hidden while the switch is off; the market lot shows a silhouette with "The market opens when the railway arrives".
- NPCs get limbs and a walk cycle (§4a).

### 19.8 Designed for city replication
City boundary, community boundaries and map base are per-city data. A new city = swap data + its landmark models.

## 20. Operations [v1.0]

### 20.1 Admin screen
- Reports queue: review hidden posts, restore/remove, warn, suspend, ban.
- Marketplace switch (on/off, with the automatic 50-resident default).
- Daily question scheduling (bulk import of AI-drafted questions after review).
- "Calgary Today" posts in the main stream by the Town Crier account (public sources with links; never copy Facebook group posts).
- Notices on the notice board (operator only).
- Group building proposals: approve or reject [Update].
- Building vote catalogue management.
- Metrics dashboard (§20.3).

### 20.2 Launch quality gates
- Error monitoring (Sentry) live.
- Phone performance check on a low-end Android and an iPhone at all three zoom levels, in snow and rain, at night.
- Terms, Privacy Policy, credits page live; account deletion tested end to end.
- Invite links, era share card and OG previews work when shared.

### 20.3 Metrics (day-level, own analytics)

| Metric | Meaning | Initial target |
| --- | --- | --- |
| First-Talk conversion | Sign-ups who answer the first question | 60% |
| 7-day return | Back 7 days after sign-up | 25% |
| Daily Talk volume | Posts + answers + comments + market posts | 30% of residents |
| Daily question participation | Visitors who answered | 50% |
| Completed trades | Weekly trades with both reviews | Track after the market opens |
| Independent villages | Communities over 25 active | 3 within 3 months |
| Paying conversion | Residents who paid at least once | 2–3% |

If first-Talk conversion or 7-day return is low, fix the daily question and the first screen before building updates.

### 20.4 Automation and operator time
- Daily questions: AI drafts a month at a time → operator review → scheduled. [v1.0]
- Weekly building votes: pre-made catalogue only. [v1.0]
- Automatic "Calgary Today" summaries, Reels auto-recording, AI moderation, weekly digest [Update].
- Target operator time: 30–45 min/day.

## 21. Launch version v1.0 and development stages

### 21.1 Definition
**v1.0** is a complete site opened to the public once. There is no public MVP; features after v1.0 ship as updates. Everything tagged [v1.0] in this document is in v1.0.

### 21.2 Development stages (operator playtests after each stage; public opening only after stage 4)

| Stage | Contents |
| --- | --- |
| 1 | Posts with categories, the Fort Calgary board (category and scope chips, Popular), notice board, places list, write sheet, Helpful, comments, reports; houses Lv1–8 with era styles; daily question with Resident picks, signposts and lanterns; fort map (Prologue + Fort Era) as the first screen with board badges, server time/season |
| 2 | Guestbook, footprints, housewarming, decoration gifts, neighbour favourites, return summary card, dormant vines, earned decorations; community stages, settlement areas, independence move, union villages, persona building vote, construction progress, weekly building vote with live tally, one-line polls |
| 3 | ECCC weather sync, seasons/weather/time on the map with GPU effects, Hold the Wall; NPCs (walk cycle, all Fort Era jobs, schedules, weather reactions, tap reactions and lines, NPC journal); December festival; hidden cat; zoom levels |
| 4 | Railway Era models and the 50-resident cutscene, original-resident badges, Era Museum snapshots; location verification and the safe marketplace with the operator switch; admin screen; email notifications; invite links, era share card, OG previews, PWA; Stripe (support + supporter packs, Stripe Tax); Terms, Privacy Policy, account deletion, 18+ checks; Sentry, metrics, phone performance check, credits page |

### 21.3 After launch (updates)
Era 3+ models and features (role elections, events calendar, league, help board), group buildings (§7.5), local business buildings, sponsors, market boost, custom houses, era-limited and festival skins, paid gifts, photoreal cinematic layer, web push, weekly digest email, AI moderation, weekday fixed content, era slider and onboarding journey, private messages.

## 22. Open items to verify

- Historical dates and facts in the build map and NPC lines (official sources).
- Whether Calgary has official safe exchange zones.
- Polyfork free-plan licence terms (re-check each kit's Licensing section before launch).
- Whether Alberta PIPA applies in addition to PIPEDA (Alberta has its own private-sector privacy law).
- Chinook detection rule against real ECCC data.
- All thresholds, prices and Material values after launch.
- Whether anonymous (no-account) play from v1.65 is dropped completely (this draft: browse without an account, but a house needs an account).

## 23. Glossary

| Term | Meaning |
|---|---|
| Talk | Any resident-written content: post, daily-question answer, comment, market post, event post, guestbook entry |
| Materials | Points earned only from Talk and reactions; counted for the resident, their community and Calgary at once; never bought, sold or transferred |
| Helpful | The main reaction on a post; drives Materials, Popular posts and Resident picks |
| Resident | A signed-in user with a house |
| Active resident | A resident who Talked in the last 30 Calgary days |
| Verified resident | A resident whose location was checked inside their community on 3 different Calgary days within 7 days |
| Community | A real City of Calgary community (neighbourhood), e.g. Mahogany |
| Settlement | The area around the fort where communities that are not yet independent have their areas |
| Community area | A community's own part of the settlement, placed on the side of its real direction |
| Independence | A community reaching 25 active residents (incl. verified, once verification is open) and moving its village to its real direction on the city map |
| Union village | A shared village of small neighbouring communities until each reaches its own threshold |
| Stream | All posts together; boards are windows onto it |
| Board | What a building shows when tapped (a window onto the stream, or the notice board) |
| Fort Calgary board | The central building's board: every post, with category and scope chips (the city hall takes it over from Sandstone City) |
| Category | General (default), Question or Event; market posts live in the market |
| Popular | A post with 5+ Helpful; leads the Fort Calgary board |
| Small hall | A community's building in the settlement, appearing at the alley stage; shows that community's posts |
| Village hall | The small hall after independence |
| Notice board | The board in the square with operator notices only |
| Places list | The plain list of places with boards, for accessibility and as a fallback when 3D fails |
| Group building | [Update] A sub-board for a shared interest, proposed by residents, supported by 10 and approved by the operator |
| Calgary Today | Operator-posted summaries of public Calgary information, posted by the Town Crier account |
| Town Crier | The site's voice that asks the daily question (a role name from era 3 as well) |
| Daily question | One question per Calgary day; answers become Resident picks |
| Resident picks | A community's accumulated daily-question answers ranked by Helpful |
| Signpost | A map marker for a public place named in a daily-question answer |
| Lantern | House decoration showing the daily-question answer streak |
| House level | Lv1 (tent) to Lv8 (community landmark house), from cumulative Materials |
| Dormant house | A house with no Talk for 30 days; shows vines, no loss |
| Guestbook | Public entries on a resident's house |
| Footprints | The daily count of visitors to a house (no names, no times) |
| Housewarming | One-day banner after a house level-up |
| Return summary card | The card shown after an absence summarising what changed |
| Persona building | The building an independent village votes for to represent itself |
| Construction progress | A community building's progress toward its Materials goal |
| Building vote | The weekly catalogue vote for the next building |
| One-line poll | A quick poll on the Fort Calgary board, with no reward |
| Hold the Wall | A 10-second participation event on severe-weather days; badge/decoration reward only |
| Era | A city stage (Prologue … Future City) unlocked by total registered residents |
| Era Museum | Saved snapshots of the whole city at each era transition |
| Original resident | Badge for everyone who joined during an era |
| NPC | A non-controllable map character with a job and schedule; never represents a real resident |
| NPC journal | Record of NPC jobs met; completing an era gives a badge |
| Marketplace switch | Operator switch that opens the marketplace and verification (default: at 50 total residents) |
| Safe exchange spot | A public place on the map suggested for trades |
| Trust score | A trader's record from completed trades, reviews and no-shows |
| Asset key | The name a game object is drawn by; maps to a model in the rendering layer |
| Snapshot | Pre-computed JSON of map state, counts and tallies served via CDN |
| Calgary day | The date in America/Edmonton, computed on the server |

---

## 24. Change Log

The full change history (every version with what changed, why, and the previous text verbatim) is in **[`changelog/requirement.md`](changelog/requirement.md)**, newest first.
