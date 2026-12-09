#!/usr/bin/env python3
"""
Builds supabase/data/community_real_places.json: the community track's 5 starter steps of every
residential community (requirement.md v1.55 §7.6c): 3 real places the community really has and
2 small touches, mixed (real, touch, real, touch, real).

Real places come from OpenStreetMap (© OpenStreetMap contributors, ODbL) via the Overpass API;
only the derived mapping is stored (community → place keys and public names), never OSM geometry.
community_real_places_override.csv (operator) then adds or removes real places per community.

Rules:
  real places     courts, fields, skate parks, outdoor rinks, splash parks, libraries and curling
                  clubs whose centre lies inside the community boundary. Outdoor pools (private
                  pools cannot be told apart), arenas, leisure centres, tracks and stadiums are left
                  out (big or representative venues belong to personas and landmarks, §7.6c)
  choice          the 2 most distinctive kinds the community has (kinds fewer communities have
                  come first, so communities differ) and, when it has one, its main field (soccer
                  field or ball diamond, whichever it has more of) as the last and biggest step;
                  otherwise a third distinctive kind. Shown in order of size (small first)
  fallback        fewer than 3 real places: Fire pit, Warming hut, Skating rink (skipped when the
                  community already has an outdoor rink)
  persona places  a kind the community's persona track already has (mature suburb: tennis courts,
                  curling club, ball diamond) is not a starter step, so no place appears twice
  small touches   2 per community, chosen so that neighbouring communities differ where possible;
                  no backyard rink where a rink is already a starter step
  footprints      every starter place is a compact little scene (at most 3 x 3 tiles), so all 5 fit
                  the first land stages (§7.6b, §7.8)

Run: python3 -I supabase/data/build_real_places.py [--cache <file.json>]
(--cache reuses a saved Overpass answer, or saves it there on the first run.)
"""
import csv
import hashlib
import json
import math
import sys
import urllib.parse
import urllib.request
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / 'community_real_places.json'
FOUND = HERE / 'community_real_places_found.json'
OVERRIDE = HERE / 'community_real_places_override.csv'
BBOX = '50.84,-114.32,51.22,-113.85'  # south, west, north, east (Calgary)

# Real place kinds: key, label, footprint (tiles). Order = tie-break order.
REAL = {
    'real.basketball-court': ('Basketball court', [2, 2]),
    'real.pickleball-courts': ('Pickleball courts', [2, 2]),
    'real.volleyball-court': ('Volleyball court', [2, 2]),
    'real.splash-park': ('Splash park', [2, 2]),
    'real.tennis-courts': ('Tennis courts', [3, 2]),
    'real.outdoor-rink': ('Outdoor rink', [3, 2]),
    'real.skate-park': ('Skate park', [3, 2]),
    'real.curling-club': ('Curling club', [3, 2]),
    'real.library': ('Library', [3, 2]),
    'real.soccer-field': ('Soccer field', [3, 3]),
    'real.ball-diamond': ('Ball diamond', [3, 3]),
}
TOUCHES = {
    'touch.little-free-library': ('Little Free Library', [1, 1]),
    'touch.community-mailbox': ('Community mailbox', [1, 1]),
    'touch.flower-bench': ('Bench with flower pots', [1, 1]),
    'touch.bird-feeder-tree': ('Bird-feeder tree', [1, 1]),
    'touch.bus-stop': ('Bus stop', [2, 1]),
    'touch.snowman-corner': ('Snowman corner', [2, 2]),
    'touch.backyard-rink': ('Backyard rink', [2, 2]),
}
FALLBACK = ['fire-pit', 'warming-hut', 'skating-rink']  # existing models (§7.6c)
FIELDS = ('real.soccer-field', 'real.ball-diamond')
# Places a persona track already has (supabase/data/build_map.json): a starter step never repeats
# them, so no place appears twice on one build map (§7.6c).
PERSONA_PLACES = {'mature_suburb': {'real.tennis-courts', 'real.curling-club', 'real.ball-diamond'}}

QUERY = f"""
[out:json][timeout:180];
(
  nwr["leisure"="pitch"]({BBOX});
  nwr["leisure"="ice_rink"]({BBOX});
  nwr["leisure"="sports_centre"]["sport"~"curling"]({BBOX});
  nwr["leisure"="skatepark"]({BBOX});
  nwr["leisure"="splash_pad"]({BBOX});
  nwr["playground"="splash_pad"]({BBOX});
  nwr["leisure"="water_park"]({BBOX});
  nwr["amenity"="library"]({BBOX});
);
out center tags;
"""


def kind(tags):
    """The real place key of an OSM element, or None when it is left out."""
    sport = set((tags.get('sport') or '').split(';'))
    leisure = tags.get('leisure')
    name = (tags.get('name') or '').lower()
    covered = tags.get('covered') == 'yes' or tags.get('indoor') == 'yes' or 'building' in tags
    if any(w in name for w in ('racetrack', 'stadium', 'raceway')):
        return None
    if tags.get('amenity') == 'library':
        return 'real.library'
    if 'curling' in sport:
        return 'real.curling-club'
    if leisure in ('splash_pad', 'water_park') or tags.get('playground') == 'splash_pad' or 'spray park' in name or 'wading pool' in name:
        return 'real.splash-park'
    if leisure == 'skatepark' or 'skateboard' in sport:
        return 'real.skate-park'
    if leisure == 'ice_rink' or sport & {'ice_hockey', 'ice_skating', 'hockey'}:
        return None if covered else 'real.outdoor-rink'
    if leisure != 'pitch':
        return None
    for s, k in (('basketball', 'real.basketball-court'), ('pickleball', 'real.pickleball-courts'),
                 ('volleyball', 'real.volleyball-court'), ('beachvolleyball', 'real.volleyball-court'),
                 ('tennis', 'real.tennis-courts'), ('soccer', 'real.soccer-field'),
                 ('baseball', 'real.ball-diamond'), ('softball', 'real.ball-diamond')):
        if s in sport:
            return k
    return None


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


def fetch(cache):
    if cache and cache.exists():
        return json.loads(cache.read_text())
    req = urllib.request.Request(
        'https://overpass-api.de/api/interpreter',
        data=urllib.parse.urlencode({'data': QUERY}).encode(),
        headers={'User-Agent': 'MakeCalgaryTalk-data-build/1.0'},
    )
    with urllib.request.urlopen(req, timeout=300) as r:
        data = json.loads(r.read())
    if cache:
        cache.write_text(json.dumps(data))
    return data


def neighbours(bounds):
    """Communities whose boundaries come within ~60 m of each other."""
    kx = math.cos(math.radians(51.05)) * 111320
    pts = {c: [(lon * kx, lat * 110540) for ring in rings for lon, lat in ring] for c, rings in bounds.items()}
    box = {c: (min(p[0] for p in v), min(p[1] for p in v), max(p[0] for p in v), max(p[1] for p in v)) for c, v in pts.items()}
    near = {c: set() for c in bounds}
    codes = sorted(bounds)
    for i, a in enumerate(codes):
        for b in codes[i + 1:]:
            A, B = box[a], box[b]
            if A[2] + 60 < B[0] or B[2] + 60 < A[0] or A[3] + 60 < B[1] or B[3] + 60 < A[1]:
                continue
            cell = {(round(x / 60), round(y / 60)) for x, y in pts[a]}
            if any((round(x / 60) + dx, round(y / 60) + dy) in cell for x, y in pts[b] for dx in (-1, 0, 1) for dy in (-1, 0, 1)):
                near[a].add(b)
                near[b].add(a)
    return near


def main():
    cache = Path(sys.argv[sys.argv.index('--cache') + 1]) if '--cache' in sys.argv else None
    bounds = json.loads((HERE / 'calgary_boundaries.json').read_text())['communities']
    found = {c: {} for c in bounds}  # code -> key -> public name ('' when unnamed)
    count = {c: Counter() for c in bounds}  # code -> key -> how many OSM elements
    for el in fetch(cache)['elements']:
        tags = el.get('tags', {})
        k = kind(tags)
        p = el.get('center') or ({'lon': el['lon'], 'lat': el['lat']} if 'lon' in el else None)
        if not k or not p:
            continue
        for code, rings in bounds.items():
            if any(inside(p['lon'], p['lat'], r) for r in rings):
                name = (tags.get('name') or '').strip()
                count[code][k] += 1
                if k not in found[code] or (name and not found[code][k]):
                    found[code][k] = name
                break

    if OVERRIDE.exists():
        rows = [r for r in csv.DictReader(l for l in OVERRIDE.open() if not l.startswith('#'))]
        for r in rows:
            code, key = r['code'].strip(), r['place'].strip()
            if code not in found or key not in REAL:
                sys.exit(f'override: unknown community or place: {r}')
            if r['action'].strip() == 'add':
                found[code][key] = (r.get('name') or '').strip()
            elif r['action'].strip() == 'remove':
                found[code].pop(key, None)

    personas = {r['code']: r['persona'] for r in csv.DictReader((HERE / 'community_personas.csv').open())}
    have = Counter(k for v in found.values() for k in v)
    order = list(REAL)
    near = neighbours(bounds)
    pairs = sorted(((a, b) for i, a in enumerate(TOUCHES) for b in list(TOUCHES)[i + 1:]))
    touch_of = {}
    out = {}
    found_out = {}
    for code in sorted(bounds):
        skip = PERSONA_PLACES.get(personas.get(code, ''), set())
        places = {k: v for k, v in found[code].items() if k not in skip}
        fields = sorted((k for k in FIELDS if k in places), key=lambda k: (-count[code][k], order.index(k)))
        rest = sorted((k for k in places if k not in FIELDS), key=lambda k: (have[k], order.index(k)))
        chosen = rest[:2] + fields[:1]
        chosen += [k for k in rest[2:] + fields[1:] if k not in chosen][: 3 - len(chosen)]
        chosen.sort(key=lambda k: (REAL[k][1][0] * REAL[k][1][1], order.index(k)))
        fill = [f for f in FALLBACK if not (f == 'skating-rink' and 'real.outdoor-rink' in places)]
        reals = chosen + fill[: 3 - len(chosen)]
        h = int(hashlib.sha256(code.encode()).hexdigest(), 16)
        ranked = pairs[h % len(pairs):] + pairs[: h % len(pairs)]
        rink = 'real.outdoor-rink' in reals or 'skating-rink' in reals
        ok = [p for p in ranked if not (rink and 'touch.backyard-rink' in p)]
        taken = {touch_of[n] for n in near[code] if n in touch_of}
        pair = next((p for p in ok if p not in taken), ok[0])
        touch_of[code] = pair
        starter = [reals[0], pair[0], reals[1], pair[1], reals[2]]
        out[code] = {'starter': starter}
        names = {k: places[k] for k in chosen if places[k]}
        if names:
            out[code]['names'] = names
        found_out[code] = [{'key': k, 'name': v} if v else {'key': k} for k, v in sorted(found[code].items(), key=lambda kv: order.index(kv[0]))]

    data = {
        'about': 'Community track starter steps (requirement.md v1.55 §7.6c), built by supabase/data/build_real_places.py from OpenStreetMap (ODbL) and community_real_places_override.csv. starter = the 5 steps in order (real, touch, real, touch, real); names = public names shown on labels. Every real place found is in community_real_places_found.json (for review).',
        'kinds': {k: {'label': v[0], 'tiles': v[1]} for k, v in {**REAL, **TOUCHES}.items()},
        'communities': out,
    }
    OUT.write_text(json.dumps(data, separators=(',', ':'), ensure_ascii=False) + '\n')
    FOUND.write_text(json.dumps({'about': 'Every real place found per community (OpenStreetMap, ODbL, after the operator override), for review. Built by build_real_places.py.', 'communities': found_out}, indent=1, ensure_ascii=False) + '\n')
    n_real = Counter(sum(1 for k in v['starter'] if k.startswith('real.')) for v in out.values())
    print(f'{len(out)} communities; real places in the starter steps: {dict(sorted(n_real.items()))}')
    print('no real place found:', ' '.join(c for c, v in found_out.items() if not v))


if __name__ == '__main__':
    main()
