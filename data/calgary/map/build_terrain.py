#!/usr/bin/env python3
"""
Builds the map's terrain and water (requirement.md v2.5 §4.1; PLAN M7C): one terrain and one
water surface for the whole city, following Calgary's real elevation and lying exactly where the
rivers and lakes are drawn.

- Elevation: Terrain Tiles on AWS (Mapzen; terrarium PNG tiles, zoom 12, about 24 m a pixel),
  which for Canada contain information licensed under the Open Government Licence – Canada
  (NRCan CDEM). Tiles are downloaded once into a cache folder (not committed).
- Scene space: the same units and radial compression as fortScene.json (1 unit = 10 m; true scale
  within 1.5 km of the fort, distances beyond shrink to 22 %). Heights are (elevation − BASE_M) ×
  V_SCALE scene units.
- Water: every river and lake ring of calgary_water.json (compressed), less the islands of
  calgary_islands.json (the city polygons have no holes), rasterised into one mask (`water.png`,
  the map draws all water from it). Under the mask the ground is carved below a
  water surface taken from the elevation of the water itself (smoothed); land next to the water
  is kept above that surface, so water never stands above dry land.
- Bank distance: the signed distance (scene units, negative in the water) to the edge of the same
  mask, so lots, trees and fords use exactly the drawn water.
- Downstream distance: along the water to where the Bow leaves the map, so the map's ripples flow
  downstream (tributaries into the Bow).
- Output `terrain.bin` (little endian): two grids, each `size × size` int16 ground heights, then
  int16 water-surface heights, then int16 bank distances, in centimetres of scene units, then int16
  downstream distances in tenths of a unit (-1 = none): a fine grid over the fort square and
  a coarse grid over the whole city view. `terrain.json` describes both grids.

  python3 -I data/calgary/map/build_terrain.py frontend/src/modules/map/terrain [--cache DIR]
"""
import array
import json
import math
import struct
import sys
import time
import urllib.request
import zlib
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from build_fort_scene import CITY_HALF, FORT, M_PER_DEG_LAT, M_PER_DEG_LON, UNIT_M, compress  # noqa: E402

SRC = HERE.parent / 'source'
ZOOM = 12
TILE_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
BASE_M = 1040.0  # about the Bow at the fort
V_SCALE = 0.08  # scene units per metre of elevation (true scale near the fort would be 0.1)
CITY_R0, CITY_K = 150.0, 0.22  # the radial compression of fortScene.json
FORT_HALF, FORT_SIZE = 160.0, 401  # fine grid: 0.8 units a cell
CITY_SIZE = 361  # coarse grid over ±CITY_HALF: 4 units a cell
MASK_SIZE = 2048
MASK_MIN_WIDTH_PX = 2  # thin rivers are drawn at least this many mask pixels wide (more merged the Elbow's compressed loops)
CREEK_WIDTH_PX = 2  # creeks (a few metres wide) are drawn this many pixels wide: thinner than any river
RIVER_CLOSE_PX = 1  # seams between river pieces up to about 2 pixels are filled
CREEK_CLOSE_PX = 4  # creek gaps (dropped pieces) up to about 8 pixels are joined
# Unnamed ponds left out (operator check 2026-12-11): (lon, lat, radius m) of man-made lagoons —
# the Pine Creek wastewater treatment ponds beside the Bow read as a lake on the river.
MAN_MADE_PONDS = [(-113.9668, 50.8490, 700.0)]
# Around Mahogany: unnamed ponds smaller than max_m2 within radius of Mahogany Lake (lon, lat, m, m²).
MAHOGANY_PONDS = (-113.9300, 50.8950, 3500.0, 60000.0)
MIN_RIVER_PIECE_PX = 400  # Bow/Elbow pieces smaller than this, apart from the river, are left out
# The Bow south of the fort square (scene x0, x1, z0, z1), where the City polygon's flood channels
# and gravel bars read as lakes (operator check 2026-12-11); other reaches are left as they are.
SOUTH_BOW = (-100.0, 720.0, 160.0, 720.0)
WIDE_CORE_PX = 4  # river reaches wider than about 9 px there are narrowed ...
WIDE_KEEP_PX = 2  # ... to a channel about 5 px wide
WIDE_PRUNE_PX = 25  # side branches of its middle line shorter than this are cut off
MIN_POND_AREA = 5.0  # lakes and ponds smaller than this (scene units²) are left out
WATER_DEPTH = 0.55  # carved channel depth below the surface (scene units)
CREEK_DEPTH = 0.2  # ... for a creek
BANK_LIFT = 0.06  # dry land next to water stays this far above the surface
BANK_FULL = 4.0  # dry land within this many units of the water is fully lifted
BANK_FADE = 12.0  # ... and the lift fades out over this many units beyond that
SURFACE_PASSES = 4  # averaging passes that calm the water surface
SURFACE_PERCENTILE = 0.3  # of the wet cells' elevations around, for the water surface


# --- tiles -----------------------------------------------------------------------------------

def png_rgb(data):
    """Decodes an 8-bit RGB (or RGBA) non-interlaced PNG into rows of bytes (all five filters)."""
    pos, idat, w, h, ctype = 8, b'', 0, 0, 2
    while pos < len(data):
        length = struct.unpack('>I', data[pos:pos + 4])[0]
        kind = data[pos + 4:pos + 8]
        body = data[pos + 8:pos + 8 + length]
        if kind == b'IHDR':
            w, h, depth, ctype = struct.unpack('>IIBB', body[:10])
            if depth != 8 or ctype not in (2, 6):
                raise ValueError('unsupported PNG')
        elif kind == b'IDAT':
            idat += body
        pos += 12 + length
    bpp = 3 if ctype == 2 else 4
    raw = zlib.decompress(idat)
    stride = w * bpp
    rows = []
    prev = bytearray(stride)
    for r in range(h):
        f = raw[r * (stride + 1)]
        line = bytearray(raw[r * (stride + 1) + 1:(r + 1) * (stride + 1)])
        for i in range(stride):
            a = line[i - bpp] if i >= bpp else 0
            b = prev[i]
            c = prev[i - bpp] if i >= bpp else 0
            if f == 1:
                line[i] = (line[i] + a) & 255
            elif f == 2:
                line[i] = (line[i] + b) & 255
            elif f == 3:
                line[i] = (line[i] + ((a + b) >> 1)) & 255
            elif f == 4:
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                line[i] = (line[i] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        rows.append(bytes(line) if bpp == 3 else bytes(v for i, v in enumerate(line) if i % 4 != 3))
        prev = line
    return w, h, rows


def tile_xy(lon, lat):
    n = 2 ** ZOOM
    x = (lon + 180) / 360 * n
    y = (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n
    return x, y


class Elevation:
    """Bilinear elevation (metres) from the terrarium tiles around Calgary."""

    def __init__(self, cache, lon0, lat0, lon1, lat1):
        cache.mkdir(parents=True, exist_ok=True)
        x0, y0 = tile_xy(lon0, lat1)
        x1, y1 = tile_xy(lon1, lat0)
        self.tx0, self.ty0 = int(x0), int(y0)
        self.nx, self.ny = int(x1) - self.tx0 + 1, int(y1) - self.ty0 + 1
        self.w = self.nx * 256
        self.px = array.array('f', bytes(4 * self.w * self.ny * 256))
        for ty in range(self.ny):
            for tx in range(self.nx):
                x, y = self.tx0 + tx, self.ty0 + ty
                f = cache / f'{ZOOM}_{x}_{y}.png'
                if not f.exists():
                    req = urllib.request.Request(TILE_URL.format(z=ZOOM, x=x, y=y), headers={'User-Agent': 'calgary-map-data-build/1.0'})
                    for attempt in range(4):
                        try:
                            f.write_bytes(urllib.request.urlopen(req, timeout=60).read())
                            break
                        except OSError as e:
                            print(f'  tile {x},{y}: {e}; again', flush=True)
                            time.sleep(3 * (attempt + 1))
                    else:
                        raise SystemExit(f'tile {x},{y} failed')
                _, _, rows = png_rgb(f.read_bytes())
                for r, line in enumerate(rows):
                    base = (ty * 256 + r) * self.w + tx * 256
                    for c in range(256):
                        self.px[base + c] = line[3 * c] * 256 + line[3 * c + 1] + line[3 * c + 2] / 256 - 32768
        print(f'elevation: {self.nx}×{self.ny} tiles', flush=True)

    def at(self, lon, lat):
        x, y = tile_xy(lon, lat)
        fx = (x - self.tx0) * 256 - 0.5
        fy = (y - self.ty0) * 256 - 0.5
        ix = max(0, min(self.nx * 256 - 2, int(fx)))
        iy = max(0, min(self.ny * 256 - 2, int(fy)))
        tx, ty = min(1, max(0, fx - ix)), min(1, max(0, fy - iy))
        p, w = self.px, self.w
        a = iy * w + ix
        return (p[a] * (1 - tx) + p[a + 1] * tx) * (1 - ty) + (p[a + w] * (1 - tx) + p[a + w + 1] * tx) * ty


# --- scene ↔ real ------------------------------------------------------------------------------

def decompress(x, z):
    """Scene point (compressed) → true-scale scene units."""
    r = math.hypot(x, z)
    if r <= CITY_R0:
        return x, z
    real = CITY_R0 + (r - CITY_R0) / CITY_K
    return x * real / r, z * real / r


def lonlat(x, z):
    rx, rz = decompress(x, z)
    return FORT[0] + rx * UNIT_M / M_PER_DEG_LON, FORT[1] - rz * UNIT_M / M_PER_DEG_LAT


def to_scene(lon, lat):
    return (lon - FORT[0]) * M_PER_DEG_LON / UNIT_M, -(lat - FORT[1]) * M_PER_DEG_LAT / UNIT_M


# --- water mask ----------------------------------------------------------------------------------

RIVERS = ('BOW RIVER', 'ELBOW RIVER')


def water_rings(kind):
    """The water rings (compressed): kind 'river' = the Bow and the Elbow; 'lake' = every lake or
    reservoir; 'creek' = every other water course (Nose Creek, West Nose Creek ...), a few metres wide."""
    water = json.loads((SRC / 'calgary_water.json').read_text())['water']
    out = []
    for w in water:
        name = (w.get('name') or '').upper()
        if 'CANAL' in name:
            continue  # irrigation canals (1900s) read as a second river beside the Bow
        own = 'lake' if w['type'] == 'lake' else 'river' if name in RIVERS else 'creek'
        if own != kind:
            continue
        pts = [compress(*to_scene(lon, lat)) for lon, lat in w['ring']]
        if not any(abs(x) < CITY_HALF and abs(z) < CITY_HALF for x, z in pts):
            continue
        a = abs(sum(x1 * z2 - x2 * z1 for (x1, z1), (x2, z2) in zip(pts, pts[1:] + pts[:1]))) / 2
        if w['type'] == 'lake' and a < MIN_POND_AREA:
            continue  # small ponds do not show
        if w['type'] == 'lake' and not name and left_out_pond(w['ring']):
            continue
        out.append(pts)
    return out


def _real_m(lon0, lat0, lon1, lat1):
    return math.hypot((lon1 - lon0) * M_PER_DEG_LON, (lat1 - lat0) * M_PER_DEG_LAT)


def _real_area_m2(ring):
    pts = [((lon - FORT[0]) * M_PER_DEG_LON, (lat - FORT[1]) * M_PER_DEG_LAT) for lon, lat in ring]
    return abs(sum(x1 * z2 - x2 * z1 for (x1, z1), (x2, z2) in zip(pts, pts[1:] + pts[:1]))) / 2


def left_out_pond(ring):
    """Unnamed ponds the map leaves out on purpose (operator check 2026-12-11): man-made lagoons
    that merged with the Bow, and the many small stormwater ponds around Mahogany (its named lake
    and wetland stay)."""
    lon = sum(p[0] for p in ring) / len(ring)
    lat = sum(p[1] for p in ring) / len(ring)
    for plon, plat, radius in MAN_MADE_PONDS:
        if _real_m(lon, lat, plon, plat) < radius:
            return True
    mlon, mlat, radius, max_m2 = MAHOGANY_PONDS
    return _real_m(lon, lat, mlon, mlat) < radius and _real_area_m2(ring) < max_m2


def island_rings():
    """The islands the city's water polygons have under water (calgary_islands.json), compressed."""
    islands = json.loads((SRC / 'calgary_islands.json').read_text())['islands']
    return [[compress(*to_scene(lon, lat)) for lon, lat in i['ring']] for i in islands]


def rasterise(rings, n, half, outline=1):
    grid = bytearray(n * n)
    scale = n / (half * 2)
    for ring in rings:
        pts = [((x + half) * scale, (z + half) * scale) for x, z in ring]
        edges = list(zip(pts, pts[1:] + pts[:1]))
        r0 = max(0, int(min(p[1] for p in pts)))
        r1 = min(n - 1, int(max(p[1] for p in pts)) + 1)
        for row in range(r0, r1 + 1):
            zc = row + 0.5
            xs = sorted(ax + (zc - az) * (bx - ax) / (bz - az) for (ax, az), (bx, bz) in edges if (az > zc) != (bz > zc))
            for i in range(0, len(xs) - 1, 2):
                for col in range(max(0, int(xs[i] + 0.5)), min(n, int(xs[i + 1] + 0.5))):
                    grid[row * n + col] = 1  # even-odd pairs within one ring
        # Thin rivers keep at least their outline, `outline` pixels wide (a 1-pixel diagonal line
        # breaks into dashes when the map filters the mask).
        lo, hi = -(outline // 2), outline - outline // 2
        for (ax, az), (bx, bz) in edges:
            steps = int(max(abs(bx - ax), abs(bz - az))) + 1
            for k in range(steps + 1):
                c = int(ax + (bx - ax) * k / steps)
                r = int(az + (bz - az) * k / steps)
                for dr in range(lo, hi):
                    for dc in range(lo, hi):
                        if 0 <= c + dc < n and 0 <= r + dr < n:
                            grid[(r + dr) * n + c + dc] = 1
    return grid


def _to_rows(grid, n):
    out = []
    for r in range(n):
        v = 0
        row = grid[r * n:(r + 1) * n]
        for c in range(n):
            if row[c]:
                v |= 1 << c
        out.append(v)
    return out


def _from_rows(rows, n):
    grid = bytearray(n * n)
    for r, v in enumerate(rows):
        c = 0
        while v:
            if v & 1:
                grid[r * n + c] = 1
            v >>= 1
            c += 1
    return grid


def _dilate(rows, n, k):
    full = (1 << n) - 1
    h = []
    for v in rows:
        w = v
        for d in range(1, k + 1):
            w |= (v << d) | (v >> d)
        h.append(w & full)
    return [ _or_window(h, r, k) for r in range(n)]


def _or_window(h, r, k):
    v = 0
    for rr in range(max(0, r - k), min(len(h), r + k + 1)):
        v |= h[rr]
    return v


def _erode(rows, n, k):
    full = (1 << n) - 1
    inv = [(~v) & full for v in rows]
    return [(~v) & full for v in _dilate(inv, n, k)]


def drop_small_pieces(grid, n, min_px):
    """Clears connected pieces (4-neighbour) smaller than min_px pixels."""
    seen = bytearray(n * n)
    out = bytearray(grid)
    for s in range(n * n):
        if not grid[s] or seen[s]:
            continue
        piece = [s]
        seen[s] = 1
        k = 0
        while k < len(piece):
            v = piece[k]
            k += 1
            r, c = divmod(v, n)
            for w in (v - 1 if c else -1, v + 1 if c < n - 1 else -1, v - n if r else -1, v + n if r < n - 1 else -1):
                if w >= 0 and grid[w] and not seen[w]:
                    seen[w] = 1
                    piece.append(w)
        if len(piece) < min_px:
            for v in piece:
                out[v] = 0
    return out


def _thin(img, w, h):
    """Zhang–Suen thinning of a binary image (bytearray w×h, 1 = set) to a connected 1-pixel skeleton."""
    img = bytearray(img)
    nb = lambda k: (img[k - w], img[k - w + 1], img[k + 1], img[k + w + 1], img[k + w], img[k + w - 1], img[k - 1], img[k - w - 1])
    changed = True
    while changed:
        changed = False
        for step in (0, 1):
            drop = []
            for k in range(w + 1, w * (h - 1) - 1):
                if not img[k] or k % w in (0, w - 1):
                    continue
                p = nb(k)
                b = sum(p)
                if b < 2 or b > 6:
                    continue
                if sum(1 for i in range(8) if not p[i] and p[(i + 1) % 8]) != 1:
                    continue
                if step == 0 and (p[0] and p[2] and p[4] or p[2] and p[4] and p[6]):
                    continue
                if step == 1 and (p[0] and p[2] and p[6] or p[0] and p[4] and p[6]):
                    continue
                drop.append(k)
            for k in drop:
                img[k] = 0
            changed = changed or bool(drop)
    return img


def narrow_wide_reaches(grid, n, half, box, core_px, keep_px, prune_px):
    """Inside `box` (scene x0, x1, z0, z1), narrows river reaches wider than about 2·core_px pixels
    to a channel about 2·keep_px+1 pixels wide along their middle. The City polygons include gravel
    bars and flood channels without holes (the Bow near Carburn Park is 600 m wide there), which
    read as lakes once compressed. The middle is the river's thinned skeleton with its side
    branches (shorter than prune_px) cut off, so one clean channel remains."""
    full = (1 << n) - 1
    rows = _to_rows(grid, n)
    px = lambda v: max(0, min(n, int((v + half) / (2 * half) * n)))
    c0, c1, r0, r1 = px(box[0]), px(box[1]), px(box[2]), px(box[3])
    cols = ((1 << c1) - 1) ^ ((1 << c0) - 1)
    region = [cols if r0 <= r < r1 else 0 for r in range(n)]
    core = [a & b for a, b in zip(_erode(rows, n, core_px), region)]
    if not any(core):
        return grid
    zone_rows = [a & b & m for a, b, m in zip(_dilate(core, n, core_px + 1), rows, region)]
    zone = _from_rows(zone_rows, n)
    # Thin the river around the wide zone (with a margin, so the skeleton runs on into the river
    # beyond it and its two ends there are anchored).
    m = 3 * (core_px + keep_px + prune_px)
    zr = [r for r in range(n) if zone_rows[r]]
    zc = [c for r in zr for c in range(n) if zone[r * n + c]]
    ra, rb = max(1, min(zr) - m), min(n - 2, max(zr) + m)
    ca, cb = max(1, min(zc) - m), min(n - 2, max(zc) + m)
    w, h = cb - ca + 3, rb - ra + 3
    local = bytearray(w * h)
    for r in range(ra, rb + 1):
        for c in range(ca, cb + 1):
            local[(r - ra + 1) * w + (c - ca + 1)] = grid[r * n + c]
    sk = _thin(local, w, h)
    inzone = lambda k: zone[(k // w - 1 + ra) * n + (k % w - 1 + ca)]
    # Cut side branches: repeatedly drop skeleton ends inside the zone.
    for _ in range(prune_px):
        ends = []
        for k in range(w + 1, w * (h - 1) - 1):
            if sk[k] and inzone(k):
                if sum(sk[k + d] for d in (-w - 1, -w, -w + 1, -1, 1, w - 1, w, w + 1)) <= 1:
                    ends.append(k)
        if not ends:
            break
        for k in ends:
            sk[k] = 0
    channel = bytearray(n * n)
    for k in range(w * h):
        if sk[k]:
            r, c = k // w - 1 + ra, k % w - 1 + ca
            for dr in range(-keep_px, keep_px + 1):
                for dc in range(-keep_px, keep_px + 1):
                    if 0 <= r + dr < n and 0 <= c + dc < n:
                        channel[(r + dr) * n + c + dc] = 1
    return bytearray(g and not (z and not ch) for g, z, ch in zip(grid, zone, channel))


def downstream_distance(mask, n):
    """Distance (mask pixels, along the water) from every wet pixel to where the Bow leaves the city
    (the pixel of the largest water body farthest south-east). Water flows the way this
    distance falls, so tributaries flow into the Bow and the Bow flows on downstream. -1 where the
    water does not reach the outlet (ponds)."""
    from collections import deque
    # The largest water body.
    label = [-1] * (n * n)
    sizes = []
    for s0 in range(n * n):
        if not mask[s0] or label[s0] >= 0:
            continue
        q = [s0]
        label[s0] = len(sizes)
        k = 0
        while k < len(q):
            v = q[k]
            k += 1
            r, c = divmod(v, n)
            for w in (v - 1 if c else -1, v + 1 if c < n - 1 else -1, v - n if r else -1, v + n if r < n - 1 else -1):
                if w >= 0 and mask[w] and label[w] < 0:
                    label[w] = label[s0]
                    q.append(w)
        sizes.append(len(q))
    main = sizes.index(max(sizes))
    # The City data ends at the city limits, so the Bow stops short of the map's edge: its last
    # pixel to the south-east is the outlet.
    outlet = max((v for v in range(n * n) if label[v] == main), key=lambda v: v % n + v // n)
    dist = [-1] * (n * n)
    dist[outlet] = 0
    q = deque([outlet])
    while q:
        v = q.popleft()
        r, c = divmod(v, n)
        for w in (v - 1 if c else -1, v + 1 if c < n - 1 else -1, v - n if r else -1, v + n if r < n - 1 else -1):
            if w >= 0 and mask[w] and dist[w] < 0:
                dist[w] = dist[v] + 1
                q.append(w)
    return dist


def sample_downstream(dist, half, size):
    """The downstream distance (scene units) at each grid point: the pixel there, or the nearest
    wet pixel within a few pixels; -1 where there is none."""
    step = half * 2 / (size - 1)
    mscale = MASK_SIZE / (CITY_HALF * 2)
    unit = 1 / mscale
    out = []
    for r in range(size):
        mr = int((-half + r * step + CITY_HALF) * mscale)
        for c in range(size):
            mc = int((-half + c * step + CITY_HALF) * mscale)
            best = -1
            bd = 1e9
            for dr in range(-3, 4):
                for dc in range(-3, 4):
                    rr, cc = mr + dr, mc + dc
                    if 0 <= rr < MASK_SIZE and 0 <= cc < MASK_SIZE:
                        d = dist[rr * MASK_SIZE + cc]
                        if d >= 0 and dr * dr + dc * dc < bd:
                            bd = dr * dr + dc * dc
                            best = d
            out.append(best * unit if best >= 0 else -1.0)
    return out


def close_mask(grid, n, k):
    """Morphological closing (dilate then erode, square of radius k pixels): fills gaps and slivers
    narrower than about 2k pixels without widening the water."""
    rows = _to_rows(grid, n)
    return _from_rows(_erode(_dilate(rows, n, k), n, k), n)


def write_png_grey(path, grid, n):
    raw = b''.join(b'\x00' + bytes(255 if v else 0 for v in grid[r * n:(r + 1) * n]) for r in range(n))
    chunk = lambda kind, data: struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data) & 0xFFFFFFFF)
    Path(path).write_bytes(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', n, n, 8, 0, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))


# --- grids ---------------------------------------------------------------------------------------

def build_grid(elev, mask, river, half, size):
    """Ground and water-surface heights (scene units) on a size×size grid over ±half. `mask` is all
    drawn water, `river` the rivers and lakes only (creeks are carved shallower and narrower)."""
    step = half * 2 / (size - 1)
    mscale = MASK_SIZE / (CITY_HALF * 2)
    wet = []
    h = []
    for r in range(size):
        z = -half + r * step
        for c in range(size):
            x = -half + c * step
            if step > 2:
                # A coarse cell covers up to a few hundred metres (radial compression): average the
                # elevation over it, so the far land keeps its hills without pixel noise.
                o = step / 3
                e = sum(elev.at(*lonlat(x + dx, z + dz)) for dx in (-o, 0, o) for dz in (-o, 0, o)) / 9
            else:
                e = elev.at(*lonlat(x, z))
            h.append((e - BASE_M) * V_SCALE)
            mc, mr = int((x + CITY_HALF) * mscale), int((z + CITY_HALF) * mscale)
            # A cell is wet when a river or lake covers the mask around its centre (half a cell
            # either way); a creek only right at its centre, so a few-metre creek does not carve
            # a wide trench into the coarse ground.
            k = max(1, int(step * mscale / 2))
            w = 0
            for dr in (-k, 0, k):
                for dc in (-k, 0, k):
                    rr, cc = mr + dr, mc + dc
                    if 0 <= rr < MASK_SIZE and 0 <= cc < MASK_SIZE and river[rr * MASK_SIZE + cc]:
                        w = 2
            if not w:
                for dr in (-1, 0, 1):
                    for dc in (-1, 0, 1):
                        rr, cc = mr + dr, mc + dc
                        if 0 <= rr < MASK_SIZE and 0 <= cc < MASK_SIZE and mask[rr * MASK_SIZE + cc]:
                            w = 1
            wet.append(w)
    # Water surface: the elevation over the water, smoothed (a low percentile of the wet cells
    # around, since the coarse elevation pixels at the edges mix in the banks), so the surface is
    # calm and falls with the land; then spread to the dry cells nearby.
    n = size
    surf = [None] * (n * n)
    rad = 3
    for i in range(n * n):
        if not wet[i]:
            continue
        r, c = divmod(i, n)
        vals = [h[(r + dr) * n + c + dc] for dr in range(-rad, rad + 1) for dc in range(-rad, rad + 1)
                if 0 <= r + dr < n and 0 <= c + dc < n and wet[(r + dr) * n + c + dc]]
        vals.sort()
        surf[i] = vals[int(len(vals) * SURFACE_PERCENTILE)]
    # Calm the surface: a few averaging passes over the wet cells (no ripples across the river).
    for _ in range(SURFACE_PASSES):
        nxt = list(surf)
        for i in range(n * n):
            if surf[i] is None:
                continue
            r, c = divmod(i, n)
            vals = [surf[(r + dr) * n + c + dc] for dr in (-2, -1, 0, 1, 2) for dc in (-2, -1, 0, 1, 2)
                    if 0 <= r + dr < n and 0 <= c + dc < n and surf[(r + dr) * n + c + dc] is not None]
            nxt[i] = sum(vals) / len(vals)
        surf = nxt
    # Breadth-first spread of the surface to dry cells (so the drawn surface is smooth at edges).
    frontier = [i for i in range(n * n) if surf[i] is not None]
    dist = [0 if surf[i] is not None else -1 for i in range(n * n)]
    while frontier:
        nxt = []
        for i in frontier:
            r, c = divmod(i, n)
            for dr, dc in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                rr, cc = r + dr, c + dc
                if 0 <= rr < n and 0 <= cc < n and surf[rr * n + cc] is None:
                    surf[rr * n + cc] = surf[i]
                    dist[rr * n + cc] = dist[i] + 1
                    nxt.append(rr * n + cc)
        frontier = nxt
    if surf[0] is None:
        surf = [min(h)] * (n * n)
    ground = list(h)

    def outer(i):
        # Beyond the fort square the compressed rivers are narrower than the coarse cells: the
        # ground keeps its natural shape there (the map lays the water over it), since carving
        # cells wider than the drawn river left dark trenches beside it.
        r, c = divmod(i, n)
        return max(abs(-half + r * step), abs(-half + c * step)) > FORT_HALF + step

    for i in range(n * n):
        if wet[i] and not outer(i):
            ground[i] = surf[i] - (WATER_DEPTH if wet[i] == 2 else CREEK_DEPTH)
    # Dry land near the water stays above it (no water standing above dry land): fully next to the
    # water, fading out over BANK_FADE units, so low flood plains become gentle terraces.
    for i in range(n * n):
        if wet[i] or dist[i] < 0 or outer(i):
            continue
        units = dist[i] * step
        fade = 1.0 if units <= max(step, BANK_FULL) else max(0.0, 1 - (units - max(step, BANK_FULL)) / BANK_FADE)
        lifted = surf[i] + BANK_LIFT
        if fade > 0 and ground[i] < lifted:
            ground[i] += (lifted - ground[i]) * fade
    return ground, surf, wet


BANK_CAP = 300.0  # bank distances are capped here (scene units; fits int16 centimetres)


def bank_distance(mask, half, size):
    """Signed distance to the water's edge at each grid point (chamfer 3-4 on the grid, from the
    mask sampled at the point; half a cell is taken off so the edge lies between cells)."""
    step = half * 2 / (size - 1)
    mscale = MASK_SIZE / (CITY_HALF * 2)
    n = size
    wet = bytearray(n * n)
    for r in range(n):
        mr = int((-half + r * step + CITY_HALF) * mscale)
        for c in range(n):
            mc = int((-half + c * step + CITY_HALF) * mscale)
            if 0 <= mr < MASK_SIZE and 0 <= mc < MASK_SIZE and mask[mr * MASK_SIZE + mc]:
                wet[r * n + c] = 1

    def chamfer(target):
        big = 10 ** 9
        d = [0 if wet[i] == target else big for i in range(n * n)]
        for r in range(n):
            for c in range(n):
                i = r * n + c
                if c > 0: d[i] = min(d[i], d[i - 1] + 3)
                if r > 0:
                    d[i] = min(d[i], d[i - n] + 3)
                    if c > 0: d[i] = min(d[i], d[i - n - 1] + 4)
                    if c < n - 1: d[i] = min(d[i], d[i - n + 1] + 4)
        for r in range(n - 1, -1, -1):
            for c in range(n - 1, -1, -1):
                i = r * n + c
                if c < n - 1: d[i] = min(d[i], d[i + 1] + 3)
                if r < n - 1:
                    d[i] = min(d[i], d[i + n] + 3)
                    if c < n - 1: d[i] = min(d[i], d[i + n + 1] + 4)
                    if c > 0: d[i] = min(d[i], d[i + n - 1] + 4)
        return d

    to_wet = chamfer(1)
    to_dry = chamfer(0)
    out = []
    for i in range(n * n):
        if wet[i]:
            v = -(to_dry[i] / 3 * step - step / 2)
        else:
            v = to_wet[i] / 3 * step - step / 2
        out.append(max(-BANK_CAP, min(BANK_CAP, v)))
    return out


def main(argv):
    if not argv:
        raise SystemExit(__doc__)
    out = Path(argv[0])
    out.mkdir(parents=True, exist_ok=True)
    cache = Path(argv[argv.index('--cache') + 1]) if '--cache' in argv else Path.home() / '.cache' / 'calgary-terrain'
    # The real area the city view covers (its corners, decompressed), with a margin.
    corner = math.hypot(CITY_HALF, CITY_HALF)
    real_r = (CITY_R0 + (corner - CITY_R0) / CITY_K) * UNIT_M * 1.02
    dlon = real_r / M_PER_DEG_LON
    dlat = real_r / M_PER_DEG_LAT
    elev = Elevation(cache, FORT[0] - dlon, FORT[1] - dlat, FORT[0] + dlon, FORT[1] + dlat)
    print('water mask ...', flush=True)
    land = rasterise(island_rings(), MASK_SIZE, CITY_HALF)
    river = rasterise(water_rings('river'), MASK_SIZE, CITY_HALF, outline=MASK_MIN_WIDTH_PX)
    # Bits of the Bow and the Elbow that end up apart from their river (side channels a few pixels
    # off once compressed) read as a split river: they are left out.
    river = narrow_wide_reaches(river, MASK_SIZE, CITY_HALF, SOUTH_BOW, WIDE_CORE_PX, WIDE_KEEP_PX, WIDE_PRUNE_PX)
    river = drop_small_pieces(river, MASK_SIZE, MIN_RIVER_PIECE_PX)
    lake = rasterise(water_rings('lake'), MASK_SIZE, CITY_HALF, outline=MASK_MIN_WIDTH_PX)
    river = bytearray(r or l for r, l in zip(river, lake))
    creek = rasterise(water_rings('creek'), MASK_SIZE, CITY_HALF, outline=CREEK_WIDTH_PX)
    # The City data drops pieces under 800 m² and its river pieces leave thin gaps between them:
    # closing joins a creek's pieces (and the creek to its river) and fills slivers of false land.
    # Only small closings: beyond the fort square the meanders are compressed to a few pixels
    # apart, and a wider closing filled the land inside the Elbow's loops (it looked like lakes).
    print('closing gaps ...', flush=True)
    river = close_mask(river, MASK_SIZE, RIVER_CLOSE_PX)
    joined = close_mask(bytearray(r or c for r, c in zip(river, creek)), MASK_SIZE, CREEK_CLOSE_PX)
    # The creek closing may only add water next to a creek (never between river loops).
    near_creek = _from_rows(_dilate(_to_rows(creek, MASK_SIZE), MASK_SIZE, CREEK_CLOSE_PX + 2), MASK_SIZE)
    joined = bytearray(r or c or (j and k) for r, c, j, k in zip(river, creek, joined, near_creek))
    river = bytearray(m and not l for m, l in zip(river, land))
    mask = bytearray(j and not l for j, l in zip(joined, land))
    write_png_grey(out / 'water.png', mask, MASK_SIZE)
    print('downstream distances ...', flush=True)
    down = downstream_distance(mask, MASK_SIZE)
    blob = b''
    meta = {'about': 'GENERATED by data/calgary/map/build_terrain.py. Heights in scene units (int16 centimetres in terrain.bin). '
                     'Elevation: Terrain Tiles on AWS (Mapzen); contains information licensed under the Open Government Licence – Canada.',
            'baseMetres': BASE_M, 'vScale': V_SCALE, 'grids': []}
    for name, half, size in (('fort', FORT_HALF, FORT_SIZE), ('city', CITY_HALF, CITY_SIZE)):
        print(f'{name} grid {size}² ...', flush=True)
        ground, surf, wet = build_grid(elev, mask, river, half, size)
        bank = bank_distance(mask, half, size)
        for values in (ground, surf, bank):
            blob += struct.pack(f'<{size * size}h', *[max(-32768, min(32767, round(v * 100))) for v in values])
        # Downstream distance in tenths of a unit (up to 3276 units), -1 where there is none.
        flow = sample_downstream(down, half, size)
        blob += struct.pack(f'<{size * size}h', *[-1 if v < 0 else min(32767, round(v * 10)) for v in flow])
        meta['grids'].append({'name': name, 'half': half, 'size': size,
                              'min': round(min(ground), 2), 'max': round(max(ground), 2), 'wetCells': sum(1 for w in wet if w)})
    (out / 'terrain.bin').write_bytes(blob)
    (out / 'terrain.json').write_text(json.dumps(meta, indent=1))
    print(f'wrote {out}: terrain.bin {len(blob) // 1024} KB, water.png, terrain.json', json.dumps(meta['grids']))


if __name__ == '__main__':
    main(sys.argv[1:])
