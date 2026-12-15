# Visual & 3D Asset — Change Log & Lessons

History of visual/3D showcase decisions and corrective lessons (companion to `CLAUDE.md` Mistake Log and `docs/character-models.md`).

> New entries go at the **top**.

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
