# Calgary data

Real-world data the v2 map and communities are built from. Kept from the v1 project (git tag `v1-final`).

## `source/`
| File | Contents |
|---|---|
| `calgary_boundaries.json` | Community boundaries (City of Calgary Open Data) |
| `calgary_communities.csv` | Community list (code, name, sector, population, …) |
| `calgary_water.json` | Rivers, creeks and lakes (OpenStreetMap) |
| `calgary_ctrain.json` | CTrain lines and stations (OpenStreetMap) |
| `community_anchors.json` (+ `_override.json`) | Real positions of each community's centre and places (OSM, reviewed on satellite views) |
| `community_personas.csv` | Each community's persona (lake, river, downtown, …) |
| `community_features.json` (+ `_override.csv`) | Each community's signature terrain features |
| `community_real_places.json` (+ `_found.json`, `_override.csv`) | Real recreation places per community |
| `daily_questions.csv` | Daily question bank (v1, reviewed) |
| `build_*.py` | Scripts that rebuild the files above; they read and write next to themselves |

Sources and licences: see `docs/data-sources.md` (City of Calgary Open Government Licence, OpenStreetMap ODbL).

## `reference/`
| File | Contents |
|---|---|
| `calgary_communities_enriched.csv` | Per-community notes: character, landmarks, housing, terrain, theme, growth stage (Korean text, operator research) |
| `landmark_status.csv` | Per-community persona, representative landmark and reference-photo status (Korean text) |

## `questions/`
Daily question drafts (`daily-questions.csv`) and the reviewed set (`daily-questions.reviewed.csv`).

## `map/`
City map base generators from v1 (`world_map*.py`) and their outputs in `generated/` (land, towns, CTrain sections, city outline).
**Their paths still point to the v1 layout** (`supabase/data/…`, `frontend/public/worldmap/…`); update them when the map module first uses them.
