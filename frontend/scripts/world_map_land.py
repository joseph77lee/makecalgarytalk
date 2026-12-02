"""The whole city's land and water for the World Map diorama (draft, 2026-12-02), in the World
Map's metres (same projection and origin as scripts/world_map.py).

Land: every non-residential community district of the City (Community District Boundaries,
surr-xmvs: industrial areas, major parks, the airport, residual areas), so the map has ground
between the residential communities. Water: every Hydrology piece (47bt-eefd) of 20 000 m² or more
inside the city, so the rivers run through. City of Calgary Open Data, Open Government Licence -
City of Calgary. Writes public/worldmap/land.json. Run: python3 -I scripts/world_map_land.py
"""
import json
import math
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'scripts'))
from world_map import area, simplify  # noqa: E402

DATA = ROOT.parent / 'supabase' / 'data'
OUT = ROOT / 'public' / 'worldmap' / 'land.json'
API = 'https://data.calgary.ca/resource/{id}.json?$limit=50000'
TOLERANCE_M = 25
MIN_WATER_M2 = 20000


def fetch(dataset: str, select: str = '') -> list:
    url = API.format(id=dataset) + (f'&$select={select}' if select else '')
    with urllib.request.urlopen(url, timeout=180) as r:
        return json.load(r)


def kind_of(name: str, cls: str) -> str:
    if 'AIRPORT' in name.upper():
        return 'airport'
    return {'Industrial': 'industrial', 'Major Park': 'park'}.get(cls, 'open')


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

    def flat(ring):
        pts = [proj(p) for p in ring]
        if pts[0] == pts[-1]:
            pts = pts[:-1]
        pts = simplify(pts + [pts[0]], TOLERANCE_M)[:-1]
        return [v for x, y in pts for v in (round(x - minx), round(y - miny))] if len(pts) >= 3 else None

    land = []
    xs, ys = [], []
    for d in fetch('surr-xmvs', 'name,class,multipolygon'):
        if d.get('class') == 'Residential' or not d.get('multipolygon'):
            continue
        rings = [r for r in (flat(poly[0]) for poly in d['multipolygon']['coordinates']) if r]
        if rings:
            land.append({'name': d['name'].title(), 'kind': kind_of(d['name'], d.get('class', '')), 'rings': rings})
            for r in rings:
                xs += r[0::2]
                ys += r[1::2]
    water = []
    for f in fetch('47bt-eefd'):
        g = f.get('multipolygon')
        if not g:
            continue
        for poly in g['coordinates']:
            ring = poly[0]
            pts = [proj(p) for p in ring]
            if area(pts) < MIN_WATER_M2:
                continue
            r = flat(ring)
            if r:
                water.append({'type': f.get('feature_type'), 'ring': r})
    OUT.write_text(json.dumps({'about': 'Non-residential community districts and water of Calgary, World Map metres. City of Calgary Open Data (surr-xmvs, 47bt-eefd), Open Government Licence - City of Calgary.', 'land': land, 'water': water}, separators=(',', ':')) + '\n')
    print(f'{len(land)} land areas, {len(water)} water pieces -> {OUT.relative_to(ROOT)} ({OUT.stat().st_size // 1024} KB)')


if __name__ == '__main__':
    main()
