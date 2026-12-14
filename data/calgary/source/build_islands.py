#!/usr/bin/env python3
"""
Builds data/calgary/source/calgary_islands.json: the islands in Calgary's rivers and lakes (St.
George's Island, St. Patrick's Island, Prince's Island, the islands of the Bow and the Elbow ...).

The City of Calgary hydrology polygons (calgary_water.json) have no holes, so the islands are
under water there (the Bow by the fort looked like a lake). The map's terrain build
(data/calgary/map/build_terrain.py) takes these islands out of the water mask.

Only islands whose outline lies (≥ INSIDE_SHARE) inside a water polygon of calgary_water.json and that are at least
MIN_AREA_M2 are kept, as simplified rings (lon, lat).

Data: OpenStreetMap (© OpenStreetMap contributors, ODbL).

Run: python3 -I data/calgary/source/build_islands.py [--cache <file.json>]
"""
import json
import math
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / 'calgary_islands.json'
ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter',
             'https://maps.mail.ru/osm/tools/overpass/api/interpreter']
BBOX = '50.84,-114.32,51.22,-113.85'
# Islands, and parks (St. Patrick's Island is mapped only as a park): a park whose centre lies in the
# water polygons is an island the city data has under water.
QUERY = (f'[out:json][timeout:180];(way[place~"^(island|islet)$"]({BBOX});'
         f'relation[place~"^(island|islet)$"]({BBOX});way[leisure=park]({BBOX});relation[leisure=park]({BBOX}););out geom tags;')
KX = math.cos(math.radians(51.05)) * 111320
KY = 110540
MIN_AREA_M2 = 800.0
SIMPLIFY_M = 4.0
INSIDE_SHARE = 0.9


def fetch(cache):
    if cache and cache.exists():
        return json.loads(cache.read_text())
    for attempt, url in enumerate(ENDPOINTS * 2):
        req = urllib.request.Request(url, data=urllib.parse.urlencode({'data': QUERY}).encode(),
                                     headers={'User-Agent': 'calgary-map-data-build/1.0'})
        try:
            with urllib.request.urlopen(req, timeout=400) as r:
                data = json.loads(r.read())['elements']
            break
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as e:
            print(f'  {url}: {e}; trying again', flush=True)
            time.sleep(10 * (attempt + 1))
    else:
        sys.exit('overpass: islands failed')
    if cache:
        cache.write_text(json.dumps(data))
    return data


def join(ways):
    """Joins open ways (lists of (lon, lat)) that share end points into closed rings."""
    rings = []
    open_ways = [list(w) for w in ways if len(w) >= 2]
    while open_ways:
        ring = open_ways.pop()
        changed = True
        while ring[0] != ring[-1] and changed:
            changed = False
            for i, w in enumerate(open_ways):
                if w[0] == ring[-1]:
                    ring += w[1:]
                elif w[-1] == ring[-1]:
                    ring += w[::-1][1:]
                elif w[-1] == ring[0]:
                    ring = w[:-1] + ring
                elif w[0] == ring[0]:
                    ring = w[::-1][:-1] + ring
                else:
                    continue
                open_ways.pop(i)
                changed = True
                break
        if ring[0] == ring[-1] and len(ring) >= 4:
            rings.append(ring[:-1])
    return rings


def area_m2(ring):
    pts = [(lon * KX, lat * KY) for lon, lat in ring]
    return abs(sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in zip(pts, pts[1:] + pts[:1]))) / 2


def inside(lon, lat, ring):
    hit = False
    for i in range(len(ring)):
        (x1, y1), (x2, y2) = ring[i - 1], ring[i]
        if (y1 > lat) != (y2 > lat) and lon < x1 + (lat - y1) * (x2 - x1) / (y2 - y1):
            hit = not hit
    return hit


def simplify(points, tol):
    """Douglas–Peucker in metres on (lon, lat) points."""
    if len(points) < 3:
        return points
    xy = [(lon * KX, lat * KY) for lon, lat in points]
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        a, b = stack.pop()
        (ax, ay), (bx, by) = xy[a], xy[b]
        L = math.hypot(bx - ax, by - ay) or 1e-9
        best, idx = 0.0, -1
        for i in range(a + 1, b):
            px, py = xy[i]
            d = abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / L
            if d > best:
                best, idx = d, i
        if best > tol and idx > 0:
            keep[idx] = True
            stack += [(a, idx), (idx, b)]
    return [p for p, k in zip(points, keep) if k]


def main(argv):
    cache = Path(argv[argv.index('--cache') + 1]) if '--cache' in argv else None
    elements = fetch(cache)
    water = json.loads((HERE / 'calgary_water.json').read_text())['water']
    islands = []
    for el in elements:
        name = el.get('tags', {}).get('name')
        if el['type'] == 'way':
            ring = [(round(g['lon'], 6), round(g['lat'], 6)) for g in el.get('geometry', [])]
            rings = [ring[:-1]] if len(ring) >= 4 and ring[0] == ring[-1] else []
        else:
            outer = [[(round(g['lon'], 6), round(g['lat'], 6)) for g in m.get('geometry', [])]
                     for m in el.get('members', []) if m.get('role') == 'outer' and m.get('type') == 'way']
            rings = join(outer)
        for ring in rings:
            if area_m2(ring) < MIN_AREA_M2:
                continue
            # Under water in the city data: nearly all of its outline lies inside one water polygon
            # (a park wrapped around a lake has its centre in the water but not its outline).
            clon = sum(p[0] for p in ring) / len(ring)
            clat = sum(p[1] for p in ring) / len(ring)
            hosts = [w for w in water if inside(clon, clat, w['ring'])]
            if not any(sum(inside(lon, lat, w['ring']) for lon, lat in ring) >= INSIDE_SHARE * len(ring) for w in hosts):
                continue
            # A closed ring is simplified as two open halves (its ends would coincide).
            half = len(ring) // 2
            ring = simplify(ring[:half + 1], SIMPLIFY_M)[:-1] + simplify(ring[half:] + [ring[0]], SIMPLIFY_M)[:-1]
            if len(ring) >= 3:
                islands.append({'name': name, 'ring': [[lon, lat] for lon, lat in ring]})
    islands.sort(key=lambda i: -area_m2(i['ring']))
    OUT.write_text(json.dumps({
        'about': 'Islands in Calgary rivers and lakes, from OpenStreetMap (© OpenStreetMap contributors, ODbL); '
                 f'built by build_islands.py, only islands inside calgary_water.json polygons, ≥ {MIN_AREA_M2:.0f} m².',
        'islands': islands}, indent=None))
    print(f'wrote {OUT}: {len(islands)} islands:', ', '.join(f"{i['name'] or '-'} ({area_m2(i['ring']) / 1e4:.1f} ha)" for i in islands[:15]))


if __name__ == '__main__':
    main(sys.argv[1:])
