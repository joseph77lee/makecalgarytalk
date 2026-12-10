#!/usr/bin/env python3
"""
Builds the static data of the Fort Era map (requirement.md v2.1 §4, §10.2):

- the real Bow and Elbow river banks around their confluence at Fort Calgary, projected to scene
  units (1 unit = 10 m, x east, z south, origin at the fort) and simplified;
- each community's bearing and distance from the fort (from its boundary centroid), which places
  its area in the settlement and, later, its independent village;
- a signed distance field to the river banks (negative in the water) on a 2-unit grid, so the app
  reads bank distances in O(1) instead of testing every bank edge (that froze phones for seconds);
- the city view (§10.2 independence, §4.2 city zoom): the Bow, the Elbow and the Glenmore
  Reservoir across the whole city and each community's village spot, both drawn with one radial
  compression (true scale within 1.5 km of the fort, then distances shrink to 22 %), so villages
  keep their real direction and rough distance and still fit one map; plus a coarse 8-unit
  distance field for the city ground;
- a water mask PNG of the city view (MASK_SIZE², from the unsimplified rings, thin rivers widened
  to a minimum width), which the map draws the city rivers from: simplifying long thin river
  polygons let their banks cross, and triangulating them then left gaps.

  python3 -I data/calgary/map/build_fort_scene.py frontend/src/modules/map/fortScene.json
  (the mask is written next to it as cityWater.png)

  python3 -I data/calgary/map/build_fort_scene.py frontend/src/modules/map/fortScene.json

Static data, served with the app (no server cost). Re-run when the source data changes.
"""
import json
import math
import struct
import sys
import zlib
from pathlib import Path

SRC = Path(__file__).resolve().parent.parent / "source"
FORT = (-114.0453, 51.0452)  # Fort Calgary (lon, lat)
UNIT_M = 10.0  # metres per scene unit
RADIUS_M = 1600.0  # keep water within this distance of the fort
M_PER_DEG_LAT = 111_320.0
M_PER_DEG_LON = M_PER_DEG_LAT * math.cos(math.radians(FORT[1]))


def to_scene(lon, lat):
    x = (lon - FORT[0]) * M_PER_DEG_LON / UNIT_M
    z = -(lat - FORT[1]) * M_PER_DEG_LAT / UNIT_M
    return x, z


def perp_dist(p, a, b):
    (px, pz), (ax, az), (bx, bz) = p, a, b
    dx, dz = bx - ax, bz - az
    if dx == 0 and dz == 0:
        return math.hypot(px - ax, pz - az)
    t = max(0.0, min(1.0, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz)))
    return math.hypot(px - (ax + t * dx), pz - (az + t * dz))


def simplify(points, tol):
    """Douglas–Peucker."""
    if len(points) < 3:
        return points
    i_max, d_max = 0, 0.0
    for i in range(1, len(points) - 1):
        d = perp_dist(points[i], points[0], points[-1])
        if d > d_max:
            i_max, d_max = i, d
    if d_max <= tol:
        return [points[0], points[-1]]
    return simplify(points[: i_max + 1], tol)[:-1] + simplify(points[i_max:], tol)


def centroid(rings):
    ring = max(rings, key=len)
    a = cx = cy = 0.0
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        f = x1 * y2 - x2 * y1
        a += f
        cx += (x1 + x2) * f
        cy += (y1 + y2) * f
    if a == 0:
        return sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring)
    return cx / (3 * a), cy / (3 * a)


CITY_R0 = 150.0  # scene units kept at true scale around the fort
CITY_K = 0.22  # beyond it, distances shrink to 22 %
CITY_HALF = 720.0
CITY_STEP = 8.0
CITY_CAP = 40.0


def compress(x, z):
    r = math.hypot(x, z)
    if r <= CITY_R0:
        return x, z
    k = (CITY_R0 + (r - CITY_R0) * CITY_K) / r
    return x * k, z * k


FIELD_HALF = 150.0  # scene units covered by the distance field (±)
FIELD_STEP = 2.0
FIELD_CAP = 25.0  # distances are clipped to ±25 units (only nearby banks matter)


def inside(x, z, ring):
    hit = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, zi = ring[i]
        xj, zj = ring[j]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi:
            hit = not hit
        j = i
    return hit


def distance_field(rings):
    n = int(FIELD_HALF * 2 / FIELD_STEP) + 1
    # Only bank edges near the field matter.
    edges = []
    for ring in rings:
        for a, b in zip(ring, ring[1:] + ring[:1]):
            if min(abs(a[0]), abs(b[0])) < FIELD_HALF + FIELD_CAP and min(abs(a[1]), abs(b[1])) < FIELD_HALF + FIELD_CAP:
                edges.append((a, b))
    values = []
    for iz in range(n):
        z = -FIELD_HALF + iz * FIELD_STEP
        for ix in range(n):
            x = -FIELD_HALF + ix * FIELD_STEP
            d = min((perp_dist((x, z), a, b) for a, b in edges), default=FIELD_CAP)
            d = min(d, FIELD_CAP)
            wet = any(inside(x, z, r) for r in rings)
            values.append(round(-d if wet else d, 1))
    return {"half": FIELD_HALF, "step": FIELD_STEP, "size": n, "cap": FIELD_CAP, "values": values}


MASK_SIZE = 2048
MASK_MIN_WIDTH_PX = 3  # thin rivers are widened to at least this many pixels


def water_mask(rings):
    """Even-odd scanline fill of each ring, OR-ed together, then a small dilation."""
    n = MASK_SIZE
    scale = n / (CITY_HALF * 2)
    grid = bytearray(n * n)
    for ring in rings:
        pts = [((x + CITY_HALF) * scale, (z + CITY_HALF) * scale) for x, z in ring]
        edges = list(zip(pts, pts[1:] + pts[:1]))
        zmin = max(0, int(min(p[1] for p in pts)))
        zmax = min(n - 1, int(max(p[1] for p in pts)) + 1)
        for row in range(zmin, zmax + 1):
            zc = row + 0.5
            xs = sorted(ax + (zc - az) * (bx - ax) / (bz - az) for (ax, az), (bx, bz) in edges if (az > zc) != (bz > zc))
            for i in range(0, len(xs) - 1, 2):
                for col in range(max(0, int(xs[i] + 0.5)), min(n, int(xs[i + 1] + 0.5))):
                    grid[row * n + col] = 255
            # Always mark the ring's own outline so slivers thinner than a pixel survive.
        for (ax, az), (bx, bz) in edges:
            steps = int(max(abs(bx - ax), abs(bz - az))) + 1
            for k in range(steps + 1):
                c = int(ax + (bx - ax) * k / steps)
                r = int(az + (bz - az) * k / steps)
                if 0 <= c < n and 0 <= r < n:
                    grid[r * n + c] = 255
    for _ in range(MASK_MIN_WIDTH_PX // 2):
        src = bytes(grid)
        for r in range(1, n - 1):
            base = r * n
            for c in range(1, n - 1):
                if not src[base + c] and (src[base + c - 1] or src[base + c + 1] or src[base - n + c] or src[base + n + c]):
                    grid[base + c] = 255
    return grid


def rasterize(rings, half, n):
    """Even-odd scanline fill of each ring (OR-ed) on an n×n grid covering ±half, plus outlines."""
    scale = n / (half * 2)
    grid = bytearray(n * n)
    for ring in rings:
        pts = [((x + half) * scale, (z + half) * scale) for x, z in ring]
        edges = list(zip(pts, pts[1:] + pts[:1]))
        zmin = max(0, int(min(p[1] for p in pts)))
        zmax = min(n - 1, int(max(p[1] for p in pts)) + 1)
        for row in range(zmin, zmax + 1):
            zc = row + 0.5
            xs = sorted(ax + (zc - az) * (bx - ax) / (bz - az) for (ax, az), (bx, bz) in edges if (az > zc) != (bz > zc))
            for i in range(0, len(xs) - 1, 2):
                for col in range(max(0, int(xs[i] + 0.5)), min(n, int(xs[i + 1] + 0.5))):
                    grid[row * n + col] = 1
    return grid


def chamfer(grid, n):
    """Distance (pixels) from each cell to the nearest set cell: two-pass chamfer transform."""
    inf = 1e9
    d = [0.0 if v else inf for v in grid]
    s2 = 1.41421356
    for r in range(n):
        for c in range(n):
            i = r * n + c
            v = d[i]
            if v == 0.0:
                continue
            if c > 0 and d[i - 1] + 1 < v: v = d[i - 1] + 1
            if r > 0:
                if d[i - n] + 1 < v: v = d[i - n] + 1
                if c > 0 and d[i - n - 1] + s2 < v: v = d[i - n - 1] + s2
                if c < n - 1 and d[i - n + 1] + s2 < v: v = d[i - n + 1] + s2
            d[i] = v
    for r in range(n - 1, -1, -1):
        for c in range(n - 1, -1, -1):
            i = r * n + c
            v = d[i]
            if v == 0.0:
                continue
            if c < n - 1 and d[i + 1] + 1 < v: v = d[i + 1] + 1
            if r < n - 1:
                if d[i + n] + 1 < v: v = d[i + n] + 1
                if c < n - 1 and d[i + n + 1] + s2 < v: v = d[i + n + 1] + s2
                if c > 0 and d[i + n - 1] + s2 < v: v = d[i + n - 1] + s2
            d[i] = v
    return d


FINE_PX = 0.25  # scene units per pixel of the detailed square's mask


def fine_field(rings):
    """The detailed square's signed distance field, from a high-resolution mask of the unsimplified
    river shapes (simplifying long thin river polygons let their banks cross and widened rivers)."""
    half = FIELD_HALF + FIELD_STEP
    n = int(half * 2 / FINE_PX)
    wet = rasterize(rings, half, n)
    to_water = chamfer(wet, n)
    to_land = chamfer(bytearray(1 - v for v in wet), n)
    size = int(FIELD_HALF * 2 / FIELD_STEP) + 1
    values = []
    for iz in range(size):
        r = min(n - 1, int((-FIELD_HALF + iz * FIELD_STEP + half) / FINE_PX))
        for ix in range(size):
            c = min(n - 1, int((-FIELD_HALF + ix * FIELD_STEP + half) / FINE_PX))
            i = r * n + c
            values.append(round(-min(FIELD_CAP, max(0.2, to_land[i] * FINE_PX)) if wet[i] else min(FIELD_CAP, to_water[i] * FINE_PX), 1))
    return {"half": FIELD_HALF, "step": FIELD_STEP, "size": size, "cap": FIELD_CAP, "values": values}


def mask_field(grid):
    """The coarse city distance field, from the water mask (so river valleys match the drawn rivers):
    a two-pass chamfer distance transform on a half-resolution copy, then sampled on the field grid."""
    n2 = MASK_SIZE // 2
    small = bytearray(n2 * n2)
    for r in range(n2):
        for c in range(n2):
            i = 2 * r * MASK_SIZE + 2 * c
            if grid[i] or grid[i + 1] or grid[i + MASK_SIZE] or grid[i + MASK_SIZE + 1]:
                small[r * n2 + c] = 1
    inf = 1e9
    d = [0.0 if v else inf for v in small]
    s2 = 1.41421356
    for r in range(n2):
        for c in range(n2):
            i = r * n2 + c
            v = d[i]
            if v == 0.0:
                continue
            if c > 0 and d[i - 1] + 1 < v: v = d[i - 1] + 1
            if r > 0:
                if d[i - n2] + 1 < v: v = d[i - n2] + 1
                if c > 0 and d[i - n2 - 1] + s2 < v: v = d[i - n2 - 1] + s2
                if c < n2 - 1 and d[i - n2 + 1] + s2 < v: v = d[i - n2 + 1] + s2
            d[i] = v
    for r in range(n2 - 1, -1, -1):
        for c in range(n2 - 1, -1, -1):
            i = r * n2 + c
            v = d[i]
            if v == 0.0:
                continue
            if c < n2 - 1 and d[i + 1] + 1 < v: v = d[i + 1] + 1
            if r < n2 - 1:
                if d[i + n2] + 1 < v: v = d[i + n2] + 1
                if c < n2 - 1 and d[i + n2 + 1] + s2 < v: v = d[i + n2 + 1] + s2
                if c > 0 and d[i + n2 - 1] + s2 < v: v = d[i + n2 - 1] + s2
            d[i] = v
    unit = CITY_HALF * 2 / n2
    n = int(CITY_HALF * 2 / CITY_STEP) + 1
    values = []
    for iz in range(n):
        z = -CITY_HALF + iz * CITY_STEP
        r = min(n2 - 1, max(0, int((z + CITY_HALF) / unit)))
        for ix in range(n):
            x = -CITY_HALF + ix * CITY_STEP
            c = min(n2 - 1, max(0, int((x + CITY_HALF) / unit)))
            v = d[r * n2 + c]
            values.append(-1.0 if v == 0.0 else round(min(CITY_CAP, v * unit), 1))
    return {"half": CITY_HALF, "step": CITY_STEP, "size": n, "cap": CITY_CAP, "values": values}


def write_png(path, grid, n):
    raw = b"".join(b"\x00" + bytes(grid[r * n:(r + 1) * n]) for r in range(n))
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", n, n, 8, 0, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")
    Path(path).write_bytes(png)


def main(out):
    water = json.loads((SRC / "calgary_water.json").read_text())["water"]
    limit = RADIUS_M / UNIT_M
    rivers = []
    inner_full = []
    for w in water:
        name = (w.get("name") or "").upper()
        if w["type"] != "water course" or name not in ("BOW RIVER", "ELBOW RIVER"):
            continue
        # The same radial compression as the city view (identity within CITY_R0), so the detailed
        # square's rivers meet the city rivers exactly at its edges and corners.
        pts = [compress(*to_scene(lon, lat)) for lon, lat in w["ring"]]
        # Every piece that touches the fort's detailed square (its corners reach past RADIUS_M).
        reach = FIELD_HALF + FIELD_CAP
        if not any(math.hypot(x, z) < limit or (abs(x) < reach and abs(z) < reach) for x, z in pts):
            continue
        inner_full.append(pts)
        ring = simplify(pts, 0.6)
        if len(ring) >= 3:
            rivers.append({"name": "Bow River" if name.startswith("BOW") else "Elbow River",
                           "ring": [[round(x, 1), round(z, 1)] for x, z in ring]})

    field = fine_field(inner_full)

    city_rivers = []
    mask_rings = []
    for w in water:
        name = (w.get("name") or "").upper()
        if name not in ("BOW RIVER", "ELBOW RIVER", "GLENMORE RESERVOIR"):
            continue
        pts = [compress(*to_scene(lon, lat)) for lon, lat in w["ring"]]
        if not any(abs(x) < CITY_HALF and abs(z) < CITY_HALF for x, z in pts):
            continue
        mask_rings.append(pts)
        ring = simplify(pts, 0.8)
        if len(ring) >= 3:
            city_rivers.append({"name": name.title(), "ring": [[round(x, 1), round(z, 1)] for x, z in ring]})
    mask = water_mask(mask_rings)
    write_png(Path(out).with_name("cityWater.png"), mask, MASK_SIZE)
    city = {"r0": CITY_R0, "maskSize": MASK_SIZE, "k": CITY_K, "rivers": city_rivers, "field": mask_field(mask)}

    bounds = json.loads((SRC / "calgary_boundaries.json").read_text())["communities"]
    communities = {}
    for code, rings in sorted(bounds.items()):
        lon, lat = centroid(rings)
        x, z = to_scene(lon, lat)
        bearing = (math.degrees(math.atan2(x, -z)) + 360) % 360  # 0 = north, 90 = east
        vx, vz = compress(x, z)
        communities[code] = {"bearing": round(bearing, 1), "km": round(math.hypot(x, z) * UNIT_M / 1000, 2),
                             "village": [round(vx, 1), round(vz, 1)]}

    doc = {
        "about": "GENERATED by data/calgary/map/build_fort_scene.py. 1 unit = 10 m; x east, z south; origin Fort Calgary. "
                 "Rivers: City of Calgary Open Data (Open Government Licence – City of Calgary).",
        "unitMetres": UNIT_M,
        "rivers": rivers,
        "field": field,
        "communities": communities,
        "city": city,
    }
    Path(out).write_text(json.dumps(doc, separators=(",", ":")))
    print(f"wrote {out}: {len(rivers)} river rings ({sum(len(r['ring']) for r in rivers)} points), {len(communities)} communities, "
          f"{len(city_rivers)} city rings ({sum(len(r['ring']) for r in city_rivers)} points)")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    main(sys.argv[1])
