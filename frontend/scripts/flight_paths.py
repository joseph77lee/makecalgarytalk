"""How close each community is to YYC's take-off and landing lines, for planes over the islands
(requirement.md v1.58 §7.3).

Aircraft climb out and come in along the extended runway centrelines, so a community near those
lines sees planes often. For every open runway (11/29, 17L/35R, 17R/35L; ends from OurAirports,
public domain) the centreline is extended 12 km past each end; a community counts when any point
of its boundary (City of Calgary Open Data, supabase/data/calgary_boundaries.json) lies within
1 km of the line at the runway end, widening to about 2 km at 12 km out. Writes
src/modules/island-view/plan/flightPaths.json: code -> metres past the runway end (0 = beside
the runway); communities not listed are away from the lines. Rerun when the data changes:
python3 -I scripts/flight_paths.py  (from frontend/)
"""
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BOUNDARIES = ROOT.parent / 'supabase' / 'data' / 'calgary_boundaries.json'
OUT = ROOT / 'src' / 'modules' / 'island-view' / 'plan' / 'flightPaths.json'
# runway ends (lat, lon), OurAirports runways.csv for CYYC (the closed 08/26 is left out)
RUNWAYS = {
    '11/29': ((51.1264, -114.0370), (51.1156, -114.0060)),
    '17L/35R': ((51.1483, -113.9900), (51.1100, -113.9900)),
    '17R/35L': ((51.1314, -114.0210), (51.0966, -114.0210)),
}
EXTEND_M = 12000
NEAR_HALF_WIDTH_M = 1000
WIDENING = 0.08
LAT0 = 51.05
KX = 111320 * math.cos(math.radians(LAT0))
KY = 110540


def proj(lon: float, lat: float) -> tuple[float, float]:
    return (lon + 114.0) * KX, (lat - LAT0) * KY


def past_end(code_points: list[tuple[float, float]]) -> int | None:
    best = None
    for (a_lat, a_lon), (b_lat, b_lon) in RUNWAYS.values():
        ax, ay = proj(a_lon, a_lat)
        bx, by = proj(b_lon, b_lat)
        length = math.hypot(bx - ax, by - ay)
        ux, uy = (bx - ax) / length, (by - ay) / length
        for px, py in code_points:
            t = (px - ax) * ux + (py - ay) * uy
            across = abs((px - ax) * uy - (py - ay) * ux)
            beyond = -t if t < 0 else (t - length if t > length else 0.0)
            if beyond > EXTEND_M or across > NEAR_HALF_WIDTH_M + beyond * WIDENING:
                continue
            if best is None or beyond < best:
                best = beyond
    return None if best is None else round(best)


def main() -> None:
    communities = json.loads(BOUNDARIES.read_text())['communities']
    out = {}
    for code, rings in sorted(communities.items()):
        d = past_end([proj(lon, lat) for ring in rings for lon, lat in ring])
        if d is not None:
            out[code] = d
    OUT.write_text(json.dumps(out, separators=(',', ':')) + '\n')
    print(f'{len(out)} communities near the runway lines -> {OUT.relative_to(ROOT)}')


if __name__ == '__main__':
    main()
