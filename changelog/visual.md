# Visual & 3D Asset — Change Log & Lessons

History of visual/3D showcase decisions and corrective lessons (companion to `CLAUDE.md` Mistake Log and `docs/character-models.md`).

> New entries go at the **top**.

### 2026-12-16 — Map ground dressing: rocks, grass, flowers, firewood, barrels (stage 5, part 2)
**Changed:**
- `dressing.ts`: a rock, grass tuft or wildflower at the foot of about 35% of the trees (0.9–1.7 out from the trunk), and firewood (half the houses) or a barrel (a quarter) beside a house's side wall toward its front. Both are fixed by the tree index or house id (tested).
- `groundDressing.tsx` draws them only within the near-tree radius at house zoom, like the near trees, with the showcase's prop shader (season tint, snow).
- The dressing pieces neither cast nor receive shadows, and the near Polyfork trees no longer receive them (the code-built trees never did); this cuts the shadow work.

**Checked:**
- map in summer and winter: firewood by the cabins, rocks by trees;
- console clean;
- 423 tests;
- e2e passed (1.9 min). Two earlier timeouts were my own screen-check tab rendering the map alongside the run (Mistake Log).
- Not checked: a phone.

### 2026-12-16 — Map trees and ground: the showcase tab 1 (stage 5, part 1)
**Changed:**
- `trees.tsx` (moved out of `MapView`):
  - Trees within `NEAR_TREE_RADIUS` (46) of the camera's target, at house zoom (`LOD_DISTANCE`), are Polyfork trees: tall pine or young pine for conifers, maple, oak or birch for broadleaf, picked by the spot's shade (`treePick.ts`).
  - They are tinted by season and laden with snow in the GPU (the showcase's tree shader).
  - Every other tree stays the light code-built cone or trunk and crown. The near set is picked again when the target moves 4 units.
  - Tapping still shakes either kind of tree.
- `natureAssets.ts`: the showcase's `prepareNatureGeometry` and `makeTreeMaterial` were moved here unchanged, so the showcase and the map share them, plus `loadNature()` for the map.
- Twelve nature models were added to `polyforkModels.json`: five trees, plus rocks, grass, wildflower, firewood and barrel for the dressing that follows.
- Ground (`terrainMesh.ts`): per-face colour jitter is now ±2% (was ±8%), the showcase's "subtle turf"; the old jitter read as a checkerboard.

**Checked:**
- map in summer, autumn and winter (near trees are Polyfork, far ones code-built);
- ground;
- console clean;
- tests: the busiest 46-unit circle on the map holds under 480 trees, about 120k triangles at most.
- e2e: passed. One earlier run failed once (home stuck on "Loading your account…"); a rerun passed. The first test took 2.7 min, against 2.2 min before this change.
- Not checked: a phone (frame rate with the near trees).

### 2026-12-16 — Map carts: wider hitch and reins (stage 4, showcase tab 5)
**Changed:**
- `WAGON_HITCH = 1.98` (`lifeModels.ts`) replaces the 1.55 used in three places: the draft horse ahead of its wagon on the map (`lifeActors`), the space people keep from it (`lifeView` keepApart), and the bench.
- `addReins(wagon)`: two leather straps on every cart's wagon (map and bench), from the driver's hands over the horse's back to its head, in the wagon's own space.
- The showcase's 1.45 straight strap ended at the horse's rump, so the path was lengthened. A first, too-high path passed over the horse's head and was lowered.
- The train already had its tender on the map (tab 5's other upgrade); no change there.

**Checked:**
- bench side close-up of the draft horse, wagon and driver;
- tests, lint.
- Not checked: carts walking on the map up close (the reins are rigid; they do not follow the horse's head bob), and a phone.

### 2026-12-16 — Map landmarks: the showcase tab 2 front row (stage 3)
**Changed:**
- **Fort:** `FortModelV2` (`upgradedLandmarks.tsx`, from the showcase) replaces `FortModel` on the map. It is built from y = 0, so it is raised to the fort ground (1.15, where the old model was built). Its blockhouses are at the same corners (±4.5), so the walking obstacles are unchanged.
- **Notice board:** the Polyfork camp notice board (`prop.notice_board`) replaces the code-built board, drawn through `HouseInstances`. The tap target is unchanged.
- **Station:** the Polyfork country station (`landmark.station`, rotated 90°; operator's choice over the custom station V2) is drawn once the railway has arrived. Before that, the teaser still shows the old station as a ghost.
- **Bridges:** the Railway Era road bridges use `BridgeModelV2` (planked deck, rails, piers), with the deck top where the old flat deck's was.
- Not applied: the campfire and lantern post accents of tab 2 (the map had no place for them; the fort V2 has its own courtyard fire).

**Checked:**
- map in both eras: fort V2, notice board, station beside the track, the road bridge over the Elbow;
- console clean;
- tests.
- Not checked: the station during the arrival cutscene, and a phone.

### 2026-12-16 — Map community buildings: the showcase tab 3 models (stage 2)
**Changed:**
- `polyforkModels.json`:
  - `building.well`, `building.blacksmith`, `building.schoolhouse`, `building.lookout`, `building.ferry_landing`;
  - the stable: `building.stable` (red barn) and `building.stable.b` (livery stable);
  - `building.bakery` (Village Shopfront).
- Map widths match the code-built shapes they replace.
- `buildingModelKey()` (`buildingSpecs.ts`):
  - maps catalogue keys to these models (the village school and village bakery use the school and bakery models);
  - the stable mixes its two models by building id (same hash as houses).
- Other catalogue keys keep their code-built shapes.
- `MapView` draws finished buildings that have a model through `HouseInstances` (instanced, same snow and window-glow shader as houses and the showcase). The tap target and the scaffold are unchanged.
- New manifest field `sink` (`modelSink()`): the ferry landing is a lake-dock section whose posts are made to stand in water. On a land lot its deck stood about 1.9 up like a table, so it is set 1.7 into the ground.

**Why:** Operator decisions (2026-12-16): mix both stables; the bakery gets its own model (chosen from Polyfork options: Village Shopfront), not the gabled farmhouse also used for the Lv5 house.
**Checked:**
- map (the stable/blacksmith and the ferry landing on the local data look right; the ferry landing was sunk after the first look);
- console clean;
- tests.
- Not checked: the well, school, lookout and bakery on the map (not in the local data), and a phone.

### 2026-12-16 — Map houses: the showcase tab 4 line-up (stage 1 of applying the showcase)
**Plan agreed with the operator (2026-12-16):** apply the showcase's front rows to the map, one stage at a time:
1. houses (tab 4);
2. community buildings (tab 3; the stable mixes the red barn and the livery stable, and the bakery gets a model other than the gabled farmhouse);
3. landmarks (tab 2; Polyfork country station);
4. the wagon hitch and reins (tab 5);
5. nature (tab 1, with tree LOD);
6. people and animals, as tab 8 already shows them.

**Changed (stage 1):**
- `polyforkModels.json`, both eras:
  - Lv4: crossing keeper's cottage;
  - Lv6: two-story house;
  - Lv7: alpine chalet;
  - Lv8: Victorian house.
- Second models (`….b`):
  - Lv5: gabled farmhouse;
  - Lv6: village tavern;
  - Lv7: stone farmhouse (the old Lv7).
- Lv1–3 and the main Lv5 are unchanged.
- Map widths are 3.0–3.9 (lots are 3.6 apart along a lane). The showcase's 4.2–4.7 would overlap the next house; a test caps them at 3.9.
- `houseKey(era, level, id)`: Lv5–7 houses get model `a` or `b` from an FNV hash of the house id. The choice is the same on every load, device and era, and splits about half each (tested).
- Lookbook (`?lookbook=1`) shows the `b` models in a row in front.

**Checked:** Lookbook (all 11 models, fronts toward the arrows), map console clean, 416 tests.
**Not checked:** the new Lv4–8 on the real map (the local data has only Lv2–3 houses), and a phone.

### 2026-12-15 — Clerk's arms back; dev-page chips readable in dark mode
**Changed:**
- `person.railway.clerk` no longer hides his jacket: with it hidden, his arms were empty (the base body has no skin under its own clothes). The jacket is now grey-brown (`#6b6256`) to set him apart from the townsman. In winter it is hidden under his coat.
- `index.css` has a new `--on-ink` token (white on the light theme's dark ink, dark on the dark theme's light ink), with the Tailwind colour `on-ink`. Selected chips on the dev pages (ModelBench, VisualShowcase, DevPanel) use `text-on-ink` instead of `text-white`, which was white on white in dark mode.
- Not changed: app screens with the same `bg-ink text-white` pattern (`talk/PostCard.tsx`, `talk/BoardSheet.tsx`, `talk/WriteSheet.tsx`). They were reported to the operator first.

**Why:** Operator report (2026-12-15, a dark-mode screenshot of tab 8): selected buttons unreadable, and the clerk with no arms.

### 2026-12-15 — Model bench: line-up view (tab 8 opens on it)
**Changed:**
- `ModelBench.tsx` has a new pose button, `line up` (`stand`): every person stands in one row facing the camera. It is now the default, so tab 8 and `?bench=1` open on the line-up.
- The camera frames the whole row; tapping a name moves in close to that person from the front.
- The ground plane is bigger (60 × 110) so the row no longer stands at its edge.
- The young woman's winter coat is now the caroler coat: the shopper coat's tall collar stuck out on both sides of her head.

**Why:** Operator request (2026-12-15): see everyone in one row on tab 8.
**Known:** small collar flaps on the shopper coat (farmer, young woman's left collar) show in close-up; not visible at map size.

### 2026-12-15 — Map people: per-model winter dress (coat, scarf, headwear)
**Changed:**
- `ModelSpec.winter` (`hide`, `graft`, `recolor`): a second look per person, loaded as its own model (`loadLifeModel(key, 'winter')`). The map (`lifeView`) and the model bench swap to it on winter days without a chinook. Models with a winter look no longer get the old winter coat colour or the shared red beanie.
- New grafting options:
  - `head`: headwear is scaled and placed on the wearer's head-and-hair box (`headBox`, `fitToHead`), because heads and hair differ between models;
  - `inflate`: clothes are pushed out along their normals so the wearer's own clothes stay inside.
  - Clothes other than headwear no longer follow the Head bone, which would pull a collar out on a stooped wearer.
- New donors (fetched, not committed):
  - `donor.caroler`: coat, scarf, beret, boots;
  - `donor.shopper`: coat;
  - `donor.lighthouse`: fetched, but its coat let the shirts show through, so it is not used.
- Outfits (coat / headwear):

| Model | Coat | Headwear |
|---|---|---|
| Farmer | shopper, brown | red beanie |
| Cowboy | shopper, brown | own hat |
| RCMP | dark buffalo-brown coat | dark beanie |
| Man, railway townsman | shopper, navy | flat cap |
| Railway official | navy coat | own uniform cap |
| Clerk | grey coat | navy beanie |
| Elder man | grey coat | own cap |
| Basket woman, shopkeeper | caroler, green or brown | own headscarf |
| Farmer woman | caroler | beanie |
| Settler woman, railway woman | caroler | beret |
| Town woman | own coat, darker | beret |
| Young woman | shopper, navy | beanie |
| Grandma | caroler | own hat |
| Children | no coat | scarf and beanie |

- The farmer, settler and railway women also get boots.
- Every model has a scarf. Parts the coat replaces (jacket, cardigan, gilet, shirt, apron) are hidden.

**Why:** Operator request (2026-12-15): winter dress like showcase tab 5 (scarf, coat, beanie, hat), a different coat style per model, and hats checked on the head.
**Checked:**
- ModelBench close-ups of all 18 people in winter, standing; back views of all of them; closer front and back views of the RCMP, cowboy, grandma and young woman;
- map in winter (console clean);
- 415 tests.
- Not checked: walking close-ups, a phone, and the extra download (the winter models load only in winter).

### 2026-12-15 — Model bench moved into the showcase (tab 8)
**Changed:**
- The model bench (`ModelBench.tsx`) is now showcase tab `8. Model Bench`. On that tab the bench's own scene and panel replace the showcase scene; the season, snow and HUD panels are hidden, because the bench has its own winter switch.
- `?bench=1` opens the showcase on that tab. `loadModelBench` is gone from the map module's API, and the App no longer has a separate bench route.

**Why:** Operator request (2026-12-15): one place for the test pages.

### 2026-12-15 — Period dress: long skirts for the town woman, young woman and elder woman
**Changed:**
- `lifeModels.ts` has a new `graft` option in `ModelSpec`. It puts a part of another base-family model on a person when the model loads (`graftPart`), before the parts are merged:
  - **Fitted bone by bone:** base-family bodies share bone names but not proportions (hips at 0.72–0.86 m). Each vertex is taken into its donor bone's space and out of the host's bone of the same name, and skinned to the host skeleton.
  - **Skirt mode (`waist`):** keeps only what lies below the donor's hips + `waist` with at least 60% of its weight on the hip and leg bones, and drops any weight on arm bones. It then stretches the skirt down to 3 cm above the host's ankle bone.
  - **`taper` / `flare`:** narrow the top (back to full width by mid-thigh) and widen the hem, for a slim wearer in a wide stance.
- Manifest: a long skirt from the settler woman's dress (`person.settler.f` `garment-dress`) on:
  - `person.townwoman` (dark brown; coat muted to `#7a6a52`);
  - `person.youngwoman` (navy; waist 0.02, taper 0.72, flare 1.3);
  - `person.elder.f` (dark grey).
- The trousers stay underneath (removing them would open holes in the body).
- Tried and dropped:
  - the basket woman's dress as the donor: her basket arm folds the dress, which left a thin flap on the young woman;
  - grafted stockings: thinner than the host's legs, so skin showed through;
  - keeping a vertex only when no arm weight at all: most of the skirt went.

**Why:** Operator request (2026-12-15): "simply match the period". At map size the silhouette (trousers, bare legs) dated them most.
**Checked:**
- ModelBench close-ups standing and the walking lanes;
- 415 tests;
- map console clean.
- Not checked: a front view and a back view of each (the bench close-up is one side), and a phone.

### 2026-12-15 — Two more women on the map: town woman (coat) and young woman
**Changed:**
- `polyforkModels.json` has two new people, set up like the other women (`preserveBody`, simplify 0.3):
  - `person.townwoman` ← `woman-with-shopping-bag-base` (showcase tab 6 no. 9): the shopping bag is hidden, the trousers are darkened, and the coat is the `top` part;
  - `person.youngwoman` ← `teen-audience-member-base` (tab 6 no. 10): the jacket is the `top` part.
- `personKey`: the women in the trader job and the default case had been one look (`person.settler.f`). They now share three looks (settler dress, coat, young woman) by a third draw from the seed (`townWomanKey`). In the Railway Era only the settler dress changes, into `person.railway.woman`.
- Both are added to `PERSON_KEYS`, the ModelBench lanes and the Scale & Animals tab.
- New test: across many seeds, the trader women use all three looks, each more than a fifth of the time.

**Why:** Operator review (2026-12-15): the map's women lacked variety; the operator picked tab 6's no. 9 and no. 10.

### 2026-12-15 — Voxel citizens removed
**Changed:**
- Removed the voxel citizen code and tests:
  - `voxelCitizen.ts`, `voxelCitizenRoster.ts`, `voxelCitizenShowcase.ts`;
  - `voxelPeople.ts`, `VoxelCitizensTab.tsx`.
- Removed showcase tab `7. Voxel Citizens`.
- Removed the map's dev preview `?people=voxel` and its branch in `lifeView.tsx`.
- The Scale & Animals tab is now tab `7` and shows only the map's people models, the ruler and the animals.

**Why:** Operator decision (2026-12-15): after comparing them side by side, keep the existing Polyfork people (with their eyes fixed) and drop the voxel style.

### 2026-12-15 — Map women and elder women: eyes kept (`preserveBody`)
**Changed:**
- `polyforkModels.json`: `preserveBody: true` on the seven female people:
  - `person.woman`, `person.farmer.f`, `person.settler.f`;
  - `person.elder.f`, `person.child.f`;
  - `person.railway.woman`, `person.railway.shopkeeper`.
- Their `body` mesh (face, eyes) is no longer simplified. Only garments are simplified, with borders locked.
- **Cause:** fetch-time simplification of the whole model collapsed the small dark eye triangles. For example, the basket woman kept 3 of her 144 dark eye vertices, so she showed no eyes; the man kept 20.
- **Cost:** a woman is now about 3,000–4,600 triangles, up from 1,600–2,200; the girl is 1,700, up from 1,150.
- The men's models are unchanged.

**Why:** Operator review (2026-12-15): the grandmother's and the women's eyes could not be seen.
**Note:** after pulling, run `npm run fetch-models -- --force` (or delete these seven `.glb` files) to fetch them again; existing files are skipped.

### 2026-12-15 — Showcase tab 8: Scale & Animals
**Changed:**
- New tab `8. Scale & Animals` (`ScaleCheckTab.tsx`, `scaleCheckShowcase.ts`). Everything stands at the size it is drawn on the map:
  - in front, the voxel citizens (adults and elders at `VOXEL_MAP_HEIGHT`, children at the map's child scale 0.66), half a gap off the row behind;
  - behind them, the map's Fort Era people models (`person.*`);
  - in their own area on the right, the map's animals with the wagon and canoe;
  - a ruler (bands every 0.25 units, a red tick at 1.0).
- Views: All, People, Animals.

**Why:**
- Operator request (2026-12-15): check the proportions of the existing and voxel people side by side, and see the animal models in one place.

### 2026-12-15 — Voxel map preview: people a quarter smaller
**Changed:** `VOXEL_MAP_HEIGHT` (`voxelPeople.ts`) is now 0.78 (was 1.02): an adult's head is 0.78 units up. The voxel figure is much stockier than the Polyfork people, so at the same height it looked too big beside the houses and the fort.
**Why:** Operator review (2026-12-15): the voxel people looked too big on the map.

### 2026-12-15 — Dev preview: the map's NPCs as voxel citizens (`?people=voxel`)
**Changed:**
- Development builds only: `?people=voxel` draws the map's NPCs as voxel citizens instead of the Polyfork models.
- The NPC simulation (who goes where, work, chats, taps) is unchanged; only the drawing changes.
- `voxelPeople.ts`:
  - `voxelSpecForNpc` turns each NPC into a voxel look: job, age, skin and hair; women (the same seed choice as the map models) in skirts; children in knickers or skirts; the NPC's own summer and winter colours and hats; the NWMP's stripe; the blacksmith's apron and hammer; the farmer's spade; an elder's cane.
  - `VoxelPeople` builds a figure the first time an NPC is shown and hides it when off screen. Walking follows the NPC's own stride phase.
- Without the flag, nothing changes.
- Riders, horses and other animals stay models.
- Combine with `?phase=day&season=summer&festival=0&era=fort` to compare in daylight.

**Why:**
- Operator request (2026-12-15): see the voxel citizens on the real map, next to the low-poly houses.

### 2026-12-15 — Voxel citizens in the v1 style (tab 7, replaces the low-poly pilot)
**Changed:**
- Removed the code-built low-poly citizens (`simpleCitizen*`, `SimpleCitizensTab`). The operator did not like them.
- New `voxelCitizen.ts` brings the v1 voxel person (tag `v1-final`, `island-view/assets/voxel/samples.ts` + `rigs.ts` + `gaits.ts`) into v2:
  - chunky box people about ten voxels tall with a big square head;
  - v1 hair styles plus a side part and braids; children drawn at 0.7, elders at 0.95.
- **What v1 did not have:**
  - a face (white eyes with pupils, brows, nose, a three-part mouth) with morphs for happy, sad, surprised, angry and blink;
  - knees, so people stride and sit with their shins down;
  - an elder stoop;
  - glasses with light lenses;
  - the 1875 clothes: rolled sleeves, a buttoned V waistcoat, a long coat, an ankle skirt, apron, suspenders, collar, belt, knickers with stockings, boots, and the NWMP's yellow trouser stripe;
  - hats: NWMP campaign hat, straw, bowler, flat cap, toque, bonnet;
  - tools in the right hand: spade, hammer, cane, basket.
- One skinned mesh per person (one draw call), about 520 triangles, nine bones.
- **Actions:**
  - walk and run, at a pace matched to the stride;
  - sit on a seat;
  - wave (left hand, v1's cheer with one arm);
  - look up (left hand at the brow);
  - idle.
- Tab `7. Voxel Citizens` shows the Fort Era summer sheet and the NWMP, the farmer and the blacksmith, with Action, Face and View controls (near, mid, map size).

**Why:**
- Operator direction (2026-12-15): voxel citizens in the style of v1.

**Known gaps:**
- When running, the legs show behind the skirt box.
- Not yet placed next to the low-poly map's houses to judge how the two styles sit together.
- Not checked on a phone.

### 2026-12-15 — Pilot: simple citizens built in code (tab 7)
**Changed:**
- New `simpleCitizen.ts` builds a person entirely in code. Each one is a single skinned mesh: one draw call, about 900 triangles against about 4,000 for a Polyfork person.
- **Body:** real proportions (an adult is about 7.5 heads, a child about 6). Bodies for man, woman, elder man, elder woman, boy and girl.
- **Skeleton:** 17 bones named like the Polyfork `-base` rigs (Hips, Spine, Spine1, Neck, Head, LeftArm…). The rest pose has no rotations.
- **Face:** eyes, brows, nose and mouth, with morphs for happy, sad, surprised, angry and blink.
- **Clothes:** made from the same body, so they always fit:
  - top with long or rolled sleeves, waistcoat (V-neck, buttons), coat (hip or knee), skirt that follows the legs, apron, suspenders, collar, belt;
  - trousers (optionally striped) or knickers with stockings; boots or shoes.
- **Hair, hats and props:**
  - hair: short, side part, bun, long, braids, balding; beard or moustache;
  - hats: bowler, campaign, flat cap, straw, toque, bonnet;
  - props: spade, hammer, cane, basket.
- **Actions** (`poseSimpleCitizen`, pure bone rotations): idle, walk and run (across the stage at the stride's own pace), sit (on a seat), wave and look up (with the free left hand).
- `simpleCitizenRoster.ts` holds the Fort Era summer sheet (adult man and woman, elder man and woman, boy, girl) and three jobs (NWMP with a striped trouser seam, farmer, blacksmith).
- Showcase tab `7. Simple Citizens`:
  - controls for Action, Face and View;
  - three views: Near shows faces, Mid shows the row, Far shows the people at map size.
- Nothing else changed. Tab 5 (the modular Polyfork people) and the map's NPCs are as they were.

**Why:**
- Operator direction (2026-12-15): rather than fitting Polyfork clothes onto other bodies, try simpler citizens that read as people from far away. They should show jobs at a glance and do clear actions (walk, run, sit, wave, look up), in real proportions with a face that can show an expression. Later they become avatars moving round the town.

**Known gaps:**
- Faces are simple; the elder woman's bun only shows from the side.
- The look-up hand rests beside the brow rather than in front of it.
- Walking pace is an unhurried 0.8 m/s.
- Not checked on a phone.
- Not yet used on the map.

### 2026-12-15 — 1883 woman: covered calves, natural neck
**Changed:**
- **Calves:**
  - Before: stockings worn under a skirt were cut 4 cm above the skirt's *lowest* point. The 1883 dress's hem rises from 0.27 to 0.44 round the legs, so where it is higher (and when the skirt swings while walking), the calves showed through.
  - Now: `hemHeight` takes the highest of the hem's lowest points in 12 directions.
- **Neck:**
  - Before: the `elderly-audience-member` dress carries its donor's neck and chest skin. Painted in the woman's skin tone, it wrapped her own neck a second time, which looked thick and long.
  - Now: the layer option `dropSkin` (`dropSkinTriangles`) drops that skin above the base of her neck, so her own slim neck shows in the neckline. Below it, the skin stays over the shoulders, where the base woman has none; dropping it there too left see-through gaps.
  - Painting the patch in the dress colour instead was tried first. It made a turtleneck with a bare keyhole under it.
- Only the 1883 recipe uses `dropSkin`. The 1875 women use neither `dropSkin` nor stocking trimming (a test guards this).
- `hemHeight` also changes the present-day dresses' stocking trim (spring and summer).

**Why:**
- Operator review (2026-12-15) of the 1883 citizens: the woman's calves were see-through and her neck looked unnatural; the 1875 models must not change.

**Known gaps:** the present-day summer dress is the same dress and still has the doubled neck (not reviewed yet); not checked on a phone.

### 2026-12-15 — Base woman: upright walk, clean back of the dress collar
**Changed:**
- **Posture:** the woman's Walk is straightened by 9° (`CALM_WALK.woman.upright`). Spine1 and Spine2 each lean 4.5° less, and the neck tips forward by the same 9° so the head stays where it was. The clip leaned the chest about 18° forward, which in her dress read as a stoop. The man's walk is unchanged.
- **Back of the collar:** the dress torso take-in (`slimTorso`) no longer reaches the back of the collar.
  - Above the shoulder line, the take-in fades out at the back. The front keeps it; fading it there too left the collar wide with a gap under it.
  - The collar press-down now works on the front and over the shoulders only.
  - Before, the back of the collar was pulled into the neck. That opened a second, front-like neckline at the back, and the collar edges stuck out when she walked.

**Why:**
- Operator review (2026-12-15): while walking the woman stooped, and the back of her dress looked like its front with something sticking out.

**Lesson:**
- When a fix moves points round the neck, look at the back too. The first slimming pass was only checked from the front.

### 2026-12-15 — Showcase tab 5: the pair really walk
**Changed:**
- In Walk mode, the man and woman of tab 5 now walk round an oval track around the stage (`showcaseWalk.ts`: 1.8 m straights, 0.45 m turns), the woman 1.1 m behind the man. They show their side on the straights and their front and back on the turns.
- They move at one shared pace: the average of their Walk clips' ground speeds, measured with the map's `measureGait` (exported as `gaitSpeedOf`). Each plays its Walk at the rate that keeps its own feet planted.
- In Idle they go back to their places facing the camera.

**Why:**
- Operator request (2026-12-15): after the calmer walk, see them walk forward for real rather than in place.

**Known gaps:**
- With Face Close-up on, the camera stays at their home spots, so walking takes them out of the close-up.
- Foot slide was checked by eye from frames, not measured.

### 2026-12-15 — Modular characters: calmer walk (no more dancing)
**Changed:**
- `calmWalkClip` (`characterRig.ts`) makes a calmer copy of the base rigs' Walk, used by every modular character:
  - the hips' side-to-side sway is cut to 40%;
  - the tilt and twist of the hips, Spine1 and Spine2 are cut to half;
  - arms, legs and the up-down bob are unchanged.
- The map's NPC models (`lifeModels.ts`) are not touched.

**Why:**
- Operator review (2026-12-15): 1875 citizens passed in all four seasons, but the walk felt a little like dancing.
- Measured on the Walk clip:
  - the hips swayed sideways 0.07 against a vertical bob of 0.036;
  - the hips rolled 5°; the chest rolled 6° and twisted 7°.
- Played in place in the showcase, this read as dancing.

**Known gaps:** the showcase still walks in place (no forward travel), which adds to the effect; the map's NPCs keep the original clip.

### 2026-12-15 — Base woman: dress torsos no longer look like heart-shaped balloons
**Changed:**
- The long dresses the base woman wears come from stout elderly donors:
  - `older-woman-with-a-basket` (1875, all seasons);
  - `elderly-audience-member` (1883, present summer).
- On her slimmer figure, the bust and the collar over the shoulders stood out like two balloons.
- New `slimTorso` (`garmentFit.ts`), applied through the layer option `slim` (`DRESS_SLIM` in `characterRig.ts`):
  - Takes the torso in (depth ×0.66, width ×0.86). This applies only to points weighted to the spine and clavicle bones, so sleeves and skirt stay put. It fades in from the waist to the chest.
  - Presses the collar and shoulders down towards the shoulder line (×0.45 above it, including points on the neck bone).
- Nothing else changed: colours, apron, sleeves, skirt and the other outfits are as before.

**Why:**
- Operator request (2026-12-15): the woman's shoulders and chest looked like heart-shaped balloons. Compare with the Polyfork originals in tab 6.

**Lesson:**
- Two attempts did not work:
  - Shrinking towards the base woman's own coat as a body stand-in pinched the waist into a point, because the coat has lapels and a belt.
  - Taking in only the spine bones left the collar mound, which hangs on the neck bone.

**Known gaps:**
- The 1875 dress keeps its small standing collar points.
- The woman's side profile was only checked while walking, behind the man (the camera orbits around him).
- No phone check.

### 2026-12-15 — Curated 16-Model Polyfork `characters-v3` Cast Lineup (Showcase Tab 6)
**Changed:**
- Added `cast.elderly_woman_umbrella`, `cast.child`, `cast.winter_adult` (`parent-carrying-a-cut-tree-base`), and `cast.winter_kid` (`kid-in-a-puffy-coat-base`) with `preserveBody: true` and `simplify: 0.5` to `frontend/src/modules/map/showcaseModels.json` (dropped `black-smith-base` after visual inspection revealed fantasy giant proportions; replaced slot #4 with realistic `wardrobe.lighthouse-keeper`).
- Added Tab `6. Polyfork Cast (16)` to `frontend/src/modules/map/VisualShowcase.tsx` lining up all 16 authentic Polyfork `-base` models side-by-side (`flatShading: false`, handheld props hidden, `Idle`/`Walk`/`Run` playback, Front/Back row focus cameras, bottom-left numbered legend).

**Why:**
- Operator decision (2026-12-15): evaluate using curated, unmodified Polyfork `characters-v3` models directly across the virtual town to dramatically cut art-production time while keeping runtime lightweight (1 draw call per character via `mergeSkinned`, zero runtime retargeting overhead).

### 2026-12-15 — Tab 6 (2D→3D Adult Man) removed
**Changed:**
- Removed showcase tab `6. 2D→3D Adult Man` with both models on it:
  - the code-sculpted prototype (`fortAdultMan3D.ts` and its test);
  - the concept man on the base rig (`conceptCharacters.ts`, `closeFront`, `buttonGeometry`, `retint` detail, the `buildModularCharacter` outfit argument).
- The showcase and character code are back to commit `ec62e76`.
- The two entries below stay as history.

**Why:**
- Operator decision (2026-12-15): the modular characters of tab 5 look better than either concept build.

### 2026-12-15 — Fort Era Adult Man from the 2D concept, on the Polyfork base rig (`conceptCharacters.ts`)
**Changed:**
- Tab `6. 2D→3D Adult Man` now shows two models side by side: the code-sculpted prototype (left, unchanged) and the same concept built on `farm-worker-with-spade-base` (right). Each spins in place. `A-Pose (35°)` lowers the rig's T-pose arms; `Idle` and `Walk` play the Polyfork clips.
- `conceptCharacters.ts` holds the concept as a `CharacterConfig` plus an `OutfitRecipe`. It uses the farm worker's own clothes, re-coloured from the reference:
  - shirt plaid flattened to plain cream (`detail: 0`);
  - slate trousers, brown boots;
  - the grey neck patch in skin tone;
  - dark-brown side part and full beard.
- His open gilet is closed into the concept's waistcoat by `closeFront` (`garmentFit.ts`). Each front point moves round its height band's torso ellipse until the panels meet, leaving a V-neck above `vBottom` (`vTop` sets how open its top is). `buttonGeometry` (`characterRig.ts`) adds four small faceted buttons that move with the cloth.
- Builder additions: `retint(..., detail)` (how much of a part's pattern survives a re-tint); `buildModularCharacter(config, outfit?)` takes a recipe directly; native parts accept `detail`, `closeFront` and `buttons`, and `SKIN` as a colour.

**Why:**
- Operator request (2026-12-15): make the Adult Man of the 2D concept sheets a low-poly character. On a choice of approach, the operator picked the Polyfork base rig over a code sculpt: one art family, real Idle/Walk/Run clips, usable on the map as is.

**Lesson:**
- Closing the gilet with one opening angle for the whole garment left a gap at the flared hem. Reading the opening between bands, or widening it to the neighbours', tore holes into the chest. One opening per band works and leaves only a small fold on the left chest.

**Known gaps:** small fold on the left chest; the farm worker's flap pockets stay (the concept has welt pockets) and the hem is straight (the concept's points down at the front); trousers stay the farm worker's loose cut; no phone check.

### 2026-12-15 — Hand-Sculpted Low-Poly 3D Prototype of Fort Era Adult Man (`fortAdultMan3D.ts`)
**Changed:**
- Built `frontend/src/modules/map/fortAdultMan3D.ts` and unit tests `frontend/src/modules/map/fortAdultMan3D.test.ts` modelling the 1875 Calgary Fort Era Adult Man directly from our approved 2D reference (`docs/references/3d-turnarounds/fort-era-summer/adult_man_front.jpg`).
- Uses continuous anatomical cross-section lofting (`loftRings`) with subtle per-triangle facet shading (`flatShading: true`), sculpted masculine head/nose/almond eyes/brows/side-part hair/beard, V-neck 4-button brown frontier vest with welt pockets and back cinch strap, rolled-sleeve cream cotton shirt, muscular forearms with 5 individually separated fingers, slate work trousers, and mid-calf leather boots (2,864 tris, 0 KB download, single shared matte material).
- Added Tab `6. 2D→3D Adult Man` to `VisualShowcase.tsx` (`?showcase=1`) with `A-Pose (35°)` / `Idle` / `Walk` pose playback, `Front` / `Back` / `3/4` / `Face Close-up` camera views, and turntable spin.

**Why:**
- Operator request (2026-12-15): test building a single low-poly 3D Fort Era Adult Man directly from our newly generated 2D character concept while image-generation quota resets.

### 2026-12-15 — Modular characters, round 2: no bald women under hats, no holes, RCMP uniforms, future removed
**Changed:**
- **Hats:** the base hair now always stays on, tucked under any hat or other hairstyle, for both genders. The woman was bald under a hat because she has only a thin painted scalp.
- **Neck:** the farm worker's tiny `garment-tee` collar patch is shown whenever his shirt is, which closes the hole at the neck.
- **Legs:** stockings go under every dress, cut just above the hem (`underSkirt`, `trimAbove`); bare legs under the summer dress use the skin token. The woman's body has no legs under her trousers, which left her legs empty.
- **Present-day women** (operator picks): teen-audience-member dress + short jacket (spring), elderly-audience-member dress (summer), kite-kid hoodie + jeans (autumn), the base coat (winter). This replaces the smock-over-trousers mix.
- **RCMP:**
  - Past (NWMP red serge): red tunic buttoned to the collar (studio-guard shirt, re-tinted), navy breeches, tall brown riding boots (lighthouse-keeper), brown Sam Browne belt, tan campaign hat.
  - Present: long-sleeved navy duty shirt, navy vest, the police cap with its own gold band and badge.
- **Future era removed** (operator decision).
- **Fitting:**
  - `tuckInner` pulls earlier layers in under each new layer (no shirt showing through a coat).
  - Winter coats replace bulky jackets and tunics underneath.
  - Re-tinted garments lighten their details by at most ×1.25, because coat linings were turning white.
- Garment patches of a donor's skin take the character's skin tone (`reskin`). A skin-tone change now rebuilds the character.

**Why:** Operator review (2026-12-15) with RCMP reference photos.

**Lesson:** each base body is missing whatever its own clothes covered:
- the man: scalp, torso, legs and feet;
- the woman: torso, forearms and legs.

Every recipe must cover those areas; a test now checks legs and feet on every recipe, plus long sleeves for women.

### 2026-12-15 — Modular characters: real garment fitting, clear eyes, past / present / future wardrobe
**Changed:**
- New `frontend/src/modules/map/garmentFit.ts` (+ `garmentFit.test.ts`, 12 tests) fits a garment, hair or hat from any `-base` person onto the base man/woman: bone transfer (stretch only between a bone's ends; only bones ≥ 10 cm turn), then the donor's gap to its own body is kept on the new body (skin the target lacks is ignored), then a clearance push against the body and earlier layers that ignores inward (lining) faces. Seam twins move identically. Tight parts take the body's skin weights. `tuckUnder` pulls hair in under a hat (radial test from the skull centre).
- `characterRig.ts` rewritten on top of it:
  - Replaced the old head-box fit and inflation, which made the gaps and holes.
  - Dressing order is clothes → headwear → hair: hair sits over collars and is tucked under hats.
  - The base man's own hair always stays on as a scalp cover, because his body has no scalp under it.
- Face colours are now classified by the body's flat colour groups plus their place on the head. The old classifier worked from position only and painted the woman's eyes over with skin colour.
  - Skin and lips are re-tinted by ratio to the main skin colour.
  - Eye whites are set to a clear white and irises darkened.
  - The woman's painted scalp takes the hair colour.
- Wardrobe = Past · Fort 1875, Past · Railway 1883, Present, Future × 4 seasons × citizen / police (NWMP red serge → police → patrol suit) / railway staff. Donors are 19 `-base` people listed in `showcaseModels.json` as `wardrobe.*`. Hairstyles come from real base-family hair parts (leading-lady waves, opera-soprano updo, office-worker ponytail, …).
- `fetch-models.mjs`: garment simplification now locks open borders (`LockBorder`). The showcase base man/woman and the wardrobe are fetched unsimplified.

**Why:**
- Operator report (2026-12-15): clothes looked torn, the woman's eyes were faint, and some of the woman's hairstyles looked bald. The operator also asked for clothes by past / present / future, taking parts from Polyfork characters-v3 where needed. Root causes found:
  - Holes in hems came from simplification collapsing open borders.
  - Garments were retargeted by bounding boxes and inflated instead of fitted to the body.
  - The face classifier recoloured the eye area.
  - A short neck bone (5–8 cm, tilted up to 20° between models) tipped hats over the eyes.
  - Inner faces of hair pushed hats down.
  - The base man has no scalp, shins or feet under his hair and boots.

**Lessons:**
- Polyfork bodies leave out skin that clothes or hair always cover. Never remove a base garment without covering that area again: the man needs full-length trousers or boots, and hair or a hat on his head.
- Shells (hair, garments) have inner faces. Any "push out of the surface" step must use only surfaces facing the same way.
- Do not take an orientation from a short bone. Neck and head direction differ a lot between models.
- Known gaps: long skirts crease at the hem mid-stride. The man's beard is a separate mesh, so the Happy and Laugh mouth can open a small gap behind it. Each character takes about 65–135 ms to build on a desktop, so the map should cache built characters rather than build one per NPC.

### 2026-12-15 — Modular Character Customization Engine (`characterRig.ts`) on Polyfork `-base` Skeletons
**Changed:**
- Added `frontend/src/modules/map/characterRig.ts` and colocated unit tests `frontend/src/modules/map/characterRig.test.ts` (7 tests) built directly on the authentic 22-bone `base.man` (`farm-worker-with-spade-base`) and `base.woman` (`woman-with-shopping-bag-base`) skeletons:
  1. **Ethnicity / Skin Tone (6 respectful presets):** East Asian, European, Indigenous, South Asian, Hispanic/Latin, African/Black — harmonizes `body` skin, ear/lid shadow, lip tones, and clean-shaven jaw in-place via Float32 vertex colors (0 rebuilds).
  2. **Hairstyles (5 per gender) + 6 Hair Colors + Male Beard toggle:** Head-cranium fitted Polyfork `-base` hairstyles syncing eyebrows & scalp shadow; `garment-hair` automatically hidden whenever any hat/toque/cap is worn.
  3. **Facial Expressions (6 GPU Morph Targets + Auto Blink):** `neutral`, `happy`, `laugh`, `surprised`, `sad`, `angry`, plus `blink`, built directly in `body`'s bind space from detected eye/brow/mouth vertex regions (0 extra draw calls).
  4. **Era × Season × Role Outfits:** Indexed 22-bone skinned garment retargeting with welded-normal smooth inflation covering Fort Era (1875) & Railway Era (1883) across Spring/Summer/Fall/Winter and Citizen / NWMP (RCMP) / CPR Official roles.
- Wired an interactive Modular Character Customizer drawer into `VisualShowcase.tsx` Tab 5 (`?showcase=1`).

**Why:**
- Operator request (2026-12-15): keep the approved `farm-worker-with-spade-base` and `woman-with-shopping-bag-base` skeletons as the foundation while enabling hairstyle, facial expression, ethnicity, and era/season-appropriate clothing customization.

### 2026-12-15 — Authentic Polyfork Base Pair (`farm-worker-with-spade-base` & `woman-with-shopping-bag-base`)
**Changed:**
- Deleted procedural `frontend/src/modules/map/baseCharacters.ts` and replaced Tab 5 with the exact 2 authentic Polyfork `-base` models chosen by the operator in `frontend/src/modules/map/showcaseModels.json`:
  - **`base.man`:** `farm-worker-with-spade-base` (`height: 1.1`, `simplify: 0.5`, `preserveBody: true`, 217 KB GLB, 3,320 tris; handheld spade `attach-righthand-mesh` hidden).
  - **`base.woman`:** `woman-with-shopping-bag-base` (`height: 1.06`, `simplify: 0.5`, `preserveBody: true`, 195 KB GLB, 2,735 tris; handheld shopping bag `attach-lefthand-mesh` hidden).
- Updated `VisualShowcase.tsx` Tab 5 (`LifeTab`) to render both models via `preparePolyforkBase` with **`flatShading: false`** (matching `polyfork.dev`'s official smooth facial shading instead of the flat-shaded distortion previously forced in `lifeModels.ts`) and live `Idle` / `Walk` 22-bone skeletal animation playback + `Face Close-up` inspection.

**Why:**
- Operator decision (2026-12-15): explicitly selected `farm-worker-with-spade-base` and `woman-with-shopping-bag-base` as the reference Base Man and Base Woman for facial features, look, and realistic human proportions. Preserving the `body` mesh untouched (`preserveBody: true`) and turning off `flatShading` reproduces the exact official `polyfork.dev` appearance while remaining 100% compatible with the app's existing 22-bone `-base` animation/prop pipeline.

### 2026-12-15 — Realistic 7-Head Proportions on Base Man & Base Woman (`baseCharacters.ts`)
**Changed:**
- Rebuilt `frontend/src/modules/map/baseCharacters.ts` from 4.7-head stylized/anime proportions to **realistic ~7.0-head adult human proportions** (`headH ≈ 14.2–14.5%` of height, legs = `50%` of height, arms reaching mid-thigh, natural athletic/slender adult torso & limb tapers).
- Replaced large cartoon eyes, white catchlight sparkles, and pink cheek blush with realistic slender almond human eyes (~1/5 face width), sculpted nose bridge, understated lips, and sleek skull-hugging low-poly hair (2,010 tris Man / 2,126 tris Woman).

**Why:**
- Operator feedback (2026-12-15): the 4.7-head version had an overly large anime head and oversized eyes; explicitly requested realistic human body proportions.

### 2026-12-15 — Cozy Stylized Low-Poly Base Character Pair (Man & Woman)
**Changed:**
- Cleared all previous experimental character models from Tab 5 and `showcaseModels.json`.
- Created `frontend/src/modules/map/baseCharacters.ts` with a dedicated foundational pair (**Base Man** & **Base Woman**) built in a warm ~4.7-head cozy town-builder diorama style:
  - 12-sided sculpted low-poly faces with warm sclera, espresso irises, white catchlight sparkles, gentle smiles, and layered sculpted hair chunks (side-part swept locks for Man; curtain bangs + low bun with ribbon for Woman).
  - Tailored 1875 Calgary frontier base outfits (slate-navy waistcoat over cream V-neck shirt, leather belt & cuffed boots for Man; ivory collared blouse, burgundy fitted bodice, flared prairie-blue skirt with petticoat hem & ankle boots for Woman).
  - Full 2-segment articulated rig (`hips`, `torso`, `head`, `shoulder+elbow+hand`, `hip+knee+boot`) supporting smooth `Idle` and `Walk` animations with zero skirt clipping.

**Why:**
- Operator decision (2026-12-15): cleared prior character experiments and asked to establish a clean, city-fitting Man & Woman base character pair first before building roles and seasonal variants on top of it.

### 2026-12-15 — Targeted 3-Role Fixes on Existing `-base` NPC Cast (Showcase Tab 5)
**Changed:**
- Kept the 7 existing main-app `-base` models the operator liked (`person.man`, `person.farmer`, `person.settler`, `person.woman`, `person.elder`, `person.elder.f`, `person.child.f`) untouched, and added 3 targeted same-family (22-bone `-base`) replacements in `VisualShowcase.tsx` & `showcaseModels.json`:
  1. **RCMP (`candidate.rcmp_serge`):** `station-attendant-base` tailored uniform recoloured to scarlet red serge jacket, navy collar/tie/trousers, brown gloves, and seated brown campaign hat (`person.settler`'s `garment-hat`).
  2. **Adult Woman (`candidate.woman_frontier`):** `mrs-claus-base` recoloured to 1875 frontier dusty-blue long-sleeve dress, cream apron, brown wool shawl, chestnut hair, and shoes (replaces sleeveless barefoot `village-woman-with-water-jar-base`).
  3. **Boy (`candidate.boy_wool` / `candidate.boy_overalls`):** `child-base` and `child-at-the-fun-fair-base` with long pigtails/bobbles hidden and short boy hair (`person.man`'s `garment-hair`) fitted to the `Head` bone.

**Why:**
- Operator review (2026-12-15): preferred the existing `-base` men, cowboys, and elders, and requested targeted fixes only for RCMP uniform authenticity, sleeved period dress for the adult woman, and short hair for the boy.

### 2026-12-15 — Reset Tab 5 Characters to Existing Main-App NPC Models
**Changed:**
- Deleted `frontend/src/modules/map/fortCharacters.ts`, removed `person.fort.*` entries from `polyforkModels.json`, and removed `person.v2.*` / `donor.beanie` entries from `showcaseModels.json`.
- Updated `VisualShowcase.tsx` Tab 5 to load and display all 10 existing main-app Fort Era NPC models (`person.man`, `person.farmer`, `person.settler`, `person.officer`, `person.woman`, `person.farmer.f`, `person.elder`, `person.elder.f`, `person.child`, `person.child.f`) directly from `polyforkModels.json` as-is.

**Why:**
- Operator decision (2026-12-15): neither the custom procedural cast nor the Frontier Town replacement cast was satisfactory yet; cleared all experimental character models from Tab 5 and restored the existing main-app NPC lineup as a clean baseline.

### 2026-12-15 — Fort Era cast as Polyfork "Frontier Town" models (replaces the code-built cast in the showcase)
**Changed:**
- The Life tab's front row now shows eight real Polyfork models from the faceted **Frontier Town** family (one family, one 31-bone rig with Idle/Walk/Run, same bone names as the base family so `posePerson`, clips and props work unchanged), manifest keys `person.fort.<role>`:
  adult man = Saloon Keeper (apron recoloured cream), adult woman = Townswoman, elder man = Prospector (pickaxe hidden), elder woman = Crossing Keeper (hand prop hidden), RCMP man = Sheriff recoloured to red serge / navy / brown campaign hat / brown belts, RCMP woman = Station Master recoloured red coat with navy cap (prop hidden), boy = Waving Child, girl = Pupil Girl.
- Winter: the same eight people; each role's `top` part takes a darker wool colour (the red serge stays red). No new hats or coats yet.
- `fortCharacters.ts` (the code-built cast) is no longer used by the showcase; kept for reference until the operator confirms.

**Why:**
- Operator, 2026-12-15: the code-built people looked stiff (block torsos, stick limbs); asked for natural Polyfork-style people, and chose the faceted Frontier Town family (period 1870s clothes) over the rounded `-base` family. Families must not be mixed (square faces next to round ones look wrong), so the map's people must move to this family too before these are used there.

**Known gaps:** ~3.6–4.8k triangles each (garments simplified, body kept) — check the phone budget before the map (about 30 animated people); winter is only a colour change; a female Mounted Police officer did not exist in 1875 (kept because the operator asked for the role).

### 2026-12-14 — Bespoke 8-Role 1875 Fort Era Character Cast (`fortCharacters.ts`)
**Changed:**
- Built a cohesive 8-role Polyfork-style faceted low-poly Fort Era (1875) character set in `frontend/src/modules/map/fortCharacters.ts` for the visual showcase:
  1. Adult Man, 2. Adult Woman, 3. Elder Man (with cane), 4. Elder Woman, 5. RCMP Man, 6. RCMP Woman, 7. Boy, 8. Girl.
- Every character switches cleanly between **1875 Summer everyday dress** (long-sleeve frontier shirts/vests, modest long dresses & aprons, bonnets, NWMP red serge + campaign hats, suspenders/pinafore) and **1875 Winter dress** (real 3D heavy wool/buffalo greatcoats, fur collars, 3D knit scarves, mittens, winter boots, snug knit toques, trapper cap, and authentic NWMP Persian-lamb fur winter caps) while keeping the exact same 8 characters visible in both modes.
- Sculpted flat-shaded faceted low-poly heads (jawline, cheekbones, nose bridge, recessed warm sclera + dark iris eyes), organic sloped shoulders, relaxed Polyfork stance, ~1,000–1,260 tris per actor, 0 KB download.

**Why:**
- Operator decision (2026-12-14): requested an explicit 8-role cast (Adult M/F, Elder M/F, RCMP M/F, Boy/Girl) rebuilt in Polyfork style specifically for the 1875 Fort Era with genuine warm winter clothes vs everyday clothes, replacing Polyfork catalog workarounds that lacked sleeved period women, period children, female RCMP, and true 3D winter coats.

### 2026-12-14 — Character Cast Era Consistency & Pipeline Rules
**Changed:**
- Recorded strict era-consistency and winter-toggle rules in `CLAUDE.md` (Mistake Log) and `docs/character-models.md` (§6 / §6a).
- Removed out-of-era modern/seasonal models (`lighthouse-keeper-base`, `caroler-base`, `parent-carrying-a-cut-tree-base`, `kid-in-a-puffy-coat-base`, `station-attendant-base`, `woman-with-shopping-bag-base`, `warehouse-apprentice-base`) from the Fort Era visual showcase cast.
- Restored the authentic 1875 Fort Era cast from `polyforkModels.json` (`man`, `settler`, `farmer`, `farmer.f` long dress, `elder`, `elder.f`, `child`, `officer`) with identical characters across Winter ON/OFF toggles, fixing the 3 root causes on the existing models instead:
  1. `preserveBody: true` so `simplify` never erases eyes/mouth on `body`.
  2. Hide `garment-hair` (and native hats) whenever a winter toque is worn so hair never pokes through like a headband.
  3. Fit the winter toque to the head crown cleanly and shift every resident's coat/dress/cardigan/hoodie to winter tones when cold (preserving the low-poly faceted aesthetic).

**Why:**
- Operator review (2026-12-14) caught that substituting modern/seasonal Polyfork models broke 1875 Fort Era historical accuracy, made the child disappear when toggling `Winter Toque` OFF, and left elders/officials dressed inappropriately for winter. Fixing the underlying simplification and hair-clipping bugs on the actual period cast solves the root cause without losing era authenticity.
