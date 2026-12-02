"""Big water for the World Map (lakes, the reservoir and the rivers' pieces inside communities),
in the World Map's metres (same projection and origin as scripts/world_map.py).

Reads supabase/data/calgary_water.json (City of Calgary Open Data, Hydrology) and the community
boundaries, keeps pieces of 20 000 m² or more, simplifies them to 20 m and writes
public/worldmap/water.json. Rerun after world_map.py:  python3 -I scripts/world_map_water.py
"""
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'scripts'))
from world_map import TOLERANCE_M, area, simplify  # noqa: E402

DATA = ROOT.parent / 'supabase' / 'data'
OUT = ROOT / 'public' / 'worldmap' / 'water.json'
MIN_AREA_M2 = 20000
# Well-known places to find your way (public locations, about 100 m accurate is enough here)
LANDMARKS = [
    ('calgary-tower', 'Calgary Tower', 51.0443, -114.0631),
    ('saddledome', 'Saddledome', 51.0374, -114.0519),
    ('airport', 'YYC Airport', 51.1215, -114.0076),
    ('nose-hill', 'Nose Hill Park', 51.1110, -114.1120),
    ('fish-creek', 'Fish Creek Park', 50.9120, -114.0420),
    ('bow-river', 'Bow River', 51.0555, -114.0890),
]


def main() -> None:
    bounds = json.loads((DATA / 'calgary_boundaries.json').read_text())['communities']
    all_pts = [p for rings in bounds.values() for ring in rings for p in ring]
    lon0 = sum(p[0] for p in all_pts) / len(all_pts)
    lat0 = sum(p[1] for p in all_pts) / len(all_pts)
    kx = 111320 * math.cos(math.radians(lat0))
    ky = 110540

    def proj(p):
        return (p[0] - lon0) * kx, (lat0 - p[1]) * ky

    proj_all = [proj(p) for p in all_pts]
    minx = min(x for x, _ in proj_all)
    miny = min(y for _, y in proj_all)
    out = []
    for piece in json.loads((DATA / 'calgary_water.json').read_text())['water']:
        pts = [proj(p) for p in piece['ring']]
        if pts[0] == pts[-1]:
            pts = pts[:-1]
        if len(pts) < 3 or area(pts) < MIN_AREA_M2:
            continue
        pts = simplify(pts + [pts[0]], TOLERANCE_M)[:-1]
        if len(pts) < 3:
            continue
        out.append({'type': piece['type'], 'ring': [v for x, y in pts for v in (round(x - minx), round(y - miny))]})
    landmarks = [{'key': k, 'name': n, 'at': [round(proj((lon, lat))[0] - minx), round(proj((lon, lat))[1] - miny)]} for k, n, lat, lon in LANDMARKS]
    OUT.write_text(json.dumps({'about': 'Big water (20 000 m2 or more) inside Calgary communities and a few landmarks, World Map metres. City of Calgary Open Data: Hydrology, Open Government Licence - City of Calgary.', 'water': out, 'landmarks': landmarks}, separators=(',', ':')) + '\n')
    print(f'{len(out)} water pieces -> {OUT.relative_to(ROOT)} ({OUT.stat().st_size // 1024} KB)')


if __name__ == '__main__':
    main()
