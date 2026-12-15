# Character and animal models (Polyfork) — how they work and what to watch for

Written 2026-12-13 during M9 (NPCs & Discovery), after the operator asked for people and animals as
real models, no sliding feet, no overlaps, all work and reaction animations on the models, winter
clothes, and the officer as the historical Mounted Police (NWMP, today's RCMP). Read this before
touching `lifeModels.ts`, `personPose.ts`, `personProps.ts`, `obstacles.ts`, `ModelBench.tsx` or
the `animal.*` / `person.*` entries of `polyforkModels.json`.

## 1. Where things are

| File | What it does |
|---|---|
| `frontend/src/modules/map/polyforkModels.json` | Asset key → Polyfork id, size (`width` or `height`), `simplify`, `rotate`, `tint`, `recolor`, `parts` |
| `frontend/scripts/fetch-models.mjs` | `npm run fetch-models`: downloads free models into `public/models/` (git-ignored), dedup/flatten/join/weld/[simplify]/prune/meshopt |
| `lifeModels.ts` | Loads a model, merges a character's parts, measures gait and body, makes actors (clone + mixer), poses bones, person → model mapping (`personKey`) |
| `personPose.ts` | Pure body poses: work, reactions, chat, sit, idle, umbrella. Shared by the code-built rig and the models |
| `personProps.ts` | Tool, umbrella, lantern and toque placed from the model's bones |
| `lifeView.tsx` | The map's people: `drawPerson` (pose + tap box; code-built rig as fallback) and `dressModel` (model, pose, clothes, props) |
| `lifeActors.tsx` | Animals, riders' horses, carts, canoes, the cat as models |
| `obstacles.ts` | Footprint grid, routes around buildings (A*), wading, `separate` (bodies never overlap) |
| `ModelBench.tsx` | Dev page `?bench=1`: every model walking in a lane, every pose in a row, winter/chinook toggles, foot-slip numbers |

## 2. The models in use

People (all the same "base" family, 22-bone rig with Idle/Walk/Run, so one pose code fits all):

| Key | Polyfork id | Notes |
|---|---|---|
| `person.farmer` | farm-worker-with-spade-base | top: shirt + gilet |
| `person.elder` | older-person-with-stick-base | own stick; hat: cap |
| `person.settler` | cowboy-extra-base | hat: cowboy hat |
| `person.man` | man-walking-base | top: jacket |
| `person.woman` | older-woman-with-a-basket-base | replaced room-attendant (square face looked out of place); top: dress; hat: headscarf |
| `person.child` | child-base, recoloured | replaced village-child (goggles looked like a cyborg); hoodie → brown wool, leggings → dark trousers |
| `person.officer` | cowboy-extra-base, recoloured | **historical Mounted Police**: red serge tunic (#a3271f), navy collar/breeches (#1d2233), brown campaign hat (#8a6a44), brown belts (Sam Browne), dark brown boots. Polyfork has no Mountie; the earlier naval-officer model was replaced. Always a man (the NWMP had no women in 1875; the RCMP's first women joined in 1974) |
| `person.farmer.f` | village-woman-with-water-jar-base | jar, necklace, bracelets hidden; dress faded blue |
| `person.settler.f` | village-woman-with-water-jar-base | long dark brown wool dress (replaced the shopping-bag woman, who wore trousers); jar, jewellery hidden |
| `person.elder.f` | elderly-woman-with-an-umbrella-base | closed umbrella and bag hidden; plum cardigan, brown hat |
| `person.child.f` | kite-kid-base | kite hidden; dusty red wool top (24 bones: not merged, so no winter recolour) |

Job → model is `personKey(spec)` in `lifeModels.ts` (deterministic per person; tested in `npcSim.test.ts`).
Women and men share most jobs (a second draw from the seed picks); in 1875 the Mounted Police, the
mail rider, the blacksmith and the doctor are men, the cook and laundress women. Manifest `hide`
drops parts a model carries that do not belong (jar, bag, kite, closed umbrella).

Animals: horse, riding horse, draft horse, dog, deer, bison (water buffalo tinted dark — Polyfork has
no bison), cat, **chicken = chicken-base** (the village chicken had no clips and slid), crow, plus
the freight wagon and canoe.

Rejected or not found: square-face characters (child, naval officer, room attendant) next to
base-family people; no Mountie, no bison, no Red River cart in the catalogue.

## 3. Pipeline rules and the traps we hit

1. **Merging a character's parts** (`mergeSkinned`): Polyfork characters come as 5–11 skinned
   parts over one skeleton. They are merged into one SkinnedMesh (one draw call per person).
   - **Bones live under the `body` mesh node.** Removing the parts removed the bones; moving the
     bones out (attach) changed their parent space, so the clips laid people flat. Fix: an empty
     node with the part's transform takes its place and keeps the bones.
   - **Each part is quantised differently** (meshopt): the dequantisation is folded into that
     part's inverse bind matrices. Joining them as they were crumpled the people. Fix: bring each
     part into the first part's space with `boneInverses[0]⁻¹ × part.boneInverses[0]`, as floats.
   - Each vertex gets a `part` attribute (0 body, 1 top, 2 hat) from the manifest's `parts`.
2. **Sizing:** people by `height` (adult 1.1, child 0.75 — the code-built rig's size), animals by
   `width`. Never scale an actor at runtime: the measured gait would no longer match.
3. **No sliding feet:** each clip's ground speed (`gait`) is measured from the feet (the lower of
   the foot and toe bones while planted). `actor.move(speed)` plays Walk or Run (whichever needs
   the smaller change of pace: Run above √(walk·run)) at speed ÷ gait. The speed is the actor's
   real ground speed (`groundSpeed`), not the simulation's nominal one. Simulation speeds were
   lowered so clips play at about 1–1.6× (people walk 0.8–0.95, horses 0.3, carts 0.32–0.35…).
   Measured slip on the bench: animals 3–10 % of their speed, people about 12–23 % (left in the
   clips themselves).
4. **Posing on top of clips** (`posePerson`): bones are turned about the character's own axes
   (x left, y up, z forward), so the same numbers work on any rig. **The three.js mixer only writes
   a bone when the clip's value changed since the last frame**, so a pose on a bone the clip holds
   still piled up every frame and twisted people into knots. Always advance with `actor.update(dt)`
   (it puts back last frame's pose first), never `mixer.update` directly.
5. **Clothes per person:** one shader for all people (`personMaterial`), uniforms per person:
   `uTop` (winter coat colour on the `top` part), `uHatOff` (hide the hat part: toque, chinook
   gust), `uHatLift` (tipping the hat, in model units = scene ÷ scale). The RCMP officer keeps the
   campaign hat in winter (`dressFor`).
6. **Held things** (`placeProps`, one mesh per person in world space, placed from the hand bones
   after posing): Polyfork maul (hammer), axe, farm lantern, wooden bucket and book; code-built
   fishing rod, broom, spoon, crate and **umbrella** (dome canopy, shaft, hooked handle — Polyfork's
   only open umbrella is a Japanese bangasa, and the "elderly woman with an umbrella" carries hers
   closed). Tools: grip near the handle's end, pointing along the forearm turned forward (like a
   fist round a handle); lanterns and buckets hang straight down; the umbrella stands straight up
   out of the fist held at chest height. First versions — thin boxes, a flat star canopy pinned
   over the head, a glowing box for a lantern — looked stuck on, not held.
7. **Worn things from other models** (`loadPart`): base-family characters share one body and rig,
   so a garment taken from one fits another when added under the same bone in that bone's space.
   The **winter beanie** is the warehouse apprentice's (`donor.beanie`), the **hair shown while a
   chinook has the hat** is the walking man's, recoloured to the wearer's hair (measured before
   merging). Hiding a hat part alone left a hole in the head (the hair under a hat is not modelled);
   lifting the hat to tip it pulled the hair with it — tipping is now a hand to the brim and a nod.
   `loadPart` skins by hand: compressed skins can index joints the part's skeleton does not have.
8. **Riders and drivers** (`seatAt`): the rider's hips sit on the top of the saddle part
   (`attach-saddle-mesh`, measured in the Spine bone's space, so the rider bobs with the horse);
   legs down the horse's sides, spread, reins in both hands (`ridePose`). The wagon driver sits on
   the front of the box (`drivePose`). NWMP riders are officers, the mail rider a settler, the
   freighter a man. The old code-built rider body is hidden when they load.
9. **Sitting:** thighs forward, knees back, hips dropped to the elder's bench (`sitDrop`, seat top
   0.19).
10. **Children at play** (`stepPlay`, npcSim.ts): a game of tag at their play spot — one child is
    "it" and runs at the nearest child, a tagged child becomes "it" after a pause, children near
    "it" run away, the rest wander, walking or jogging, pausing in between, within 4.5 units of the
    spot on open ground. It replaced a fixed circle round the spot, which looked mechanical.
11. **Code-built rig stays** for the tap boxes, the flying chinook hat and as a fallback when a model
   is missing; it uses the same `personPose` numbers.

## 4. Not overlapping (people, animals, buildings)

- `buildObstacles` (lifeWorld.ts) draws footprints into a 0.5-unit grid within ±150: houses (by
  level width), the fort and its two corner blockhouses, halls, village halls, buildings, the
  market, the notice board, tree trunks, signposts.
- Routes: A* on the grid, straightened with a **grid walk** (every cell the line touches is
  checked — sampling the line missed corner cells). Water is **wadeable at 6× cost**, so rivers are
  crossed where they are narrowest and both banks are routed around footprints. Connected regions
  reject unreachable goals at once; a goal boxed in by trees moves to the nearest reachable spot.
- At most 3 routes a frame (`ROUTES_PER_FRAME`); tests must refill the budget each frame, or
  nobody moves and the test passes for nothing.
- `separate` pushes overlapping bodies apart every frame (never into a footprint or water); people
  at work keep their spot; riders and carts keep their trail.
- Dev check: `window.__lifeOverlap()` on the map (bodies inside footprints, overlapping pairs).

## 5. How to check a change

1. `?bench=1`: lanes for walking/running (foot slip: `__benchSlip()` after `__benchReset()`), and
   every pose button for the row of people (work, sit, chat, reactions, umbrella, lantern, winter,
   chinook). Look at the model *and* its props.
2. The map at alley zoom: day, sunset, night, rain, snow/winter, chinook; desktop and 390×844.
   `__lifeOverlap()` over 30 s, fps and worst frame, console errors (read the whole console log of
   every page used — an old tab can hot-load half-finished edits).
3. Unit tests: `npcSim.test.ts` (no step inside a footprint over a whole day and evening, everyone
   arrives, model mapping), `obstacles.test.ts`.

## 6. Known gaps

- The farmer and settler women share one model (different dress colours); no other base-family woman wears a long skirt.
- The girl model has 24 bones, so its parts are not merged (more draw calls, no winter coat colour).
- `simplify: 0.3` in `polyforkModels.json` crushed the `body` mesh too, erasing facial features (eyes/mouth) up close — use `preserveBody: true` in `fetch-models.mjs` so only garments are simplified while face geometry stays intact.
- `donor.beanie` (`warehouse-apprentice-base`) clipped through `garment-hair` on models whose hair stayed visible (looking like a headband/bandana) — hide `garment-hair` (and any native `hat`) whenever a winter toque is worn, and scale/place the toque to cover the crown cleanly.
  (Modular showcase characters, 2026-12-15: long hair is still hidden under headwear; short hair and the base man's own hair stay on and are *tucked under* the hat by `tuckUnder`, because hiding them leaves a hole where the man's body has no scalp. Nothing pokes through either way — see §8.)

## 6a. Era & winter consistency rules (learned 2026-12-14)

- **Never substitute out-of-era models to work around a prop or face bug.** Fix the pipeline bug (`preserveBody: true`, hide `garment-hair` under toques) on the existing Fort Era (1875) / Railway Era (1883) cast instead of bringing in modern parkas, puffy coats, or modern uniforms.
- **Same cast across weather/season toggles.** Toggling winter/cold must keep the exact same people (including children and elders) and change only their winter coat tones and winter headwear — never swap in a different cast or make a character vanish.
- **Keep everyone bundled in winter.** Every non-uniform resident (including elders and children) shifts to heavier/darker winter coat tones and a fitted toque when cold; the NWMP officer keeps the campaign hat (`dressFor`).

- Work and reaction movements are code poses over the Idle clip, not hand-made animations: good at
  map zoom, plain up close.
- People's slip while walking is about 12–23 % (inside the clips).
- No real-phone fps measured yet (≈30 skinned people + ≈30 animals on a phone).
- The toque and umbrella are code-built shapes, not Polyfork models.

## 7. Eras: the people must change with the city

Everything above is the **Fort Era (1875)** cast. When the city moves to a new era (requirement §5,
"Clothing follows era and season"), the people must change too, not only the buildings. This is
planned work, not optional polish:

- **Railway Era (M10, 1883+):** re-dress every role for the 1880s — women in bustled skirts and
  jackets, men in sack suits, waistcoats and bowlers, railway uniforms — and add models for the new
  jobs (station master, porter, telegraph operator, shopkeeper). The Mounted Police keep red serge.
- **Later eras (updates):** each era gets its own cast the same way.

How to do it with this pipeline:

1. Manifest keys per era: `person.<era>.<role>` (e.g. `person.railway.settler.f`); the Fort Era keys
   stay as they are.
2. `personKey(spec)` takes the era (from the era engine) and picks that era's key, falling back to
   the nearest earlier era's model when one is missing.
3. Stay in one Polyfork family (`-base`); use `parts` (top, hat), `recolor`, `hide` and, where a
   garment is missing, carry one over from another base model (`loadPart` for rigid things; a
   skinned garment such as a skirt would need joint remapping — not built yet).
4. Held props by era (lanterns become lamps, tools change) through `personProps.ts`.
5. Check every role and pose in `?bench=1` (add the era's lanes), then the map, then record the
   choices here.

### 7.1 Railway Era cast as built (M10, 2026-12-14)

| Key | Base model | How | Who wears it |
|---|---|---|---|
| `person.railway.official` | man-walking-base | jacket, trousers navy `#1f2a44`, black shoes, cream shirt; **navy peaked cap** carried over from `person.elder`'s `garment-cap` (worn item `cap`, Head bone, `#1c2438`) | station master, porter |
| `person.railway.clerk` | man-walking-base | jacket hidden (shirtsleeves), cream shirt, dark trousers | telegraph operator |
| `person.railway.shopkeeper` | older-woman-with-a-basket-base | basket hidden, green dress `#2f4a3a`, white apron | shopkeeper |
| `person.railway.man` | man-walking-base | brown jacket, dark trousers, cream shirt | townsmen (Fort `person.man` and settlers except the mail rider) |
| `person.railway.woman` | village-woman-with-water-jar-base | plum dress `#5a3a4a` | townswomen (Fort `person.settler.f`) |

- `personKey(spec, era)` picks these; the Mounted Police (red serge), farmers, children, elders,
  the mail rider and everyone else keep their Fort Era model (§7 rule 2: fall back to the earlier era).
- The cap shows only on railway uniforms (`UNIFORM_CAP` in lifeView) and only on a model without
  its own hat; a winter beanie replaces it. Checked up close in the bench (fits the head, no gap).
- Life rebuilds every actor and its props when the era changes (effects keyed on `era`), so a
  museum visit or `?era=` switch never leaves Fort Era clothes on railway people.
- **Not done yet (operator to decide):** bustled skirts, sack suits and bowler hats. The base family
  has no bustle or bowler garment, and a skinned skirt from another model needs joint remapping
  (not built). The Railway cast is recolours of base models for now. Square-faced railway models in
  the catalogue (Station Master, Porter, Guard…) were **not** used: they are a different art family
  (2026-12-13 rule).

## 8. Modular base characters (showcase Life tab, 2026-12-15)

`characterRig.ts` + `garmentFit.ts` build one person from `base.man` (farm-worker-with-spade-base)
or `base.woman` (woman-with-shopping-bag-base) plus parts from other `-base` people
(`showcaseModels.json` → `wardrobe.*`, fetched unsimplified). Only `-base` donors are used, so one art family
is kept (2026-12-13 rule); the faceted characters-v3 people (City Commuter, Civic Security, …) were
tried and dropped: their hats and coats came out blocky and oversized on the smooth body.

How a part is fitted (rest pose, base model's own space):
1. Bone transfer by name (`Face_*` and other unknown bones fall back to their nearest known ancestor).
   Stretch only between a bone's two ends; only bones ≥ 10 cm turn (neck and head do not).
2. Surface transfer: the gap a garment had to its donor's body is kept on the new body. Where the
   target has no skin nearby (missing scalp, shins), the bones alone place it.
3. Clearance against the body and earlier layers, only against surfaces facing the same way.
4. Tight vertices take the body's skin weights; loose ones (skirts, coat tails) keep the donor's.
5. Order: clothes → headwear → hair (tucked under hats; the base man's own hair always underneath).

`characterRig.test.ts` checks that every recipe only names real parts; the screen check covers the rest.

| Era | Man (citizen) | Woman (citizen) |
|---|---|---|
| Fort 1875 | base shirt (+ its collar patch), gilet, trousers, boots; autumn neckerchief; winter lighthouse-keeper coat + sweater, caroler scarf/mittens, red toque | basket-woman dress, apron, stockings, shoes; autumn scarf; winter caroler coat/scarf/mittens/boots over the dress, brown toque |
| Railway 1883 | audience-gentleman suit + bow tie (summer: shirtsleeves, dark waistcoat); winter shopper coat, scarf, flat cap | elderly-audience-member long dress over dark stockings; winter caroler coat, scarf, mittens, beret |
| Present | man-walking jacket, tee, jeans, shoes (summer: young-father shirt, chinos); winter shopper coat, scarf, toque | spring teen-audience dress + jacket over tights; summer light long dress (bare legs); autumn kite-kid hoodie + jeans; winter base coat, scarf, mittens, boots, toque |

Roles: police = NWMP red serge in the past eras: red tunic buttoned to the collar, navy breeches, tall brown riding boots, brown Sam Browne belt, tan campaign hat.
In winter it is a buffalo coat and fur cap. The present-day RCMP wear a long-sleeved navy shirt, a navy vest, trousers and the police cap with a gold band.
Railway staff wear the station-attendant uniform (navy in the past; a coat replaces the jacket in winter). There is no future wardrobe (removed 2026-12-15).

Holes in the base bodies, which every outfit must cover:
- The man has no scalp, torso, legs or feet. His `garment-tee` collar patch fills the neck.
- The woman has no torso, forearms or legs. She needs long sleeves and legwear; stockings under a skirt are cut just above the hem.
- Both keep their own hair under any hat or hairstyle.

Known gaps: long skirts crease at the hem mid-stride. The man's beard is a separate mesh, so the
Happy and Laugh morphs can open a small gap behind it. Building one character takes about 65–135 ms
on a desktop, so the map should cache built people rather than build one per NPC.

### 8.1 Characters from the 2D concept sheets (2026-12-15)

A concept character is built on the base rig, not sculpted in code. Its recipe lives in
`frontend/src/modules/map/conceptCharacters.ts`; tab 6 of the showcase shows it.

- **Fort Era Adult Man** (`fortAdultManConcept`, reference `docs/references/3d-turnarounds/fort-era-summer/adult_man_front.jpg`). The farm worker's own clothes are the closest cut:
  - Shirt: plaid flattened to plain cream (`detail: 0`).
  - Gilet: closed by `closeFront` into a four-button waistcoat with a V-neck.
  - Trousers: slate. Boots: brown.
  - Neck patch: skin tone.
  - Hair and beard: dark-brown side part and full beard.
- To add the next one (Adult Woman, Elder, Kids), start from the base model whose clothes are closest. Re-colour with the palette sampled from the sheet, and use donor layers only for parts the base lacks. Compare against the sheet in front, back, 3/4 and walking views before calling it done.
