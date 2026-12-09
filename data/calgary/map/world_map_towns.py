#!/usr/bin/env python3
"""
World Map towns (requirement.md v1.59 9, M32): the parts of every island plan the World Map needs
to lay each community's town (its land bounds, place lots, house lots, trees and persona), in one
file, so the map makes one request instead of one per community (223 files, about 2.3 MB).

  python3 -I frontend/scripts/world_map_towns.py

Input:   frontend/public/islands/<CODE>.json (island plans, frontend/scripts/island_plans.py)
Output:  frontend/public/worldmap/towns.json
         {"v": 1, "towns": {CODE: {"persona": str|null, "bounds": [x0, z0, x1, z1],
                                   "lots": {key: [x, z, w, d(, face)]}, "houses": [x, z, ...],
                                   "trees": [x, z, ...], "feature": key|null,
                                   "smalls": [key, ...]}}}
         feature (requirement v1.65 §9): the community's most distinctive place, enlarged from level
         3 (the rarest place on its build map, different from its neighbours', no kind in more
         than about a tenth of the communities); smalls: up to three of its real places (7.6c),
         rarest first, drawn small at their lots from level 2.

Run it again after island plans change; worldMapTowns.test.ts fails when the file is out of date.
Standard library only.
"""
import json
import math
import pathlib
from collections import Counter

ROOT = pathlib.Path(__file__).resolve().parent.parent
ISLANDS = ROOT / "public" / "islands"
OUT = ROOT / "public" / "worldmap" / "towns.json"
BOUNDARIES = ROOT.parent / "supabase" / "data" / "calgary_boundaries.json"
SHARE = 0.1  # no feature kind in more than about a tenth of the communities
# lots that are never a community's feature: the shared places, generic fallbacks and plots
PLAIN = ("welcome-sign", "community-hall", "landmark", "decoration-", "spare-", "main-street-", "touch.",
         "fire-pit@", "warming-hut@", "skating-rink@", "playground", "neighbourhood-park", "community-garden",
         "dog-park", "sledding-hill",
         # flat courts and fields read as the same green patch from the map: small places only
         "real.soccer-field", "real.basketball-court", "real.volleyball-court", "real.pickleball-courts",
         "real.tennis-courts", "place.mature-suburb.tennis-courts")


def kind(key: str) -> str:
    """The model a lot shows: 'real.library@BLN' -> 'real.library'."""
    return key.split("@")[0]


def neighbours(bounds: dict) -> dict:
    """Communities whose boundaries come within ~60 m of each other."""
    kx = math.cos(math.radians(51.05)) * 111320
    pts = {c: [(lon * kx, lat * 110540) for ring in rings for lon, lat in ring] for c, rings in bounds.items()}
    cells = {c: {(round(x / 60), round(y / 60)) for x, y in v} for c, v in pts.items()}
    near = {c: set() for c in bounds}
    codes = sorted(bounds)
    for i, a in enumerate(codes):
        for b in codes[i + 1:]:
            if any((x + dx, y + dy) in cells[a] for x, y in cells[b] for dx in (-1, 0, 1) for dy in (-1, 0, 1)):
                near[a].add(b)
                near[b].add(a)
    return near


def features(plans: dict, near: dict) -> dict:
    """Each community's feature: its rarest place kind that no neighbour shows and that is not yet
    shown by a tenth of the communities (then: not by a neighbour; then: its rarest)."""
    cands = {c: sorted({kind(k) for k in p["lots"] if not k.startswith(PLAIN)}) for c, p in plans.items()}
    count = Counter(k for ks in cands.values() for k in ks)
    cap = max(1, round(len(plans) * SHARE))
    used = Counter()
    chosen = {}
    # communities with the fewest choices first, so they keep theirs
    for c in sorted(plans, key=lambda c: (len(cands[c]), min((count[k] for k in cands[c]), default=0), c)):
        order = sorted(cands[c], key=lambda k: (count[k], k))
        taken = {chosen.get(n) for n in near.get(c, ())}
        pick = next((k for k in order if k not in taken and used[k] < cap), None) \
            or next((k for k in order if k not in taken), None) or (order[0] if order else None)
        chosen[c] = pick
        if pick:
            used[pick] += 1
    keys = {}
    for c, k in chosen.items():
        keys[c] = next((lot for lot in plans[c]["lots"] if kind(lot) == k), None) if k else None
    return keys


def smalls(plan: dict, feature, count: Counter) -> list:
    """Up to three real places (7.6c) of the community, rarest first."""
    real = [k for k in plan["lots"] if k.startswith("real.") and k != feature]
    return sorted(real, key=lambda k: (count[kind(k)], k))[:3]


def town(plan: dict, feature=None, small=()) -> dict:
    t = plan["tiles"]
    xs, zs = t[0::3], t[1::3]
    return {
        "persona": plan.get("persona"),
        "bounds": [min(xs), min(zs), max(xs) + 1, max(zs) + 1],
        "lots": plan["lots"],
        "houses": plan["houses"],
        "trees": plan["trees"],
        "feature": feature,
        "smalls": list(small),
    }


def main() -> None:
    plans = {}
    for f in sorted(ISLANDS.glob("*.json")):
        plan = json.loads(f.read_text())
        plans[plan["code"]] = plan
    near = neighbours(json.loads(BOUNDARIES.read_text())["communities"])
    feat = features(plans, near)
    count = Counter(kind(k) for p in plans.values() for k in p["lots"])
    towns = {c: town(p, feat[c], smalls(p, feat[c], count)) for c, p in plans.items()}
    shown = Counter(kind(k) for k in feat.values() if k)
    print("features:", ", ".join(f"{k} {n}" for k, n in shown.most_common(8)))
    OUT.write_text(json.dumps({"v": 1, "towns": towns}, separators=(",", ":"), sort_keys=True) + "\n")
    print(f"{len(towns)} towns -> {OUT.relative_to(ROOT)} ({OUT.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
