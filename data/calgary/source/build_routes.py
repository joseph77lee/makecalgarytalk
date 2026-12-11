#!/usr/bin/env python3
"""
Builds data/calgary/source/calgary_routes.json: the historic trails and the CPR main line as single
centrelines (requirement.md v2.3 §4.5), for the map's roads and reserved corridors.

Routes (the modern roads that follow them; historic routes checked against these sources):
  macleod   Fort Calgary -> Fort Macleod (the Macleod–Calgary trail, Alberta Online Encyclopedia
            "No. 211: MacLeod to Calgary Trail"): today's Macleod Trail S (the fort stands on the
            Elbow's west bank, so the trail leaves it south-west without crossing a river).
  edmonton  Fort Calgary -> Fort Edmonton (the Calgary–Edmonton trail; trails met at a Bow River
            ford by the fort, Fort Calgary / Canadian Register of Historic Places): across the Bow
            by the fort, then today's Edmonton Trail NE, then on to the north.
  morley    Calgary -> Morleyville mission, on the north side of the Bow (Alberta Online
            Encyclopedia "No. 206/207: Calgary to Morley Trail"): today's Memorial Drive NW,
            then Bowness Road NW through Montgomery and Bowness, then up the Bow valley toward Cochrane.
  cpr       the CPR main line of 1883 (today CPKC Brooks Subdivision east and Laggan Subdivision
            west), the Railway Era line. The City of Calgary publishes no freight rail layer, so
            the line is from OpenStreetMap.

Each route is a shortest path through the OSM ways between hand-picked via points (so a dual
carriageway or a double track gives one line), simplified to ~8 m. Points before the first via
point (the fort) and after the last (the city edge) are added by build_city_layout.py.

Data: OpenStreetMap (© OpenStreetMap contributors, ODbL); only simplified centrelines are stored.

Run: python3 -I data/calgary/source/build_routes.py [--cache <file.json>]
"""
import heapq
import json
import math
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / 'calgary_routes.json'
ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter',
             'https://maps.mail.ru/osm/tools/overpass/api/interpreter']
BBOX = '50.84,-114.32,51.22,-113.85'
KX = math.cos(math.radians(51.05)) * 111320
KY = 110540

QUERIES = {
    'roads': f'[out:json][timeout:180];way[highway][name~"^(Macleod Trail|Edmonton Trail|Memorial Drive NW|'
             f'Bowness Road NW)"]({BBOX});out geom tags;',
    'rail': f'[out:json][timeout:180];way[railway=rail][!service][operator~"Canadian Pacific"][usage=main]({BBOX});out geom tags;',
}

# Via points (lon, lat): the path goes through the way nodes nearest each, in order.
ROUTES = {
    'macleod': {'name': 'Macleod Trail', 'kind': 'trail', 'era': 'fort', 'source': 'roads', 'names': ('Macleod Trail',),
                'via': [(-114.0626, 51.0410), (-114.0700, 50.9600), (-114.0655, 50.8900), (-114.0480, 50.8420)]},
    'edmonton': {'name': 'Edmonton Trail', 'kind': 'trail', 'era': 'fort', 'source': 'roads', 'names': ('Edmonton Trail',),
                 'via': [(-114.0510, 51.0530), (-114.0560, 51.0800), (-114.0570, 51.0950)]},
    'morley': {'name': 'Morley Trail', 'kind': 'trail', 'era': 'fort', 'source': 'roads',
               'names': ('Memorial Drive NW', 'Bowness Road NW'),
               'via': [(-114.0560, 51.0535), (-114.0950, 51.0515), (-114.1700, 51.0750), (-114.2105, 51.0919)], 'link': 300},
    'cpr': {'name': 'CPR main line', 'kind': 'rail', 'era': 'railway', 'source': 'rail', 'names': None,
            'via': [(-114.3150, 51.1300), (-114.1700, 51.0750), (-114.0500, 51.0440), (-113.8550, 50.9600)]},
}

LINK_M = 35.0  # way ends closer than this are joined (OSM ways that do not share a node)
JUMP_M = 2500.0
JUMP_COST = 4.0
SIMPLIFY_M = 8.0


def xy(lon, lat):
    return lon * KX, lat * KY


def fetch(cache):
    data = json.loads(cache.read_text()) if cache and cache.exists() else {}
    for name, q in QUERIES.items():
        if name in data:
            continue
        print(f'overpass: {name} ...', flush=True)
        for attempt, url in enumerate(ENDPOINTS * 2):
            req = urllib.request.Request(url, data=urllib.parse.urlencode({'data': q}).encode(),
                                         headers={'User-Agent': 'calgary-map-data-build/1.0'})
            try:
                with urllib.request.urlopen(req, timeout=400) as r:
                    data[name] = json.loads(r.read())['elements']
                break
            except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as e:
                print(f'  {url}: {e}; trying again', flush=True)
                time.sleep(10 * (attempt + 1))
        else:
            sys.exit(f'overpass: {name} failed')
        if cache:
            cache.write_text(json.dumps(data))
    return data


def graph(ways, link=LINK_M):
    """Nodes keyed by rounded position; edges along ways plus short links between nearby way ends."""
    key = lambda g: (round(g['lon'], 6), round(g['lat'], 6))
    adj = {}

    def add(a, b, cost=1.0):
        (ax, ay), (bx, by) = xy(*a), xy(*b)
        d = math.hypot(ax - bx, ay - by) * cost
        adj.setdefault(a, []).append((b, d))
        adj.setdefault(b, []).append((a, d))

    ends = []
    for w in ways:
        pts = [key(g) for g in w['geometry']]
        for a, b in zip(pts, pts[1:]):
            add(a, b)
        ends += [pts[0], pts[-1]]
    nodes = list(adj)
    for e in ends:
        ex, ey = xy(*e)
        for n in nodes:
            if n != e:
                nx, ny = xy(*n)
                d = math.hypot(nx - ex, ny - ey)
                if d < link:
                    add(e, n)
                elif d < JUMP_M:
                    add(e, n, JUMP_COST)  # a gap in the OSM ways (bridge or ramp named otherwise), crossed straight
    return adj


def nearest(adj, p):
    px, py = xy(*p)
    return min(adj, key=lambda n: math.hypot(xy(*n)[0] - px, xy(*n)[1] - py))


def shortest(adj, a, b):
    dist = {a: 0.0}
    prev = {}
    q = [(0.0, a)]
    while q:
        d, n = heapq.heappop(q)
        if n == b:
            break
        if d > dist[n]:
            continue
        for m, w in adj[n]:
            nd = d + w
            if nd < dist.get(m, math.inf):
                dist[m] = nd
                prev[m] = n
                heapq.heappush(q, (nd, m))
    if b not in dist:
        sys.exit(f'no path between {a} and {b}')
    path = [b]
    while path[-1] != a:
        path.append(prev[path[-1]])
    return path[::-1]


def simplify(points, tol):
    if len(points) < 3:
        return points
    (ax, ay), (bx, by) = xy(*points[0]), xy(*points[-1])
    i_max, d_max = 0, 0.0
    for i in range(1, len(points) - 1):
        px, py = xy(*points[i])
        dx, dy = bx - ax, by - ay
        t = 0.0 if dx == dy == 0 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
        d = math.hypot(px - ax - t * dx, py - ay - t * dy)
        if d > d_max:
            i_max, d_max = i, d
    if d_max <= tol:
        return [points[0], points[-1]]
    return simplify(points[: i_max + 1], tol)[:-1] + simplify(points[i_max:], tol)


def main(argv):
    cache = Path(argv[argv.index('--cache') + 1]) if '--cache' in argv else None
    data = fetch(cache)
    routes = []
    for rid, r in ROUTES.items():
        ways = [w for w in data[r['source']]
                if (w['tags'].get('name', '').startswith(r['names']) if r['names'] else
                    w['tags'].get('operator', '').startswith('Canadian Pacific') and w['tags'].get('usage') == 'main')]
        adj = graph(ways, r.get('link', LINK_M))
        stops = [nearest(adj, v) for v in r['via']]
        path = [stops[0]]
        for a, b in zip(stops, stops[1:]):
            path += shortest(adj, a, b)[1:]
        line = simplify(path, SIMPLIFY_M)
        length = sum(math.hypot(xy(*a)[0] - xy(*b)[0], xy(*a)[1] - xy(*b)[1]) for a, b in zip(line, line[1:]))
        routes.append({'id': rid, 'name': r['name'], 'kind': r['kind'], 'era': r['era'],
                       'line': [[round(lon, 5), round(lat, 5)] for lon, lat in line]})
        print(f'{rid}: {len(ways)} ways, {len(line)} points, {length / 1000:.1f} km')
    doc = {'about': 'GENERATED by build_routes.py: historic trails (modern roads on their routes) and the CPR main line, '
                    'simplified centrelines. (c) OpenStreetMap contributors, ODbL.', 'routes': routes}
    OUT.write_text(json.dumps(doc, indent=1))
    print(f'wrote {OUT}')


if __name__ == '__main__':
    main(sys.argv[1:])
