#!/usr/bin/env python3
"""
Builds supabase/data/community_anchors.json: where each community's places really are, so its
island is laid out like the real neighbourhood (requirement.md v1.64 §7.8, PLAN M34).

Per community (keys as the island plan generator names them, `anchor_key` in
frontend/scripts/island_plans.py: a lot key's last dotted part without '@CODE'; a key ending in '-'
matches every lot starting with it):
  centre         the community hall (OSM community centre named after the community, or any
                 community association / hall inside the boundary); the plaza, the Hall and the
                 small touches stand there and the land rises from it. None when not found
  main-street-   the densest cluster of shops (at least 4 within 150 m), with the main street and
                 food street persona places
  real places    each starter real place (community_real_places.json) at the real one of its kind
                 nearest the centre; persona places that are real kinds (tennis courts, ball
                 diamond, curling club, leisure centre, golf, theatre, viewpoint) likewise
  nature         neighbourhood park (largest park), playground (nearest the centre), dog park,
                 community garden, sledding hill
  water places   lake places on the shore of the community's largest named lake, river places on
                 the bank of its river, a storm pond at its smallest pond (calgary_water.json)
  landmark       the signature landmark (landmark.<code>) at its exact position from the satellite
                 index (docs/references/satellite/INDEX.csv, 'exact' pins only; reference folder,
                 not committed: without it the positions already in the output are kept)
  roads          1-2 real main roads crossing the community (not the arterials along its edge),
                 clipped to the boundary and simplified to ~25 m
  homes / open   residential areas, and areas houses keep off (parks, schools, shopping,
                 industry, cemeteries), simplified to ~20 m
  review         reasons a person should look at it (no hall, no shops, approximate landmark, ...)

community_anchors_override.json (hand-picked, the review tool writes it) wins: its `centre` and
`roads` replace the automatic ones, each of its `places` entries replaces the automatic anchors of
the same keys, and `drop` removes keys.

Data: OpenStreetMap (© OpenStreetMap contributors, ODbL) via the Overpass API; only derived points,
simplified lines and simplified areas are stored.

Run: python3 -I supabase/data/build_anchors.py [--cache <file.json>] [CODE ...]
(--cache reuses saved Overpass answers, or saves them there on the first run.)
"""
import csv
import json
import math
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
OUT = HERE / 'community_anchors.json'
OVERRIDE = HERE / 'community_anchors_override.json'
SAT_INDEX = ROOT / 'docs' / 'references' / 'satellite' / 'INDEX.csv'
ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter']
BBOX = '50.84,-114.32,51.22,-113.85'  # south, west, north, east (Calgary)
KX = math.cos(math.radians(51.05)) * 111320  # metres per degree of longitude
KY = 110540  # metres per degree of latitude

QUERIES = {
    'points': f"""[out:json][timeout:240];
(
  nwr["amenity"="community_centre"]({BBOX});
  nwr["name"~"Community (Association|Hall|Centre)",i]({BBOX});
  nwr["shop"]({BBOX});
  nwr["amenity"~"^(cafe|restaurant|fast_food|pharmacy|bank|pub|ice_cream|bakery)$"]({BBOX});
  nwr["amenity"~"^(theatre|cinema|library)$"]({BBOX});
  nwr["leisure"~"^(pitch|ice_rink|skatepark|splash_pad|water_park|playground|dog_park|sports_centre|golf_course)$"]({BBOX});
  nwr["playground"="splash_pad"]({BBOX});
  nwr["leisure"="garden"]["garden:type"="community"]({BBOX});
  nwr["tourism"="viewpoint"]({BBOX});
  nwr["name"~"sled|toboggan",i]({BBOX});
);
out center tags;""",
    'roads': f"""[out:json][timeout:240];
way["highway"~"^(primary|secondary|tertiary)$"]({BBOX});
out geom tags;""",
    'symbols': f"""[out:json][timeout:120];
nwr["name"~"^(Scotiabank Saddledome|Olympic Oval|(CF )?Chinook Centre|South Health Campus|Mount Royal University|(Wilder Institute/)?Calgary Zoo|Heritage Park( Historical Village)?|Market Mall)$",i]({BBOX});
out center tags;""",
    'areas': f"""[out:json][timeout:300];
(
  way["landuse"~"^(residential|commercial|retail|industrial|cemetery)$"]({BBOX});
  relation["landuse"~"^(residential|commercial|retail|industrial|cemetery)$"]({BBOX});
  way["leisure"~"^(park|golf_course|pitch|nature_reserve)$"]({BBOX});
  relation["leisure"~"^(park|golf_course|nature_reserve)$"]({BBOX});
  way["amenity"~"^(school|college|university|hospital)$"]({BBOX});
);
out geom tags;""",
}

# city symbol buildings (requirement v1.61 §7.9): their real position comes from OSM by name
SYMBOLS = {'BLN': 'saddledome', 'UOC': 'olympic oval', 'MEA': 'chinook centre', 'SET': 'south health campus',
           'LPK': 'mount royal university', 'BRD': 'calgary zoo', 'EAG': 'heritage park', 'VAR': 'market mall'}
TOUCHES = ['little-free-library', 'community-mailbox', 'flower-bench', 'bird-feeder-tree', 'bus-stop',
           'snowman-corner', 'backyard-rink', 'fire-pit', 'warming-hut', 'skating-rink',
           'community-hub', 'gazebo-square']
MAIN_STREET = ['main-street-', 'brick-storefront', 'cafe-patio', 'food-hall', 'food-trucks', 'lantern-street', 'market-stalls']
LAKE = ['beach-house', 'boardwalk', 'lighthouse', 'sailing-dock']
RIVER = ['canoe-launch', 'pathway', 'teahouse']  # the footbridge goes where the water can be crossed
# real kinds (as in build_real_places.py) and persona places that are the same kind of thing
KIND_KEYS = {
    'basketball-court': 'basketball-court', 'pickleball-courts': 'pickleball-courts', 'volleyball-court': 'volleyball-court',
    'splash-park': 'splash-park', 'tennis-courts': 'tennis-courts', 'outdoor-rink': 'outdoor-rink',
    'skate-park': 'skate-park', 'curling-club': 'curling-club', 'library': 'library', 'soccer-field': 'soccer-field',
    'ball-diamond': 'ball-diamond', 'leisure-centre': 'leisure-centre', 'heritage-theatre': 'theatre',
    'clubhouse': 'golf', 'golf-hole': 'golf', 'driving-range': 'golf', 'cart-barn': 'golf',
    'lookout-tower': 'viewpoint', 'telescope-deck': 'viewpoint', 'kite-hill': 'viewpoint',
    'playground': 'playground', 'dog-park': 'dog-park', 'community-garden': 'community-garden', 'sledding-hill': 'sledding',
}


# ---------------------------------------------------------------- geometry (metres, local plane)
def xy(lon, lat):
    return (lon * KX, lat * KY)


def lonlat(x, y):
    return [round(x / KX, 5), round(y / KY, 5)]


def inside(x, y, ring):
    c = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i]
        xj, yj = ring[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            c = not c
        j = i
    return c


def seg_dist(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy or 1)))
    return math.hypot(px - ax - t * dx, py - ay - t * dy)


def ring_dist(p, ring):
    return min(seg_dist(p[0], p[1], *ring[i - 1], *ring[i]) for i in range(len(ring)))


def area(ring):
    return abs(sum(ring[i - 1][0] * ring[i][1] - ring[i][0] * ring[i - 1][1] for i in range(len(ring)))) / 2


def centroid(ring):
    return (sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring))


def simplify(pts, tol):
    """Douglas-Peucker on a polyline in metres."""
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        best, at = 0.0, None
        for i in range(a + 1, b):
            d = seg_dist(*pts[i], *pts[a], *pts[b])
            if d > best:
                best, at = d, i
        if at is not None and best > tol:
            keep[at] = True
            stack += [(a, at), (at, b)]
    return [p for p, k in zip(pts, keep) if k]


def dry_point(ring, lakes, within=None):
    """The point inside the ring, off every lake, farthest from the ring's edge (30 m grid);
    the centroid when there is none."""
    xs, ys = [p[0] for p in ring], [p[1] for p in ring]
    step = max(30.0, max(max(xs) - min(xs), max(ys) - min(ys)) / 40)
    best, at = -1.0, centroid(ring)
    y = min(ys) + step / 2
    while y < max(ys):
        x = min(xs) + step / 2
        while x < max(xs):
            if inside(x, y, ring) and (within is None or inside(x, y, within)) and not any(inside(x, y, l) for l in lakes):
                d = ring_dist((x, y), ring)
                if d > best:
                    best, at = d, (x, y)
            x += step
        y += step
    return at


def deepest(ring):
    """The inside point farthest from the edge (on a 40 m grid)."""
    xs, ys = [p[0] for p in ring], [p[1] for p in ring]
    best, at = -1.0, centroid(ring)
    y = min(ys)
    while y < max(ys):
        x = min(xs)
        while x < max(xs):
            if inside(x, y, ring):
                d = ring_dist((x, y), ring)
                if d > best:
                    best, at = d, (x, y)
            x += 40
        y += 40
    return at


# ---------------------------------------------------------------- OSM
def fetch(cache):
    data = json.loads(cache.read_text()) if cache and cache.exists() else {}
    for name, q in QUERIES.items():
        if name in data:
            continue
        print(f'overpass: {name} ...', flush=True)
        for attempt, url in enumerate(ENDPOINTS * 2):
            req = urllib.request.Request(url, data=urllib.parse.urlencode({'data': q}).encode(),
                                         headers={'User-Agent': 'MakeCalgaryTalk-data-build/1.0'})
            try:
                with urllib.request.urlopen(req, timeout=400) as r:
                    data[name] = json.loads(r.read())['elements']
                break
            except (urllib.error.URLError, TimeoutError) as e:
                print(f'  {url}: {e}; trying again', flush=True)
                time.sleep(20 * (attempt + 1))
        else:
            sys.exit(f'overpass: {name} failed')
        if cache:
            cache.write_text(json.dumps(data))
        time.sleep(5)
    return data


def point_of(el):
    p = el.get('center') or ({'lon': el['lon'], 'lat': el['lat']} if 'lon' in el else None)
    return xy(p['lon'], p['lat']) if p else None


def point_kind(tags):
    """What an OSM point is, for the anchors: a real-place kind, 'hall', 'shop', ... or None."""
    name = (tags.get('name') or '').lower()
    amenity, leisure = tags.get('amenity'), tags.get('leisure')
    sport = set((tags.get('sport') or '').split(';'))
    covered = tags.get('covered') == 'yes' or tags.get('indoor') == 'yes' or 'building' in tags
    if 'parking' in name or amenity == 'parking':
        return None
    if 'community association' in name or 'community hall' in name or 'community centre' in name or 'community center' in name:
        return 'hall'
    if amenity == 'community_centre':
        return 'hall?'
    if tags.get('shop') or amenity in ('cafe', 'restaurant', 'fast_food', 'pharmacy', 'bank', 'pub', 'ice_cream', 'bakery'):
        return 'shop'
    if amenity == 'library':
        return 'library'
    if amenity in ('theatre', 'cinema'):
        return 'theatre'
    if tags.get('tourism') == 'viewpoint':
        return 'viewpoint'
    if leisure == 'golf_course':
        return 'golf'
    if leisure == 'playground' and tags.get('playground') != 'splash_pad':
        return 'playground'
    if leisure == 'dog_park':
        return 'dog-park'
    if leisure == 'garden':
        return 'community-garden'
    if 'sled' in name or 'toboggan' in name:
        return 'sledding'
    if 'curling' in sport:
        return 'curling-club'
    if leisure in ('splash_pad', 'water_park') or tags.get('playground') == 'splash_pad' or 'spray park' in name:
        return 'splash-park'
    if leisure == 'skatepark' or 'skateboard' in sport:
        return 'skate-park'
    if leisure == 'ice_rink' or sport & {'ice_hockey', 'ice_skating', 'hockey'}:
        return None if covered else 'outdoor-rink'
    if leisure == 'sports_centre':
        return 'leisure-centre' if any(w in name for w in ('leisure', 'recreation', 'centre', 'center', 'arena', 'ymca')) else None
    if leisure != 'pitch':
        return None
    for s, k in (('basketball', 'basketball-court'), ('pickleball', 'pickleball-courts'), ('volleyball', 'volleyball-court'),
                 ('tennis', 'tennis-courts'), ('soccer', 'soccer-field'), ('baseball', 'ball-diamond'), ('softball', 'ball-diamond')):
        if s in sport:
            return k
    return None


def rings_of(el):
    """Closed outer rings (metres) of an OSM way or multipolygon relation (outer members that
    are closed on their own; split outers are joined end to end)."""
    if el['type'] == 'way':
        g = el.get('geometry') or []
        return [[xy(p['lon'], p['lat']) for p in g]] if len(g) >= 4 and g[0] == g[-1] else []
    parts = [[(p['lon'], p['lat']) for p in m.get('geometry') or []] for m in el.get('members', [])
             if m.get('role') == 'outer' and m.get('geometry')]
    rings, open_ = [], []
    for p in parts:
        (rings if len(p) >= 4 and p[0] == p[-1] else open_).append(p)
    while open_:
        cur = open_.pop()
        grown = True
        while grown and cur[0] != cur[-1]:
            grown = False
            for i, q in enumerate(open_):
                if q[0] == cur[-1]:
                    cur, grown = cur + q[1:], True
                elif q[-1] == cur[-1]:
                    cur, grown = cur + q[::-1][1:], True
                if grown:
                    open_.pop(i)
                    break
        if len(cur) >= 4 and cur[0] == cur[-1]:
            rings.append(cur)
    return [[xy(*p) for p in r] for r in rings]


# ---------------------------------------------------------------- per community
def nearest(points, to):
    return min(points, key=lambda p: math.hypot(p[0] - to[0], p[1] - to[1])) if points else None


def shop_cluster(shops):
    best, at = 0, None
    for p in shops:
        near = [q for q in shops if math.hypot(q[0] - p[0], q[1] - p[1]) <= 150]
        if len(near) > best:
            best, at = len(near), (sum(q[0] for q in near) / len(near), sum(q[1] for q in near) / len(near))
    return (at, best) if best >= 4 else (None, best)


def shore_point(rings, to, ring):
    """The point on the given water rings nearest `to` that lies inside the community."""
    best = None
    for r in rings:
        for p in r:
            if inside(p[0], p[1], ring) or ring_dist(p, ring) < 60:
                d = math.hypot(p[0] - to[0], p[1] - to[1])
                if best is None or d < best[0]:
                    best = (d, p)
    return best[1] if best else None


def clip_line(line, ring, margin=30):
    """The runs of a polyline inside the ring (points within `margin` m of the edge count as inside)."""
    runs, cur = [], []
    for p in line:
        if inside(p[0], p[1], ring) and ring_dist(p, ring) > margin:
            cur.append(p)
        else:
            if len(cur) >= 2:
                runs.append(cur)
            cur = []
    if len(cur) >= 2:
        runs.append(cur)
    return runs


def length(line):
    return sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(line, line[1:]))


def main_roads(roads, ring, bbox):
    by_name = {}
    for name, line, (x0, y0, x1, y1) in roads:
        if x1 < bbox[0] or x0 > bbox[2] or y1 < bbox[1] or y0 > bbox[3]:
            continue
        for run in clip_line(line, ring):
            by_name.setdefault(name, []).append(run)
    scored = []
    for name, runs in by_name.items():
        total = sum(length(r) for r in runs)
        # a road along the boundary keeps slipping in and out of the margin: little of it stays inside
        deep = sum(1 for r in runs for p in r if ring_dist(p, ring) > 120) / max(1, sum(len(r) for r in runs))
        if total >= 300 and deep >= 0.3:
            scored.append((total * (0.5 + deep), name, runs))
    scored.sort(reverse=True)
    out = []
    for _, name, runs in scored[:2]:
        for r in runs:
            s = simplify(r, 25)
            if length(s) >= 120:
                out.append({'name': name, 'line': [lonlat(*p) for p in s]})
    return out


def areas_for(areas, ring, bbox):
    homes, open_ = [], []
    for kind, r, (x0, y0, x1, y1) in areas:
        if x1 < bbox[0] or x0 > bbox[2] or y1 < bbox[1] or y0 > bbox[3]:
            continue
        if area(r) < 8000:
            continue
        # keep areas that overlap the community (a vertex inside, or the community's centre inside it)
        if not any(inside(p[0], p[1], ring) for p in r[:: max(1, len(r) // 40)]) and not inside(*centroid(ring), r):
            continue
        s = simplify(r, 20)
        if len(s) >= 4:
            (homes if kind == 'home' else open_).append([lonlat(*p) for p in s])
    return homes, open_


def build(code, ring_ll, real_starters, lot_keys, pts, roads, areas, water, sat, symbols):
    ring = [xy(*p) for p in ring_ll]
    xs, ys = [p[0] for p in ring], [p[1] for p in ring]
    bbox = (min(xs) - 200, min(ys) - 200, max(xs) + 200, max(ys) + 200)
    mine = {}
    for kind, p, name in pts:
        if bbox[0] <= p[0] <= bbox[2] and bbox[1] <= p[1] <= bbox[3] and inside(p[0], p[1], ring):
            mine.setdefault(kind, []).append((p, name))
    review, notes, places = [], [], []
    lots = set(lot_keys)

    def has(key):
        return any(k.split('.')[-1].split('@')[0] == key or (key.endswith('-') and k.startswith(key)) for k in lots)

    def add(keys, p, note, src='osm'):
        keys = [k for k in keys if has(k)]
        if keys and p is not None:
            places.append({'keys': keys, 'at': lonlat(*p), 'note': note, 'source': src})

    # centre: the hall
    halls = mine.get('hall', []) or mine.get('hall?', [])
    hall = None
    if halls:
        named = [h for h in halls if h[1] and any(w.lower() in h[1].lower() for w in code_words(code))]
        hall = max(named or halls, key=lambda h: ring_dist(h[0], ring))  # the one deepest inside
    centre = hall[0] if hall else None
    if centre is None:
        notes.append('no community hall on the map: the island grows from the middle')
    elif ring_dist(centre, ring) < 80:
        notes.append('the hall is at the edge')
    origin = centre or deepest(ring)
    if centre is not None:
        add(['community-hall'] + TOUCHES, centre, hall[1] or 'community hall')

    shop_at, n_shops = shop_cluster([p for p, _ in mine.get('shop', [])])
    if shop_at is None:
        if has('main-street-'):
            notes.append(f'no shopping street on the map ({n_shops} shops)')
    else:
        add(MAIN_STREET, shop_at, f'shops ({n_shops} within 150 m)')

    # real kinds: starter places and persona places of the same kind, nearest the centre
    wanted = {}
    for k in lots:
        ak = k.split('.')[-1].split('@')[0]
        kind = KIND_KEYS.get(ak)
        if kind:
            wanted.setdefault(kind, []).append(ak)
    for kind, keys in sorted(wanted.items()):
        cands = mine.get(kind, [])
        if kind == 'leisure-centre' and not cands:
            continue
        if cands:
            p, name = min(cands, key=lambda c: math.hypot(c[0][0] - origin[0], c[0][1] - origin[1]))
            add(sorted(set(keys)), p, name or kind)
        elif any(k in real_starters for k in keys):
            notes.append(f'starter place {kind} not on the map')

    # parks: the largest park in the community
    parks = [(area(r), r) for kind, r, (x0, y0, x1, y1) in areas if kind == 'park' and not (x1 < bbox[0] or x0 > bbox[2] or y1 < bbox[1] or y0 > bbox[3])]
    parks = [(a, r) for a, r in parks if inside(*centroid(r), ring)]
    if parks:
        # the point of the largest park deepest inside it and off the water (a park around a lake
        # has its centroid in the lake)
        big = max(parks)[1]
        lakes_here = [w['ring'] for w in water if w['type'] == 'lake' and not (w['box'][2] < bbox[0] or w['box'][0] > bbox[2] or w['box'][3] < bbox[1] or w['box'][1] > bbox[3])]
        add(['neighbourhood-park'], dry_point(big, lakes_here, ring), 'largest park')

    # water places
    wl = [w for w in water if not (w['box'][2] < bbox[0] or w['box'][0] > bbox[2] or w['box'][3] < bbox[1] or w['box'][1] > bbox[3])
          and any(inside(p[0], p[1], ring) or ring_dist(p, ring) < 60 for p in w['ring'][::5])]
    lakes = [w for w in wl if w['type'] == 'lake' and (w.get('name') or '').strip()]
    rivers = [w for w in wl if w['type'] == 'water course']
    if lakes:
        big = max(lakes, key=lambda w: area(w['ring']))
        add(LAKE, shore_point([big['ring']], origin, ring), (big['name'] or 'lake').title())
    if rivers:
        add(RIVER, shore_point([w['ring'] for w in rivers], origin, ring), (rivers[0].get('name') or 'river').title())
    ponds = [w for w in wl if w['type'] == 'lake']
    if ponds:
        small = min(ponds, key=lambda w: math.hypot(*(a - b for a, b in zip(centroid(w['ring']), origin))))
        add(['storm-pond'], centroid(small['ring']), (small.get('name') or 'pond').title())

    # signature landmark
    lk = code.lower()
    sym = [p for name, p in symbols if code in SYMBOLS and SYMBOLS[code] in name and (inside(p[0], p[1], ring) or ring_dist(p, ring) < 300)]
    if has(lk) and sym:
        add([lk], sym[0], f'city symbol building ({SYMBOLS[code]})')
    elif has(lk):
        s = sat.get(code)
        if s and s['exact']:
            p = xy(*s['at'])
            if inside(p[0], p[1], ring) or ring_dist(p, ring) < 150:
                add([lk], p, 'signature landmark (exact pin)', 'satellite index')
            else:
                review.append('landmark pin outside the community')
        else:
            review.append('signature landmark position approximate: place it by hand')

    out = {'centre': lonlat(*centre) if centre else None, 'places': places,
           'roads': main_roads(roads, ring, bbox), 'review': review, 'notes': notes}
    if not out['roads']:
        notes.append('no main road through the community')
    out['homes'], out['open'] = areas_for(areas, ring, bbox)
    if not out['homes']:
        notes.append('no residential areas on the map')
    return out


NAMES = {}


def code_words(code):
    n = NAMES.get(code, '')
    return [w for w in n.replace('/', ' ').split() if len(w) > 3] or [n]


def code_lower(auto):
    return auto.get('_code', '')


def merge_override(auto, ov):
    out = dict(auto)
    if 'centre' in ov:
        out['centre'] = ov['centre']
    if 'roads' in ov:
        out['roads'] = ov['roads']
    taken = {k for p in ov.get('places', []) for k in p['keys']} | set(ov.get('drop', []))
    places = []
    for p in auto['places']:
        keys = [k for k in p['keys'] if k not in taken]
        if keys:
            places.append({**p, 'keys': keys})
    out['places'] = places + [{**p, 'source': p.get('source', 'hand')} for p in ov.get('places', [])]
    out['review'] = [] if ov.get('reviewed') else [r for r in auto['review'] if not ('landmark' in r and code_lower(auto) in taken)]
    out['reviewed'] = bool(ov.get('reviewed'))
    return out


def main(argv):
    cache = Path(argv[argv.index('--cache') + 1]) if '--cache' in argv else None
    only = [a for a in argv if not a.startswith('--') and (not cache or a != str(cache))]
    bounds = json.loads((HERE / 'calgary_boundaries.json').read_text())['communities']
    for r in csv.DictReader((HERE / 'calgary_communities.csv').open()):
        NAMES[r['code']] = r['name']
    real = json.loads((HERE / 'community_real_places.json').read_text())['communities']
    water = [{**w, 'ring': [xy(*p) for p in w['ring']]} for w in json.loads((HERE / 'calgary_water.json').read_text())['water']]
    for w in water:
        w['box'] = (min(q[0] for q in w['ring']), min(q[1] for q in w['ring']), max(q[0] for q in w['ring']), max(q[1] for q in w['ring']))
    plans = ROOT / 'frontend' / 'public' / 'islands'
    previous = json.loads(OUT.read_text())['communities'] if OUT.exists() else {}
    sat = {}
    if SAT_INDEX.exists():
        for r in csv.DictReader(SAT_INDEX.open(encoding='utf-8-sig')):
            sat[r['code']] = {'at': (float(r['건물lon']), float(r['건물lat'])), 'exact': r['위치정확도'] == '정확', 'name': r['건물명']}
    else:
        print('note: no satellite index here; landmark anchors are kept from the previous output')
    osm = fetch(cache)
    pts = []
    for el in osm['points']:
        tags = el.get('tags', {})
        k, p = point_kind(tags), point_of(el)
        if k and p:
            pts.append((k, p, (tags.get('name') or '').strip()))
    symbols = [((el.get('tags', {}).get('name') or '').lower(), point_of(el)) for el in osm['symbols'] if point_of(el)]
    roads = []  # (name, line in metres, bbox), converted once
    for el in osm['roads']:
        name = (el.get('tags', {}).get('name') or '').strip()
        g = el.get('geometry') or []
        if name and len(g) >= 2:
            line = [xy(q['lon'], q['lat']) for q in g]
            roads.append((name, line, (min(q[0] for q in line), min(q[1] for q in line), max(q[0] for q in line), max(q[1] for q in line))))
    areas = []
    for el in osm['areas']:
        t = el.get('tags', {})
        lu, le, am = t.get('landuse'), t.get('leisure'), t.get('amenity')
        if le == 'pitch':
            continue  # pitches are places, not areas
        kind = 'home' if lu == 'residential' else 'park' if le in ('park', 'nature_reserve') else 'open'
        for r in rings_of(el):
            areas.append((kind, r, (min(q[0] for q in r), min(q[1] for q in r), max(q[0] for q in r), max(q[1] for q in r))))
    overrides = json.loads(OVERRIDE.read_text())['communities'] if OVERRIDE.exists() else {}
    result = {}
    for code in sorted(bounds):
        if only and code not in only:
            if code in previous:
                result[code] = previous[code]
            continue
        lot_keys = list(json.loads((plans / f'{code}.json').read_text())['lots'])
        starters = [k.split('.')[-1] for k in real.get(code, {}).get('starter', []) if k.startswith('real.')]
        auto = build(code, bounds[code][0], starters, lot_keys, pts, roads, areas, water, sat, symbols)
        if not sat and code in previous:  # keep landmark anchors without the reference index
            lk = code.lower()
            auto['places'] = [p for p in auto['places'] if lk not in p['keys']] + [p for p in previous[code]['places'] if lk in p['keys'] and p.get('source') == 'satellite index']
            auto['review'] = [r for r in auto['review'] if 'landmark' not in r]
        auto['_code'] = code.lower()
        result[code] = merge_override(auto, overrides[code]) if code in overrides else auto
        result[code].pop('_code', None)
    doc = {
        'about': "Real anchors for island layouts (requirement.md v1.64 §7.8): where a community's centre, places, main roads "
                 "and residential areas really are. Built by supabase/data/build_anchors.py from OpenStreetMap (ODbL, © OpenStreetMap "
                 "contributors) and the satellite index's exact landmark pins; hand fixes in community_anchors_override.json. "
                 "Points rounded to 5 decimals, roads simplified to ~25 m, areas to ~20 m. keys: a lot key's last dotted part "
                 "without '@CODE'; a key ending in '-' matches every lot starting with it.",
        'communities': result,
    }
    OUT.write_text(json.dumps(doc, separators=(',', ':'), ensure_ascii=False))
    need = {c: v['review'] for c, v in result.items() if v['review']}
    print(f'{len(result)} communities, {sum(len(v["places"]) for v in result.values())} anchors, '
          f'{len(need)} need a look, {OUT.stat().st_size // 1024} KB')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
