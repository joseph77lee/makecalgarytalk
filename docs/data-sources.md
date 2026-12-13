# Data sources

## City of Calgary Open Data
Contains information licensed under the **Open Government Licence – City of Calgary**.
<https://data.calgary.ca> (see the portal's Terms of Use).

| Dataset | ID | Used for |
|---|---|---|
| Community District Boundaries | `surr-xmvs` | Community names, codes, class (residential only), sector |
| 2021 Federal Census Population and Dwellings by Community | `f9wk-wej9` | Population (`total_pop_household`) |
| Historical Community Populations | `jtpc-xgsh` | Population fallback: latest civic census year (2019) |
| Hydrology | `47bt-eefd` | Real water on the islands (lakes, ponds, wetlands, water courses): `supabase/data/calgary_water.json` via `build_water.py` |

- Snapshot: `supabase/data/calgary_communities.csv` (223 residential communities, fetched 2026-11-18).
  17 brand-new communities have no census population (`null`).
- Rebuild: `python3 supabase/data/build_communities.py`, then
  `python3 supabase/data/build_communities.py --sql supabase/migrations/<new timestamp>_gamecore_communities_update.sql`
  (new rows only; existing codes are skipped by `on conflict do nothing`).
- Display names are generated from the official upper-case names (e.g. `MCKENZIE TOWNE` → `McKenzie Towne`);
  fixes go in `NAME_OVERRIDES` in the script.
- Boundary polygons: `supabase/data/calgary_boundaries.json` (residential, outer rings; also for World Map M10 and residency M7).
- Island plans (`frontend/public/islands/`) are generated from boundaries + water by `frontend/scripts/island_plans.py`.

## Elevation (map terrain, M7C)
**Terrain Tiles on AWS** (Mapzen terrarium tiles, zoom 12, about 24 m a pixel), which for Canada
contain information licensed under the **Open Government Licence – Canada** (NRCan CDEM).
<https://registry.opendata.aws/terrain-tiles/>

- Build: `python3 -I data/calgary/map/build_terrain.py frontend/src/modules/map/terrain [--cache DIR]`
  writes `terrain.bin` (ground, water surface and water-edge distance grids), `terrain.json` and
  `water.png` (all rivers, creeks and lakes of the Hydrology snapshot, less the islands below).
  Tiles are cached outside the repository and never committed.

## Islands (map water, M7C)
**OpenStreetMap** islands and island parks (St. George's Island, St. Patrick's Island, ...), which
the City Hydrology polygons cover with water. © OpenStreetMap contributors, ODbL.

- Build: `python3 -I data/calgary/source/build_islands.py [--cache FILE]` → `data/calgary/source/calgary_islands.json`.

## Weather (M8)
**Environment and Climate Change Canada** — Calgary current conditions (MSC GeoMet
`citypageweather-realtime`, city page `ab-52`), used under the
[ECCC Data Servers End-use Licence](https://eccc-msc.github.io/open-data/licence/readme_en/).
Attribution "Weather: Environment and Climate Change Canada" is shown in the map's top card
whenever the weather line is shown, and in the credits.

- Fetched every 30 minutes by `supabase/functions/weather-sync` (scheduled by pg_cron; see
  docs/launch.md §2a) and stored as one observation row per sync (`weather.observations`).
- Sample response for tests: `frontend/src/edge/eccc-calgary.sample.json`.
