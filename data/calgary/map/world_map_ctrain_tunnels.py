"""CTrain tunnel and bridge sections for the World Map (draft, 2026-12-03), in the World Map's
metres (same projection and origin as scripts/world_map.py).

Reads the light-rail track ways of Calgary from OpenStreetMap (Overpass API, (c) OpenStreetMap
contributors, ODbL) that are tagged tunnel or bridge, and writes their centrelines to
public/worldmap/ctrain_sections.json. Run: python3 -I scripts/world_map_ctrain_tunnels.py
"""
import json
import math
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT.parent / 'supabase' / 'data'
OUT = ROOT / 'public' / 'worldmap' / 'ctrain_sections.json'
BBOX = '50.84,-114.32,51.22,-113.85'
QUERY = f'[out:json][timeout:120];way["railway"="light_rail"]({BBOX});out tags geom;'


def main() -> None:
    req = urllib.request.Request(
        'https://overpass-api.de/api/interpreter',
        data=urllib.parse.urlencode({'data': QUERY}).encode(),
        headers={'User-Agent': 'MakeCalgaryTalk-data-build/1.0'},
    )
    with urllib.request.urlopen(req, timeout=300) as r:
        ways = json.loads(r.read())['elements']
    bounds = json.loads((DATA / 'calgary_boundaries.json').read_text())['communities']
    all_pts = [p for rings in bounds.values() for ring in rings for p in ring]
    lon0 = sum(p[0] for p in all_pts) / len(all_pts)
    lat0 = sum(p[1] for p in all_pts) / len(all_pts)
    kx = 111320 * math.cos(math.radians(lat0))
    ky = 110540
    proj = lambda lon, lat: ((lon - lon0) * kx, (lat0 - lat) * ky)  # noqa: E731
    pa = [proj(*p) for p in all_pts]
    minx = min(x for x, _ in pa)
    miny = min(y for _, y in pa)
    out = []
    for w in ways:
        t = w.get('tags', {})
        kind = 'tunnel' if t.get('tunnel') in ('yes', 'building_passage', 'culvert') or t.get('location') == 'underground' else 'bridge' if t.get('bridge') else None
        if not kind or 'geometry' not in w:
            continue
        pts = []
        for g in w['geometry']:
            x, y = proj(g['lon'], g['lat'])
            pts += [round(x - minx), round(y - miny)]
        out.append({'kind': kind, 'points': pts})
    OUT.write_text(json.dumps({'about': 'CTrain track ways tagged tunnel or bridge, World Map metres. (c) OpenStreetMap contributors, ODbL.', 'sections': out}, separators=(',', ':')) + '\n')
    print(f"{sum(1 for s in out if s['kind'] == 'tunnel')} tunnel ways, {sum(1 for s in out if s['kind'] == 'bridge')} bridge ways -> {OUT.relative_to(ROOT)}")


if __name__ == '__main__':
    main()
