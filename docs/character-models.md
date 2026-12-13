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
| `person.officer` | cowboy-extra-base, recoloured | **historical Mounted Police**: red serge tunic (#a3271f), navy collar/breeches (#1d2233), brown campaign hat (#8a6a44), brown belts (Sam Browne), dark brown boots. Polyfork has no Mountie; the earlier naval-officer model was replaced |

Job → model is `personKey(spec)` in `lifeModels.ts` (deterministic per person; tested in `npcSim.test.ts`).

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
6. **Props from bones** (`propMatrices`): the tool follows the right hand (handle along the forearm),
   the umbrella's shaft goes from the left hand up past the head, the lantern hangs from the right
   hand, the toque sits on the head scaled to the model's head (the code-built hat was too big).
7. **Sitting:** thighs forward, knees back, hips dropped to the elder's bench (`sitDrop`, seat top
   0.19).
8. **Code-built rig stays** for the tap boxes, the flying chinook hat and as a fallback when a model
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

- Work and reaction movements are code poses over the Idle clip, not hand-made animations: good at
  map zoom, plain up close.
- People's slip while walking is about 12–23 % (inside the clips).
- No real-phone fps measured yet (≈30 skinned people + ≈30 animals on a phone).
- The toque and umbrella are code-built shapes, not Polyfork models.
