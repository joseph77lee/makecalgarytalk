#!/usr/bin/env python3
"""
Builds the map's layout skeleton (requirement.md v2.3 principle 8, §4.5, §10.2), in the same scene
units and radial compression as build_fort_scene.py (1 unit = 10 m, x east, z south, origin the
fort; true scale within 1.5 km, then distances shrink to 22 %):

- lines, each tagged with the era it is drawn from (every line is a reserved corridor from the
  start, so nothing is ever placed where a line will come):
    trail   the historic trails (Macleod south, Edmonton north, Morley west), Fort Era; from the
            fort clearing to the edge of the city view (calgary_routes.json, build_routes.py)
    rail    the CPR main line, Railway Era (calgary_routes.json)
    ctrain  the CTrain Red and Blue lines, a later era (calgary_ctrain.json)
    road    each community's one or two real main roads (community_anchors.json), drawn as its
            village's main streets once it is independent
  Every line is kept out of the fort clearing (pushed onto a circle around it).
- communities: each community's outline (calgary_boundaries.json, smoothed), its centre (the
  community hall from community_anchors.json, else the outline's centroid), and its residential
  (`homes`) and open (`open`: parks, schools, shopping, ...) areas.

  python3 -I data/calgary/map/build_city_layout.py frontend/src/modules/map/cityLayout.json

Static data, served with the app. Re-run when a source changes. Data: City of Calgary Open Data
(boundaries, Open Government Licence – City of Calgary); OpenStreetMap (© OpenStreetMap
contributors, ODbL: routes, CTrain, main roads, homes/open areas).
"""
import json
import math
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))  # build_fort_scene sits next to this script
from build_fort_scene import CITY_HALF, FORT, M_PER_DEG_LAT, M_PER_DEG_LON, UNIT_M, centroid, compress, simplify, to_scene  # noqa: E402

SRC = HERE.parent / 'source'
FORT_KEEP = 10.5
GRID_CELL = 2.0  # units per cell of a community's area grid  # lines stay this far from the fort's centre (FORT_CLEAR 9 plus a margin)

# Where each trail heads beyond the city (lon, lat): it is extended toward it to the edge of the city view.
TRAIL_TOWARD = {
    'macleod': (-113.41, 49.72),  # Fort Macleod
    'edmonton': (-113.99, 51.30),  # north, toward Fort Edmonton
    'morley': (-114.47, 51.19),  # up the Bow valley toward Cochrane and Morleyville
}


def densify_lonlat(line, step_m=50.0):
    out = [line[0]]
    for (alon, alat), (blon, blat) in zip(line, line[1:]):
        d = math.hypot((blon - alon) * M_PER_DEG_LON, (blat - alat) * M_PER_DEG_LAT)
        n = max(1, int(d / step_m))
        for k in range(1, n + 1):
            out.append((alon + (blon - alon) * k / n, alat + (blat - alat) * k / n))
    return out


def lonlat_of(x, z):
    return FORT[0] + x * UNIT_M / M_PER_DEG_LON, FORT[1] - z * UNIT_M / M_PER_DEG_LAT


def keep_out_of_fort(pts):
    """True-scale scene points; points inside FORT_KEEP move out to the circle (densified near it)."""
    dense = [pts[0]]
    for (ax, az), (bx, bz) in zip(pts, pts[1:]):
        d = math.hypot(bx - ax, bz - az)
        near = min(math.hypot(ax, az), math.hypot(bx, bz)) < FORT_KEEP + 40 or d > 30
        n = max(1, int(d / 1.0)) if near else 1
        for k in range(1, n + 1):
            dense.append((ax + (bx - ax) * k / n, az + (bz - az) * k / n))
    out = []
    for x, z in dense:
        r = math.hypot(x, z)
        if r < FORT_KEEP:
            if r < 1e-6:
                x, z, r = 0.0, FORT_KEEP, FORT_KEEP
            x, z = x / r * FORT_KEEP, z / r * FORT_KEEP
        out.append((x, z))
    return out


def extend_toward(pts, target_lonlat):
    """Adds true-scale points from the last one toward a far target until the compressed line leaves the city view."""
    tx, tz = to_scene(*target_lonlat)
    lx, lz = pts[-1]
    d = math.hypot(tx - lx, tz - lz)
    ux, uz = (tx - lx) / d, (tz - lz) / d
    out = list(pts)
    for k in range(1, 2000):
        x, z = lx + ux * k * 50, lz + uz * k * 50
        out.append((x, z))
        cx, cz = compress(x, z)
        if max(abs(cx), abs(cz)) > CITY_HALF:
            break
    return out


def extend_straight(pts):
    (ax, az), (bx, bz) = pts[-2], pts[-1]
    d = math.hypot(bx - ax, bz - az) or 1
    far = lonlat_of(bx + (bx - ax) / d * 3000, bz + (bz - az) / d * 3000)
    return extend_toward(pts, far)


def clip_to_view(pts):
    """Compressed points; keeps the first stretch inside the city view, cut at its edge."""
    lim = CITY_HALF - 1
    inside = lambda q: max(abs(q[0]), abs(q[1])) <= lim

    def edge(a, b):  # the point where a (inside) -> b (outside) crosses the edge
        t = 1.0
        for ap, bp in ((a[0], b[0]), (a[1], b[1])):
            if abs(bp) > lim and bp != ap:
                t = min(t, (math.copysign(lim, bp) - ap) / (bp - ap))
        return a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t

    out = []
    for i, q in enumerate(pts):
        if inside(q):
            if not out and i > 0:
                out.append(edge(q, pts[i - 1]))
            out.append(q)
        elif out:
            out.append(edge(out[-1], q))
            break
    return out


def finish(true_pts, tol=0.3):
    pts = keep_out_of_fort(true_pts)
    pts = clip_to_view([compress(x, z) for x, z in pts])
    pts = simplify(pts, tol)
    return [[round(x, 1), round(z, 1)] for x, z in pts]


def fill(grid, w, h, x0, z0, ring, value):
    """Scanline fill of one ring into the grid (cell centres inside the ring get the value)."""
    edges = list(zip(ring, ring[1:] + ring[:1]))
    zs = [q[1] for q in ring]
    r0 = max(0, int((min(zs) - z0) / GRID_CELL))
    r1 = min(h - 1, int((max(zs) - z0) / GRID_CELL) + 1)
    for row in range(r0, r1 + 1):
        zc = z0 + (row + 0.5) * GRID_CELL
        xs = sorted(ax + (zc - az) * (bx - ax) / (bz - az) for (ax, az), (bx, bz) in edges if (az > zc) != (bz > zc))
        for i in range(0, len(xs) - 1, 2):
            c0 = max(0, math.ceil((xs[i] - x0) / GRID_CELL - 0.5))
            c1 = min(w - 1, math.floor((xs[i + 1] - x0) / GRID_CELL - 0.5))
            for col in range(c0, c1 + 1):
                if value == 'l' or grid[row * w + col] != '.':  # homes and open areas only inside the outline
                    grid[row * w + col] = value


def area_grid(outline, homes, open_, water=()):
    """A community's land as a coarse grid: '.' outside, 'l' land, 'h' homes, 'o' open (parks, schools, shops...),
    lakes and ponds count as open; run-length coded row by row ('l12h3o5...'); the map fills homes first and never builds on open areas."""
    if not outline:
        return None
    xs = [q[0] for r in outline for q in r]
    zs = [q[1] for r in outline for q in r]
    x0 = math.floor(min(xs) / GRID_CELL) * GRID_CELL
    z0 = math.floor(min(zs) / GRID_CELL) * GRID_CELL
    w = int((max(xs) - x0) / GRID_CELL) + 1
    h = int((max(zs) - z0) / GRID_CELL) + 1
    grid = ['.'] * (w * h)
    for r in outline:
        fill(grid, w, h, x0, z0, r, 'l')
    for r in homes:
        fill(grid, w, h, x0, z0, r, 'h')
    for r in list(open_) + list(water):
        fill(grid, w, h, x0, z0, r, 'o')
    runs = []
    for v in grid:
        if runs and runs[-1][0] == v:
            runs[-1][1] += 1
        else:
            runs.append([v, 1])
    return {'x0': x0, 'z0': z0, 'w': w, 'h': h, 'cell': GRID_CELL, 'rle': ''.join(f'{v}{n}' for v, n in runs)}


def overlaps(a, b):
    ax = [q[0] for q in a]; az = [q[1] for q in a]; bx = [q[0] for q in b]; bz = [q[1] for q in b]
    return min(ax) <= max(bx) and min(bx) <= max(ax) and min(az) <= max(bz) and min(bz) <= max(az)


def area(ring):
    return abs(sum(x1 * z2 - x2 * z1 for (x1, z1), (x2, z2) in zip(ring, ring[1:] + ring[:1]))) / 2


def chaikin(ring):
    out = []
    for (ax, az), (bx, bz) in zip(ring, ring[1:] + ring[:1]):
        out.append((0.75 * ax + 0.25 * bx, 0.75 * az + 0.25 * bz))
        out.append((0.25 * ax + 0.75 * bx, 0.25 * az + 0.75 * bz))
    return out


def scene_ring(lonlat_ring, tol, smooth=False, min_area=1.0):
    pts = [compress(*to_scene(lon, lat)) for lon, lat in lonlat_ring]
    if len(pts) > 1 and pts[0] == pts[-1]:
        pts = pts[:-1]
    pts = simplify(pts + [pts[0]], tol)[:-1]
    if smooth and len(pts) >= 4:
        pts = simplify(chaikin(pts) + [chaikin(pts)[0]], tol * 0.5)[:-1]
    if len(pts) < 3 or area(pts) < min_area:
        return None
    return [[round(x, 1), round(z, 1)] for x, z in pts]


def road_chains(roads):
    """A community's road pieces (OSM ways, often both carriageways) as a few chains per road name, in scene units."""
    by_name = {}
    for road in roads:
        by_name.setdefault(road['name'], []).append(finish([to_scene(*p) for p in densify_lonlat(road['line'])], 0.3))
    out = []
    for name, pieces in sorted(by_name.items()):
        pieces = [list(map(tuple, p)) for p in pieces if len(p) >= 2]
        # Drop pieces that run beside a longer one (the other carriageway).
        pieces.sort(key=lambda p: -sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(p, p[1:])))
        kept = []
        for p in pieces:
            near = lambda q: any(min(math.hypot(q[0] - k[0], q[1] - k[1]) for k in dense([c])) < 0.8 for c in kept)
            if kept and all(near(q) for q in dense([p])[::2]):
                continue
            kept.append(p)
        chains = [list(p) for p in kept]
        joined = True
        while joined:  # join chains end to end until nothing more joins
            joined = False
            for i in range(len(chains)):
                for j in range(len(chains)):
                    if i == j:
                        continue
                    a, b = chains[i], chains[j]
                    for left, right in ((a, b), (a, b[::-1]), (a[::-1], b), (a[::-1], b[::-1])):
                        if math.dist(left[-1], right[0]) < 1.0:
                            chains[i] = left + right[1:]
                            del chains[j]
                            joined = True
                            break
                    if joined:
                        break
                if joined:
                    break
        for c in chains:
            c = simplify(c, 0.3)
            out.append((name, [[round(x, 1), round(z, 1)] for x, z in c]))
    return out


def dense(lines, step=0.5):
    out = []
    for p in lines:
        out.append(p[0])
        for a, b in zip(p, p[1:]):
            n = max(1, int(math.dist(a, b) / step))
            out += [(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) for k in range(1, n + 1)]
    return out


def main(out):
    lines = []
    routes = {r['id']: r for r in json.loads((SRC / 'calgary_routes.json').read_text())['routes']}
    for rid in ('macleod', 'edmonton', 'morley'):
        r = routes[rid]
        pts = [to_scene(*p) for p in densify_lonlat(r['line'])]
        if rid == 'macleod':
            pts = [(0.0, FORT_KEEP)] + pts  # out of the gate (south)
        elif rid == 'edmonton':
            fx, fz = pts[0]
            d = math.hypot(fx, fz)
            pts = [(fx / d * FORT_KEEP, fz / d * FORT_KEEP)] + pts  # across the Bow by the fort
        else:
            pts = [to_scene(*routes['edmonton']['line'][0])] + pts  # branches off at the north bank
        pts = extend_toward(pts, TRAIL_TOWARD[rid])
        lines.append({'id': rid, 'kind': 'trail', 'era': 'fort', 'name': r['name'], 'points': finish(pts)})
    cpr = routes['cpr']
    pts = [to_scene(*p) for p in densify_lonlat(cpr['line'])]
    pts = extend_straight(extend_straight(pts)[::-1])[::-1]
    lines.append({'id': 'cpr', 'kind': 'rail', 'era': 'railway', 'name': cpr['name'], 'points': finish(pts)})

    ctrain = json.loads((SRC / 'calgary_ctrain.json').read_text())
    for l in ctrain['lines']:
        pts = [to_scene(*p) for p in densify_lonlat(l['track'])]
        lines.append({'id': f"ctrain-{l['line'].lower()}", 'kind': 'ctrain', 'era': 'later', 'name': f"CTrain {l['line']} Line",
                      'points': finish(pts)})

    anchors = json.loads((SRC / 'community_anchors.json').read_text())['communities']
    bounds = json.loads((SRC / 'calgary_boundaries.json').read_text())['communities']
    communities = {}
    road_count = 0
    lakes = [r for r in (scene_ring(w['ring'], 0.3, min_area=0.5) for w in json.loads((SRC / 'calgary_water.json').read_text())['water']
                         if w['type'] == 'lake') if r]
    for code, rings in sorted(bounds.items()):
        a = anchors.get(code, {})
        outline = [r for r in (scene_ring(ring, 0.5, smooth=True, min_area=4) for ring in rings) if r]
        outline.sort(key=area, reverse=True)
        centre = a.get('centre') or centroid(rings)
        cx, cz = compress(*to_scene(*centre))
        communities[code] = {
            'outline': outline,
            'centre': [round(cx, 1), round(cz, 1)],
            'grid': area_grid(outline,
                              [r for r in (scene_ring(ring, 0.3, min_area=0.5) for ring in a.get('homes') or []) if r],
                              [r for r in (scene_ring(ring, 0.3, min_area=0.5) for ring in a.get('open') or []) if r],
                              [r for r in lakes if outline and overlaps(r, outline[0])]),
        }
        for i, (name, pts) in enumerate(road_chains(a.get('roads') or [])):
            if len(pts) >= 2 and sum(math.hypot(b[0] - p[0], b[1] - p[1]) for p, b in zip(pts, pts[1:])) >= 1.0:
                lines.append({'id': f'{code}-{i}', 'kind': 'road', 'era': 'fort', 'community': code, 'name': name, 'points': pts})
                road_count += 1

    doc = {
        'about': 'GENERATED by data/calgary/map/build_city_layout.py. Scene units (1 = 10 m, x east, z south, origin Fort Calgary), '
                 'radially compressed like fortScene.json. Boundaries: City of Calgary Open Data (Open Government Licence – City of Calgary); '
                 'routes, CTrain, main roads, homes/open areas: (c) OpenStreetMap contributors, ODbL.',
        'fortKeep': FORT_KEEP,
        'lines': lines,
        'communities': communities,
    }
    Path(out).write_text(json.dumps(doc, separators=(',', ':')))
    pts = sum(len(l['points']) for l in lines)
    print(f'wrote {out}: {len(lines)} lines ({road_count} community roads, {pts} points), {len(communities)} communities, '
          f'{Path(out).stat().st_size // 1024} KB')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    main(sys.argv[1])
