"""The whole city's land and water for the World Map diorama (draft, 2026-12-02), in the World
Map's metres (same projection and origin as scripts/world_map.py).

City: the city boundary (erra-cqp9), the ground under everything. Runways: YYC's open runways
(ends from OurAirports, as in scripts/flight_paths.py) for the airport and its planes.
Parks: every park site of 30 000 m² or more (Parks Sites, kami-qbfh): river valley parks,
district and neighbourhood parks, so the city's green shows.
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
MIN_PARK_M2 = 30000
PARK_TOLERANCE_M = 40
# Well-known places the map builds on (public locations, about 100 m accurate is enough)
LANDMARKS = [
    ('calgary-tower', 'Calgary Tower', 51.0443, -114.0631),
    ('saddledome', 'Saddledome', 51.0374, -114.0519),
    ('airport', 'YYC Airport', 51.1215, -114.0076),
    ('nose-hill', 'Nose Hill Park', 51.1110, -114.1120),
    ('fish-creek', 'Fish Creek Park', 50.9120, -114.0420),
]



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

    def flat(ring, tol=TOLERANCE_M):
        pts = [proj(p) for p in ring]
        if pts[0] == pts[-1]:
            pts = pts[:-1]
        pts = simplify(pts + [pts[0]], tol)[:-1]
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
    city = []
    for b in fetch('erra-cqp9', 'multipolygon'):
        for poly in b['multipolygon']['coordinates']:
            r = flat(poly[0])
            if r:
                city.append(r)
    sys.path.insert(0, str(ROOT / 'scripts'))
    from flight_paths import RUNWAYS  # noqa: E402
    runways = []
    for name, ((a_lat, a_lon), (b_lat, b_lon)) in RUNWAYS.items():
        ax, ay = proj((a_lon, a_lat))
        bx, by = proj((b_lon, b_lat))
        runways.append({'name': name, 'a': [round(ax - minx), round(ay - miny)], 'b': [round(bx - minx), round(by - miny)]})
    parks = []
    for f in fetch('kami-qbfh', 'site_name,planning_category,the_geom'):
        g = f.get('the_geom')
        if not g or g.get('type') != 'MultiPolygon':
            continue
        for poly in g['coordinates']:
            pts = [proj(p) for p in poly[0]]
            if area(pts) < MIN_PARK_M2:
                continue
            r = flat(poly[0], PARK_TOLERANCE_M)
            if r:
                parks.append({'name': (f.get('site_name') or '').title(), 'kind': (f.get('planning_category') or '').lower(), 'ring': r})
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
    OUT.write_text(json.dumps({'about': 'City boundary, non-residential community districts and water of Calgary, World Map metres. City of Calgary Open Data (erra-cqp9, surr-xmvs, kami-qbfh, 47bt-eefd), Open Government Licence - City of Calgary. Runway ends: OurAirports (public domain).', 'city': city, 'runways': runways, 'land': land, 'parks': parks, 'water': water, 'landmarks': [{'key': k, 'name': n, 'at': [round(proj((lon, lat))[0] - minx), round(proj((lon, lat))[1] - miny)]} for k, n, lat, lon in LANDMARKS]}, separators=(',', ':')) + '\n')
    print(f'{len(city)} city rings, {len(runways)} runways, {len(land)} land areas, {len(parks)} parks, {len(water)} water pieces -> {OUT.relative_to(ROOT)} ({OUT.stat().st_size // 1024} KB)')


if __name__ == '__main__':
    main()
