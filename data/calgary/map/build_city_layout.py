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
- links: the road from each community's village to the plaza in front of the fort gate, as one
  tree found by cost-based grid pathfinding (prefers trails and earlier links, fords rivers);
  drawn only for villages that exist (requirement v2.4 §4.5).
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
from build_fort_scene import CITY_HALF, FORT, M_PER_DEG_LAT, M_PER_DEG_LON, UNIT_M, centroid, chamfer, compress, simplify, to_scene  # noqa: E402
import struct  # noqa: E402
import zlib  # noqa: E402

SRC = HERE.parent / 'source'
FORT_KEEP = 10.5  # lines stay this far from the fort's centre (FORT_CLEAR 9 plus a margin)
PLAZA = (0.0, 13.5)  # the plaza in front of the fort gate (south): the root of every road
LINK_STEP = 6.0  # grid step of the city links' pathfinding (scene units)
SETTLEMENT_HALF = 110.0  # the settlement's square around the fort (PAN_LIMIT in scene.ts)
GRID_CELL = 2.0  # units per cell of a community's area grid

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


class WaterDistance:
    """Distance (scene units) to the drawn city water, from cityWater.png (written by
    build_fort_scene.py, the mask the map draws the rivers from), at half its resolution."""

    def __init__(self, png_path):
        data = Path(png_path).read_bytes()
        pos, idat, size = 8, b'', 0
        while pos < len(data):
            length = struct.unpack('>I', data[pos:pos + 4])[0]
            kind = data[pos + 4:pos + 8]
            body = data[pos + 8:pos + 8 + length]
            if kind == b'IHDR':
                size = struct.unpack('>I', body[:4])[0]
            elif kind == b'IDAT':
                idat += body
            pos += 12 + length
        raw = zlib.decompress(idat)
        n2 = size // 2
        grid = bytearray(n2 * n2)
        row = size + 1  # each row starts with filter byte 0 (written that way)
        for r in range(n2):
            a = raw[2 * r * row + 1:2 * r * row + 1 + size]
            b = raw[(2 * r + 1) * row + 1:(2 * r + 1) * row + 1 + size]
            for c in range(n2):
                if a[2 * c] or a[2 * c + 1] or b[2 * c] or b[2 * c + 1]:
                    grid[r * n2 + c] = 1
        self.n = n2
        self.unit = CITY_HALF * 2 / n2
        self.d = chamfer(grid, n2)

    def at(self, x, z):
        c = int((x + CITY_HALF) / self.unit)
        r = int((z + CITY_HALF) / self.unit)
        if c < 0 or r < 0 or c >= self.n or r >= self.n:
            return 99.0
        return self.d[r * self.n + c] * self.unit


def keep_off_water(points, water, clear=2.0, keep_ends=True):
    """Pushes points that lie on or next to the drawn water out to `clear` units (down the
    distance gradient), so a road never runs over the river where the coarse field calls it land.
    Points that cross a river (deep inside it) are left alone: those are fords."""
    out = []
    for i, (x, z) in enumerate(points):
        if keep_ends and i in (0, len(points) - 1):
            out.append([x, z])
            continue
        d = water.at(x, z)
        if d == 0 or d >= clear:
            out.append([x, z])
            continue
        for _ in range(8):
            gx = water.at(x + 1.5, z) - water.at(x - 1.5, z)
            gz = water.at(x, z + 1.5) - water.at(x, z - 1.5)
            g = math.hypot(gx, gz)
            if g == 0:
                break
            x += gx / g * (clear - d + 0.3)
            z += gz / g * (clear - d + 0.3)
            d = water.at(x, z)
            if d >= clear:
                break
        out.append([round(x, 1), round(z, 1)])
    return out


def out_of_river(points, bank, longest=14.0, clear=2.5):
    """Resamples a line every unit; any run of points in the water (bank < 0) longer than
    `longest` units is a stretch lying along a river, not a crossing: its points move down the
    bank-distance gradient onto land (`clear` units out). Crossings are left as they are."""
    dense = []
    for (ax, az), (bx, bz) in zip(points, points[1:]):
        n = max(1, int(math.hypot(bx - ax, bz - az)))
        for k in range(n):
            dense.append([ax + (bx - ax) * k / n, az + (bz - az) * k / n])
    dense.append(list(points[-1]))
    inside = lambda q: bank(q[0], q[1]) is not None
    wet = [inside(q) and bank(q[0], q[1]) < 0 for q in dense]
    i = 0
    moved = False
    while i < len(dense):
        if not wet[i]:
            i += 1
            continue
        j = i
        while j < len(dense) and wet[j]:
            j += 1
        if j - i > longest:
            moved = True
            for k in range(i, j):
                x, z = dense[k]
                for _ in range(12):
                    d = bank(x, z)
                    if d is None or d >= clear:
                        break
                    gx = (bank(x + 1, z) or 0) - (bank(x - 1, z) or 0)
                    gz = (bank(x, z + 1) or 0) - (bank(x, z - 1) or 0)
                    g = math.hypot(gx, gz) or 1
                    x, z = x + gx / g * 1.2, z + gz / g * 1.2
                dense[k] = [x, z]
        i = j
    if not moved:
        return points
    return [[round(x, 1), round(z, 1)] for x, z in simplify([tuple(q) for q in dense], 0.3)]


def around_meanders(points, bank, gap=45.0, step=1.0):
    """Where a line crosses a river and crosses it back within `gap` units (a river bend lying
    across its way), the stretch is rerouted on land around the bend (A* on a 1-unit grid, water
    impassable), so a trail does not ford the same river twice for nothing."""
    import heapq
    dense = []
    for (ax, az), (bx, bz) in zip(points, points[1:]):
        n = max(1, int(math.hypot(bx - ax, bz - az) / step))
        for k in range(n):
            dense.append((ax + (bx - ax) * k / n, az + (bz - az) * k / n))
    dense.append(tuple(points[-1]))
    wet = [bank(x, z) is not None and bank(x, z) < 0.5 for x, z in dense]
    runs = []
    i = 0
    while i < len(dense):
        if wet[i]:
            j = i
            while j < len(dense) and wet[j]:
                j += 1
            runs.append((i, j))
            i = j
        else:
            i += 1
    changed = False
    out = list(dense)
    for (a0, a1), (b0, b1) in zip(runs, runs[1:]):
        if a0 == 0 or b1 >= len(dense) or (b0 - a1) * step > gap:
            continue
        s0 = max(0, a0 - 3)
        s1 = min(len(dense) - 1, b1 + 3)
        (sx, sz), (ex, ez) = dense[s0], dense[s1]
        lo_x, hi_x = min(sx, ex) - 40, max(sx, ex) + 40
        lo_z, hi_z = min(sz, ez) - 40, max(sz, ez) + 40
        key = lambda x, z: (round(x), round(z))
        start, goal = key(sx, sz), key(ex, ez)
        best = {start: 0.0}
        prev = {}
        heap = [(0.0, start)]
        found = False
        while heap:
            _, c = heapq.heappop(heap)
            if c == goal:
                found = True
                break
            for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)):
                m = (c[0] + dx, c[1] + dz)
                if not (lo_x <= m[0] <= hi_x and lo_z <= m[1] <= hi_z):
                    continue
                d = bank(*m)
                if d is None or d < 1.5:
                    continue
                ng = best[c] + math.hypot(dx, dz)
                if ng < best.get(m, math.inf):
                    best[m] = ng
                    prev[m] = c
                    heapq.heappush(heap, (ng + math.hypot(m[0] - goal[0], m[1] - goal[1]), m))
        if not found:
            continue
        path = [goal]
        while path[-1] != start:
            path.append(prev[path[-1]])
        path = path[::-1]
        if len(path) * step > 3.5 * (s1 - s0) * step + 20:
            continue  # too far around: keep the fords
        out = out[:s0] + [tuple(map(float, q)) for q in path] + out[s1 + 1:]
        changed = True
        break  # one bend per call (indices change); the caller's next build pass handles more
    if not changed:
        return points
    return [[round(x, 1), round(z, 1)] for x, z in simplify(out, 0.4)]


def read_field(f, x, z):
    """Bilinear read of a fortScene distance field (as scene.ts readField); None outside it."""
    fx = (x + f['half']) / f['step']
    fz = (z + f['half']) / f['step']
    n = f['size']
    if fx < 0 or fz < 0 or fx > n - 1 or fz > n - 1:
        return None
    ix = min(n - 2, int(fx))
    iz = min(n - 2, int(fz))
    tx, tz = fx - ix, fz - iz
    v = f['values']
    return (v[iz * n + ix] * (1 - tx) + v[iz * n + ix + 1] * tx) * (1 - tz) + (v[(iz + 1) * n + ix] * (1 - tx) + v[(iz + 1) * n + ix + 1] * tx) * tz


def kept_indices(points, tol):
    """Douglas–Peucker, returning the indices it keeps."""
    keep = {0, len(points) - 1}
    stack = [(0, len(points) - 1)]
    while stack:
        a, b = stack.pop()
        if b - a < 2:
            continue
        (ax, az), (bx, bz) = points[a], points[b]
        best, at = -1.0, a
        for i in range(a + 1, b):
            px, pz = points[i]
            dx, dz = bx - ax, bz - az
            l2 = dx * dx + dz * dz
            t = 0.0 if l2 == 0 else max(0.0, min(1.0, ((px - ax) * dx + (pz - az) * dz) / l2))
            d = math.hypot(px - ax - t * dx, pz - az - t * dz)
            if d > best:
                best, at = d, i
        if best > tol:
            keep.add(at)
            stack += [(a, at), (at, b)]
    return sorted(keep)


def city_links(communities, lines, scene, water):
    """
    The road that would link each community's village to the fort plaza, as one tree (§4.5,
    requirement v2.4): communities nearest the fort first; each route is a cost-based path on a
    coarse grid that prefers the historic trails and earlier routes (so roads merge and branch),
    crosses rivers only where it must (fords) and stops where it meets the network. Fixed by the
    data, so a road never moves when villages appear; the map draws only the routes of villages
    that exist.
    """
    import heapq
    fine, coarse = scene['field'], scene['city']['field']
    bank = lambda x, z: (read_field(fine, x, z) if read_field(fine, x, z) is not None else read_field(coarse, x, z) or coarse['cap'])
    n = int(CITY_HALF * 2 / LINK_STEP) + 1
    pos = lambda i: (-CITY_HALF + (i % n) * LINK_STEP, -CITY_HALF + (i // n) * LINK_STEP)
    cell = lambda x, z: int(round((z + CITY_HALF) / LINK_STEP)) * n + int(round((x + CITY_HALF) / LINK_STEP))
    factor = [1.0] * (n * n)
    blocked = bytearray(n * n)
    def mark(points, radius, fn):
        for (ax, az), (bx, bz) in zip(points, points[1:]):
            k = max(1, int(math.hypot(bx - ax, bz - az) / 2))
            for t in range(k + 1):
                x, z = ax + (bx - ax) * t / k, az + (bz - az) * t / k
                r = int(radius / LINK_STEP) + 1
                c0 = cell(x, z)
                for dz in range(-r, r + 1):
                    for dx in range(-r, r + 1):
                        c = c0 + dz * n + dx
                        if 0 <= c < n * n:
                            cx, cz = pos(c)
                            if math.hypot(cx - x, cz - z) <= radius:
                                fn(c)
    for i in range(n * n):
        x, z = pos(i)
        if math.hypot(x, z) < FORT_KEEP + 1.5:
            blocked[i] = 1
        # Water as drawn (the mask), so narrow winding rivers count too.
        if water.at(x, z) < 1.0:
            factor[i] = 40.0  # crossing a river is costly: roads cross at fords, and only when they must
    for l in lines:
        if l['kind'] in ('rail', 'ctrain'):
            mark(l['points'], 3, lambda c: factor.__setitem__(c, factor[c] + 2.0))
    trail_cells = set()
    for l in lines:
        if l['kind'] == 'trail':
            mark(l['points'], 4, lambda c: (trail_cells.add(c), factor.__setitem__(c, min(factor[c], 0.35) if factor[c] < 5 else 8.0)))
    # Inside the settlement around the fort the links run only along the historic trails (the only
    # roads into the fort in 1875), so they never cut through the settlement's own streets.
    for i in range(n * n):
        x, z = pos(i)
        if abs(x) < SETTLEMENT_HALF and abs(z) < SETTLEMENT_HALF and i not in trail_cells and math.hypot(x - PLAZA[0], z - PLAZA[1]) > 8:
            blocked[i] = 1
    owner = {}  # network cell -> (route index, raw index)
    root = cell(*PLAZA)
    blocked[root] = 0
    owner[root] = (-1, 0)
    order = sorted(communities, key=lambda c: math.hypot(communities[c]['centre'][0] - PLAZA[0], communities[c]['centre'][1] - PLAZA[1]))
    routes = []
    steps = [(1, 0, 1.0), (-1, 0, 1.0), (0, 1, 1.0), (0, -1, 1.0), (1, 1, 1.4142), (1, -1, 1.4142), (-1, 1, 1.4142), (-1, -1, 1.4142)]
    px0, pz0 = pos(root)
    for code in order:
        sx, sz = communities[code]['centre']
        start = cell(sx, sz)
        if not (0 <= start < n * n):
            continue
        if start in owner:
            continue
        best = {start: 0.0}
        prev = {}
        heap = [(0.0, start)]
        hit = None
        while heap:
            _, c = heapq.heappop(heap)
            if c in owner:
                hit = c
                break
            g = best[c]
            cx, cz = c % n, c // n
            for dx, dz, w in steps:
                nx, nz = cx + dx, cz + dz
                if nx < 0 or nz < 0 or nx >= n or nz >= n:
                    continue
                m = nz * n + nx
                if blocked[m]:
                    continue
                f = 0.3 if m in owner else factor[m]
                ng = g + w * LINK_STEP * (f + factor[c]) / 2
                if ng < best.get(m, math.inf):
                    best[m] = ng
                    prev[m] = c
                    mx, mz = pos(m)
                    heapq.heappush(heap, (ng + 0.3 * math.hypot(mx - px0, mz - pz0), m))
        if hit is None:
            continue
        raw = [hit]
        while raw[-1] != start:
            raw.append(prev[raw[-1]])
        pts = [pos(c) for c in raw]  # from the junction out to the village
        pts[-1] = (sx, sz)
        idx = kept_indices(pts, 1.2)
        ri = len(routes)
        parent, raw_join = owner[hit]
        if parent >= 0:
            kept = routes[parent]['kept']
            join = max(k for k, r in enumerate(kept) if r <= raw_join)
        else:
            join = 0
        for k, c in enumerate(raw):
            if k > 0:
                owner.setdefault(c, (ri, k))
        out_pts = [[round(pts[i][0], 1), round(pts[i][1], 1)] for i in idx]
        join_point = list(PLAZA)
        if parent >= 0:
            # The junction, snapped onto the parent's simplified road (segment join..join+1).
            pp = routes[parent]['points']
            (ax, az), (bx, bz) = pp[join], pp[min(join + 1, len(pp) - 1)]
            hx, hz = pos(hit)
            dx, dz = bx - ax, bz - az
            l2 = dx * dx + dz * dz
            t = 0.0 if l2 == 0 else max(0.0, min(1.0, ((hx - ax) * dx + (hz - az) * dz) / l2))
            join_point = [round(ax + t * dx, 1), round(az + t * dz, 1)]
            out_pts[0] = join_point
        routes.append({'code': code, 'kept': idx, 'parent': parent, 'join': join, 'joinPoint': join_point, 'points': out_pts})
    for r in routes:
        if r['parent'] < 0:
            r['points'][0] = [PLAZA[0], PLAZA[1]]
    return [{'code': r['code'], 'parent': r['parent'], 'join': r['join'], 'joinPoint': [round(v, 1) for v in r['joinPoint']], 'points': r['points']} for r in routes]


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

    scene = json.loads((Path(out).parent / 'fortScene.json').read_text())
    water = WaterDistance(Path(out).parent / 'cityWater.png')
    # Trails and community main roads beyond the fort square keep off the drawn water (they ford it
    # where they cross it).
    for l in lines:
        if l['kind'] in ('trail', 'road'):
            l['points'] = [p if max(abs(p[0]), abs(p[1])) < 150 else q for p, q in zip(l['points'], keep_off_water(l['points'], water, keep_ends=l['kind'] == 'trail'))]
    # Near the fort (true scale) trails must cross rivers, not run along inside them: stretches
    # that stay in the water longer than a crossing are moved to the nearer bank.
    fine = scene['field']
    for l in lines:
        if l['kind'] == 'trail':
            l['points'] = out_of_river(l['points'], lambda x, z: read_field(fine, x, z))
            # Around river bends (city view: the drawn water mask; unsigned distance, 0 in water).
            for _ in range(12):
                before = l['points']
                l['points'] = around_meanders(l['points'], lambda x, z: water.at(x, z) - 0.6)
                if l['points'] is before:
                    break
    links = city_links(communities, lines, scene, water)
    for l in links:
        l['points'] = [l['points'][0]] + [p if max(abs(p[0]), abs(p[1])) < 150 else q for p, q in zip(l['points'][1:], keep_off_water(l['points'][1:], water, keep_ends=False))][:-1] + [l['points'][-1]] if len(l['points']) > 2 else l['points']
    for l in links:
        for _ in range(8):
            before = l['points']
            if len(before) < 3:
                break
            moved = around_meanders(before, lambda x, z: water.at(x, z) - 0.6)
            if moved is before:
                break
            l['points'] = [before[0]] + moved[1:-1] + [before[-1]]
    # Junctions back onto their (moved) parent roads, parents first.
    for l in links:
        if l['parent'] < 0:
            continue
        pp = links[l['parent']]['points']
        (ax, az), (bx, bz) = pp[l['join']], pp[min(l['join'] + 1, len(pp) - 1)]
        hx, hz = l['points'][0]
        dx, dz = bx - ax, bz - az
        l2 = dx * dx + dz * dz
        t = 0.0 if l2 == 0 else max(0.0, min(1.0, ((hx - ax) * dx + (hz - az) * dz) / l2))
        l['points'][0] = l['joinPoint'] = [round(ax + t * dx, 1), round(az + t * dz, 1)]

    doc = {
        'about': 'GENERATED by data/calgary/map/build_city_layout.py. Scene units (1 = 10 m, x east, z south, origin Fort Calgary), '
                 'radially compressed like fortScene.json. Boundaries: City of Calgary Open Data (Open Government Licence – City of Calgary); '
                 'routes, CTrain, main roads, homes/open areas: (c) OpenStreetMap contributors, ODbL.',
        'fortKeep': FORT_KEEP,
        'plaza': list(PLAZA),
        'lines': lines,
        # links[i]: the road from community `code`'s village toward the plaza; points[0] lies on its
        # parent route (parent -1: the plaza) between that route's points[join] and points[join + 1].
        'links': links,
        'communities': communities,
    }
    Path(out).write_text(json.dumps(doc, separators=(',', ':')))
    pts = sum(len(l['points']) for l in lines)
    print(f'wrote {out}: {len(lines)} lines ({road_count} community roads, {pts} points), {len(communities)} communities, '
          f'{len(links)} links ({sum(len(l["points"]) for l in links)} points), {Path(out).stat().st_size // 1024} KB')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    main(sys.argv[1])
