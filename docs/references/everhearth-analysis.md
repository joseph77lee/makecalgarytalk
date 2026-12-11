# Reference analysis: Everhearth (followforhouse.com)

| Item | Value |
|---|---|
| Analysed | 2026-12-11, by Claude Code with REA (passive page inspection) plus reading the public, minified JavaScript and public JSON the site serves |
| Pages | `https://followforhouse.com/` (link hub) and `https://followforhouse.com/world` (the 3D village, "Everhearth") |
| Purpose | Learn how a comparable low-poly web village draws organic roads, plazas and houses (operator request during the M7B road review) |
| Rule | **Reference only.** No code, models, textures or data from the site are copied into this project. We take ideas and re-implement them in our own words. |

REA evidence (same session, not retained after it): page capture of `/` `ev_aa712aa0…`, page capture of `/world` `ev_77d2aebe…` (scripts and 99 resources).
Observation started when REA attached, so earlier network requests were not recorded; data file shapes were read from the public files directly.

## What we observed

### Stack and loading
- three.js, bundled with Vite into lazily loaded chunks (`main`, `paint`, and layer modules such as `flockLayer`, `estateLayer`, `castleLayer`, `statueGardenLayer`), with `modulepreload`.
- **The world is static JSON snapshots on the CDN**: `world/meta.json` (about 120 KB) plus one file per map chunk, `world/chunks/{x}_{z}.json` (5–8 KB each), loaded on demand through a small LRU cache keyed by a per-chunk content hash. The meta file is polled again on an interval. Live API calls (`/api/...`) are used only for the signed-in player's own actions. This matches our own server-cost principle (requirement §19.4).
- `meta.json` (version 2) holds: a world `seed`, the start date, the town centre and radius, **zones** (a central `hearth` plaza plus activity sites around it: woodlot, fishing, hunting, stone pit, builders' yard), **districts** (named, with centres), **lots** (town/district/yard lots, each with a centre, radius, rotation and often a boundary polygon), **bridges** (two end points each), **wishes** (community-built landmarks), and **terrain edits** (`layout.terrain`: named `flatten` circles with radius, height and falloff, so buildings and plazas stand on level ground).
- Each chunk holds `houses` (position, rotation, a door/driveway point `pd`, owner and look data) and `roads` (polylines).

### Roads (the part the operator asked about)
- **Road data are polylines on a 2-unit grid that move only in 8 directions (straight or 45°)**, sharing junction points. Several roads in a chunk start at the same point, so the network is a tree that branches. Every house has a door point (`pd`) that a road reaches.
  - *Inference (not observed):* roads are generated server-side by grid pathfinding (8-connected, A*-like) from each new house's door to the nearest existing road, so the network grows toward where people live. The generator itself is not shipped to the browser.
- **Drawing a road** (client):
  1. Resample the polyline every short step, then **smooth it with a Gaussian kernel** over neighbouring points. This turns grid corners into soft curves.
  2. Build a strip with **5 vertices across**; the half-width (about 1.1 of their units) **varies along the road by ±12 % from a cheap sum-of-sines noise**, and each side wobbles differently, so the edges look hand-drawn.
  3. **Vertex colours vary with the same noise** and darken slightly toward the edges.
  4. **Rounded end caps** (half-circle fans) at both ends, so dead ends and driveways look natural.
  5. The strip lies on the terrain (height plus a small lift), uses the **terrain's own normals** so it lights like the ground, and draws with polygon offset.
  6. The mesh is built in a **generator that yields every few dozen segments**, so building roads never blocks the main thread for long.
- **Plazas** are circle meshes whose edge radius is modulated by sines (a soft, irregular edge), draped on the terrain, sitting on a flattened patch.
- **Far level of detail**: far chunks draw roads as thin line segments and houses as points, all in one batch buffer that grows by doubling (a "far batch"), with near chunks drawing full meshes.
- **Terrain sampling** is a cached grid: heights are computed once per grid vertex and interpolated over the same triangle split the GPU uses, and normals are cached too. This is the same idea as our `groundHeight` vertex cache (M8).
- The look also uses a tilt-shift blur at the screen edges (a `TiltShift` pass; visible as soft edges in screenshots).

## What we take into our design (M7B road revision)
1. **Roads grow to where residents are**: a road exists only when it leads to houses, a hall, a village or a place. New roads branch from the nearest existing road (a tree), not from fixed spokes.
2. **Route on a grid, draw smooth**: compute routes by 8-direction grid pathfinding that avoids water, steep ground, lots and houses (cost-based), then smooth the polyline (Gaussian) and draw it with slightly noisy width, noisy colour and rounded ends.
3. **A real plaza** in front of the fort gate (an irregular disc on flattened ground) instead of a ring road.
4. **Driveways**: each house faces its road and gets a short path from its door to the road.
5. **Static snapshots**: road network and lots are data computed from the layout, deterministic, and never rerouted under existing houses.
6. Keep our own constraints that Everhearth does not have: real Calgary skeleton (trails by era, reserved rail/CTrain corridors), houses never pointing to real addresses, houses never moving once placed.

## What we do not take
- Their houses, models, textures, names, UI art and data.
- Fantasy content (dragons, raids, loot) — not part of MakeCalgaryTalk.
- Server-side generation as-is: their generator is not public; ours is written from scratch to our requirements.
