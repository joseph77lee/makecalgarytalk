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
  distance field for the city ground.

  python3 -I data/calgary/map/build_fort_scene.py frontend/src/modules/map/fortScene.json

Static data, served with the app (no server cost). Re-run when the source data changes.
"""
import json
import math
import sys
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


def city_field(rings):
    """Coarse signed distance field over the city view; edges bucketed so each point checks only nearby ones."""
    n = int(CITY_HALF * 2 / CITY_STEP) + 1
    cell = CITY_CAP
    buckets = {}
    for ri, ring in enumerate(rings):
        for a, b in zip(ring, ring[1:] + ring[:1]):
            for cx in range(int((min(a[0], b[0]) - cell) // cell), int((max(a[0], b[0]) + cell) // cell) + 1):
                for cz in range(int((min(a[1], b[1]) - cell) // cell), int((max(a[1], b[1]) + cell) // cell) + 1):
                    buckets.setdefault((cx, cz), []).append((a, b))
    values = []
    for iz in range(n):
        z = -CITY_HALF + iz * CITY_STEP
        for ix in range(n):
            x = -CITY_HALF + ix * CITY_STEP
            near = buckets.get((int(x // cell), int(z // cell)), [])
            d = min((perp_dist((x, z), a, b) for a, b in near), default=CITY_CAP)
            d = min(d, CITY_CAP)
            wet = d < CITY_CAP and any(inside(x, z, r) for r in rings)
            values.append(round(-d if wet else d, 1))
    return {"half": CITY_HALF, "step": CITY_STEP, "size": n, "cap": CITY_CAP, "values": values}


def main(out):
    water = json.loads((SRC / "calgary_water.json").read_text())["water"]
    limit = RADIUS_M / UNIT_M
    rivers = []
    for w in water:
        name = (w.get("name") or "").upper()
        if w["type"] != "water course" or name not in ("BOW RIVER", "ELBOW RIVER"):
            continue
        pts = [to_scene(lon, lat) for lon, lat in w["ring"]]
        if not any(math.hypot(x, z) < limit for x, z in pts):
            continue
        ring = simplify(pts, 0.6)
        if len(ring) >= 3:
            rivers.append({"name": "Bow River" if name.startswith("BOW") else "Elbow River",
                           "ring": [[round(x, 1), round(z, 1)] for x, z in ring]})

    field = distance_field([r["ring"] for r in rivers])

    city_rivers = []
    for w in water:
        name = (w.get("name") or "").upper()
        if name not in ("BOW RIVER", "ELBOW RIVER", "GLENMORE RESERVOIR"):
            continue
        pts = [compress(*to_scene(lon, lat)) for lon, lat in w["ring"]]
        if not any(abs(x) < CITY_HALF and abs(z) < CITY_HALF for x, z in pts):
            continue
        ring = simplify(pts, 0.8)
        if len(ring) >= 3:
            city_rivers.append({"name": name.title(), "ring": [[round(x, 1), round(z, 1)] for x, z in ring]})
    city = {"r0": CITY_R0, "k": CITY_K, "rivers": city_rivers, "field": city_field([r["ring"] for r in city_rivers])}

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
